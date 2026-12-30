/**
 * Usage (`docs/specs/usage.md`): what every provider account the bots run on has left, in one place.
 * Each account is a tank with its bots afloat in it, and the week ahead is a track you drag to see
 * which of them run dry. Every limit a provider reports is listed under the tanks on a phone, and in
 * the picked tank's card on a wide screen.
 */
import { useEffect, useMemo, useRef, useState } from "react"
import { ArrowLeftIcon, RefreshCwIcon } from "lucide-react"

import {
  accountAt,
  accountStanding,
  backWords,
  byNeed,
  calledOf,
  canLookAhead,
  leftOf,
  outPlans,
  whenWords,
  paceOf,
  seatsOf,
  silentLine,
  tankWindow,
  usageLead,
  withTags,
  type UsageAccount,
} from "@/lib/provider-usage"
import { cn } from "@/lib/utils"
import { BOTS, botById } from "./bots"
import { FloatButton } from "./float-button"
import { TODAY as TODAY_THREADS } from "./menu-data"
import { HeadAction, PageFrame, PillButton } from "./page-frame"
import { PhoneMenuDrawer } from "./phone-drawer"
import { Presence } from "./presence"
import { ProviderMark } from "./provider-marks"
import { useDevice } from "./responsive"
import { BotCard, SidebarFoot, ThreadGroups } from "./sidebar"
import {
  FALLBACKS,
  HOME,
  LATER,
  LOGINS,
  MANY,
  NOW,
  SILENT,
  SPENT,
  TODAY,
  UNREAD,
} from "./usage-data"
import { AccountLimits, LEFT_INK, WeekAhead } from "./usage-parts"
import { OutPlans } from "./usage-plan"
import { tintStyle, UsageTank } from "./usage-tank"
import { useWeek } from "./use-week"
import { LeadLine } from "./work-marks"

export type UsageStart =
  | "home"
  | "ahead"
  | "logins"
  | "menu"
  | "today"
  | "spent"
  | "unread"
  | "loading"
  | "empty"
  | "later"
  | "many"

const SEEDS: Record<UsageStart, UsageAccount[]> = {
  home: HOME,
  ahead: HOME,
  logins: LOGINS,
  menu: HOME,
  today: TODAY,
  spent: SPENT,
  unread: UNREAD,
  loading: TODAY,
  empty: [],
  later: LATER,
  many: MANY,
}

/** How long the prototype's refresh takes, about what a host asking its providers does. */
const REFRESH_MS = 900
/** Where the look ahead opens: two days on, while Codex is empty. */
const AHEAD_START = 48 * 3_600_000
/** The most accounts drawn at full size; past it they are drawn smaller. */
const FEW = 5
/** The most accounts shown before the rest are asked for: the ones that need a look first. */
const SHOWN = 10

export function UsageScreen({ start = "home" }: { start?: UsageStart }) {
  const phone = useDevice() === "phone"
  // Ordered by how they stand now, so no tank changes place while the week is dragged.
  const accounts = useMemo(
    () =>
      byNeed(
        withTags(SEEDS[start], (id) => botById(id).name),
        NOW,
      ),
    [start],
  )
  const many = accounts.length > FEW
  const [all, setAll] = useState(false)
  const shown = all ? accounts : accounts.slice(0, SHOWN)
  const [selected, setSelected] = useState(accounts[0]?.id)
  const [at, setAt] = useState(start === "ahead" ? NOW + AHEAD_START : NOW)
  const [menu, setMenu] = useState(start === "menu")
  const [reading, setReading] = useState(start === "loading")
  const [splash, setSplash] = useState<{ id?: string; n: number }>({ n: 0 })
  const timer = useRef<number>(undefined)
  const limits = useRef<HTMLDivElement>(null)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const refresh = () => {
    setReading(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      setReading(false)
      setSplash(({ n }) => ({ n: n + 1 }))
    }, REFRESH_MS)
  }
  const show = (id: string) => {
    setSelected(id)
    setSplash(({ n }) => ({ id, n: n + 1 }))
    const section = limits.current?.querySelector(`[data-account="${id}"]`)
    section?.scrollIntoView?.({ behavior: "smooth", block: "nearest" })
  }

  // The first read has no numbers to stand on; a later one keeps what it had until the new ones come.
  const waiting = start === "loading"
  // One bot's accounts need no bot named on each.
  const showBots = new Set(accounts.flatMap((account) => account.bots)).size > 1
  const then = accounts.map((account) => accountAt(account, NOW, at))
  const seats = seatsOf(then, FALLBACKS)
  const plans = waiting ? [] : outPlans(accounts, FALLBACKS, NOW)
  const lead = waiting ? [] : usageLead(then, at)
  const silent = silentLine(
    SILENT.filter((name) => !accounts.some((account) => account.name === name)),
  )
  const usage = { current: true }
  // A full row shares the width; a shorter one keeps its tanks to a tank's shape.
  const row = !phone && many ? SHOWN : FEW
  const widest = accounts.length >= FEW ? "1fr" : phone ? "88px" : "150px"
  const columns = {
    gridTemplateColumns: `repeat(${Math.min(row, accounts.length)}, minmax(0, ${widest}))`,
  }

  // Under the thumb on a phone; over the tanks on a wide screen, where the picked one's card is below.
  const week = useWeek(NOW, at, setAt)
  const track = !waiting && canLookAhead(accounts) && <WeekAhead accounts={accounts} week={week} />
  const opened = then.find((account) => account.id === selected)

  return (
    <PageFrame
      usage={usage}
      over={
        <Presence>
          {phone && menu && (
            <PhoneMenuDrawer onClose={() => setMenu(false)}>
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-3">
                <BotCard bot={BOTS[0]} />
                <ThreadGroups groups={TODAY_THREADS} />
              </div>
              <SidebarFoot usage={{ ...usage, onOpen: () => setMenu(false) }} />
            </PhoneMenuDrawer>
          )}
        </Presence>
      }
    >
      <main
        className={cn(
          "mx-auto flex w-full flex-col pb-10",
          phone
            ? "max-w-[600px] gap-5 px-4 pt-[max(0.5rem,var(--safe-top))]"
            : "max-w-[880px] gap-6 px-7 pt-5",
        )}
      >
        <header className="flex min-h-14 items-center gap-2">
          {phone && (
            <FloatButton aria-label="Back">
              <ArrowLeftIcon />
            </FloatButton>
          )}
          <h1 className="min-w-0 flex-1 truncate px-1 text-[26px] leading-tight font-semibold tracking-tight">
            Usage
          </h1>
          {accounts.length > 0 && (
            <HeadAction icon={RefreshCwIcon} label="Refresh usage" spin={reading} onClick={refresh}>
              Refresh
            </HeadAction>
          )}
        </header>
        {accounts.length === 0 ? (
          <div className="flex flex-col items-center gap-2 pt-10" style={tintStyle("empty")}>
            <span className="w-24">
              <UsageTank left={0} standing="room" bots={["hermes"]} height={132} coin={48} />
            </span>
            <p className="mt-4 max-w-[30ch] text-center text-[15px] text-pretty text-muted-foreground">
              Sign in to a provider that reports usage, like Claude or Codex.
            </p>
            <PillButton dark size={44} className="mt-3">
              Add a provider
            </PillButton>
          </div>
        ) : (
          <>
            {lead.length > 0 && (
              <LeadLine
                // On a phone two lines are held open, so what is under them doesn't jump in a drag.
                className={cn(
                  "px-1 text-xl leading-snug font-semibold tracking-tight text-pretty text-foreground",
                  phone && "min-h-[2lh]",
                )}
                parts={lead.map(({ t, out }) => ({ t, tone: out ? "danger" : undefined }))}
              />
            )}
            {!phone && track}
            <div className={cn("grid gap-x-2", many ? "gap-y-4" : "gap-y-5")} style={columns}>
              {then.slice(0, shown.length).map((account) => (
                <button
                  key={account.id}
                  type="button"
                  aria-label={`Show ${calledOf(account)}’s limits`}
                  aria-pressed={phone ? undefined : selected === account.id}
                  onClick={() => show(account.id)}
                  className={cn(
                    "self-start rounded-3xl outline-none focus-visible:ring-3 focus-visible:ring-ring",
                    !phone && "p-1.5 pt-2.5 pb-3",
                    !phone && (selected === account.id ? "bg-accent" : "hover:bg-accent/50"),
                  )}
                >
                  <AccountTank
                    account={account}
                    at={at}
                    bots={seats[account.id]}
                    phone={phone}
                    many={many}
                    waiting={waiting}
                    splash={splash.id && splash.id !== account.id ? 0 : splash.n}
                  />
                </button>
              ))}
            </div>
            {shown.length < accounts.length && (
              <PillButton size={44} onClick={() => setAll(true)} className="self-center">
                Show {accounts.length - shown.length} more
              </PillButton>
            )}
            {!waiting && !phone && opened && (
              <div className="rounded-2xl bg-card p-5 ring-1 ring-border">
                <AccountLimits
                  account={opened}
                  now={at}
                  showBots={showBots}
                  wide
                  onRetry={refresh}
                />
              </div>
            )}
            {plans.length > 0 && <OutPlans plans={plans} now={NOW} />}
            {phone && track}
            {phone && !waiting && (
              <div ref={limits} className="flex flex-col divide-y divide-border px-1">
                {then.slice(0, shown.length).map((account) => (
                  <div key={account.id} className="py-5">
                    <AccountLimits
                      account={account}
                      now={at}
                      showBots={showBots}
                      onRetry={refresh}
                    />
                  </div>
                ))}
              </div>
            )}
            {!waiting && (
              <p className="px-1 text-[13px] text-muted-foreground">
                Updated {whenWords(NOW, NOW)}. {silent}
              </p>
            )}
          </>
        )}
      </main>
    </PageFrame>
  )
}

/** An account's tank with what is left under it: a percent, a balance, or nothing it could read. */
function AccountTank({
  account,
  at,
  bots,
  phone,
  many,
  waiting,
  splash,
}: {
  account: UsageAccount
  at: number
  /** The bots in it at that moment. */
  bots: string[]
  phone: boolean
  many: boolean
  waiting: boolean
  splash: number
}) {
  const window = waiting ? undefined : tankWindow(account)
  const standing = waiting ? "unread" : accountStanding(account)
  const left = window && leftOf(window)
  const amount = left !== undefined ? `${left}%` : waiting ? "" : (account.facts[0]?.value ?? "–")
  return (
    <span
      className="flex flex-col items-center gap-2"
      style={tintStyle(account.provider, account.twin)}
    >
      <ProviderMark slug={account.provider} name={account.name} className="size-5 shrink-0" />
      <UsageTank
        left={left}
        evenLeft={window && paceOf(window, at)?.evenLeft}
        standing={standing}
        bots={bots}
        height={phone ? (many ? 108 : 176) : 188}
        coin={phone ? (many ? 30 : 38) : many ? 42 : 50}
        back={waiting ? undefined : backWords(account, at)}
        splash={splash}
        waiting={waiting}
      />
      <span className="flex w-full flex-col items-center text-center">
        <span
          className={cn(
            phone || many ? "text-xl" : "text-2xl",
            "leading-tight font-semibold tracking-tight tabular-nums",
            standing !== "unread" && LEFT_INK[standing],
          )}
        >
          {amount}
        </span>
        <span
          className={cn(
            "line-clamp-2 leading-tight font-medium",
            phone || many ? "text-[11px]" : "text-[13px]",
          )}
        >
          {account.name}
        </span>
        {account.tag && (
          <span className="w-full truncate text-[11px] leading-tight text-muted-foreground">
            {account.tag}
          </span>
        )}
      </span>
    </span>
  )
}
