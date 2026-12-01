// SIGNAL//WALL Mac helper: saved settings for GET/POST /api/settings.
//
// The settings page (wallpaper/settings.html) writes here and the wallpaper polls it. Values use the same
// format as Lively's Customise panel (dropdown index, slider number, checkbox bool, colour string), so the
// wallpaper applies them through the same code path. Only settings the user changed are stored.

import Foundation

final class Settings {
    let file: URL
    private(set) var values: [String: Any] = [:]
    private(set) var rev = Int(Date().timeIntervalSince1970)   // changes on every save, and across restarts

    init(file: URL) {
        self.file = file
        if let data = try? Data(contentsOf: file),
           let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            values = obj.filter { Settings.valid($0.key, $0.value) }
        }
    }

    var json: Data {
        let o: [String: Any] = ["rev": rev, "values": values]
        return (try? JSONSerialization.data(withJSONObject: o, options: [.sortedKeys])) ?? Data("{}".utf8)
    }

    /// `{"set": {name: value, …}}` stores values (null removes one); `{"reset": true}` clears everything.
    func apply(_ body: Data) -> Bool {
        guard let o = try? JSONSerialization.jsonObject(with: body) as? [String: Any] else { return false }
        if o["reset"] as? Bool == true { values = [:] }
        if let set = o["set"] as? [String: Any] {
            for (k, v) in set {
                if v is NSNull { values.removeValue(forKey: k) }
                else if Settings.valid(k, v) { values[k] = v }
                else { return false }
            }
        }
        rev += 1
        save()
        return true
    }

    private func save() {
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        if let data = try? JSONSerialization.data(withJSONObject: values, options: [.prettyPrinted, .sortedKeys]) {
            try? data.write(to: file, options: .atomic)
        }
    }

    /// Short alphanumeric names; numbers, booleans or short strings (colours) only.
    static func valid(_ k: String, _ v: Any) -> Bool {
        guard k.count <= 40, k.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber) }) else { return false }
        if let s = v as? String { return s.count <= 64 }
        return v is NSNumber
    }
}
