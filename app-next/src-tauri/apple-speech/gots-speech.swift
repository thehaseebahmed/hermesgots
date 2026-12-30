// gots-speech: the Mac's own speech model (Speech framework's SpeechTranscriber, macOS 26) as a small
// helper the shell runs beside it. A process of its own, so the app's binary needs no Swift runtime
// and keeps launching on a macOS without SpeechAnalyzer; the shell speaks to it in JSON lines.
//
//   gots-speech status   one line: {"available", "installed", "locale"?, "problem"?}
//   gots-speech install  {"progress": 0-100} lines while the language's model downloads, then
//                        {"ok": true} or {"error": "..."}
//   gots-speech serve    reads {"wav": "<path>"} lines and answers {"text": "..."} or {"error": "..."}
//                        for each, keeping the model in memory until stdin closes
//
// Every answer is one line on stdout; nothing else is written there.

import AVFoundation
import Foundation
import Speech

func emit(_ object: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: object),
        let line = String(data: data, encoding: .utf8)
    else { return }
    FileHandle.standardOutput.write(Data((line + "\n").utf8))
}

func unavailable(_ problem: String) {
    emit(["available": false, "installed": false, "problem": problem])
}

#if compiler(>=6.2)
    @available(macOS 26.0, *)
    func chosenLocale() async -> Locale? {
        await SpeechTranscriber.supportedLocale(equivalentTo: Locale.current)
    }

    @available(macOS 26.0, *)
    func transcriber(_ locale: Locale) -> SpeechTranscriber {
        SpeechTranscriber(locale: locale, preset: .transcription)
    }

    @available(macOS 26.0, *)
    func status() async {
        guard SpeechTranscriber.isAvailable else {
            return unavailable("This Mac can’t run Apple’s speech model.")
        }
        guard let locale = await chosenLocale() else {
            return unavailable("Apple’s speech model doesn’t know your Mac’s language.")
        }
        let state = await AssetInventory.status(forModules: [transcriber(locale)])
        if state == .unsupported {
            return unavailable("Apple’s speech model doesn’t know your Mac’s language.")
        }
        emit([
            "available": true,
            "installed": state == .installed,
            "locale": locale.identifier,
        ])
    }

    @available(macOS 26.0, *)
    func install() async {
        guard SpeechTranscriber.isAvailable, let locale = await chosenLocale() else {
            return emit(["error": "Apple’s speech model isn’t available on this Mac."])
        }
        do {
            guard
                let request = try await AssetInventory.assetInstallationRequest(supporting: [
                    transcriber(locale)
                ])
            else { return emit(["ok": true]) }
            let progress = request.progress
            let reporter = Task {
                var last = -1
                while !Task.isCancelled {
                    let percent = Int(progress.fractionCompleted * 100)
                    if percent != last {
                        last = percent
                        emit(["progress": min(99, max(0, percent))])
                    }
                    try? await Task.sleep(for: .milliseconds(300))
                }
            }
            defer { reporter.cancel() }
            try await request.downloadAndInstall()
            emit(["ok": true])
        } catch {
            emit(["error": error.localizedDescription])
        }
    }

    /// Hears one file: a fresh analyzer each time, over a model kept in memory for the process.
    @available(macOS 26.0, *)
    func hear(_ path: String, locale: Locale) async throws -> String {
        let module = transcriber(locale)
        let analyzer = SpeechAnalyzer(
            modules: [module],
            options: SpeechAnalyzer.Options(priority: .userInitiated, modelRetention: .processLifetime)
        )
        let file = try AVAudioFile(forReading: URL(fileURLWithPath: path))
        // Listening before the audio goes in, so no finalized phrase is missed.
        let collector = Task {
            try await module.results.reduce(into: [String]()) { all, result in
                all.append(String(result.text.characters))
            }
        }
        do {
            if let last = try await analyzer.analyzeSequence(from: file) {
                try await analyzer.finalizeAndFinish(through: last)
            } else {
                await analyzer.cancelAndFinishNow()
            }
        } catch {
            collector.cancel()
            throw error
        }
        let phrases = try await collector.value
        return phrases
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
            .joined(separator: " ")
    }

    @available(macOS 26.0, *)
    func serve() async {
        guard SpeechTranscriber.isAvailable, let locale = await chosenLocale() else {
            return emit(["error": "Apple’s speech model isn’t available on this Mac."])
        }
        while let line = readLine() {
            guard let data = line.data(using: .utf8),
                let request = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                let path = request["wav"] as? String
            else {
                emit(["error": "Unreadable request."])
                continue
            }
            do {
                emit(["text": try await hear(path, locale: locale)])
            } catch {
                emit(["error": error.localizedDescription])
            }
        }
    }
#endif

@main
struct GotsSpeech {
    static func main() async {
        let command = CommandLine.arguments.dropFirst().first ?? "status"
        #if compiler(>=6.2)
            guard #available(macOS 26.0, *) else {
                if command == "status" {
                    unavailable("Apple’s speech model needs macOS 26 or later.")
                } else {
                    emit(["error": "Apple’s speech model needs macOS 26 or later."])
                }
                return
            }
            switch command {
            case "status": await status()
            case "install": await install()
            case "serve": await serve()
            default: exit(2)
            }
        #else
            // Built with an SDK older than macOS 26's, which has no SpeechAnalyzer to call.
            if command == "status" {
                unavailable("This build of Gots can’t use Apple’s speech model.")
            } else {
                emit(["error": "This build of Gots can’t use Apple’s speech model."])
            }
        #endif
    }
}
