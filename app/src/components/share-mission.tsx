/**
 * Share, from a delivered mission's options: what goes in, how long the link lasts, and the links
 * the account already made to it — each copied again with a tap, or taken down from here. The sheet seals the
 * mission on this device (`mission-shares.ts`), so the host that stores it never holds the key.
 */
import { useState } from "react"
import { LinkIcon, Trash2Icon } from "lucide-react"

import { Refusal } from "@/components/banner"
import { ConfirmDestructive } from "@/components/confirm-destructive"
import { Popup, PopupContent, PopupHeader, PopupTitle } from "@/components/popup"
import { Segmented } from "@/components/segmented"
import { Caption, Group, RowText, SwitchRow } from "@/components/settings-chrome"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import type { MissionShareRow } from "@/lib/db"
import { copyText } from "@/lib/copied"
import { formatLongDate } from "@/lib/format"
import {
  SHARE_DAYS,
  deleteShare,
  expiresLine,
  shareMission,
  useMissionShares,
  type ShareDays,
} from "@/lib/mission-shares"
import type { Mission } from "@/lib/research-model"
import { DEFAULT_SHARE_OPTIONS, type ShareOptions } from "@/lib/share-format"
import { tell } from "@/lib/tell"
import { useRefusal } from "@/lib/use-refusal"

const dayLabel = (days: ShareDays) => (days === 1 ? "1 day" : `${days} days`)

const copy = (link: string) => void copyText(link, () => tell.note("Link copied"))

export function ShareMissionSheet({
  mission,
  open,
  onOpenChange,
}: {
  mission: Mission
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Popup open={open} onOpenChange={onOpenChange}>
      <PopupContent>
        <PopupHeader>
          <PopupTitle>Share</PopupTitle>
        </PopupHeader>
        <ShareMission mission={mission} />
      </PopupContent>
    </Popup>
  )
}

/** The sheet's body. */
function ShareMission({ mission }: { mission: Mission }) {
  const links = useMissionShares(mission.id)
  const [options, setOptions] = useState<ShareOptions>(DEFAULT_SHARE_OPTIONS)
  const [days, setDays] = useState<ShareDays>(7)
  const [busy, setBusy] = useState(false)
  const refusal = useRefusal(mission.id)
  const set = (key: keyof ShareOptions) => (checked: boolean) =>
    setOptions((current) => ({ ...current, [key]: checked }))

  const create = async () => {
    setBusy(true)
    try {
      await refusal.write("make the link", async () =>
        copy((await shareMission(mission, options, days)).link),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div data-share-mission className="flex flex-col gap-4 px-4 pb-4">
      {links && links.length > 0 && (
        <div className="flex flex-col gap-2">
          <Caption>Links</Caption>
          <ShareLinks links={links} />
        </div>
      )}

      {(mission.type === "visit" || mission.type === "verify") && (
        <div className="flex flex-col gap-2">
          <Caption>Include</Caption>
          <Group>
            {mission.type === "visit" && (
              <SwitchRow
                id="share-preferences"
                title="Your preferences"
                subtitle="Diets, budget and notes"
                checked={options.preferences}
                onCheckedChange={set("preferences")}
              />
            )}
            {mission.type === "verify" && (
              <SwitchRow
                id="share-searches"
                title="Searches"
                subtitle="What each side searched for"
                checked={options.searches}
                onCheckedChange={set("searches")}
              />
            )}
          </Group>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <Caption>Link lasts</Caption>
        <Segmented
          label="Link lasts"
          compact
          options={SHARE_DAYS.map((id) => ({ id, label: dayLabel(id) }))}
          value={days}
          onChange={setDays}
          disabled={busy}
        />
      </div>

      <Refusal hold={refusal} />

      <Button size="lg" className="min-h-11" disabled={busy} onClick={() => void create()}>
        {busy ? <Spinner /> : <LinkIcon />}
        Create link
      </Button>
    </div>
  )
}

/** A link row's words: its title, its line and the name a reader hears, from one choice. */
function shareRowText(row: MissionShareRow, titledByMission?: boolean) {
  const made = formatLongDate(row.createdAt)
  const expires = expiresLine(row.expiresAt)
  if (!titledByMission) return { title: made, subtitle: expires, label: `Copy link from ${made}` }
  const title = row.title || "A mission"
  return { title, subtitle: `${made} · ${expires}`, label: `Copy link to ${title}` }
}

/** Links as rows: a tap copies one again, and Delete takes it down after asking. */
export function ShareLinks({
  links,
  titledByMission,
}: {
  links: MissionShareRow[]
  titledByMission?: boolean
}) {
  const [removing, setRemoving] = useState<MissionShareRow>()
  return (
    <>
      <Group>
        {links.map((row) => {
          const { title, subtitle, label } = shareRowText(row, titledByMission)
          return (
            <div
              key={row.id}
              data-share-link={row.id}
              className="flex min-h-14 items-center bg-card pr-2 text-card-foreground"
            >
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-4 self-stretch py-3 pl-5 text-left transition-colors hover:bg-muted"
                aria-label={label}
                onClick={() => copy(row.link)}
              >
                <LinkIcon className="size-5 shrink-0 text-muted-foreground" />
                <RowText title={title} subtitle={subtitle} />
              </button>
              <Button
                variant="ghost"
                size="icon"
                className="size-11 shrink-0 text-destructive"
                aria-label="Delete link"
                onClick={() => setRemoving(row)}
              >
                <Trash2Icon />
              </Button>
            </div>
          )
        })}
      </Group>
      <ConfirmDestructive
        open={Boolean(removing)}
        onOpenChange={(next) => !next && setRemoving(undefined)}
        title="Delete this link?"
        description="Anyone who has it can no longer open the mission."
        confirmLabel="Delete"
        onConfirm={async () => {
          if (removing) await deleteShare(removing)
          setRemoving(undefined)
        }}
      />
    </>
  )
}

/** Every link the account made, opened from Research's header. */
export function SharedLinksSheet({
  links,
  open,
  onOpenChange,
}: {
  links: MissionShareRow[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Popup open={open} onOpenChange={onOpenChange}>
      <PopupContent>
        <PopupHeader>
          <PopupTitle>Shared links</PopupTitle>
        </PopupHeader>
        <div
          data-shared-links
          className="flex flex-col gap-4 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
        >
          <ShareLinks links={links} titledByMission />
        </div>
      </PopupContent>
    </Popup>
  )
}
