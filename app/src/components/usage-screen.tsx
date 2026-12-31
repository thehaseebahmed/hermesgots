/**
 * Usage (`docs/specs/usage.md`): what every provider account the bots run on has left, in one place.
 * Each account is a tank with its bots afloat in it, and the week ahead is a track you drag to see
 * which of them run dry. Every limit a provider reports is listed under the tanks on a phone, and in
 * the picked tank's card on a wide screen.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ArrowLeftIcon, RefreshCwIcon } from "lucide-react"

import {
  USAGE_PROVIDERS,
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
  usageProviderName,
  withTags,
  type Fallbacks,
  type UsageAccount,
} from "@/lib/provider-usage"
import { cn } from "@/lib/utils"
import { BOTS, botById, type Bot } from "./bots"
import { FloatButton } from "./float-button"
import { TODAY as TODAY_THREADS } from "./menu-data"
import { HeadAction, PageFrame, PillButton } from "./page-frame"
import { PhoneMenuDrawer } from "./phone-drawer"
import { Presence } from "./presence"
import { ProviderMark } from "./provider-marks"
import { useDevice } from "./responsive"
import { BotCard, SearchGhost, SidebarFoot, ThreadGroups } from "./sidebar"
import {
  FALLBACKS,
  HOME,
  LATER,
  LOGINS,
  MANY,
  NOW,
  SILENT,
  SPENT,
  PARTIAL,
  TODAY,
  UNREAD,
} from "./usage-data"
import { AccountLimits, LEFT_INK, WeekAhead } from "./usage-parts"
import { OutPlans } from "./usage-plan"
import { tintStyle, UsageTank } from "./usage-tank"
import { useWeek } from "./use-week"

export type UsageStart =
  | "home"
  | "ahead"
  | "logins"
  | "menu"
  | "today"
  | "few"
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
  few: PARTIAL,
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

export interface UsageBoardProps {
  accounts: UsageAccount[]
  now: number
  /** The first read is still on its way: accounts are names with dashed, empty tanks. */
  waiting?: boolean
  /** Providers set up on the host that reported nothing, named at the foot. */
  silent?: string
  /** Providers Hermes reads usage for, drawn greyed out when they have no account. */
  offered?: readonly string[]
  /** Opens the bot's Providers settings for a provider that is not set up. */
  onSetUpProvider?: (provider: string) => void
  /** The bots' fallback accounts, by bot id. */
  fallbacks?: Fallbacks
  /** Resolves a bot's id to the face its tank draws; the sample bots where left out. */
  botOf?: (id: string) => Bot
  /** The bot a tank shows in the empty screen where there are no accounts yet. */
  emptyBot?: string
  /** A moment in the week ahead to open on, as the prototype's ahead frame does. */
  initialAt?: number
  /** When these numbers were read; the moment drawn where left out. */
  updatedAt?: number
  /** Reads the accounts again; answers false when the new numbers did not land. */
  onRefresh?: () => Promise<boolean | void> | boolean | void
  onBack?: () => void
  onAddProvider?: () => void
  /** The screen's own gutters and top padding; off inside the hub's scrolling column. */
  padded?: boolean
  phone: boolean
}

/**
 * The Usage screen itself, without its story frame: the header, the tanks, the week ahead, every
 * limit and the refreshed foot. The live place and the Screens story share it, so a change to one
 * is a change to both.
 */
export function UsageBoard({
  accounts: listed,
  now,
  waiting = false,
  silent = "",
  offered = [],
  onSetUpProvider,
  fallbacks = {},
  botOf = botById,
  emptyBot = "hermes",
  initialAt,
  updatedAt,
  onRefresh,
  onBack,
  onAddProvider,
  padded = true,
  phone,
}: UsageBoardProps) {
  // Ordered by how they stand now, so no tank changes place while the week is dragged.
  const accounts = useMemo(
    () =>
      byNeed(
        withTags(listed, (id) => botOf(id).name),
        now,
      ),
    [listed, now, botOf],
  )
  const many = accounts.length > FEW
  const missing = waiting
    ? []
    : offered.filter((provider) => !accounts.some((account) => account.provider === provider))
  const [all, setAll] = useState(false)
  const shown = all ? accounts : accounts.slice(0, SHOWN)
  const [picked, setPicked] = useState<string>()
  const selected = accounts.find((account) => account.id === picked)?.id ?? accounts[0]?.id
  const [pickedAt, setPickedAt] = useState<number | undefined>(() =>
    initialAt !== undefined && initialAt > now ? initialAt : undefined,
  )
  const at = pickedAt ?? now
  const [splash, setSplash] = useState<{ id?: string; n: number }>({ n: 0 })
  const [reading, setReading] = useState(false)
  const limits = useRef<HTMLDivElement>(null)
  const live = useRef(true)
  useEffect(
    () => () => {
      live.current = false
    },
    [],
  )

  const refresh = async () => {
    if (reading || !onRefresh) return
    setReading(true)
    try {
      const landed = await onRefresh()
      if (live.current && landed !== false) setSplash(({ n }) => ({ n: n + 1 }))
    } finally {
      if (live.current) setReading(false)
    }
  }
  const show = (id: string) => {
    setPicked(id)
    setSplash(({ n }) => ({ n: n + 1 }))
    const section = limits.current?.querySelector(`[data-account="${id}"]`)
    section?.scrollIntoView?.({ behavior: "smooth", block: "nearest" })
  }

  // The first read has no numbers to stand on; a later one keeps what it had until the new ones come.
  const showBots = new Set(accounts.flatMap((account) => account.bots)).size > 1
  const then = accounts.map((account) => accountAt(account, now, at))
  const seats = seatsOf(then, fallbacks)
  const plans = waiting ? [] : outPlans(accounts, fallbacks, now)
  // Tanks keep one width per layout and wrap into as many columns as the row holds.
  const columns = {
    gridTemplateColumns: `repeat(auto-fill, ${phone ? 65 : 88}px)`,
  }

  // Under the thumb on a phone; over the tanks on a wide screen, where the picked one's card is below.
  const move = useCallback((next: number) => setPickedAt(next <= now ? undefined : next), [now])
  const week = useWeek(now, at, move)
  const track = !waiting && canLookAhead(accounts) && <WeekAhead accounts={accounts} week={week} />
  const opened = then.find((account) => account.id === selected)

  return (
    <div
      className={cn(
        "mx-auto flex w-full flex-col pb-10",
        padded
          ? phone
            ? "max-w-[600px] gap-5 px-4 pt-[max(0.5rem,var(--safe-top))]"
            : "max-w-[880px] gap-6 px-7 pt-5"
          : phone
            ? "max-w-[600px] gap-5 pt-2"
            : "max-w-[880px] gap-6 pt-2",
      )}
    >
      <header className="flex min-h-14 items-center gap-2">
        {phone && (
          <FloatButton aria-label="Back" onClick={onBack}>
            <ArrowLeftIcon />
          </FloatButton>
        )}
        <h1 className="min-w-0 flex-1 truncate px-1 text-[26px] leading-tight font-semibold tracking-tight">
          Usage
        </h1>
        {listed.length > 0 && (
          <HeadAction
            icon={RefreshCwIcon}
            label="Refresh usage"
            spin={reading}
            onClick={() => void refresh()}
          >
            Refresh
          </HeadAction>
        )}
      </header>
      {listed.length === 0 ? (
        <div className="flex flex-col items-center gap-2 pt-10" style={tintStyle("empty")}>
          <span className="w-24">
            <UsageTank
              left={0}
              standing="room"
              bots={[emptyBot]}
              botOf={botOf}
              height={132}
              coin={48}
            />
          </span>
          <p className="mt-4 max-w-[30ch] text-center text-[15px] text-pretty text-muted-foreground">
            Sign in to a provider that reports usage, like Claude or Codex.
          </p>
          <PillButton dark size={44} className="mt-3" onClick={onAddProvider}>
            Add a provider
          </PillButton>
        </div>
      ) : (
        <>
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
                  botOf={botOf}
                />
              </button>
            ))}
            {missing.map((provider) => (
              <SetUpTank
                key={`set-up:${provider}`}
                provider={provider}
                phone={phone}
                many={many}
                onSetUp={onSetUpProvider}
              />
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
                botOf={botOf}
                onRetry={() => void refresh()}
              />
            </div>
          )}
          {plans.length > 0 && <OutPlans plans={plans} now={now} botOf={botOf} />}
          {phone && track}
          {phone && !waiting && (
            <div ref={limits} className="flex flex-col divide-y divide-border px-1">
              {then.slice(0, shown.length).map((account) => (
                <div key={account.id} className="py-5">
                  <AccountLimits
                    account={account}
                    now={at}
                    showBots={showBots}
                    botOf={botOf}
                    onRetry={() => void refresh()}
                  />
                </div>
              ))}
            </div>
          )}
          {!waiting && (
            <p className="px-1 text-[13px] text-muted-foreground">
              Updated {whenWords(updatedAt ?? now, now)}. {silent}
            </p>
          )}
        </>
      )}
    </div>
  )
}

export function UsageScreen({ start = "home" }: { start?: UsageStart }) {
  const phone = useDevice() === "phone"
  const [menu, setMenu] = useState(start === "menu")
  const accounts = SEEDS[start]
  const waiting = start === "loading"
  const silent = silentLine(
    SILENT.filter((name) => !accounts.some((account) => account.name === name)),
  )
  const usage = { current: true }
  const refresh = () => new Promise<void>((resolve) => setTimeout(resolve, REFRESH_MS))
  return (
    <PageFrame
      usage={usage}
      over={
        <Presence>
          {phone && menu && (
            <PhoneMenuDrawer onClose={() => setMenu(false)}>
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-3">
                <div className="flex items-start justify-end gap-1">
                  <div className="flex min-w-0 flex-1 flex-col gap-3">
                    <BotCard bot={BOTS[0]} />
                  </div>
                  <SearchGhost className="my-1.5" onClick={() => undefined} />
                </div>
                <ThreadGroups groups={TODAY_THREADS} />
              </div>
              <SidebarFoot usage={{ ...usage, onOpen: () => setMenu(false) }} />
            </PhoneMenuDrawer>
          )}
        </Presence>
      }
    >
      <UsageBoard
        accounts={accounts}
        now={NOW}
        waiting={waiting}
        silent={silent}
        fallbacks={FALLBACKS}
        initialAt={start === "ahead" ? NOW + AHEAD_START : undefined}
        updatedAt={NOW}
        offered={start === "few" ? USAGE_PROVIDERS : undefined}
        onRefresh={refresh}
        phone={phone}
      />
    </PageFrame>
  )
}

/** The height and bot size a tank takes at this layout and account count. */
const tankHeight = (phone: boolean, many: boolean) => (phone ? (many ? 108 : 176) : 188)
const tankCoin = (phone: boolean, many: boolean) => (phone ? (many ? 30 : 38) : many ? 42 : 50)

/** A provider Hermes reads usage for that has no account yet: a greyed-out tank to set up. */
function SetUpTank({
  provider,
  phone,
  many,
  onSetUp,
}: {
  provider: string
  phone: boolean
  many: boolean
  onSetUp?: (provider: string) => void
}) {
  const name = usageProviderName(provider)
  return (
    <button
      type="button"
      aria-label={`Set up ${name}`}
      onClick={() => onSetUp?.(provider)}
      className="group self-start rounded-3xl outline-none focus-visible:ring-3 focus-visible:ring-ring"
    >
      <span className="flex flex-col items-center gap-2 text-muted-foreground opacity-55 transition-opacity group-hover:opacity-80">
        <ProviderMark slug={provider} name={name} className="size-5 shrink-0" />
        <UsageTank
          standing="unread"
          bots={[]}
          height={tankHeight(phone, many)}
          coin={tankCoin(phone, many)}
        />
        <span className="flex w-full flex-col items-center text-center">
          <span
            className={cn(
              phone || many ? "text-xl" : "text-2xl",
              "leading-tight font-semibold tracking-tight",
            )}
          >
            Set up
          </span>
          <span
            className={cn(
              "line-clamp-2 leading-tight font-medium",
              phone || many ? "text-[11px]" : "text-[13px]",
            )}
          >
            {name}
          </span>
        </span>
      </span>
    </button>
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
  botOf,
}: {
  account: UsageAccount
  at: number
  /** The bots in it at that moment. */
  bots: string[]
  phone: boolean
  many: boolean
  waiting: boolean
  splash: number
  botOf: (id: string) => Bot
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
        botOf={botOf}
        height={tankHeight(phone, many)}
        coin={tankCoin(phone, many)}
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
