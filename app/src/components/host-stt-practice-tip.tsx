/** Coachmarks on the real new thread's composer. No recording starts from the tip itself. */
import { GuideTip } from "@/components/setup-guide-tip"
import { Button } from "@/components/ui/button"
import type { VoiceState } from "@/components/voice-bar"

export function HostSttPracticeTip({
  phase,
  heard,
  onExit,
}: {
  phase?: VoiceState
  heard: boolean
  onExit: () => void
}) {
  const hint =
    phase === "listening"
      ? {
          anchor: "host-stt-stop",
          title: "Stop when you’re done",
          body: "Say something, then tap Stop to put your words in the message box.",
        }
      : phase === "hearing"
        ? {
            anchor: "host-stt-processing",
            title: "Writing your words…",
            body: "Your host is turning the recording into text.",
          }
        : phase === "failed"
          ? {
              anchor: "host-stt-retry",
              title: "Try again",
              body: "Tap Retry to finish this recording, or dismiss it and make another.",
            }
          : heard
            ? {
                anchor: "host-stt-text",
                title: "You’ve dictated a draft",
                body: "Nothing was sent. You can edit or clear your draft, or send it when you’re ready.",
              }
            : {
                anchor: "host-stt-mic",
                title: "Try dictation",
                body: "Tap the mic and speak. This test uses your host, even if on-device transcription is enabled. The words stay in your draft.",
              }
  return (
    <GuideTip
      {...hint}
      alignAnchor="host-stt-draft"
      placement="above"
      spotlightPadding={0}
      dim={phase !== "hearing"}
      onClose={onExit}
      actions={
        !phase ? (
          <Button variant={heard ? "secondary" : "ghost"} onClick={onExit}>
            {heard ? "Done" : "Skip"}
          </Button>
        ) : undefined
      }
    />
  )
}
