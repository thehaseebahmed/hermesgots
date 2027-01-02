/**
 * How a host is linked, wherever the app asks for one. On the form's API key side it also says where
 * the key comes from: the command the host's computer runs. First run and the New bot sheet draw it.
 */
import { useEffect, useState, type ReactNode } from "react"
import { CheckIcon, CopyIcon } from "lucide-react"

import { LinkHostForm } from "@/components/link-host-form"
import { isDesktop } from "@/lib/desktop"
import { useHover } from "@/lib/media"
import type { LinkState } from "@/lib/setup-threads"
import { play } from "@/lib/sounds"
import { tell } from "@/lib/tell"

/** Flip to true once @hermesgots/cli is published to npm, so the `gots link` row shows. */
// oxlint-disable-next-line react/only-export-components
export const SHOW_GOTS_CLI_LINK = false

const LINK_COMMANDS = [
  { label: "Hermes", command: "hermes gots link", cli: false },
  { label: "Gots CLI", command: "gots link", cli: true },
] as const

export function LinkStep({
  showGotsCli = SHOW_GOTS_CLI_LINK,
  onCopied,
  onState,
  form,
}: {
  showGotsCli?: boolean
  onCopied?: () => void
  onState?: (state: LinkState) => void
  /** Stands in for the form that links for real, in a story. */
  form?: (keyHelp: ReactNode) => ReactNode
}) {
  const commands = LINK_COMMANDS.filter(({ cli }) => showGotsCli || !cli)
  // A computer has no camera to scan with, but it can paste the link the command prints. Its mouse
  // tells it from a tablet, which can be just as wide.
  const pastes = useHover() || isDesktop()
  const keyHelp = (
    <>
      <div className="overflow-hidden rounded-[18px] bg-terminal font-mono text-terminal-foreground ring-1 ring-terminal-foreground/15 ring-inset">
        {commands.map(({ label, command }, index) => (
          <Command
            key={command}
            label={commands.length > 1 ? label : undefined}
            command={command}
            line={index > 0}
            onCopied={onCopied}
          />
        ))}
      </div>
      <p className="m-0 text-sm leading-[1.4] text-muted-foreground">
        {pastes
          ? "Run it on your computer, then paste the link it prints."
          : "Run it on your computer, then scan the code it prints with your camera."}
      </p>
    </>
  )
  return form ? form(keyHelp) : <LinkHostForm keyHelp={keyHelp} onState={onState} />
}

function Command({
  label,
  command,
  line,
  onCopied,
}: {
  label?: string
  command: string
  line: boolean
  onCopied?: () => void
}) {
  const [copied, setCopied] = useState(0)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(0), 1500)
    return () => window.clearTimeout(timer)
  }, [copied])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command)
      play("copy")
      setCopied((n) => n + 1)
      onCopied?.()
    } catch {
      tell.error("Couldn’t copy it.")
    }
  }
  return (
    <button
      type="button"
      aria-label={`Copy ${command}`}
      data-sound="none"
      onClick={() => void copy()}
      className={`flex h-14 w-full items-center gap-3 pr-2 pl-4 text-left text-[13px] whitespace-nowrap ${line ? "border-t border-terminal-foreground/15" : ""}`}
    >
      <span className="min-w-0 flex-1 truncate">
        {label && (
          <span className="block font-sans text-[11px] font-medium text-terminal-muted">
            {label}
          </span>
        )}
        <span className="text-terminal-prompt">$</span> {command}
      </span>
      <span className="flex size-11 items-center justify-center" aria-hidden>
        {copied ? (
          <CheckIcon className="setup-tick size-[18px] text-terminal-prompt" strokeWidth={2.6} />
        ) : (
          <CopyIcon className="size-[18px]" />
        )}
      </span>
      <span role="status" className="sr-only">
        {copied ? "Copied" : ""}
      </span>
    </button>
  )
}
