/**
 * Settings → Charm: pair a Gots Charm, send it the one bot whose Charm screen reads your takes, and
 * decide whether that bot lives there as a pet. The charm keeps it, with its pictures, after the
 * phone has gone. Android only, since only the app has the radio.
 */
import { useEffect, useRef, useState } from "react"
import { useLiveQuery } from "dexie-react-hooks"
import { useNavigate } from "react-router"
import { BluetoothIcon, HandIcon, PawPrintIcon, RefreshCwIcon, UnlinkIcon } from "lucide-react"

import { Banner } from "@/components/banner"
import { ConfirmDestructive } from "@/components/confirm-destructive"
import {
  ActionRow,
  Caption,
  Group,
  PickList,
  PickSurface,
  RowText,
  SwitchRow,
  ValueRow,
  rowClass,
} from "@/components/settings-chrome"
import { botName, botsByName } from "@/lib/bot-name"
import { botPickGroups } from "@/lib/bot-groups"
import {
  charmAvailable,
  charmBot,
  FIRMWARE_RADIO,
  charmPoses,
  forgetCharm,
  pairCharm,
  readCharmBattery,
  setCharmPet,
  setCharmWake,
  startCharmTake,
  syncToCharm,
  useCharmFirmware,
  usePairedCharm,
  useReturnSync,
  type CharmFirmwareFacts,
  type PairedCharm,
} from "@/lib/charm"
import {
  CHARM_QUIET_PRESETS,
  CharmUpdateState,
  charmWakeOf,
  petSettingsFrom,
  type CharmBatterySeen,
  type CharmPetChoice,
  type CharmWake,
} from "@/lib/charm-protocol"
import type { SyncProgress } from "@/lib/charm-sync"
import { getActiveProfile, getSettings, listProfiles, saveSettings, type Profile } from "@/lib/db"
import {
  batteryWords,
  doubleTapSubtitle,
  firmwareOffers,
  firmwareWords,
  petSubtitle,
  QUIET_TITLE,
  quietWords,
  readValue,
  TAKES_TITLE,
  updateWords,
  type CharmSeen,
} from "@/lib/charm-words"
import { takeBotOf } from "@/lib/takes"
import { quietly } from "@/lib/report"
import { spoken } from "@/lib/words"
import { tell } from "@/lib/tell"

/**
 * The Firmware row: the build the charm says it runs beside the one the package publishes, in the
 * Device group where a reader looks for what the device is. It is marked **Update** when the host
 * publishes a build ahead of the charm's, and while a download runs its value is that download
 * rather than the two versions. It reads nothing — the facts are the page's, handed in — and it
 * opens the update's own screen, which is where the offer, the send and the failure all live.
 */
export function FirmwareRow({
  facts,
  busy,
  onOpenFirmware,
}: {
  facts: CharmFirmwareFacts
  /** Whether the page is busy with something else: a send under way is not left for another screen. */
  busy: boolean
  /** The update's own screen, where the send runs. */
  onOpenFirmware: () => void
}) {
  const { running, published, answered } = facts
  /** The two versions the row compares: the charm's own, and the package's as its host reads it. */
  const versions = { running, published, answered }
  const offers = firmwareOffers(versions)
  const downloading = readValue(facts.update)
  return (
    <ValueRow
      title="Firmware"
      tag={offers ? "Update" : undefined}
      value={
        downloading && downloading.state !== CharmUpdateState.Idle
          ? updateWords(downloading)
          : firmwareWords(versions)
      }
      muted={!offers}
      onClick={onOpenFirmware}
      disabled={busy}
    />
  )
}

/**
 * The paired section's first row: its name, and its level as the line beneath — the row's subtitle,
 * as every row in this page's groups keeps its value. Its own component so a test can draw it with
 * props and no radio, as the waking group already is. The level is drawn always, because a settings
 * page has no band to pull.
 */
export function CharmStatusRow({
  charm,
  battery,
}: {
  charm: CharmSeen
  /** What the charm last said its charge was. */
  battery?: CharmBatterySeen
}) {
  return (
    <div className={rowClass}>
      <RowText title={charm.name} subtitle={batteryWords(battery)} />
    </div>
  )
}

/** What the page is busy with while it is busy: one send at a time, so a second tap never reaches the radio. */
export type CharmBusy = "pair" | "sync" | "wake" | null

/**
 * The Sync row: sends the charm's one bot and its picture, and says how far it has got while it
 * does. Its own component so the sections draw it from props, with the tap the page's to run.
 */
export function SyncRow({
  hasBot,
  busy,
  syncing,
  progress,
  onSync,
}: {
  /** Whether the charm has a bot to be sent. */
  hasBot: boolean
  /** Whether the page is busy with anything: a send under way is never doubled. */
  busy: boolean
  /** Whether this row's own send is the one running. */
  syncing: boolean
  /** How far the running send has got. */
  progress: SyncProgress | null
  onSync: () => void
}) {
  return (
    <ActionRow
      icon={RefreshCwIcon}
      iconClassName={syncing ? "motion-safe:animate-spin" : undefined}
      chevron={false}
      title={syncing ? "Syncing…" : "Sync"}
      subtitle={
        progress
          ? `${progress.done} of ${progress.total} sent`
          : hasBot
            ? "Sends your bot and its picture"
            : "No bot to send"
      }
      disabled={busy || !hasBot}
      onClick={onSync}
    />
  )
}

/**
 * The facts the page reads and its groups draw: the paired charm, what the page read of the
 * firmware, the one bot the charm holds, and what this phone calls each bot. Declared once, so a
 * group takes the ones it draws rather than each restating the same four.
 */
interface CharmFacts {
  /** The paired charm, as this phone's record holds it: its name, its charge, and the pet on it. */
  charm: PairedCharm
  /** What the page above read of the firmware: the charm's build and the host's record. */
  firmware: CharmFirmwareFacts
  /** The one bot the charm holds, as the rule picks it: the one named, else the one in focus. */
  takeBot?: Profile
}

/**
 * The link group: what the charm is and what it is running. Its first row is the charm's own — its
 * name and its charge — and the second the build it runs, marked **Update** while its host publishes
 * one ahead of it.
 */
export function CharmLinkGroup({
  charm,
  firmware,
  busy,
  onOpenFirmware,
}: Pick<CharmFacts, "charm" | "firmware"> & {
  /** Whether the page is busy with something else: a send under way is not left for another screen. */
  busy: boolean
  /** The update's own screen, which the Firmware row opens. */
  onOpenFirmware: () => void
}) {
  return (
    <>
      <Group>
        <CharmStatusRow charm={charm} battery={charm.battery} />
        <FirmwareRow facts={firmware} busy={busy} onOpenFirmware={onOpenFirmware} />
      </Group>
      {firmware.checkSaid && <Caption>{firmware.checkSaid}</Caption>}
    </>
  )
}

/**
 * The bot group: the one bot the charm holds — its sync, whether it lives there as a pet, and the
 * row that names it. Every row here is about that one bot, which is why the group is handed the bot
 * the rule picked and says what this phone calls it.
 */
export function CharmBotGroup({
  charm,
  takeBot,
  busy,
  progress,
  onSync,
  onTogglePet,
  onPickTakeBot,
}: Pick<CharmFacts, "charm" | "takeBot"> & {
  busy: CharmBusy
  /** How far the running send has got, or null while none runs. */
  progress: SyncProgress | null
  onSync: () => void
  onTogglePet: (on: boolean) => void
  /** Opens the sheet the charm's bot is picked from: the page holds it, beside the groups. */
  onPickTakeBot: () => void
}) {
  const pet = charm.pet
  /** The charm's one bot, and what this phone calls it: the pet is that same bot. */
  const takeName = takeBot ? botName(takeBot) : undefined
  const petOn = Boolean(pet?.enabled && takeBot && pet.botId === takeBot.id)
  return (
    <Group>
      <SyncRow
        hasBot={Boolean(takeBot)}
        busy={busy !== null}
        syncing={busy === "sync"}
        progress={progress}
        onSync={onSync}
      />
      <SwitchRow
        id="charm-pet-mode"
        icon={PawPrintIcon}
        title="Pet mode"
        subtitle={petSubtitle(petOn, takeName)}
        checked={petOn}
        disabled={busy !== null || !takeBot}
        onCheckedChange={onTogglePet}
      />
      <ValueRow
        title={TAKES_TITLE}
        purpose="The bot on your charm"
        value={takeName}
        muted={!takeName}
        onClick={onPickTakeBot}
        disabled={busy !== null || !takeBot}
      />
    </Group>
  )
}

/** The page's way out of the pairing, in a group of its own so it is the last thing drawn. */
export function CharmForgetRow({ onForget }: { onForget: () => void }) {
  return (
    <Group>
      <ActionRow icon={UnlinkIcon} title="Forget this charm" onClick={onForget} />
    </Group>
  )
}

/**
 * The paired page, one group per subject: the link, the bot, the waking, and the row out. Every fact
 * is a prop, so a test mounts the whole page with fixtures and no radio.
 */
export function CharmSections({
  charm,
  firmware,
  takeBot,
  busy,
  progress,
  wake,
  onSync,
  onTogglePet,
  onPickTakeBot,
  onWake,
  onForget,
  onOpenFirmware,
}: CharmFacts & {
  busy: CharmBusy
  /** How far the running send has got, or null while none runs. */
  progress: SyncProgress | null
  wake: CharmWake
  onSync: () => void
  onTogglePet: (on: boolean) => void
  /** Opens the sheet the charm's bot is picked from: the page holds it, beside the sections. */
  onPickTakeBot: () => void
  onWake: (wake: CharmWake) => void
  onForget: () => void
  /** The update's own screen, which the Firmware row opens. */
  onOpenFirmware: () => void
}) {
  return (
    <>
      <CharmLinkGroup
        charm={charm}
        firmware={firmware}
        busy={busy !== null}
        onOpenFirmware={onOpenFirmware}
      />
      <CharmBotGroup
        charm={charm}
        takeBot={takeBot}
        busy={busy}
        progress={progress}
        onSync={onSync}
        onTogglePet={onTogglePet}
        onPickTakeBot={onPickTakeBot}
      />
      <WakingGroup wake={wake} busy={busy !== null} onChange={onWake} />
      <CharmForgetRow onForget={onForget} />
    </>
  )
}

/**
 * Settings → Charm's shell: the gate, the phone's own reads, and the handlers a tap calls. Its page
 * is the groups, drawn from what those reads hold, so each group is handed only what it draws and a
 * test can mount the page with fixtures; the firmware's facts are read here once, so the row
 * carrying them asks the charm nothing wherever it stands.
 */
export function CharmSettings() {
  const navigate = useNavigate()
  const charm = usePairedCharm()
  const profiles = useLiveQuery(listProfiles, [])
  /** The bot whose host publishes the firmware: the row's own read of it is that host's record. */
  const profile = useLiveQuery(getActiveProfile, [])
  const [busy, setBusy] = useState<CharmBusy>(null)
  /**
   * The firmware's facts, read here rather than beside the row that draws them: one poll on the
   * charm's link, and a row moved to the Device group takes its facts with it and asks nothing.
   */
  const firmware = useCharmFirmware(charm ? FIRMWARE_RADIO : null, profile)
  const [progress, setProgress] = useState<SyncProgress | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [forgetting, setForgetting] = useState(false)
  const [pickingTake, setPickingTake] = useState(false)
  const sending = useRef(false)

  // The bot the day note reads: the one picked here, else the bot the app is on, else the first
  // enabled one. Unset is the default rather than a missing setting, so a fresh device reads a bot
  // with no write.
  const settings = useLiveQuery(getSettings, [])
  const takeBot = settings && profiles ? takeBotOf(profiles, settings) : undefined

  // The glass's own settings as this phone holds them, put back to the charm's defaults where the
  // stored copy says something it could not have chosen.
  const wake = charmWakeOf(charm?.wake)

  // A change goes at once, in its own connection: a switch that waited for the next sync would look
  // broken for as long as the reader does not sync. The phone's copy is written first, so the switch
  // stays where the reader put it even when the charm is out of reach.
  const applyWake = async (next: CharmWake) => {
    setBusy("wake")
    setFailure(null)
    try {
      await setCharmWake(next)
    } catch (error) {
      setFailure(spoken(error, "Something went wrong"))
    } finally {
      setBusy(null)
    }
  }

  // One reading when the section opens: the charm is the only thing that knows its charge, and an
  // old reading is drawn with its age rather than pretended to be now. A failed ask is no fact, so
  // it is noted and the level line keeps what it had; a sync asks again after it finishes.
  const deviceId = charm?.deviceId
  useEffect(() => {
    if (!deviceId) return
    void readCharmBattery().catch(quietly("reading the charm's battery"))
  }, [deviceId])

  // The page opening is one of the moments a capture is taken over: a reader who opens the charm's
  // page is one asking what it holds, and a take spoken since the last visit goes now.
  useEffect(() => {
    if (!deviceId) return
    void startCharmTake()
  }, [deviceId])

  const pair = async () => {
    setBusy("pair")
    setFailure(null)
    try {
      const next = await pairCharm()
      tell.success(`Paired with ${next.name}`)
    } catch (error) {
      // Closing the picker is a choice, not a failure.
      if (!/cancel/i.test(spoken(error, "Something went wrong")))
        setFailure(spoken(error, "Something went wrong"))
    } finally {
      setBusy(null)
    }
  }

  // The charm's own order, so the picker lists bots as every other list does.
  const bots = botsByName(profiles ?? []).filter((p) => !p.disabled)
  const pet = charm?.pet

  // `choice` is what the sheet has just written, for the sends that follow a tap: the store the
  // charm is read from re-renders after this call, not before it. `bot` is the one the charm is
  // handed, resolved by the rule unless a tap has just picked another.
  const sync = async (choice?: CharmPetChoice, bot = takeBot) => {
    // `busy` is a render behind, so two taps in one tick would both reach the radio.
    if (sending.current || !profiles) return
    sending.current = true
    setBusy("sync")
    setFailure(null)
    setProgress(null)
    try {
      if (!bot) throw new Error("Add a bot first: the charm holds one, and this phone has none.")
      const one = await charmBot(bot)
      const settings = petSettingsFrom(choice ?? pet, [bot.id])
      // Pictures are the character's, so the pet's are drawn from its profile's botId.
      const poses = settings.enabled ? await charmPoses(bot.botId) : []
      const done = await syncToCharm(one, setProgress, { pet: { settings, poses } })
      tell.success("Your bot is on your charm")
      if (done.petRefused && settings.enabled)
        tell.info(
          done.petClockRefused
            ? "Your bot synced. Your phone's clock reads before 2020, so the charm would not take it and the pet's meters would stand still. Check the phone's date, then sync again."
            : "Your bot synced. This charm's firmware has no pet mode yet.",
        )
      // A sync just spent a connection and the charm is awake on the other end: the battery is
      // cheap to ask now, and the row is one sync fresher for it.
      await readCharmBattery().catch(quietly("reading the charm's battery"))
    } catch (error) {
      setFailure(spoken(error, "Something went wrong"))
    } finally {
      sending.current = false
      setBusy(null)
      setProgress(null)
    }
  }

  // The update screen's Done lands here with `?sync=1`: one sync once this page has a paired charm
  // and the bots read, and the parameter cleared so a redraw syncs nothing. A page already sending
  // waits for that send: a second one would be dropped, and the reader promised a sync nobody ran.
  useReturnSync({
    ready: Boolean(charm && profiles),
    busy: busy !== null,
    onSync: () => void sync(),
  })

  if (!charmAvailable())
    return (
      <Banner tone="info">
        A Gots Charm pairs with the Android app over Bluetooth. Open Gots on your phone to set one
        up.
      </Banner>
    )

  const applyPet = async (choice: CharmPetChoice) => {
    setCharmPet(choice)
    await sync(choice)
  }

  // A bare tap on with no bot picked has nothing to be, and the switch is off for it.
  const togglePet = async (on: boolean) => {
    if (on && !takeBot) {
      setFailure("Add a bot first: the charm's pet is that same bot.")
      return
    }
    await applyPet({ enabled: on, botId: takeBot?.id })
  }

  return (
    <>
      {/* One rule, one place: whichever page this is — the charm's own, or the ask to pair one —
          its refusal stands above it. */}
      {failure && <Banner tone="error">{failure}</Banner>}
      {charm ? (
        <>
          <CharmSections
            charm={charm}
            firmware={firmware}
            takeBot={takeBot}
            busy={busy}
            progress={progress}
            wake={wake}
            onSync={() => void sync()}
            onTogglePet={(on) => void togglePet(on)}
            onPickTakeBot={() => setPickingTake(true)}
            onWake={(next) => void applyWake(next)}
            onForget={() => setForgetting(true)}
            onOpenFirmware={() => navigate("/settings/charm-firmware")}
          />
          <PickSurface open={pickingTake} onOpenChange={setPickingTake} title={TAKES_TITLE}>
            <PickList
              label="The bot on your charm"
              searchable={false}
              selected={takeBot?.id}
              groups={botPickGroups(bots, (profile) => ({
                id: profile.id,
                label: botName(profile),
              }))}
              onPick={(id) => {
                setPickingTake(false)
                // The day lives on that bot's host, and the charm holds that same bot: the pick is
                // this device's, and a pet already on follows it now rather than at a sync the
                // reader may never press.
                void saveSettings({ takeBotId: id })
                const next = bots.find((bot) => bot.id === id)
                if (next && pet?.enabled) void sync({ enabled: true, botId: id }, next)
              }}
            />
          </PickSurface>
          <ConfirmDestructive
            open={forgetting}
            onOpenChange={setForgetting}
            title="Forget this charm?"
            description="This phone stops syncing. To pair again, remove it in Android Bluetooth too."
            confirmLabel="Forget"
            onConfirm={async () => {
              forgetCharm()
              tell.success("Charm forgotten")
            }}
          />
        </>
      ) : (
        <>
          <Group>
            <button type="button" className={rowClass} onClick={pair} disabled={busy !== null}>
              <BluetoothIcon className="size-5 shrink-0 text-muted-foreground" />
              <RowText
                title={busy === "pair" ? "Pairing…" : "Pair a charm"}
                subtitle="Turn the charm on and keep it close"
              />
            </button>
          </Group>
          <Caption>
            Pick “Gots Charm”, then type the six-digit code it shows. You only pair once.
          </Caption>
        </>
      )}
    </>
  )
}

/**
 * The glass's own settings: whether two taps wake it, and how long it stays lit. Its own component
 * so a test can mount it with props and no radio, as the chrome's rows already are.
 */
export function WakingGroup({
  wake,
  busy,
  onChange,
}: {
  wake: CharmWake
  busy: boolean
  onChange: (wake: CharmWake) => void
}) {
  const [picking, setPicking] = useState(false)
  return (
    <>
      <Group>
        <SwitchRow
          id="charm-double-tap"
          icon={HandIcon}
          title="Double tap to wake"
          subtitle={doubleTapSubtitle(wake.doubleTap)}
          checked={wake.doubleTap}
          disabled={busy}
          onCheckedChange={(on) => onChange({ ...wake, doubleTap: on })}
        />
        <ValueRow
          title={QUIET_TITLE}
          purpose="After your last tap, flick or button"
          value={quietWords(wake.quietSeconds)}
          onClick={() => setPicking(true)}
          disabled={busy}
        />
      </Group>
      <PickSurface open={picking} onOpenChange={setPicking} title={QUIET_TITLE}>
        <PickList
          label="Quiet time"
          searchable={false}
          selected={String(wake.quietSeconds)}
          options={CHARM_QUIET_PRESETS.map((seconds) => ({
            id: String(seconds),
            label: quietWords(seconds),
          }))}
          onPick={(id) => {
            setPicking(false)
            const picked = CHARM_QUIET_PRESETS.find((seconds) => String(seconds) === id)
            if (picked && picked !== wake.quietSeconds) onChange({ ...wake, quietSeconds: picked })
          }}
        />
      </PickSurface>
    </>
  )
}
