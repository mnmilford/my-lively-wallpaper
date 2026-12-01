// SIGNAL//WALL Mac helper: system audio for the visualiser, streamed at GET /api/audio.
//
// Uses a Core Audio process tap (macOS 14.2+) on everything the Mac is playing. That needs the
// "System Audio Recording Only" permission, which macOS asks for the first time the tap starts; it does
// not need screen recording. Audio never leaves the helper: it is reduced to 128 spectrum levels, the
// same shape Lively's --audio feed has, and sent to the wallpaper ~30 times a second as Server-Sent
// Events. The tap only runs while a wallpaper is connected.

import Accelerate
import CoreAudio
import Foundation
import Network

final class AudioFeed {
    private var clients: [ObjectIdentifier: NWConnection] = [:]
    private var tap: AnyObject?                 // SystemAudioTap on macOS 14.2+
    private var pushTimer: Timer?
    private var stopWork: DispatchWorkItem?
    private let lock = NSLock()
    private var latest = [Float](repeating: 0, count: 128)
    private var latestAt = Date.distantPast     // last time a non-silent frame arrived
    private var framesSeen = 0
    private(set) var lastError: String?

    static var supported: Bool { if #available(macOS 14.2, *) { return true } else { return false } }

    var status: [String: Any] {
        lock.lock(); defer { lock.unlock() }
        return ["supported": AudioFeed.supported, "running": tap != nil, "clients": clients.count,
                "active": Date().timeIntervalSince(latestAt) < 3, "frames": framesSeen,
                "error": lastError ?? NSNull()]
    }

    /// Takes over the connection as an event stream; starts the tap if it isn't running.
    func subscribe(_ c: NWConnection) {
        let head = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\n"
            + "X-Content-Type-Options: nosniff\r\nConnection: keep-alive\r\n\r\nretry: 3000\n\n"
        c.send(content: Data(head.utf8), completion: .contentProcessed { _ in })
        let id = ObjectIdentifier(c)
        clients[id] = c
        c.stateUpdateHandler = { [weak self] state in
            switch state { case .failed, .cancelled: self?.drop(id) default: break }
        }
        // the page never sends anything; a read that ends means it went away
        c.receive(minimumIncompleteLength: 1, maximumLength: 1024) { [weak self] _, _, _, _ in self?.drop(id); c.cancel() }
        stopWork?.cancel(); stopWork = nil
        startIfNeeded()
    }

    private func drop(_ id: ObjectIdentifier) {
        DispatchQueue.main.async {
            guard self.clients.removeValue(forKey: id) != nil, self.clients.isEmpty else { return }
            // stop the tap a little after the last wallpaper disconnects (a reload reconnects quickly)
            let w = DispatchWorkItem { [weak self] in if self?.clients.isEmpty == true { self?.stop() } }
            self.stopWork = w
            DispatchQueue.main.asyncAfter(deadline: .now() + 8, execute: w)
        }
    }

    private func startIfNeeded() {
        guard tap == nil else { return }
        guard #available(macOS 14.2, *) else { lastError = "needs macOS 14.2 or later"; return }
        do {
            let t = SystemAudioTap { [weak self] bins in self?.store(bins) }
            try t.start()
            tap = t; lastError = nil
            log("audio tap started")
        } catch {
            lastError = "\(error)"
            log("audio tap failed: \(error)")
        }
        if pushTimer == nil {
            pushTimer = Timer.scheduledTimer(withTimeInterval: 1.0 / 30, repeats: true) { [weak self] _ in self?.push() }
        }
    }

    private func stop() {
        if #available(macOS 14.2, *) { (tap as? SystemAudioTap)?.stop() }
        tap = nil
        pushTimer?.invalidate(); pushTimer = nil
        log("audio tap stopped (no wallpaper connected)")
    }

    /// Restarts the tap, e.g. after the output device changed (headphones plugged in).
    func restart() {
        guard tap != nil else { return }
        if #available(macOS 14.2, *) { (tap as? SystemAudioTap)?.stop() }
        tap = nil
        startIfNeeded()
    }

    private func store(_ bins: [Float]) {
        lock.lock()
        latest = bins
        framesSeen &+= 1
        if bins.contains(where: { $0 > 1e-4 }) { latestAt = Date() }
        lock.unlock()
    }

    private func push() {
        guard !clients.isEmpty else { return }
        lock.lock()
        let silentFor = Date().timeIntervalSince(latestAt)
        let bins = latest
        lock.unlock()
        // after a couple of seconds of silence, stop sending; the visualiser settles to its idle state
        guard silentFor < 2 else { return }
        let line = "data: " + bins.map { String(format: "%.4f", $0) }.joined(separator: ",") + "\n\n"
        let data = Data(line.utf8)
        for c in clients.values { c.send(content: data, completion: .contentProcessed { _ in }) }
    }
}

enum TapError: Error, CustomStringConvertible {
    case coreAudio(String, OSStatus)
    var description: String { if case let .coreAudio(what, code) = self { return "\(what) failed (\(code))" }; return "" }
}

@available(macOS 14.2, *)
final class SystemAudioTap {
    private var tapID = AudioObjectID(kAudioObjectUnknown)
    private var aggregateID = AudioObjectID(kAudioObjectUnknown)
    private var procID: AudioDeviceIOProcID?
    private let queue = DispatchQueue(label: "signalwall.audio", qos: .userInitiated)
    private let onBins: ([Float]) -> Void

    // spectrum: 1024-point FFT, hop 512, mono mix; 128 bins (~0–6 kHz at 48 kHz) like Lively's feed
    private let n = 1024, log2n = vDSP_Length(10)
    private let fft: FFTSetup
    private var window: [Float]
    private var ring: [Float]
    private var filled = 0, sinceLast = 0

    init(onBins: @escaping ([Float]) -> Void) {
        self.onBins = onBins
        fft = vDSP_create_fftsetup(log2n, FFTRadix(kFFTRadix2))!
        window = [Float](repeating: 0, count: n)
        vDSP_hann_window(&window, vDSP_Length(n), Int32(vDSP_HANN_NORM))
        ring = [Float](repeating: 0, count: n)
    }
    deinit { vDSP_destroy_fftsetup(fft) }

    func start() throws {
        // 1. a private tap on all system output (nothing excluded, nothing muted)
        let desc = CATapDescription(stereoGlobalTapButExcludeProcesses: [])
        desc.uuid = UUID()
        desc.muteBehavior = .unmuted
        desc.isPrivate = true
        desc.name = "SIGNAL//WALL visualiser"
        try check("create process tap", AudioHardwareCreateProcessTap(desc, &tapID))

        // 2. an aggregate device that contains the tap, clocked by the current output device
        let outputUID = try defaultOutputUID()
        let agg: [String: Any] = [
            kAudioAggregateDeviceNameKey: "SIGNAL//WALL tap",
            kAudioAggregateDeviceUIDKey: UUID().uuidString,
            kAudioAggregateDeviceMainSubDeviceKey: outputUID,
            kAudioAggregateDeviceIsPrivateKey: true,
            kAudioAggregateDeviceIsStackedKey: false,
            kAudioAggregateDeviceTapAutoStartKey: true,
            kAudioAggregateDeviceSubDeviceListKey: [[kAudioSubDeviceUIDKey: outputUID]],
            kAudioAggregateDeviceTapListKey: [[kAudioSubTapDriftCompensationKey: true, kAudioSubTapUIDKey: desc.uuid.uuidString]],
        ]
        try check("create aggregate device", AudioHardwareCreateAggregateDevice(agg as CFDictionary, &aggregateID))

        // 3. read the tap's float samples and turn them into spectrum frames
        try check("create IO proc", AudioDeviceCreateIOProcIDWithBlock(&procID, aggregateID, queue) { [weak self] _, input, _, _, _ in
            self?.consume(input)
        })
        try check("start device", AudioDeviceStart(aggregateID, procID))
    }

    func stop() {
        if aggregateID != kAudioObjectUnknown {
            if let p = procID { AudioDeviceStop(aggregateID, p); AudioDeviceDestroyIOProcID(aggregateID, p) }
            AudioHardwareDestroyAggregateDevice(aggregateID)
        }
        if tapID != kAudioObjectUnknown { AudioHardwareDestroyProcessTap(tapID) }
        procID = nil; aggregateID = AudioObjectID(kAudioObjectUnknown); tapID = AudioObjectID(kAudioObjectUnknown)
    }

    private func consume(_ input: UnsafePointer<AudioBufferList>) {
        let abl = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: input))
        guard let first = abl.first, let raw = first.mData else { return }
        let a = raw.assumingMemoryBound(to: Float.self)
        // Mix to mono. The tap's samples are 32-bit floats: either one interleaved buffer, or one buffer per channel.
        let planarRight = abl.count >= 2 ? abl[1].mData?.assumingMemoryBound(to: Float.self) : nil
        let channels = planarRight != nil ? 1 : max(1, Int(first.mNumberChannels))
        let frames = Int(first.mDataByteSize) / MemoryLayout<Float>.size / channels
        for f in 0..<frames {
            var v: Float
            if let r = planarRight { v = (a[f] + r[f]) * 0.5 }
            else { v = 0; for ch in 0..<channels { v += a[f * channels + ch] }; v /= Float(channels) }
            ring[filled] = v
            filled += 1
            if filled == n { filled = 0 }
            sinceLast += 1
            if sinceLast >= n / 2 { sinceLast = 0; analyse() }
        }
    }

    private func analyse() {
        // unroll the ring into time order, window it, FFT
        var frame = [Float](repeating: 0, count: n)
        for i in 0..<n { frame[i] = ring[(filled + i) % n] * window[i] }
        var re = [Float](repeating: 0, count: n / 2), im = [Float](repeating: 0, count: n / 2)
        var mags = [Float](repeating: 0, count: n / 2)
        re.withUnsafeMutableBufferPointer { rp in
            im.withUnsafeMutableBufferPointer { ip in
                var split = DSPSplitComplex(realp: rp.baseAddress!, imagp: ip.baseAddress!)
                frame.withUnsafeBufferPointer { fp in
                    fp.baseAddress!.withMemoryRebound(to: DSPComplex.self, capacity: n / 2) {
                        vDSP_ctoz($0, 2, &split, 1, vDSP_Length(n / 2))
                    }
                }
                vDSP_fft_zrip(fft, &split, 1, log2n, FFTDirection(FFT_FORWARD))
                vDSP_zvabs(&split, 1, &mags, 1, vDSP_Length(n / 2))
            }
        }
        // bins 1…128 (skip DC), scaled so loud music lands roughly in 0…1 like Lively's values
        var bins = [Float](repeating: 0, count: 128)
        let scale = 4 / Float(n)
        for i in 0..<128 { bins[i] = min(1.5, mags[i + 1] * scale) }
        onBins(bins)
    }

    private func check(_ what: String, _ status: OSStatus) throws {
        guard status == noErr else { stop(); throw TapError.coreAudio(what, status) }
    }

    private func defaultOutputUID() throws -> String {
        var device = AudioObjectID(kAudioObjectUnknown)
        var size = UInt32(MemoryLayout<AudioObjectID>.size)
        var addr = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultSystemOutputDevice,
                                              mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        try check("find output device", AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &size, &device))
        var uid: Unmanaged<CFString>?
        size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
        addr.mSelector = kAudioDevicePropertyDeviceUID
        try check("read output device UID", AudioObjectGetPropertyData(device, &addr, 0, nil, &size, &uid))
        guard let s = uid?.takeRetainedValue() as String? else { throw TapError.coreAudio("read output device UID", -1) }
        return s
    }
}

/// Calls `onChange` when the default output device changes (so the tap can follow it).
func watchDefaultOutput(_ onChange: @escaping () -> Void) {
    var addr = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultSystemOutputDevice,
                                          mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    AudioObjectAddPropertyListenerBlock(AudioObjectID(kAudioObjectSystemObject), &addr, .main) { _, _ in onChange() }
}
