/**
 * Developer > the lab features' own switches: the two places a feature still being built is turned
 * on or off for this reader (ADR 0199). Each row wears the Labs mark, which names a feature the app
 * is still building and no longer gates one — Canvas has no switch left anywhere.
 */
import { useLiveQuery } from "dexie-react-hooks"
import { AudioLinesIcon, LayoutGridIcon } from "lucide-react"

import { SwitchRow, useScreenRefusal } from "@/components/settings-chrome"
import { getActiveProfile, saveSettings } from "@/lib/db"
import { usePluginFeature } from "@/lib/features"
import { useHostRecord } from "@/lib/host-record"
import { useMeetingsEnabled } from "@/lib/meetings"
import { OPENUI_SWITCH, UNANSWERED_IS_ON } from "@/lib/openui-switch"

/**
 * Profile-wide on the host, because the cost it saves is paid there; a write the host refuses comes
 * back as the host's truth rather than a quiet local off.
 */
export function GenUISwitch() {
  const profile = useLiveQuery(getActiveProfile, [])
  const answer = usePluginFeature(profile, OPENUI_SWITCH.feature)
  const { value, settled, supported, saving, save } = useHostRecord(
    profile,
    OPENUI_SWITCH,
    UNANSWERED_IS_ON,
  )
  const offered = answer === "yes" && supported
  const refusal = useScreenRefusal()
  return (
    <SwitchRow
      id="interfaces"
      icon={LayoutGridIcon}
      title="GenUI (Powered by OpenUI)"
      lab
      subtitle={
        answer === "no"
          ? "Not available on this bot's host"
          : "Replies draw the cards and charts they carry"
      }
      checked={settled && value}
      disabled={!offered || saving}
      onCheckedChange={(on) => void refusal.write("save that", () => save(on))}
    />
  )
}

/** Meetings is this device's own choice, so its switch is a local key: off until the reader says on. */
export function MeetingsSwitch() {
  return (
    <SwitchRow
      id="meetings"
      icon={AudioLinesIcon}
      title="Meetings"
      lab
      subtitle="Transcripts and recordings, written up as notes"
      checked={useMeetingsEnabled() === true}
      onCheckedChange={(checked) => saveSettings({ meetings: checked })}
    />
  )
}
