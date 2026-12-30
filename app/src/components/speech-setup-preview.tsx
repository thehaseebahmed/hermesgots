/** Interactive fixture of the actual profile, providers and model-picking controls. No host calls. */
import { useState } from "react"
import { ProfileScreen } from "./profile-screen"
import { ProfileFrame } from "./profile-pages"
import { ProviderRows, KeySheet } from "./providers-page"
import {
  HostSttGuide,
  HostSttSetupCheck,
  type HostGuideStep,
  type HostGuideRoute,
} from "./host-stt-guide"
import { GuideTip } from "./setup-guide-tip"
import { BottomSheet } from "./sheets"
import { ModelChooser } from "./model-picker"
import { HostSttPracticePreview } from "./host-stt-practice-preview"
import { sttProviderRows, type SttProvider } from "@/lib/stt-providers"
import type { ModelChoice } from "@/lib/db"

const FIXTURE: SttProvider[] = [
  { name: "openai", masked: "sk-t***demo", keySet: true, env: "OPENAI_API_KEY", baseUrl: "" },
  { name: "groq", masked: null, keySet: false, env: "GROQ_API_KEY" },
  { name: "elevenlabs", masked: "***", keySet: true, env: "ELEVENLABS_API_KEY", baseUrl: "" },
  { name: "xai", masked: null, keySet: false, env: "XAI_API_KEY" },
  { name: "mistral", masked: null, keySet: false, env: "MISTRAL_API_KEY" },
]
const LLM_ROWS = [
  { target: "anthropic", title: "Anthropic", purpose: "Models", value: "***4f2a" },
  { target: "openai", title: "OpenAI", purpose: "Models", value: "Not set" },
]
const MODEL_MENU = [
  { slug: "local", name: "Local", models: ["base", "small", "medium", "large-v3-turbo"] },
  {
    slug: "openai",
    name: "OpenAI",
    models: ["gpt-4o-transcribe", "gpt-4o-mini-transcribe", "whisper-1"],
  },
  { slug: "elevenlabs", name: "ElevenLabs", models: ["scribe_v2", "scribe_v1"] },
  { slug: "groq", name: "Groq", models: ["whisper-large-v3"] },
]

type Start =
  | "intro"
  | "replay-intro"
  | "configured-offer"
  | "checking-setup"
  | "setup-failed"
  | "route"
  | "add-provider"
  | "providers"
  | "existing-key"
  | "new-key"
  | "return"
  | "model"
  | "picker"
  | "picker-one"
  | "picker-two"
  | "picker-many"
  | "picker-loading"
  | "picker-empty"
  | "refresh"
  | "enable"
  | "practice"
export function SpeechSetupPreview({
  start = "intro",
  configured = start === "configured-offer",
}: {
  start?: Start
  configured?: boolean
}) {
  const replay =
    start === "replay-intro" ||
    start === "configured-offer" ||
    start === "checking-setup" ||
    start === "setup-failed" ||
    configured
  const [setupCheck, setSetupCheck] = useState<"checking" | "failed" | undefined>(
    start === "checking-setup" ? "checking" : start === "setup-failed" ? "failed" : undefined,
  )

  const pickerMoment =
    start === "picker" ||
    start === "picker-one" ||
    start === "picker-two" ||
    start === "picker-many" ||
    start === "picker-loading" ||
    start === "picker-empty" ||
    start === "refresh"
  const [step, setStep] = useState<HostGuideStep | undefined>(
    start === "intro" ||
      start === "replay-intro" ||
      start === "configured-offer" ||
      start === "checking-setup" ||
      start === "setup-failed"
      ? "offer"
      : start === "existing-key" || start === "new-key"
        ? "providers"
        : pickerMoment
          ? "model"
          : start,
  )
  const [route, setRoute] = useState<HostGuideRoute>(
    start === "model" || start === "picker" || start === "picker-one" ? "local" : "cloud",
  )
  const [page, setPage] = useState(
    start === "providers" || start === "existing-key" || start === "new-key" || start === "return",
  )
  const [keyOpen, setKeyOpen] = useState(
    start === "existing-key" ? "stt:openai" : start === "new-key" ? "stt:groq" : "",
  )
  const [picker, setPicker] = useState(pickerMoment)
  const [unavailable, setUnavailable] = useState(start === "refresh")
  const [loading, setLoading] = useState(start === "picker-loading")
  const [empty, setEmpty] = useState(start === "picker-empty")
  const [enabled, setEnabled] = useState(start === "practice" || configured)
  const [chosen, setChosen] = useState<ModelChoice>({ provider: "local", model: "base" })
  const [catalogue, setCatalogue] = useState(() => {
    const seeded =
      start === "picker-one"
        ? []
        : start === "picker-two"
          ? ["openai"]
          : start === "picker-many"
            ? ["openai", "groq", "elevenlabs"]
            : undefined
    return seeded
      ? FIXTURE.map((p) => ({
          ...p,
          keySet: seeded.includes(p.name),
          masked: seeded.includes(p.name) ? "***demo" : null,
        }))
      : FIXTURE
  })
  const [inChat, setInChat] = useState(false)
  const [declined, setDeclined] = useState(false)
  const close = () => {
    setStep(undefined)
    setSetupCheck(undefined)
  }
  const rows = sttProviderRows(catalogue)
  const selected = rows.find((row) => row.target === keyOpen)
  const ready = () => {
    setKeyOpen("")
    setStep("return")
  }
  const back = () => {
    setPage(false)
    setStep(step === "return" ? "model" : step === "providers" ? "add-provider" : step)
  }
  if (inChat) return <HostSttPracticePreview start="mic" />
  return (
    <div className="relative size-full overflow-hidden">
      {page ? (
        <main className="size-full overflow-y-auto px-4">
          <ProfileFrame name="Hermes" back="Profile" title="Providers" onBack={back}>
            <ProviderRows
              rows={{ providers: LLM_ROWS, stt: rows, endpoints: [] }}
              onOpen={setKeyOpen}
              guideSlot={step === "providers" && !keyOpen}
            />
          </ProfileFrame>
        </main>
      ) : (
        <ProfileScreen
          start="top"
          guideDemo={{
            enabled,
            model: `${chosen.provider}/${chosen.model}`,
            onToggle: (on) => {
              if (step === "enable" || declined || enabled) {
                setEnabled(on)
                if (step === "enable" && on) setStep("practice")
              } else setStep("offer")
            },
            onModel: () => setPicker(true),
            onProviders: () => {
              setPage(true)
              if (step === "add-provider") setStep("providers")
            },
          }}
        />
      )}
      {setupCheck && (
        <HostSttSetupCheck
          failed={setupCheck === "failed"}
          onClose={close}
          onRetry={() => setSetupCheck(undefined)}
        />
      )}
      {!setupCheck && step && !picker && !keyOpen && step !== "providers" && (
        <HostSttGuide
          step={step}
          route={route}
          name="Hermes"
          local
          cloud
          readyCloud
          configured={configured && enabled}
          entry={replay ? "settings-guides" : "host-stt-enable"}
          onUseCurrent={() => setStep("practice")}
          onAccept={() => setStep("route")}
          onDecline={() => {
            setDeclined(true)
            close()
          }}
          onRoute={(next) => {
            setRoute(next)
            setStep(next === "local" ? "model" : "add-provider")
          }}
          onPractice={() => setInChat(true)}
          onClose={close}
        />
      )}
      {step === "providers" && page && !keyOpen && (
        <GuideTip
          alignAnchor="host-stt-provider-list"
          placement="below"
          spotlightPadding={8}
          anchor="host-stt-provider-list"
          title="Choose any speech provider"
          body="These are the speech-to-text services. Open the one you want, then add its key or reuse a saved key."
          onClose={close}
        />
      )}
      {selected && (
        <KeySheet
          key={selected.target}
          row={selected}
          keySet={selected.keySet}
          env={selected.env}
          addressEnv={selected.addressEnv}
          address={selected.address}
          onClose={() => setKeyOpen("")}
          guide={step === "providers" ? { onClose: close, onUseExisting: ready } : undefined}
          onSave={async (key) => {
            if (key)
              setCatalogue((old) =>
                old.map((p) =>
                  `stt:${p.name}` === selected.target
                    ? { ...p, keySet: true, masked: "***demo" }
                    : p,
                ),
              )
            ready()
          }}
        />
      )}
      {picker && (
        <BottomSheet
          label="Speech to text"
          onClose={() => setPicker(false)}
          className="max-h-[min(640px,85dvh)]"
        >
          <ModelChooser
            setupAnchor="host-stt-model-refresh"
            botName="Hermes"
            title="Speech to text"
            none={null}
            ranked={false}
            menu={
              unavailable
                ? null
                : loading
                  ? undefined
                  : {
                      providers: empty
                        ? []
                        : MODEL_MENU.filter(
                            (p) =>
                              p.slug === "local" ||
                              catalogue.some((c) => c.name === p.slug && c.keySet),
                          ),
                      model: chosen.model,
                    }
            }
            recent={[]}
            chosen={chosen}
            onRefresh={() => {
              setUnavailable(false)
              setLoading(false)
              setEmpty(false)
            }}
            onClose={() => setPicker(false)}
            onPick={(pick) => {
              if (pick) {
                setChosen(pick)
                if (step === "model") setStep(enabled ? "practice" : "enable")
              }
              setPicker(false)
            }}
          />
          {step === "model" && (
            <GuideTip
              anchor={
                unavailable || empty || loading ? "host-stt-model-refresh" : "host-stt-model-list"
              }
              title={unavailable || empty || loading ? "Refresh speech models" : "Pick a model"}
              body={
                unavailable || empty || loading
                  ? "Tap Refresh to ask Hermes for its speech models again."
                  : route === "local"
                    ? "Open Local, then select the model you want Hermes to run."
                    : "Open your configured speech provider and choose a model."
              }
              onClose={close}
            />
          )}
        </BottomSheet>
      )}
    </div>
  )
}
