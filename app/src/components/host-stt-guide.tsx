/** Host STT coaching: the app's own destinations are the steps, never a parallel setup form. */
import { Button } from "@/components/ui/button"
import { GuideTip } from "@/components/setup-guide-tip"
import { AskOnce } from "@/components/sheets"
import type { HostGuideEntry } from "@/lib/host-stt-guide"

export type HostGuideStep =
  "offer" | "route" | "add-provider" | "providers" | "return" | "model" | "enable" | "practice"
export type HostGuideRoute = "local" | "cloud"

export function HostSttGuide({
  step,
  route,
  name,
  local,
  cloud,
  readyCloud,
  configured,
  onUseCurrent,
  entry,
  onAccept,
  onDecline,
  onRoute,
  onPractice,
  practiceBusy = false,
  onClose,
}: {
  step: HostGuideStep
  entry?: HostGuideEntry
  route?: HostGuideRoute
  name: string
  local: boolean
  cloud: boolean
  readyCloud: boolean
  configured?: boolean
  onUseCurrent?: () => void
  onAccept: () => void
  onDecline: () => void
  onRoute: (route: HostGuideRoute) => void
  onPractice: () => void
  practiceBusy?: boolean
  onClose: () => void
}) {
  if (step === "providers") return null // rendered by the actual Providers page (including its key sheet)
  if (step === "offer")
    return (
      <AskOnce
        title={configured ? "Try speech-to-text?" : "Set up speech-to-text?"}
        body={
          configured
            ? `Speech-to-text is already on for ${name}. Try its current setup, or walk through the settings.`
            : "Want a little help setting up speech-to-text for this bot? We’ll show you where to go."
        }
        yes={configured ? "Use current setup" : "Guide me"}
        no={configured ? "Review setup" : entry === "settings-guides" ? "Not now" : "Set up myself"}
        danger={false}
        neutral
        onYes={configured && onUseCurrent ? onUseCurrent : onAccept}
        onNo={configured ? onAccept : onDecline}
        onDismiss={onClose}
      />
    )
  if (step === "route")
    return (
      <GuideTip
        anchor="host-stt-enable"
        alignAnchor="host-stt-dictation-card"
        spotlightPadding={6}
        equalActions
        title="Where should speech be processed?"
        body="Use faster-whisper on your Hermes host, or a cloud provider through Hermes. Cloud transcription may incur charges."
        onClose={onClose}
        actions={
          <>
            {local && (
              <Button size="lg" variant="secondary" onClick={() => onRoute("local")}>
                Hermes host
              </Button>
            )}
            {cloud && (
              <Button size="lg" variant="secondary" onClick={() => onRoute("cloud")}>
                Cloud provider
              </Button>
            )}
          </>
        }
      />
    )
  if (step === "add-provider")
    return (
      <GuideTip
        anchor="host-stt-add-provider"
        title="Choose a speech provider"
        body={
          readyCloud
            ? "Open Add new provider to use a saved speech provider or configure another."
            : "Open Add new provider. The app lists the speech-to-text services your host offers."
        }
        onClose={onClose}
      />
    )
  if (step === "return")
    return (
      <GuideTip
        anchor="profile-back"
        alignAnchor="host-stt-provider-list"
        title="Provider ready"
        body="Go back to the bot’s profile. Next, choose which speech model to use."
        onClose={onClose}
      />
    )
  if (step === "model")
    return (
      <GuideTip
        anchor="host-stt-model"
        title="Select a speech model"
        body={
          route === "local"
            ? "Open Speech to text, pick Local, and choose a faster-whisper model. Your host may need to download it."
            : "Open Speech to text, choose your configured provider, and pick a model."
        }
        onClose={onClose}
      />
    )
  if (step === "enable")
    return (
      <GuideTip
        anchor="host-stt-enable"
        alignAnchor="host-stt-dictation-card"
        title="Enable Host STT"
        body="Turn this switch on to let your selected model transcribe your voice."
        onClose={onClose}
      />
    )
  return (
    <GuideTip
      anchor="host-stt-enable"
      alignAnchor="host-stt-dictation-card"
      title="Ready to try dictation?"
      body={`Open a new thread with ${name} and use its microphone to see your words appear. Nothing will be sent automatically.`}
      onClose={onClose}
      actions={
        <>
          <Button size="lg" variant="ghost" onClick={onClose}>
            Not now
          </Button>
          <Button
            size="lg"
            variant="secondary"
            onClick={onPractice}
            disabled={practiceBusy}
            aria-busy={practiceBusy}
          >
            {practiceBusy ? "Checking…" : "Try in new thread"}
          </Button>
        </>
      }
    />
  )
}

/** Replaying a guide reads existing settings before offering the next step. */
export function HostSttSetupCheck({
  failed,
  onClose,
  onRetry,
}: {
  failed?: boolean
  onClose: () => void
  onRetry: () => void
}) {
  return (
    <GuideTip
      anchor="host-stt-enable"
      alignAnchor="host-stt-dictation-card"
      title={failed ? "Couldn’t read this bot’s setup" : "Checking this bot’s setup"}
      body="Your existing dictation settings stay as they are."
      onClose={onClose}
      actions={
        failed && (
          <Button size="lg" variant="secondary" onClick={onRetry}>
            Retry
          </Button>
        )
      }
    />
  )
}
