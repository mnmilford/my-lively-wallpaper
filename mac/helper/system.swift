// SIGNAL//WALL Mac helper: system stats and power state for GET /api/system.
//
// Everything here is read without special permissions: CPU and memory from the Mach host statistics,
// network from the interface counters, GPU load from the IOAccelerator registry entry, and battery /
// Low Power Mode from the power-source APIs. The wallpaper uses the power state to save battery.

import Darwin
import Foundation
import IOKit
import IOKit.ps

final class SystemStats {
    private var lastCpu: (busy: UInt64, total: UInt64)?
    private var lastNet: (rx: UInt64, tx: UInt64, at: Date)?
    private var rxRate = 0.0, txRate = 0.0
    private var sampledAt = Date.distantPast
    private var cached = Data("{}".utf8)
    private lazy var cpuName: String = sysctlString("machdep.cpu.brand_string") ?? "Mac"

    /// Samples at most about once a second: CPU and network figures are deltas between samples.
    var json: Data {
        if Date().timeIntervalSince(sampledAt) >= 0.9 { cached = sample(); sampledAt = Date() }
        return cached
    }

    private func sample() -> Data {
        var o: [String: Any] = ["cpuName": cpuName, "lowPower": ProcessInfo.processInfo.isLowPowerModeEnabled]
        o["cpu"] = cpuPercent() ?? NSNull()
        o["gpu"] = gpuPercent() ?? NSNull()
        let totalMB = Double(ProcessInfo.processInfo.physicalMemory) / 1_048_576
        o["ramTotalMB"] = Int(totalMB)
        if let used = memoryUsedMB() { o["ramAvailMB"] = Int(max(0, totalMB - used)) }
        sampleNet()
        o["netDown"] = Int(rxRate); o["netUp"] = Int(txRate)
        let p = power()
        o["onAC"] = p.onAC
        o["battery"] = p.battery ?? NSNull()
        return (try? JSONSerialization.data(withJSONObject: o, options: [.sortedKeys])) ?? Data("{}".utf8)
    }

    // ---- CPU: share of non-idle ticks across all cores since the last sample
    private func cpuPercent() -> Double? {
        var info = host_cpu_load_info()
        var count = mach_msg_type_number_t(MemoryLayout<host_cpu_load_info>.size / MemoryLayout<integer_t>.size)
        let r = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                host_statistics(mach_host_self(), HOST_CPU_LOAD_INFO, $0, &count)
            }
        }
        guard r == KERN_SUCCESS else { return nil }
        let t = info.cpu_ticks   // (user, system, idle, nice)
        let busy = UInt64(t.0) + UInt64(t.1) + UInt64(t.3)
        let total = busy + UInt64(t.2)
        defer { lastCpu = (busy, total) }
        guard let last = lastCpu, total > last.total else { return nil }
        return Double(busy &- last.busy) / Double(total - last.total) * 100
    }

    // ---- memory "used", roughly as Activity Monitor counts it: app memory + wired + compressed
    private func memoryUsedMB() -> Double? {
        var vm = vm_statistics64()
        var count = mach_msg_type_number_t(MemoryLayout<vm_statistics64>.size / MemoryLayout<integer_t>.size)
        let r = withUnsafeMutablePointer(to: &vm) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                host_statistics64(mach_host_self(), HOST_VM_INFO64, $0, &count)
            }
        }
        guard r == KERN_SUCCESS else { return nil }
        let pages = Double(vm.internal_page_count) - Double(vm.purgeable_count) + Double(vm.wire_count) + Double(vm.compressor_page_count)
        return pages * Double(vm_kernel_page_size) / 1_048_576
    }

    // ---- network: bytes/s across physical interfaces (loopback excluded)
    private func sampleNet() {
        var rx: UInt64 = 0, tx: UInt64 = 0
        var ifap: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&ifap) == 0, let first = ifap else { return }
        defer { freeifaddrs(ifap) }
        for p in sequence(first: first, next: { $0.pointee.ifa_next }) {
            let i = p.pointee
            guard let addr = i.ifa_addr, addr.pointee.sa_family == UInt8(AF_LINK),
                  (i.ifa_flags & UInt32(IFF_LOOPBACK)) == 0, let data = i.ifa_data else { continue }
            let d = data.assumingMemoryBound(to: if_data.self).pointee
            rx += UInt64(d.ifi_ibytes); tx += UInt64(d.ifi_obytes)
        }
        let now = Date()
        if let last = lastNet {
            let dt = now.timeIntervalSince(last.at)
            // the counters are 32-bit and wrap; skip a sample that went backwards
            if dt > 0, rx >= last.rx, tx >= last.tx {
                rxRate = Double(rx - last.rx) / dt; txRate = Double(tx - last.tx) / dt
            }
        }
        lastNet = (rx, tx, now)
    }

    // ---- GPU: "Device Utilization %" published by the graphics driver (Apple silicon and most Intel Macs)
    private func gpuPercent() -> Double? {
        var it: io_iterator_t = 0
        guard IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("IOAccelerator"), &it) == KERN_SUCCESS else { return nil }
        defer { IOObjectRelease(it) }
        var best: Double?
        while case let entry = IOIteratorNext(it), entry != 0 {
            defer { IOObjectRelease(entry) }
            var props: Unmanaged<CFMutableDictionary>?
            guard IORegistryEntryCreateCFProperties(entry, &props, kCFAllocatorDefault, 0) == KERN_SUCCESS,
                  let dict = props?.takeRetainedValue() as? [String: Any],
                  let perf = dict["PerformanceStatistics"] as? [String: Any],
                  let util = perf["Device Utilization %"] as? NSNumber else { continue }
            best = max(best ?? 0, util.doubleValue)
        }
        return best
    }

    // ---- power: on AC or battery, and the battery's charge
    private func power() -> (onAC: Bool, battery: [String: Any]?) {
        guard let info = IOPSCopyPowerSourcesInfo()?.takeRetainedValue() else { return (true, nil) }
        let providing = IOPSGetProvidingPowerSourceType(info)?.takeUnretainedValue() as String?
        let onAC = providing != kIOPMBatteryPowerKey
        guard let list = IOPSCopyPowerSourcesList(info)?.takeRetainedValue() as? [CFTypeRef] else { return (onAC, nil) }
        for src in list {
            guard let d = IOPSGetPowerSourceDescription(info, src)?.takeUnretainedValue() as? [String: Any],
                  (d[kIOPSTypeKey] as? String) == kIOPSInternalBatteryType,
                  let cur = d[kIOPSCurrentCapacityKey] as? Int, let maxCap = d[kIOPSMaxCapacityKey] as? Int, maxCap > 0 else { continue }
            return (onAC, ["percent": Int((Double(cur) / Double(maxCap) * 100).rounded()),
                           "charging": d[kIOPSIsChargingKey] as? Bool ?? false])
        }
        return (onAC, nil)   // a desktop Mac: no battery
    }
}

func sysctlString(_ name: String) -> String? {
    var size = 0
    guard sysctlbyname(name, nil, &size, nil, 0) == 0, size > 0 else { return nil }
    var buf = [CChar](repeating: 0, count: size)
    guard sysctlbyname(name, &buf, &size, nil, 0) == 0 else { return nil }
    return String(cString: buf)
}
