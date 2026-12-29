// Siri and Shortcuts: "Add a task to PiJu" (D19 of dev-docs/2026-09-23-mobile-web-parity.md).
//
// Compiled into the MAIN app target through SDK 58's inline modules (app.json's
// `experiments.inlineModules.watchedDirectories`): Apple's App Intents metadata
// extraction does not see intents in a static pod, and in the app target an intent
// needs no extension.
//
// ⚠️ D17'S HANDOFF, NOT A SECOND ONE. The text goes where expo-sharing's share
// extension puts a share: its JSON array under "expo-sharing" in the App Group's
// defaults (node_modules/expo-sharing/ios/shared/). The app drains it into quick
// add (`takeShare`, `Shell.tsx`) — never a write to the server from here, never
// the text in a URL. `piju://capture` only wakes that drain, and opens an empty
// box when nothing was waiting.
import AppIntents
import UIKit

struct AddTaskIntent: AppIntent {
  static let title: LocalizedStringResource = "Add a task to PiJu"
  static let description = IntentDescription("Opens quick add in PiJu, with the text filled in.")
  static let openAppWhenRun: Bool = true

  @Parameter(title: "Task")
  var text: String?

  @MainActor
  func perform() async throws -> some IntentResult {
    // Appended, never replacing: a share still waiting (an unpaired phone) survives. An empty
    // text is written only when nothing waits, so a cold start (when the link below can land
    // before JS listens) still opens the box.
    // "group." + the app's own bundle id — app.piju.mobile in release,
    // app.piju.mobile.dev in the dev variant (apps/mobile/app.config.js) —
    // so this stays in step with whichever App Group expo-sharing's plugin
    // actually wired the main target to, with no per-variant code here.
    let defaults = UserDefaults(suiteName: "group.\(Bundle.main.bundleIdentifier ?? "app.piju.mobile")")
    var waiting = (defaults?.data(forKey: "expo-sharing"))
      .flatMap { try? JSONSerialization.jsonObject(with: $0) as? [[String: Any]] } ?? []
    let said = text ?? ""

    if !said.isEmpty || waiting.isEmpty {
      waiting.append(["type": "text", "value": said, "mimeType": "text/plain"])
      defaults?.set(try JSONSerialization.data(withJSONObject: waiting), forKey: "expo-sharing")
    }

    if let url = URL(string: "piju://capture") {
      _ = await UIApplication.shared.open(url)
    }

    return .result()
  }
}

struct PijuShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: AddTaskIntent(),
      phrases: ["Add a task to \(.applicationName)"],
      shortTitle: "Add a task",
      systemImageName: "plus"
    )
  }
}
