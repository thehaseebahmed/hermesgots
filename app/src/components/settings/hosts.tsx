/**
 * Settings' hosts group and a host's page (ADR 0248, ADR 0258).
 *
 * The page's bar trails a `…` rather than one control: Sync now is what the host can be asked, and
 * Delete host is what takes it away from this device, so the two stand in the app's one menu order.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useLiveQuery } from "dexie-react-hooks"
import { PlusIcon, RefreshCwIcon, Trash2Icon } from "lucide-react"
import { useNavigate } from "react-router"

import { Bot } from "@/components/bot"
import { useBotEnabled } from "@/components/bot-settings"
import { BarMenu } from "@/components/chat/bar-menu"
import { ConfirmDestructive } from "@/components/confirm-destructive"
import { LinkSheet } from "@/components/link-bots"
import { Group, SheetRow, SplitSwitchRow, SwitchRow } from "@/components/settings-chrome"
import { botName } from "@/lib/bot-name"
import { botPath } from "@/lib/bot-tabs"
import { db, listProfiles, saveSettings, type Profile } from "@/lib/db"
import { distinctHosts, setHostMesh } from "@/lib/host-peers"
import { botsLine, hostGroups, type HostGroup } from "@/lib/host-peers-pure"
import { deleteHost, syncHostNow } from "@/lib/hosts"
import { tell } from "@/lib/tell"
import { cn } from "@/lib/utils"

/**
 * Connect all is drawn wherever it is on, so it can always be turned off. `row` draws a host's row as
 * the menu draws its own, so a laptop marks the open one.
 */
export function HostsGroup({
  row,
}: {
  row: (group: HostGroup<Profile>, subtitle: string) => ReactNode
}) {
  const profiles = useLiveQuery(listProfiles, [])
  const settings = useLiveQuery(() => db.settings.get("settings"), [])
  const groups = useMemo(() => (profiles ? hostGroups(profiles) : undefined), [profiles])
  const joined = useMemo(() => distinctHosts(profiles ?? []), [profiles])
  const everyHost = useMemo(
    () => distinctHosts(profiles ?? [], { includeDisabled: true }),
    [profiles],
  )
  const on = Boolean(settings?.syncHostPeers)
  const [busy, setBusy] = useState(false)

  const connectAll = async (connect: boolean) => {
    const touched = connect ? joined : everyHost
    setBusy(true)
    try {
      // Saved before any host answers, so the app closing right after keeps the switch.
      await saveSettings({ syncHostPeers: connect })
      const failed = await setHostMesh(touched, connect)
      const refused = new Set(failed.map((one) => one.host))
      const away = touched.filter((host) => refused.has(host.label))
      // Every host refusing leaves nothing behind the switch: it goes back to what it was.
      if (touched.length >= 2 && away.length === touched.length)
        await saveSettings({ syncHostPeers: !connect })
      if (away.length)
        tell.error(
          away.length === 1
            ? `Couldn't reach ${away[0].label}.`
            : `Couldn't reach ${away.length} of the ${touched.length} hosts.`,
        )
    } finally {
      setBusy(false)
    }
  }

  if (!groups) return null
  return (
    <Group>
      {(on || joined.length >= 2) && (
        <SwitchRow
          id="connect-all-hosts"
          title="Connect all"
          subtitle="Bots can talk across hosts"
          checked={on}
          disabled={busy}
          onCheckedChange={(checked) => void connectAll(checked)}
          data-connect-all=""
        />
      )}
      {groups.map((group) => row(group, botsLine(group.bots)))}
      <SheetRow icon={PlusIcon} title="Link a host" sheet={(props) => <LinkSheet {...props} />} />
    </Group>
  )
}

export function HostSettings({ group }: { group: HostGroup<Profile> }) {
  return (
    <Group>
      {group.bots.map((bot) => (
        <HostBotRow key={bot.id} bot={bot} />
      ))}
    </Group>
  )
}

function HostBotRow({ bot }: { bot: Profile }) {
  const navigate = useNavigate()
  const { checked, subtitle, saving, onCheckedChange } = useBotEnabled(bot)
  const label = botName(bot)
  return (
    <SplitSwitchRow
      leading={
        <Bot id={bot.botId} className={cn("size-8 shrink-0", bot.disabled && "opacity-40")} />
      }
      title={label}
      subtitle={subtitle}
      switchLabel={`${label} enabled`}
      checked={checked}
      disabled={saving}
      onOpen={() => navigate(botPath(bot.id))}
      onCheckedChange={onCheckedChange}
    />
  )
}

/**
 * A host's actions, in its page's bar (ADR 0258): Sync now where the host has a plugin to ask, and
 * Delete host under a rule, with the question the delete asks. Only a linked host has a plugin, so a
 * host whose bots were added by hand offers the delete alone.
 *
 * The delete unlinks and forgets; nothing on the server is destroyed, and the question says so. What
 * it writes is `deleteHost`'s, and a refused registry keeps the question on screen with its words.
 * `onDeleted` leaves the page, which the host's own disappearance would do anyway.
 */
export function HostMenu({
  group,
  onDeleted,
}: {
  group: HostGroup<Profile>
  /** Where the page goes once its host is gone. */
  onDeleted?: () => void
}) {
  const [syncing, setSyncing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const leaving = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    leaving.current = controller
    return () => controller.abort()
  }, [])
  // The menu closes on the press, so the page's own `…` is what says the ask is still out — it spins
  // until the registry re-reads land, which is up to the two waits `syncHostNow` makes.
  const sync = async () => {
    if (syncing) return
    setSyncing(true)
    try {
      if (await syncHostNow(group, (leaving.current ??= new AbortController()).signal))
        tell.success("Synced")
      else tell.info(`Read ${group.label}; it couldn't be asked to sync.`)
    } catch {
      tell.error(`Couldn't sync ${group.label}.`)
    } finally {
      setSyncing(false)
    }
  }
  return (
    <>
      <BarMenu
        label="Host options"
        busy={syncing}
        above={
          group.linked
            ? [{ id: "sync", label: "Sync now", icon: RefreshCwIcon, onSelect: () => void sync() }]
            : []
        }
        danger={[
          {
            id: "delete",
            label: "Delete host",
            icon: Trash2Icon,
            onSelect: () => setDeleting(true),
          },
        ]}
      />
      <ConfirmDestructive
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${group.label}?`}
        description={
          group.linked
            ? "Its bots leave this device, and its host unlinks on every device. Their chats stay on your server."
            : "Its bots leave this device. What they hold on your server stays."
        }
        confirmLabel="Delete"
        cancelLabel="Keep it"
        onConfirm={async () => {
          await deleteHost(group)
          onDeleted?.()
        }}
      />
    </>
  )
}
