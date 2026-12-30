/**
 * Every switched-on tool of every bot, found by name and grouped by bot, then by MCP server or
 * Built-in. A server whose tools aren't read says so, and reads them when asked.
 */
import { useState } from "react"

import type { Catalogue, Tool, ToolGroup } from "@/lib/automation-plan"
import { botOf } from "./automation-marks"
import { BOTS, type Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { INPUT, PageSheet, PillButton } from "./page-frame"
import { SheetRow } from "./sheets"
import { WorkSpinner } from "./work-marks"

export type LoadTools = (bot: string, server: string) => Promise<unknown>

/** A server whose tools aren't read or couldn't be, with the way to read them. */
export function GroupState({
  bot,
  group,
  onLoadTools,
}: {
  bot: string
  group: ToolGroup
  onLoadTools: LoadTools
}) {
  const [loading, setLoading] = useState(false)
  const { server } = group
  const load = async () => {
    setLoading(true)
    try {
      await onLoadTools(bot, server!)
    } catch {
      // The screen that reads them says why.
    } finally {
      setLoading(false)
    }
  }
  return (
    <div className="flex min-h-14 flex-wrap items-center justify-between gap-2 px-2">
      <span
        role="status"
        className={
          group.state === "failed" && !loading
            ? "min-w-0 text-sm text-destructive-ink"
            : "flex min-w-0 items-center gap-2 text-sm text-muted-foreground"
        }
      >
        {loading ? (
          <>
            <WorkSpinner className="size-4" />
            Loading tools…
          </>
        ) : group.state === "failed" ? (
          (group.reason ?? "Couldn’t read its tools")
        ) : (
          "Tools not read yet"
        )}
      </span>
      {server && (
        <PillButton size={44} disabled={loading} label={`Load tools from ${server}`} onClick={load}>
          Load tools
        </PillButton>
      )}
    </div>
  )
}

export function ToolPicker({
  tools,
  bots = BOTS,
  onPick,
  onLoadTools,
  onClose,
}: {
  /** Nothing while the host's list is being read. */
  tools?: Catalogue
  bots?: Bot[]
  onPick: (bot: string, group: ToolGroup, tool: Tool) => void
  onLoadTools: LoadTools
  onClose: () => void
}) {
  const [query, setQuery] = useState("")
  const words = query.trim().toLowerCase()
  const has = (...texts: string[]) => texts.some((t) => t.toLowerCase().includes(words))
  const found = (tools?.bots ?? []).flatMap((b) => {
    const groups = b.groups.flatMap((g) => {
      if (has(b.name, g.label)) return [g]
      const matched = g.tools.filter((t) => has(t.name, t.description))
      return matched.length ? [{ ...g, tools: matched }] : []
    })
    return groups.length ? [{ ...b, groups }] : []
  })
  return (
    <PageSheet title="Pick a tool" onClose={onClose}>
      <input
        aria-label="Search tools"
        type="search"
        placeholder="Search tools"
        className={INPUT}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {!tools ? (
        <p className="text-muted-foreground">Reading tools…</p>
      ) : (
        found.length === 0 && <p className="text-muted-foreground">No tool matches.</p>
      )}
      {found.map((b) => (
        <section key={b.bot} aria-label={b.name} className="flex flex-col gap-2">
          <h3 className="flex items-center gap-2 font-semibold">
            <CoinFace coin={botOf(bots, b.bot)} size={28} />
            {b.name}
          </h3>
          {b.groups.map((g) => (
            <div key={`${g.source}:${g.server ?? ""}`} className="flex flex-col">
              <h4 className="px-2 text-sm font-medium text-muted-foreground">
                {g.label}
                {g.source === "mcp" && " · MCP server"}
              </h4>
              {g.state === "ready" ? (
                g.tools.map((t) => (
                  <SheetRow
                    key={t.name}
                    title={t.name}
                    sub={t.description}
                    onClick={() => onPick(b.bot, g, t)}
                  />
                ))
              ) : (
                <GroupState bot={b.bot} group={g} onLoadTools={onLoadTools} />
              )}
            </div>
          ))}
        </section>
      ))}
    </PageSheet>
  )
}
