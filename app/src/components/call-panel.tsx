/**
 * A command, whole: what ran and everything it printed, with where it ran under its title. In a reply's work a command is
 * a card of a set height, a peek at its first line and its last lines of output; one tap opens it
 * here, in the Previewer's frame: a sheet on a phone that leaves the top of the chat showing, a panel
 * at the right edge from 1024 px.
 */
import { SquareTerminalIcon, XIcon } from "lucide-react"
import { createContext, useContext, useState, type ReactNode } from "react"

import { exitOf, linesOf, MAX_LINES } from "@/chat-next/steps"
import type { Step } from "@/chat-next/rows"
import { Presence } from "./presence"
import { PanelFrame, RoundButton } from "./previewer"
import { useDevice } from "./responsive"
import { StepNotes } from "./step-notes"

/** On a phone a long command shows this many lines, with the rest a tap away. */
const CLAMP = 6

/** Opens a command whole, where a screen holds the panel; without one a command's card opens in place. */
const OpenCall = createContext<((step: Step) => void) | undefined>(undefined)

// oxlint-disable-next-line react/only-export-components
export const useOpenCall = () => useContext(OpenCall)

/**
 * The panel for a screen to hold: `wrap` goes around the chat whose commands open in it, `node`
 * where the screen draws its sheets. `start` opens one as the screen first draws, as a story does.
 * `onOpen` runs as a command opens, so the screen can close the Previewer: one sheet at a time.
 */
// oxlint-disable-next-line react/only-export-components
export function useCallPanel({ start, onOpen }: { start?: Step; onOpen?: () => void } = {}) {
  const [call, setCall] = useState<Step | undefined>(start)
  const open = (step: Step) => {
    onOpen?.()
    setCall(step)
  }
  return {
    wrap: (children: ReactNode) => <OpenCall.Provider value={open}>{children}</OpenCall.Provider>,
    close: () => setCall(undefined),
    node: (
      <Presence>{call && <CallPanel step={call} onClose={() => setCall(undefined)} />}</Presence>
    ),
  }
}

export function CallPanel({ step, onClose }: { step: Step; onClose: () => void }) {
  const lines = linesOf(step.input ?? "")
  const out = step.output ?? []
  const exit = exitOf(step)
  return (
    <PanelFrame label="Terminal" onClose={onClose}>
      <header className="flex shrink-0 items-center gap-3 px-4 pt-3 pb-3">
        <span
          aria-hidden
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-terminal text-terminal-foreground"
        >
          <SquareTerminalIcon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">Terminal</p>
          {step.dir ? (
            // The folder it ran in, cut from the start so its last folders stay in view.
            <p
              title={step.dir}
              className="truncate text-left font-mono text-xs text-muted-foreground [direction:rtl]"
            >
              {`\u200e${step.dir}\u200e`}
            </p>
          ) : (
            <p className="truncate text-xs text-muted-foreground">{step.t}</p>
          )}
        </div>
        <RoundButton label="Close" onClick={onClose} icon={XIcon} />
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 pb-[max(1.25rem,var(--safe-bottom))]">
        {lines.length > 0 && (
          <Part title="Command" count={lines.length}>
            <CommandText lines={lines} />
          </Part>
        )}
        {!step.running && (
          <Part
            title="Output"
            count={out.length}
            last={out.length >= MAX_LINES}
            end={
              exit && (
                <span className="text-xs font-semibold whitespace-nowrap text-destructive-ink">
                  {exit}
                </span>
              )
            }
          >
            {out.length > 0 ? (
              <Output lines={out} numbered={out.length < MAX_LINES} />
            ) : (
              !(step.failed && step.error) &&
              !step.trimmed && <p className="m-0 text-sm text-muted-foreground">No output</p>
            )}
            <StepNotes step={step} expanded />
          </Part>
        )}
      </div>
    </PanelFrame>
  )
}

/** One of the panel's parts: its name, how many lines it holds, then the part itself. */
function Part({
  title,
  count,
  last,
  end,
  children,
}: {
  title: string
  count?: number
  /** The lines are the last of more than the step kept. */
  last?: boolean
  end?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="m-0 flex items-center gap-2 text-xs font-semibold text-muted-foreground">
        <span className="min-w-0 flex-1 truncate">
          {title}
          {count !== undefined && count > 1 && (
            <span className="font-normal">
              {" "}
              · {last ? "last " : ""}
              {count} lines
            </span>
          )}
        </span>
        {end}
      </h3>
      {children}
    </section>
  )
}

/** What ran, in bold on the dark of a terminal. A long one stops at six lines on a phone. */
function CommandText({ lines }: { lines: string[] }) {
  const phone = useDevice() === "phone"
  const [all, setAll] = useState(false)
  const cut = phone && !all && lines.length > CLAMP
  return (
    <>
      <pre className="m-0 rounded-xl bg-terminal px-3 py-2.5 font-mono text-[13px] leading-5 font-semibold break-words whitespace-pre-wrap text-terminal-foreground">
        <span aria-hidden className="text-terminal-prompt">
          ${" "}
        </span>
        {(cut ? lines.slice(0, CLAMP) : lines).join("\n")}
      </pre>
      {cut && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="-my-1 h-11 self-start rounded-full bg-muted px-4 text-sm font-medium whitespace-nowrap hover:bg-accent"
        >
          Show all {lines.length} lines
        </button>
      )}
    </>
  )
}

/**
 * Everything it printed, wrapped rather than scrolled sideways, each line numbered unless the step
 * kept only the last of them.
 */
function Output({ lines, numbered }: { lines: string[]; numbered: boolean }) {
  const wide = String(lines.length).length
  return (
    <div
      role="group"
      aria-label="Output"
      className="rounded-xl bg-terminal py-2.5 font-mono text-xs leading-5 text-terminal-foreground"
    >
      {lines.map((text, i) => (
        <span key={i} className="flex gap-3 px-3">
          {numbered && (
            <span
              aria-hidden
              style={{ width: `${wide}ch` }}
              className="shrink-0 text-right text-terminal-muted select-none"
            >
              {i + 1}
            </span>
          )}
          <span className="min-w-0 flex-1 break-words whitespace-pre-wrap opacity-85">
            {text || " "}
          </span>
        </span>
      ))}
    </div>
  )
}
