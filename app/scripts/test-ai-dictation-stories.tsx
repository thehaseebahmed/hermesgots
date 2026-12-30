/** The independent native guide's Storybook fixture uses the real settings and picker controls. */
import assert from "node:assert/strict"
import test from "node:test"
import { AIDictationSetupPreview } from "@/components/ai-dictation-setup-preview"
import { Screen } from "@/components/screen-story"
import { find, mount } from "./component-kit"

test("all thirteen native guide moments draw their actual controls", async () => {
  for (const start of [
    "intro",
    "model",
    "picker",
    "downloading",
    "downloaded",
    "try",
    "practice",
    "heard",
    "done",
    "failed",
    "permission",
    "configured",
    "review-model",
  ] as const) {
    await mount(
      <Screen>
        <AIDictationSetupPreview
          start={start}
          platform={start === "permission" ? "android" : undefined}
        />
      </Screen>,
      async () => {
        assert.ok(
          find(
            start === "permission"
              ? '[role="switch"][data-setup-anchor="ai-dictation-bubble"]'
              : '[role="switch"][data-setup-anchor="ai-dictation-toggle"]',
          ),
          start,
        )
        if (start === "intro" || start === "configured")
          assert.ok(find('[role="alertdialog"]'), start)
        else assert.ok(find("[data-setup-tip]"), start)
        if (start === "picker") assert.ok(find('[data-setup-anchor="ai-dictation-picker"]'))
        if (start === "practice" || start === "heard")
          assert.ok(find('[aria-label="Record practice take"]'))
      },
    )
  }
})
