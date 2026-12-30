/**
 * Settings › This device › Updates, in the Mac and Android apps: which builds the app updates itself
 * to — Stable, the releases, or Latest, every merge to main (ADR 0311, ADR 0360). A `SettingsRow`
 * with the channel in a ghost-pill dropdown at its end rather than a value that drills into a picker
 * sheet: the owner's choice for two options.
 * Beside it, a button checks the picked channel at once and downloads what it finds, after which the
 * app asks to restart on a Mac or opens the phone's installer on Android. Nothing shows where there
 * is no channel to pick: a browser, or a Mac build made without the updater's key.
 */
import { Capacitor } from "@capacitor/core"
import { ChevronDownIcon, DownloadIcon, RefreshCwIcon } from "lucide-react"
import { useEffect, useState } from "react"

import { SettingsRow } from "@/components/profile-parts"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { checkForUpdate, setUpdateChannel, updateChannel, type UpdateChannel } from "@/lib/updates"
import { tell } from "@/lib/tell"

const CHANNELS: { id: UpdateChannel; title: string; sub: string }[] = [
  { id: "stable", title: "Stable", sub: "Each release" },
  { id: "latest", title: "Latest", sub: "Every change, as it merges" },
]

const isChannel = (value: unknown): value is UpdateChannel =>
  CHANNELS.some((one) => one.id === value)

export function UpdateChannelRow({
  read = updateChannel,
  write = setUpdateChannel,
  check = checkForUpdate,
  phone = Capacitor.isNativePlatform(),
}: {
  read?: () => Promise<UpdateChannel | undefined>
  write?: (channel: UpdateChannel) => Promise<void>
  check?: () => Promise<string | undefined>
  phone?: boolean
}) {
  const [channel, setChannel] = useState<UpdateChannel>()
  const [checking, setChecking] = useState(false)
  useEffect(() => {
    let live = true
    void read().then((found) => live && setChannel(found))
    return () => {
      live = false
    }
  }, [read])
  if (!channel) return null
  const pick = (id: unknown) => {
    if (!isChannel(id) || id === channel) return
    write(id).then(
      () => setChannel(id),
      () => tell.error("Couldn't change that"),
    )
  }
  const checkNow = () => {
    if (checking) return
    setChecking(true)
    check()
      .then(
        (version) => !version && tell("Up to date", "success"),
        () => tell.error("Couldn't check for updates"),
      )
      .finally(() => setChecking(false))
  }
  const title = CHANNELS.find((one) => one.id === channel)?.title
  return (
    <SettingsRow
      icon={DownloadIcon}
      title="Updates"
      sub={phone ? "Which builds this phone installs" : "Which builds this Mac installs"}
      end={
        <span className="flex shrink-0 items-center">
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`Update channel: ${title}`}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium whitespace-nowrap text-(--hub-fg) hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {title}
              <ChevronDownIcon className="size-4 text-muted-foreground" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuRadioGroup value={channel} onValueChange={pick}>
                {CHANNELS.map((one) => (
                  <DropdownMenuRadioItem key={one.id} value={one.id} closeOnClick>
                    <span className="flex flex-col">
                      <span>{one.title}</span>
                      <span className="text-xs text-muted-foreground">{one.sub}</span>
                    </span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <button
            type="button"
            aria-label={checking ? "Checking for updates" : "Check for updates"}
            aria-busy={checking}
            data-sound="refresh"
            onClick={checkNow}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <RefreshCwIcon
              className={checking ? "size-4 motion-safe:animate-spin" : "size-4"}
              aria-hidden
            />
          </button>
        </span>
      }
    />
  )
}
