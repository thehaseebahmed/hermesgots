import { ArrowDownToLineIcon, CheckIcon, LoaderCircleIcon, RotateCwIcon } from "lucide-react"

import { formatBytes } from "@/lib/attachment-caps"
import type { MarketJob } from "@/lib/market-host"
import type { Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { FloatButton } from "./float-button"
import type { MarketItem } from "./market-item"
import { ItemIcon, RowGrid } from "./market-parts"
import { Button } from "./ui/button"
import { Skeleton } from "./skeleton"

export interface DownloadRow {
  key: string
  item: MarketItem
  bot: Bot
  job: MarketJob
  unavailable?: boolean
  retry?: () => void
}

export function DownloadsButton({
  active,
  failed,
  onOpen,
}: {
  active: number
  failed: number
  onOpen: () => void
}) {
  return (
    <FloatButton
      className="relative"
      aria-label={
        active ? `Downloads, ${active} active` : failed ? "Downloads, failed installs" : "Downloads"
      }
      title="Downloads"
      onClick={onOpen}
    >
      <ArrowDownToLineIcon />
      {active > 0 ? (
        <span
          aria-hidden
          className="absolute -top-1 -right-1 min-w-5 rounded-full bg-foreground px-1 text-[11px] leading-5 font-semibold text-background tabular-nums"
        >
          {active}
        </span>
      ) : failed > 0 ? (
        <span
          aria-hidden
          className="absolute top-0 right-0 size-2.5 rounded-full bg-destructive ring-2 ring-background"
        />
      ) : null}
    </FloatButton>
  )
}

const PHASE_WORDS = {
  checking: "Preparing…",
  downloading: "Downloading…",
  verifying: "Verifying…",
  installing: "Installing…",
} as const

function Download({ row }: { row: DownloadRow }) {
  const { item, job, bot, unavailable, retry } = row
  const active = job.state === "adding"
  const failed = job.state === "failed"
  const data = job.download
  const measured =
    data?.phase === "downloading" && data.total !== undefined && data.received !== undefined
  const percent = measured ? Math.floor((data.received! / data.total!) * 100) : undefined
  const label =
    unavailable && active
      ? "Status unavailable"
      : active
        ? data
          ? PHASE_WORDS[data.phase]
          : "Installing…"
        : failed
          ? job.reason || "Download failed"
          : "Installed"
  return (
    <li className="flex min-h-15 min-w-0 items-start gap-3.5 py-2">
      <ItemIcon item={item} size={44} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 truncate font-medium" title={item.name}>
            {item.name}
          </div>
          {active && percent !== undefined && !unavailable && (
            <span className="shrink-0 text-sm font-medium tabular-nums">{percent}%</span>
          )}
          {!active && !failed && (
            <CheckIcon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
          )}
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-xs leading-snug text-muted-foreground">
          <CoinFace coin={bot} size={18} cue={false} />
          <span className="min-w-0 truncate" title={bot.name}>
            {bot.name}
          </span>
          {active && measured && !unavailable && (
            <span className="ml-auto shrink-0 tabular-nums">
              {formatBytes(data.received!)} / {formatBytes(data.total!)}
            </span>
          )}
        </div>
        {active && percent !== undefined && !unavailable && (
          <div
            role="progressbar"
            aria-label={`Downloading ${item.name} for ${bot.name}`}
            aria-valuenow={percent}
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full bg-(--hub) transition-[width] motion-reduce:transition-none"
              style={{ width: `${percent}%` }}
            />
          </div>
        )}
        <p
          className={`mt-1.5 flex items-center gap-1.5 text-xs wrap-anywhere ${failed ? "text-destructive" : "text-muted-foreground"}`}
        >
          {active && percent === undefined && !unavailable && (
            <LoaderCircleIcon aria-hidden className="size-3 shrink-0 motion-safe:animate-spin" />
          )}
          {label}
        </p>
      </div>
      {failed && retry && (
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          className="size-11 rounded-full"
          aria-label={`Retry ${item.name} for ${bot.name}`}
          onClick={retry}
        >
          <RotateCwIcon />
        </Button>
      )}
    </li>
  )
}

export function DownloadList({
  rows,
  loading,
  unavailable,
}: {
  rows: DownloadRow[]
  loading?: boolean
  unavailable?: boolean
}) {
  const active = rows.filter(({ job }) => job.state === "adding")
  const failed = rows.filter(({ job }) => job.state === "failed")
  const added = rows
    .filter(({ job }) => job.state === "added")
    .toSorted((a, b) => (b.job.at ?? 0) - (a.job.at ?? 0))
  const section = (title: string, entries: DownloadRow[]) =>
    entries.length > 0 && (
      <section className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">
          {title}{" "}
          <span className="ml-1 text-sm font-normal text-muted-foreground tabular-nums">
            {entries.length}
          </span>
        </h2>
        <RowGrid label={title}>
          {entries.map((row) => (
            <Download key={row.key} row={row} />
          ))}
        </RowGrid>
      </section>
    )
  return (
    <div className="flex flex-col gap-7">
      {unavailable && (
        <p role="status" className="text-sm text-muted-foreground">
          Some hosts couldn’t be reached.
        </p>
      )}
      {section("Downloading", active)}
      {section("Failed", failed)}
      {section("Recently installed", added)}
      {!rows.length &&
        (loading && !unavailable ? (
          <Skeleton count={3} label="Checking downloads" />
        ) : (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <div className="flex size-14 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <ArrowDownToLineIcon className="size-6" />
            </div>
            <p className="font-medium">{unavailable ? "Downloads unavailable" : "No downloads"}</p>
          </div>
        ))}
    </div>
  )
}
