// SIGNAL//WALL Mac helper.
//
// A tiny local web server that lets the wallpaper run in Plash with your real music:
//   GET /                   -> the wallpaper (static files from --root)
//   GET /api/now-playing    -> what Spotify or Apple Music is playing, as JSON
//   GET /api/art?k=<key>    -> that track's cover art (same origin, so the colour engine can read its pixels)
//   GET /api/system         -> CPU / GPU / memory / network, battery and Low Power Mode (system.swift)
//   GET /api/audio          -> system audio as 128 spectrum levels, ~30/s, as Server-Sent Events (audio.swift)
//   GET/POST /api/settings  -> settings saved by the settings page (settings.swift)
//   POST /api/open-settings -> opens the settings page in the default browser (the wallpaper's gear button)
//   GET /api/status         -> helper version, audio state and now playing, for the settings page
//
// Track info comes from the Spotify and Music apps' own AppleScript dictionaries, so there's no login,
// no Spotify developer app and no server to host. macOS asks once for permission to "control" each app.
// It only ever talks to apps that are already running (it never launches them), and listens on
// 127.0.0.1 only.
//
// Build: mac/build.sh   Usage: signalwall-helper [--root <wallpaper dir>] [--port 8787] [--settings <file>] [--check]

import AppKit
import Foundation
import Network

let version = "1.0.0"
setvbuf(stdout, nil, _IOLBF, 0)
func log(_ s: String) { print("[signalwall] \(s)") }

// ---------------------------------------------------------------- arguments
var port: UInt16 = 8787
var root = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath()
    .deletingLastPathComponent().appendingPathComponent("wallpaper")
var checkOnly = false
var settingsFile = FileManager.default.homeDirectoryForCurrentUser
    .appendingPathComponent("Library/Application Support/SIGNAL-WALL/settings.json")
do {
    var args = CommandLine.arguments.dropFirst().makeIterator()
    while let a = args.next() {
        switch a {
        case "--port": if let v = args.next(), let p = UInt16(v) { port = p }
        case "--root": if let v = args.next() { root = URL(fileURLWithPath: v) }
        case "--check": checkOnly = true
        case "--settings": if let v = args.next() { settingsFile = URL(fileURLWithPath: v) }
        case "--version": print(version); exit(0)
        default:
            print("usage: signalwall-helper [--root <wallpaper dir>] [--port 8787] [--settings <file>] [--check] [--version]")
            exit(a == "--help" || a == "-h" ? 0 : 2)
        }
    }
}
root = root.standardizedFileURL

// ---------------------------------------------------------------- now playing
struct Track {
    var title = "", artist = "", album = "", artURL = ""
    var durationMs = 0.0, positionMs = 0.0
    var isPlaying = false
    var source = ""
    var key: String { [title, artist, album, source].joined(separator: "\u{1F}") }
}

/// Runs AppleScript, compiling each script once. NSAppleScript isn't thread-safe: main thread only.
final class Scripts {
    private var cache: [String: NSAppleScript] = [:]
    enum Outcome { case ok(NSAppleEventDescriptor), failed(Int, String) }
    func run(_ source: String) -> Outcome {
        let script: NSAppleScript
        if let s = cache[source] { script = s } else {
            guard let s = NSAppleScript(source: source) else { return .failed(-1, "bad script") }
            cache[source] = s; script = s
        }
        var info: NSDictionary?
        let d = script.executeAndReturnError(&info)
        if let info {
            return .failed(info[NSAppleScript.errorNumber] as? Int ?? -1, info[NSAppleScript.errorMessage] as? String ?? "")
        }
        return .ok(d)
    }
}

struct Player {
    let id: String, name: String, info: String, art: String?
}

// Each info script returns {} when idle, else {title, artist, album, artwork url, duration ms, position s, playing?}.
// Every script is wrapped in a short timeout so a hung app can't freeze the helper.
let spotify = Player(id: "com.spotify.client", name: "Spotify", info: """
    with timeout of 3 seconds
      tell application id "com.spotify.client"
        if player state is stopped then return {}
        try
          set t to current track
        on error
          return {}
        end try
        return {name of t, artist of t, album of t, artwork url of t, duration of t, player position, (player state is playing)}
      end tell
    end timeout
    """, art: nil)

let music = Player(id: "com.apple.Music", name: "Apple Music", info: """
    with timeout of 3 seconds
      tell application id "com.apple.Music"
        if player state is stopped then return {}
        try
          set t to current track
        on error
          return {}
        end try
        return {name of t, artist of t, album of t, "", (duration of t) * 1000, player position, (player state is playing)}
      end tell
    end timeout
    """, art: """
    with timeout of 5 seconds
      tell application id "com.apple.Music"
        try
          return raw data of artwork 1 of current track
        end try
        try
          return data of artwork 1 of current track
        end try
        return ""
      end tell
    end timeout
    """)

final class NowPlaying {
    private let scripts = Scripts()
    private(set) var track: Track?
    private(set) var error: String?
    private(set) var readAt = Date.distantPast
    private var artKey = ""                       // track key the cached / in-flight art belongs to
    private(set) var art: (key: String, data: Data, type: String)?

    /// Re-reads the players at most about once a second, however many requests arrive.
    func refreshIfStale() {
        if Date().timeIntervalSince(readAt) >= 0.9 { refresh() }
    }

    func refresh() {
        readAt = Date()
        let running = Set(NSWorkspace.shared.runningApplications.compactMap { $0.bundleIdentifier })
        var found: [Track] = []
        var problems: [String] = []
        for p in [spotify, music] where running.contains(p.id) {
            switch scripts.run(p.info) {
            case .ok(let d):
                if let t = parse(d, source: p.name) { found.append(t) }
            case .failed(let code, let msg):
                // -1743: the user said no (or hasn't been asked) in Privacy & Security > Automation
                if code == -1743 { problems.append("not allowed to read \(p.name): allow it in System Settings > Privacy & Security > Automation") }
                else if code != -1728 && code != -600 && code != -609 { problems.append("\(p.name) error \(code): \(msg)") }
            }
        }
        // whichever is actually playing wins; otherwise show the paused one (Spotify first)
        track = found.first(where: { $0.isPlaying }) ?? found.first
        error = problems.isEmpty ? nil : problems.joined(separator: "; ")
        if let t = track, t.key != artKey { loadArt(t) }
        if track == nil { artKey = ""; art = nil }
    }

    private func parse(_ d: NSAppleEventDescriptor, source: String) -> Track? {
        guard d.numberOfItems >= 7 else { return nil }
        func s(_ i: Int) -> String { d.atIndex(i)?.stringValue ?? "" }
        func n(_ i: Int) -> Double { d.atIndex(i)?.doubleValue ?? 0 }
        var t = Track()
        t.title = s(1); t.artist = s(2); t.album = s(3); t.artURL = s(4)
        t.durationMs = n(5); t.positionMs = n(6) * 1000
        t.isPlaying = d.atIndex(7)?.booleanValue ?? false
        t.source = source
        return t.title.isEmpty ? nil : t
    }

    private func loadArt(_ t: Track) {
        let key = t.key
        artKey = key; art = nil
        if t.source == music.name, let script = music.art {
            if case .ok(let d) = scripts.run(script), let img = normalise(d.data) { art = (key, img.data, img.type) }
        } else if let url = URL(string: t.artURL), url.scheme == "https" {
            URLSession.shared.dataTask(with: url) { data, _, _ in
                guard let data, let img = normalise(data) else { return }
                DispatchQueue.main.async { if self.artKey == key { self.art = (key, img.data, img.type) } }
            }.resume()
        }
    }

    var json: Data {
        var o: [String: Any] = ["ok": true, "version": version]
        if let t = track {
            o["title"] = t.title; o["artist"] = t.artist; o["album"] = t.album; o["source"] = t.source
            o["isPlaying"] = t.isPlaying
            o["durationMs"] = t.durationMs > 0 ? Int(t.durationMs) : NSNull()
            o["progressMs"] = t.durationMs > 0 ? Int(t.positionMs) : NSNull()
            o["ageMs"] = Int(Date().timeIntervalSince(readAt) * 1000)
            o["art"] = art?.key == t.key ? "/api/art?k=" + hash(t.key) : ""
        }
        if let error { o["error"] = error }
        return (try? JSONSerialization.data(withJSONObject: o, options: [.sortedKeys])) ?? Data("{}".utf8)
    }

    func artData(forHash h: String) -> (data: Data, type: String)? {
        guard let a = art, hash(a.key) == h else { return nil }
        return (a.data, a.type)
    }
}

/// JPEG and PNG pass straight through; anything else (TIFF, PICT…) is re-encoded as PNG.
func normalise(_ data: Data) -> (data: Data, type: String)? {
    if data.count < 8 { return nil }
    if data.starts(with: [0xFF, 0xD8, 0xFF]) { return (data, "image/jpeg") }
    if data.starts(with: [0x89, 0x50, 0x4E, 0x47]) { return (data, "image/png") }
    guard let rep = NSImage(data: data)?.tiffRepresentation.flatMap(NSBitmapImageRep.init(data:)),
          let png = rep.representation(using: .png, properties: [:]) else { return nil }
    return (png, "image/png")
}

func hash(_ s: String) -> String {   // FNV-1a, just to give each cover a stable URL
    var h: UInt64 = 0xcbf29ce484222325
    for b in s.utf8 { h = (h ^ UInt64(b)) &* 0x100000001b3 }
    return String(h, radix: 16)
}

let np = NowPlaying()
let system = SystemStats()
let settings = Settings(file: settingsFile)
let audio = AudioFeed()
watchDefaultOutput { audio.restart() }   // follow headphones / speaker switches

if checkOnly {
    np.refresh()
    let deadline = Date().addingTimeInterval(4)   // give Spotify's cover download a moment
    while np.track != nil, np.art == nil, Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.1)) }
    print(String(decoding: np.json, as: UTF8.self))
    _ = system.json; Thread.sleep(forTimeInterval: 1)   // CPU and network need two samples
    print(String(decoding: system.json, as: UTF8.self))
    exit(0)
}

// ---------------------------------------------------------------- HTTP
let mimeTypes = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8",
                 "json": "application/json", "svg": "image/svg+xml", "png": "image/png", "jpg": "image/jpeg",
                 "jpeg": "image/jpeg", "webp": "image/webp", "ico": "image/x-icon", "woff2": "font/woff2"]

struct Request {
    let method: String, path: String, query: [URLQueryItem], headers: [String: String], body: Data
    func header(_ name: String) -> String { headers[name.lowercased()] ?? "" }
}

func respond(_ c: NWConnection, _ status: Int, _ type: String, _ body: Data, head: Bool = false) {
    let reason = [200: "OK", 400: "Bad Request", 403: "Forbidden", 404: "Not Found", 405: "Method Not Allowed",
                  413: "Payload Too Large"][status] ?? "OK"
    var out = Data(("HTTP/1.1 \(status) \(reason)\r\nContent-Type: \(type)\r\nContent-Length: \(body.count)\r\n"
        + "Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n").utf8)
    if !head { out.append(body) }
    c.send(content: out, completion: .contentProcessed { _ in c.cancel() })
}
func respondJSON(_ c: NWConnection, _ o: [String: Any]) {
    respond(c, 200, "application/json", (try? JSONSerialization.data(withJSONObject: o, options: [.sortedKeys])) ?? Data("{}".utf8))
}

/// Requests that change something (save settings, open a window) must come from the wallpaper or settings
/// page itself. A custom header can't be sent cross-site without a CORS preflight, which this server never
/// approves, so other web pages can't trigger these; the Origin check is a second guard.
func trusted(_ r: Request) -> Bool {
    guard r.method == "POST", r.header("x-signalwall") == "1" else { return false }
    let origin = r.header("origin")
    return origin.isEmpty || ["http://127.0.0.1:\(port)", "http://localhost:\(port)"].contains(origin)
}

func handle(_ c: NWConnection, _ r: Request) {
    let head = r.method == "HEAD"
    switch (r.method, r.path) {
    case ("GET", "/api/now-playing"), ("HEAD", "/api/now-playing"):
        np.refreshIfStale()
        respond(c, 200, "application/json", np.json, head: head)
    case ("GET", "/api/system"):
        respond(c, 200, "application/json", system.json)
    case ("GET", "/api/art"), ("HEAD", "/api/art"):
        let k = r.query.first { $0.name == "k" }?.value ?? ""
        if let a = np.artData(forHash: k) { respond(c, 200, a.type, a.data, head: head) }
        else { respond(c, 404, "text/plain", Data("no art".utf8), head: head) }
    case ("GET", "/api/settings"):
        respond(c, 200, "application/json", settings.json)
    case ("POST", "/api/settings"):
        guard trusted(r) else { return respond(c, 403, "text/plain", Data("forbidden".utf8)) }
        if settings.apply(r.body) { respond(c, 200, "application/json", settings.json) }
        else { respond(c, 400, "text/plain", Data("bad settings".utf8)) }
    case ("POST", "/api/open-settings"):
        guard trusted(r) else { return respond(c, 403, "text/plain", Data("forbidden".utf8)) }
        NSWorkspace.shared.open(URL(string: "http://127.0.0.1:\(port)/settings.html")!)
        respondJSON(c, ["ok": true])
    case ("GET", "/api/status"):
        np.refreshIfStale()
        respondJSON(c, ["version": version, "audio": audio.status,
                        "nowPlaying": (try? JSONSerialization.jsonObject(with: np.json)) ?? [:]])
    case ("GET", "/api/audio"):
        audio.subscribe(c)    // keeps the connection open as an event stream
    case ("GET", _), ("HEAD", _):
        var rel = r.path.hasSuffix("/") ? r.path + "index.html" : r.path
        rel.removeFirst()
        let file = root.appendingPathComponent(rel).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/") else { return respond(c, 403, "text/plain", Data()) }
        guard let body = try? Data(contentsOf: file) else { return respond(c, 404, "text/plain", Data("not found".utf8), head: head) }
        respond(c, 200, mimeTypes[file.pathExtension.lowercased()] ?? "application/octet-stream", body, head: head)
    default:
        respond(c, 405, "text/plain", Data())
    }
}

/// Parses the request line and headers; returns nil (after answering) if the request is refused.
func parse(_ c: NWConnection, _ headData: Data, body: Data) -> Request? {
    let lines = String(decoding: headData, as: UTF8.self).components(separatedBy: "\r\n")
    let parts = (lines.first ?? "").split(separator: " ")
    guard parts.count >= 2, let comps = URLComponents(string: String(parts[1])) else {
        respond(c, 400, "text/plain", Data("bad request".utf8)); return nil
    }
    var headers: [String: String] = [:]
    for line in lines.dropFirst() {
        guard let colon = line.firstIndex(of: ":") else { continue }
        headers[line[..<colon].lowercased()] = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
    }
    // Only answer requests addressed to this machine by name: blocks DNS-rebinding tricks from web pages.
    let host = (headers["host"] ?? "").lowercased()
    let hostName = host.hasPrefix("[") ? String(host.prefix { $0 != "]" }) + "]" : String(host.split(separator: ":").first ?? "")
    guard ["127.0.0.1", "localhost", "[::1]"].contains(hostName) else {
        respond(c, 403, "text/plain", Data("forbidden".utf8)); return nil
    }
    let path = comps.percentEncodedPath.removingPercentEncoding ?? comps.path
    return Request(method: String(parts[0]), path: path, query: comps.queryItems ?? [], headers: headers, body: body)
}

func receive(_ c: NWConnection, _ buffer: Data) {
    c.receive(minimumIncompleteLength: 1, maximumLength: 16384) { data, _, done, err in
        var b = buffer
        if let data { b.append(data) }
        if let end = b.range(of: Data("\r\n\r\n".utf8)) {
            let headData = b[..<end.lowerBound]
            let have = b[end.upperBound...]
            let lengthLine = String(decoding: headData, as: UTF8.self).components(separatedBy: "\r\n")
                .first { $0.lowercased().hasPrefix("content-length:") }
            let length = Int(lengthLine?.dropFirst(15).trimmingCharacters(in: .whitespaces) ?? "") ?? 0
            if length > 65536 { return respond(c, 413, "text/plain", Data()) }
            if have.count >= length {
                if let r = parse(c, Data(headData), body: Data(have.prefix(length))) { handle(c, r) }
                return
            }
        }
        if done || err != nil || b.count > 100_000 { return c.cancel() }
        receive(c, b)
    }
}

guard FileManager.default.fileExists(atPath: root.appendingPathComponent("index.html").path) else {
    log("can't find the wallpaper at \(root.path) (pass --root <folder containing index.html>)")
    exit(1)
}

let params = NWParameters.tcp
params.allowLocalEndpointReuse = true
params.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: port)!)
let listener: NWListener
do { listener = try NWListener(using: params) } catch { log("can't listen on port \(port): \(error)"); exit(1) }
listener.newConnectionHandler = { c in
    c.start(queue: .main)
    receive(c, Data())
}
listener.stateUpdateHandler = { state in
    switch state {
    case .ready: log("v\(version) serving \(root.path) at http://127.0.0.1:\(port)/")
    case .failed(let e): log("listener failed: \(e) (is another copy already running on port \(port)?)"); exit(1)
    default: break
    }
}
listener.start(queue: .main)
RunLoop.main.run()   // a real run loop, so NSWorkspace's running-apps list stays current
