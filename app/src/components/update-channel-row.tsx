/**
 * Settings › This device › Updates, in the Mac and Android apps: which builds the app updates itself
 * to — Stable, the releases, or Latest, every merge to main (ADR 0311, ADR 0360). A `SettingsRow`
 * with a ghost-pill trigger at its end: a phone raises a bottom sheet of radio rows, and wider
 * screens drop the two channels as a menu (exception E13).
 * Beside it, a button checks the picked channel at once and downloads what it finds, after which the
 * app asks to restart on a Mac or opens the phone's installer on Android. Nothing shows where there
 * is no channel to pick: a browser, or a Mac build made without the updater's key.
 */
import { CheckIcon, ChevronDownIcon, DownloadIcon, RefreshCwIcon } from "lucide-react"
import { useEffect, useState } from "react"

import { Presence } from "@/components/presence"
import { SettingsRow } from "@/components/profile-parts"
import { useDevice } from "@/components/responsive"
import { BottomSheet } from "@/components/sheets"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { isNative } from "@/lib/platform"
import { tell } from "@/lib/tell"
import { checkForUpdate, setUpdateChannel, updateChannel, type UpdateChannel } from "@/lib/updates"
import { cn } from "@/lib/utils"

const CHANNELS: { id: UpdateChannel; title: string; sub: string }[] = [
  { id: "stable", title: "Stable", sub: "Each release" },
  { id: "latest", title: "Latest", sub: "Every change, as it merges" },
]

const isChannel = (value: unknown): value is UpdateChannel =>
  CHANNELS.some((one) => one.id === value)

const TRIGGER_CLASS =
  "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium whitespace-nowrap text-(--hub-fg) hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"

export function UpdateChannelRow({
  read = updateChannel,
  write = setUpdateChannel,
  check = checkForUpdate,
  phone = isNative(),
}: {
  read?: () => Promise<UpdateChannel | undefined>
  write?: (channel: UpdateChannel) => Promise<void>
  check?: () => Promise<string | undefined>
  phone?: boolean
}) {
  const device = useDevice()
  const onPhone = device === "phone"
  const [channel, setChannel] = useState<UpdateChannel>()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [checking, setChecking] = useState(false)
  useEffect(() => {
    let live = true
    void read().then((found) => live && setChannel(found))
    return () => {
      live = false
    }
  }, [read])
  useEffect(() => {
    if (!onPhone) setPickerOpen(false)
  }, [onPhone])
  if (!channel) return null
  const pick = (id: unknown) => {
    setPickerOpen(false)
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
    <>
      <SettingsRow
        icon={DownloadIcon}
        title="Updates"
        sub={phone ? "Which builds this phone installs" : "Which builds this Mac installs"}
        end={
          <span className="flex shrink-0 items-center">
            {onPhone ? (
              <button
                type="button"
                aria-label={`Update channel: ${title}`}
                aria-haspopup="dialog"
                aria-expanded={pickerOpen}
                onClick={() => setPickerOpen(true)}
                className={TRIGGER_CLASS}
              >
                {title}
                <ChevronDownIcon className="size-4 text-muted-foreground" aria-hidden />
              </button>
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label={`Update channel: ${title}`}
                  className={TRIGGER_CLASS}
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
            )}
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
      <Presence>
        {onPhone && pickerOpen && (
          <BottomSheet label="Update channel" onClose={() => setPickerOpen(false)}>
            <p className="px-2 pb-1 font-semibold">Update channel</p>
            <div role="radiogroup" aria-label="Update channel" className="flex flex-col">
              {CHANNELS.map((one) => (
                <button
                  key={one.id}
                  type="button"
                  role="radio"
                  aria-checked={one.id === channel}
                  onClick={() => pick(one.id)}
                  className="flex min-h-[60px] items-center gap-3 rounded-2xl px-3 py-2 text-left hover:bg-accent"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block">{one.title}</span>
                    <span className="block text-[13px] text-muted-foreground">{one.sub}</span>
                  </span>
                  <CheckIcon
                    className={cn(
                      "size-5 shrink-0 text-(--hub-fg)",
                      one.id !== channel && "invisible",
                    )}
                    aria-hidden
                  />
                </button>
              ))}
            </div>
          </BottomSheet>
        )}
      </Presence>
    </>
  )
}
