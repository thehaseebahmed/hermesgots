import { AudioLinesIcon, AudioWaveformIcon, MicIcon } from "lucide-react"
import { useEffect, useRef, useState, type ReactNode } from "react"

import { useTalkContext } from "./continuous-talk-provider"
import { BotCoin } from "@/components/bot-coin"
import { Presence } from "@/components/presence"
import { SettingsRow, SettingsSection } from "@/components/profile-parts"
import { BottomSheet, SheetRow } from "@/components/sheets"
import { bubbleAvailable } from "@/lib/bubble"
import { isDesktop } from "@/lib/desktop"
import { liveHoldBridge } from "@/lib/desktop-dictation"
import { localModelAvailable } from "@/lib/local-model-bridge"
import { hostLabel } from "@/lib/bots"
import type { Profile } from "@/lib/db"
import { faceOf } from "@/lib/face"
import { offersHostSttGuide } from "@/lib/host-stt-guide"
import { pluginFeatures } from "@/lib/plugin-info"

type Props = {
  profiles: Profile[] | undefined
  activeBotId?: string
  onHostStt: (botId: string) => void
  /** Device guide goes straight to the Dictation page, never a bot. */
  onAIDictation?: () => void
  children?: ReactNode
}

/** Shared card: each guide owns its replay action and scope; no setup marker gates discovery. */
export function GuidesCard({
  description,
  notice,
  disabled,
  onAIDictation,
  onTalk,
  talkBusy,
  onHostStt,
  children,
}: {
  description?: string
  notice?: string
  disabled?: boolean
  onAIDictation?: () => void
  onTalk?: () => void
  talkBusy?: boolean
  onHostStt: () => void
  children?: ReactNode
}) {
  return (
    <SettingsSection title="Guides" note={notice} noteRole="status">
      {/* Keep the guides ordered by their displayed titles. */}
      {onAIDictation && (
        <SettingsRow
          icon={AudioWaveformIcon}
          title="AI Dictation"
          sub="Set up or try it on this device"
          onClick={onAIDictation}
        />
      )}
      {onTalk && (
        <SettingsRow
          icon={AudioLinesIcon}
          title="Calls"
          sub="Try a practice call"
          onClick={onTalk}
          disabled={talkBusy}
        />
      )}
      <SettingsRow
        icon={MicIcon}
        title="Speech-to-text"
        sub={description ?? "Set up or try it in a thread"}
        disabled={disabled}
        onClick={onHostStt}
      />
      {children}
    </SettingsSection>
  )
}

/** Replay from Settings is a deliberate action, independent of every first-run marker. */
export function SettingsGuides({
  profiles,
  activeBotId,
  onHostStt,
  onAIDictation,
  children,
}: Props) {
  // The Android card needs both plugins; on macOS, the shell alone does not
  // guarantee that the hardware supports a local speech model.
  const [desktopAI, setDesktopAI] = useState(false)
  useEffect(() => {
    if (!isDesktop()) return
    let live = true
    void liveHoldBridge.availability().then(
      (state) => {
        if (live) setDesktopAI(state.available === true)
      },
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [])
  const deviceAI = isDesktop() ? desktopAI : bubbleAvailable() && localModelAvailable()
  const talk = useTalkContext()
  const available = profiles?.filter((p) => !p.disabled)
  const target = activeBotId
    ? available?.find((p) => p.id === activeBotId)
    : available?.length === 1
      ? available[0]
      : undefined
  const canLaunch = activeBotId ? Boolean(target) : Boolean(available?.length)
  const [choosing, setChoosing] = useState(false)
  const [checking, setChecking] = useState(false)
  const [notice, setNotice] = useState("")
  const generation = useRef(0)
  useEffect(
    () => () => {
      generation.current++
    },
    [],
  )
  const choose = async (profile: Profile) => {
    const id = ++generation.current
    setChoosing(false)
    setChecking(true)
    setNotice("")
    const features = await pluginFeatures(profile)
    if (generation.current !== id) return
    setChecking(false)
    if (offersHostSttGuide(features)) onHostStt(profile.id)
    else
      setNotice(
        features
          ? `${profile.name}’s host doesn’t offer this guide. Update its Gots plugin and try again.`
          : `Couldn’t reach ${profile.name}’s host. Reconnect and try again.`,
      )
  }
  return (
    <>
      <GuidesCard
        onAIDictation={deviceAI ? onAIDictation : undefined}
        onTalk={talk?.replay}
        talkBusy={!talk?.available}
        description={
          checking
            ? "Checking the host…"
            : !profiles
              ? "Loading bots…"
              : !canLaunch
                ? "Link a bot to use this guide"
                : undefined
        }
        notice={notice}
        disabled={!canLaunch || checking}
        onHostStt={() => {
          if (target) void choose(target)
          else {
            setNotice("")
            setChoosing(true)
          }
        }}
      >
        {children}
      </GuidesCard>
      <Presence>
        {choosing && (
          <GuidesBotPicker
            profiles={available ?? []}
            onPick={(profile) => void choose(profile)}
            onClose={() => setChoosing(false)}
          />
        )}
      </Presence>
    </>
  )
}

/** One shared picker for the real guide and its Storybook moment. */
export function GuidesBotPicker({
  profiles,
  onPick,
  onClose,
}: {
  profiles: Profile[]
  onPick: (profile: Profile) => void
  onClose: () => void
}) {
  return (
    <BottomSheet label="Choose a bot" onClose={onClose}>
      <p className="px-2 pb-1 text-sm font-semibold">Choose a bot</p>
      {profiles.map((p) => (
        <SheetRow
          key={p.id}
          title={p.name}
          sub={hostLabel(p.baseUrl)}
          lead={<BotCoin face={faceOf(p.face, p.id, p.runtime)} label={p.name} size={36} still />}
          onClick={() => onPick(p)}
        />
      ))}
    </BottomSheet>
  )
}
