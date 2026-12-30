import { useMemo, useState } from "react"
import { useLiveQuery } from "dexie-react-hooks"

import { Banner } from "@/components/banner"
import { newBotItem, type BarMenuItem } from "@/components/chat/bar-menu"
import { Popup, PopupContent, PopupHeader, PopupTitle } from "@/components/popup"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { hostRepresentatives, PROFILE_FEATURES, profileBaseUrl } from "@/lib/bot-profiles"
import { connectionKey } from "@/lib/connection"
import { addProfile, listEnabledProfiles, type Profile } from "@/lib/db"
import { usePluginFeatureByServer } from "@/lib/features"
import { createHostProfile } from "@/lib/hermes"
import { serverRoot } from "@/lib/host-url"
import { spoken } from "@/lib/words"
import { refreshBots } from "@/lib/sync"
import { tell } from "@/lib/tell"
import { botName, hostAgainstPeers } from "@/lib/bot-name"

function CreateBotForm({ hosts, onCreated }: { hosts: Profile[]; onCreated: () => void }) {
  const [hostId, setHostId] = useState(hosts[0]?.id ?? "")
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()

  const host = hosts.find((one) => one.id === hostId) ?? hosts[0]
  // A field that picks a Host names the host, not the bot that answers there: two hosts' sealed
  // default profiles are both "Hermes", so the ladder's name is the only word that tells them apart.
  const hostName = (one: Profile) => hostAgainstPeers(one.baseUrl, hosts) ?? botName(one)
  const trimmed = name.trim()

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!host || !trimmed || saving) return
    setSaving(true)
    setError(undefined)
    try {
      const created = await createHostProfile(host, {
        name: trimmed,
        description: description.trim() || undefined,
      })
      if (created.linked) {
        await refreshBots()
      } else {
        const baseUrl = created.base_url
          ? `${serverRoot(created.base_url)}/v1`
          : profileBaseUrl(host.baseUrl, created.name)
        await addProfile({
          name: created.name,
          baseUrl,
          apiKey: created.api_key ?? host.apiKey,
          hermesProfile: created.name,
        })
      }
      tell.success(`Created ${created.name}`)
      onCreated()
    } catch (err) {
      setError(spoken(err, "Couldn't create that profile."))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4 px-6 pb-6">
      {error && <Banner tone="error">{error}</Banner>}
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-sm text-muted-foreground">Name</span>
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="researcher"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          disabled={saving}
          className="h-12 rounded-2xl border-0 bg-muted px-4 text-base"
          data-create-bot-name
        />
      </label>
      <div className="flex flex-col gap-1.5" data-create-bot-host>
        <span className="px-1 text-sm text-muted-foreground">Host</span>
        <Select
          value={host?.id ?? ""}
          onValueChange={(next) => {
            if (next) setHostId(next)
          }}
          disabled={saving}
        >
          <SelectTrigger
            aria-label="Host"
            data-create-bot-host-trigger
            className="w-full rounded-2xl border-0 bg-muted px-4 py-0 text-base data-[size=default]:h-12"
          >
            <SelectValue>{host ? hostName(host) : ""}</SelectValue>
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false} sideOffset={6} className="p-0">
            {hosts.map((one) => (
              <SelectItem
                key={one.id}
                value={one.id}
                className="h-12 rounded-none px-4 py-0 pr-10 text-base first:rounded-t-2xl last:rounded-b-2xl"
              >
                {hostName(one)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-sm text-muted-foreground">Description (optional)</span>
        <Input
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="What this profile is for"
          disabled={saving}
          className="h-12 rounded-2xl border-0 bg-muted px-4 text-base"
          data-create-bot-description
        />
      </label>
      <Button
        type="submit"
        disabled={!trimmed || !host || saving}
        className="mt-1 h-12 rounded-full text-base"
        data-create-bot-submit
      >
        {saving && <Spinner className="mr-2" />}
        {saving ? "Creating…" : "Create"}
      </Button>
    </form>
  )
}

export function CreateBotSheet({
  open,
  onOpenChange,
  hosts,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  hosts: Profile[]
}) {
  return (
    <Popup open={open} onOpenChange={onOpenChange}>
      <PopupContent className="max-h-[90dvh]">
        <PopupHeader className="pb-2">
          <PopupTitle>New bot</PopupTitle>
        </PopupHeader>
        {open && hosts.length > 0 && (
          <CreateBotForm hosts={hosts} onCreated={() => onOpenChange(false)} />
        )}
      </PopupContent>
    </Popup>
  )
}

/**
 * The app's one New bot action: returns a `BarMenu` item when at least one connected host
 * advertises `profiles_create`, and the `CreateBotSheet` it opens.
 */
export function useCreateBot(): { item?: BarMenuItem; sheet: React.ReactNode } {
  const [open, setOpen] = useState(false)
  const bots = useLiveQuery(listEnabledProfiles, [])
  const hosts = useMemo(() => hostRepresentatives(bots ?? []), [bots])
  const answers = usePluginFeatureByServer(hosts, PROFILE_FEATURES.create)
  const capable = useMemo(
    () => hosts.filter((host) => answers[connectionKey(host)] === "yes"),
    [hosts, answers],
  )
  return {
    item: capable.length > 0 ? newBotItem(() => setOpen(true)) : undefined,
    sheet: <CreateBotSheet open={open} onOpenChange={setOpen} hosts={capable} />,
  }
}
