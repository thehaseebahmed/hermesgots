/**
 * The marketplace's short steps, each a sheet: the values a listing asks for, a server's sign-in,
 * what Hermes's scan found, and a server of your own. Reading is never a sheet; it has a page.
 */
import {
  CheckIcon,
  ExternalLinkIcon,
  PlusIcon,
  ShieldQuestionIcon,
  ShieldXIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react"
import { useState, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { commandWords, type Finding, type MarketItem } from "./market-item"
import type { Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { ItemIcon, RoundButton } from "./market-parts"
import { Spinner } from "./ui/spinner"
import type { SoundName } from "tonette"

function Action({
  children,
  quiet,
  disabled,
  onClick,
  sound,
}: {
  children: ReactNode
  quiet?: boolean
  disabled?: boolean
  onClick: () => void
  sound?: SoundName
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      data-sound={sound}
      onClick={onClick}
      className={cn(
        "inline-flex h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-full px-4 font-semibold whitespace-nowrap disabled:opacity-50",
        quiet ? "bg-muted hover:bg-accent" : "bg-(--hub) text-primary-foreground",
      )}
    >
      {children}
    </button>
  )
}

/** A form's head: out at one end, done at the other, and what it is for between them. */
function FormHead({
  title,
  who,
  done,
  busy,
  disabled,
  onClose,
  onDone,
}: {
  title: string
  who?: string
  /** What the tick does, in words. */
  done: string
  busy?: boolean
  disabled?: boolean
  onClose: () => void
  onDone: () => void
}) {
  return (
    <div className="flex items-center gap-3 pb-2">
      <RoundButton icon={XIcon} label="Cancel" onClick={onClose} />
      <div className="min-w-0 flex-1 text-center">
        <h2 className="truncate text-lg font-semibold">{title}</h2>
        {who && <p className="truncate text-sm text-muted-foreground">{who}</p>}
      </div>
      <RoundButton icon={CheckIcon} label={done} busy={busy} disabled={disabled} onClick={onDone} />
    </div>
  )
}

/** A bot something can go to, or why it can't. */
export interface Choice {
  bot: Bot
  why?: string
}

/** Lineup's pick of the bots something is added to. */
export function BotsSheet({
  title,
  choices,
  onClose,
  onPick,
}: {
  title: string
  choices: Choice[]
  onClose: () => void
  onPick: (bots: Bot[]) => void
}) {
  const open = choices.filter((one) => !one.why).map((one) => one.bot)
  // With one bot left to give it to there is nothing to choose.
  const [picked, setPicked] = useState<string[]>(open.length === 1 ? [open[0].id] : [])
  const bots = open.filter((bot) => picked.includes(bot.id))
  return (
    <>
      <FormHead
        title={title}
        done={bots.length ? `Add to ${bots.map((bot) => bot.name).join(", ")}` : "Pick a bot first"}
        disabled={!bots.length}
        onClose={onClose}
        onDone={() => onPick(bots)}
      />
      <div role="group" aria-label={title} className="-mx-1 flex flex-col gap-0.5">
        {choices.map(({ bot, why }) => {
          const on = picked.includes(bot.id)
          return (
            <button
              key={bot.id}
              type="button"
              role="checkbox"
              aria-checked={on}
              disabled={Boolean(why)}
              onClick={() =>
                setPicked((now) => (on ? now.filter((id) => id !== bot.id) : [...now, bot.id]))
              }
              className="flex min-h-15 items-center gap-3 rounded-2xl px-3 text-left hover:bg-accent disabled:pointer-events-none"
            >
              <CoinFace coin={bot} size={40} cue={false} className={why ? "opacity-60" : ""} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{bot.name}</span>
                {why && <span className="block truncate text-sm text-muted-foreground">{why}</span>}
              </span>
              {!why && (
                <span
                  aria-hidden
                  className={cn(
                    "inline-flex size-6 items-center justify-center rounded-full",
                    on ? "bg-foreground text-background" : "ring-2 ring-input ring-inset",
                  )}
                >
                  {on && <CheckIcon className="size-4" strokeWidth={3} />}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </>
  )
}

/** A sheet about one listing opens with its picture and one line, in the middle. */
function Lead({
  item,
  title,
  who,
  children,
}: {
  item: MarketItem
  title: string
  /** The bots it is for, where there is more than one it could be. */
  who?: string
  children?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 pt-2 pb-3 text-center">
      <ItemIcon item={item} size={64} />
      <h2 className="text-xl font-semibold text-balance">{title}</h2>
      {who && <p className="-mt-2 text-[15px] text-muted-foreground">{who}</p>}
      {children}
    </div>
  )
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  secret,
  mono,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  secret?: boolean
  mono?: boolean
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="px-4 text-[13px] text-muted-foreground">{label}</span>
      <input
        type={secret ? "password" : "text"}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        className={cn(
          "h-12 w-full rounded-full bg-muted px-4 text-base outline-none placeholder:text-muted-foreground/70 focus-visible:ring-3 focus-visible:ring-ring",
          mono && "font-code text-[16px]",
        )}
      />
    </label>
  )
}

/** The values a listing asks for. A key is masked and never filled in. */
export function NeedsSheet({
  item,
  who,
  onClose,
  onAdd,
}: {
  item: MarketItem
  who?: string
  onClose: () => void
  onAdd: (values: Record<string, string>) => void
}) {
  const needs = item.needs ?? []
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    Object.fromEntries(needs.flatMap((need) => (need.preset ? [[need.name, need.preset]] : []))),
  )
  const missing = needs.some((need) => !need.optional && !typed[need.name]?.trim())
  return (
    <>
      <FormHead
        title={`Add ${item.name}`}
        who={who}
        done="Add"
        disabled={missing}
        onClose={onClose}
        onDone={() => onAdd(typed)}
      />
      <div className="flex flex-col gap-4 pb-1">
        {needs.map((need) => (
          <Field
            key={need.name}
            label={need.optional ? `${need.label} (optional)` : need.label}
            value={typed[need.name] ?? ""}
            onChange={(value) => setTyped((now) => ({ ...now, [need.name]: value }))}
            placeholder={need.placeholder}
            secret={need.secret}
          />
        ))}
      </div>
    </>
  )
}

/** A server that signs you in on its own site. */
export function SignInSheet({
  item,
  who,
  site,
  state,
  onClose,
  onGo,
}: {
  item: MarketItem
  who?: string
  /** The site the button opens. */
  site: string
  /** Its address is still being asked for, or can't be opened, which says why. */
  state?: "reading" | { said: string }
  onClose: () => void
  onGo: () => void
}) {
  const said = typeof state === "object" ? state.said : undefined
  return (
    <>
      <Lead item={item} title={`Sign in to ${item.name}`} who={who}>
        {said && <p className="text-[15px] text-muted-foreground">{said}</p>}
      </Lead>
      <div className="flex gap-2">
        <Action quiet onClick={onClose}>
          {said ? "Close" : "Not now"}
        </Action>
        {!said && (
          <Action disabled={state === "reading"} onClick={onGo}>
            <span className="truncate">Open {site}</span>
            {state === "reading" ? (
              <Spinner className="size-4.5 shrink-0" />
            ) : (
              <ExternalLinkIcon className="size-4.5 shrink-0" aria-hidden />
            )}
          </Action>
        )}
      </div>
    </>
  )
}

/** What a plugin that is on would also like to do, which it does without until allowed. */
export function AsksSheet({
  item,
  who,
  asks,
  onAnswer,
}: {
  item: MarketItem
  who?: string
  asks: string[]
  onAnswer: (allow: boolean) => void
}) {
  return (
    <>
      <Lead item={item} title={`${item.name} also wants to`} who={who} />
      <ul className="flex flex-col gap-4 px-2 pb-4">
        {asks.map((ask) => (
          <li key={ask} className="flex items-start gap-3">
            <ShieldQuestionIcon className="mt-0.5 size-5 shrink-0 text-info-ink" aria-hidden />
            <span className="min-w-0">{ask}</span>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Action quiet onClick={() => onAnswer(false)}>
          Don’t allow
        </Action>
        <Action sound="accept" onClick={() => onAnswer(true)}>
          Allow
        </Action>
      </div>
    </>
  )
}

/** What Hermes's scan found while adding: things to weigh, or one it won't pass. */
export function ScanSheet({
  item,
  who,
  findings,
  refused,
  onClose,
  onAnyway,
}: {
  item: MarketItem
  who?: string
  findings: Finding[]
  refused?: boolean
  onClose: () => void
  onAnyway: () => void
}) {
  const Icon = refused ? ShieldXIcon : TriangleAlertIcon
  return (
    <>
      <Lead
        item={item}
        who={who}
        title={refused ? `Hermes won’t add ${item.name}` : `Check ${item.name} first`}
      />
      <ul className="flex flex-col gap-4 px-2 pb-4">
        {findings.map((finding) => (
          <li key={`${finding.what} ${finding.where}`} className="flex items-start gap-3">
            <Icon
              className={cn(
                "mt-0.5 size-5 shrink-0",
                refused ? "text-destructive-ink" : "text-warning-ink",
              )}
              aria-hidden
            />
            <span className="min-w-0">
              <span className="block">{finding.what}</span>
              <span className="block truncate font-code text-[13px] text-muted-foreground">
                {finding.where}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Action quiet onClick={onClose}>
          {refused ? "Close" : "Don’t add"}
        </Action>
        {!refused && <Action onClick={onAnyway}>Add anyway</Action>}
      </div>
    </>
  )
}

const SIGN_INS = [
  { id: "oauth", name: "OAuth" },
  { id: "key", name: "Token" },
  { id: "none", name: "None" },
] as const

/** A name for a server, from its address or its command, until the reader types one. */
function nameFrom(where: string) {
  try {
    const parts = new URL(where).hostname
      .split(".")
      .filter((p) => !["mcp", "www", "api"].includes(p))
    return parts[0] ?? ""
  } catch {
    const pack = where.split(/\s+/).find((word) => word.includes("/") || word.includes("mcp"))
    return (
      pack
        ?.split("/")
        .at(-1)
        ?.replace(/^(mcp-)?server-|^mcp-|-mcp(-server)?$/g, "") ?? ""
    )
  }
}

/** What the reader typed for a server of their own. */
export type TypedServer = { name: string } & (
  | { url: string; auth: "oauth" | "header" | "none"; token?: string }
  | { command: string; args: string[]; values: Record<string, string> }
)

/**
 * A server of your own. One field takes an address or a command and the rest of the form follows
 * from which it is: how an address signs in, or the values a command runs with.
 */
export function OwnServerSheet({
  first,
  who,
  busy,
  onClose,
  onAdd,
}: {
  first: string
  who?: string
  busy?: boolean
  onClose: () => void
  onAdd: (server: TypedServer) => void
}) {
  const [where, setWhere] = useState(first)
  const [name, setName] = useState<string>()
  const [signIn, setSignIn] = useState<(typeof SIGN_INS)[number]["id"]>("key")
  const [key, setKey] = useState("")
  const [values, setValues] = useState([{ name: "API_KEY", value: "" }])
  const typed = where.trim()
  const address = /^https?:\/\//.test(typed)
  const called = (name ?? nameFrom(typed)).trim()
  const missing = !typed || !called || (address && signIn === "key" && !key.trim())
  const add = () => {
    if (address)
      return onAdd({
        name: called,
        url: typed,
        ...(signIn === "key" ? { auth: "header", token: key.trim() } : { auth: signIn }),
      })
    const [command = "", ...args] = commandWords(typed)
    const given = values.flatMap((one) =>
      one.name.trim() && one.value.trim() ? [[one.name.trim(), one.value.trim()]] : [],
    )
    onAdd({ name: called, command, args, values: Object.fromEntries(given) })
  }
  return (
    <>
      <FormHead
        title="Your own server"
        who={who}
        done="Add server"
        busy={busy}
        disabled={missing}
        onClose={onClose}
        onDone={add}
      />
      <div className="flex flex-col gap-4 py-2">
        <Field
          label="Address or command"
          value={where}
          onChange={setWhere}
          placeholder="https:// or npx"
          mono
        />
        {typed && <Field label="Name" value={name ?? nameFrom(typed)} onChange={setName} />}
        {typed && address && (
          <div className="flex flex-col gap-1.5">
            <span className="px-4 text-[13px] text-muted-foreground">Auth</span>
            <div role="radiogroup" aria-label="Auth" className="flex gap-1.5">
              {SIGN_INS.map((one) => (
                <button
                  key={one.id}
                  type="button"
                  role="radio"
                  aria-checked={signIn === one.id}
                  onClick={() => setSignIn(one.id)}
                  className={cn(
                    "h-11 rounded-full px-4 text-sm font-medium whitespace-nowrap",
                    signIn === one.id
                      ? "bg-(--hub-soft) text-(--hub-fg)"
                      : "bg-muted text-muted-foreground hover:bg-accent",
                  )}
                >
                  {one.name}
                </button>
              ))}
            </div>
          </div>
        )}
        {typed && address && signIn === "key" && (
          <Field label="Token" value={key} onChange={setKey} secret />
        )}
        {typed && !address && (
          <>
            {values.map((one, at) => {
              const change = (next: Partial<typeof one>) =>
                setValues((now) => now.map((v, i) => (i === at ? { ...v, ...next } : v)))
              return (
                // The rows only grow, so a row's place is its identity.
                // oxlint-disable-next-line react/no-array-index-key
                <div key={at} className="grid grid-cols-2 gap-2">
                  <Field
                    label="Variable"
                    value={one.name}
                    onChange={(next) => change({ name: next })}
                    mono
                  />
                  <Field
                    label="Value"
                    value={one.value}
                    onChange={(value) => change({ value })}
                    secret
                  />
                </div>
              )
            })}
            <button
              type="button"
              onClick={() => setValues((now) => [...now, { name: "", value: "" }])}
              className="inline-flex h-11 items-center gap-2 self-start rounded-full px-4 text-sm font-medium whitespace-nowrap hover:bg-accent"
            >
              <PlusIcon className="size-4.5" aria-hidden />
              Add a variable
            </button>
          </>
        )}
      </div>
    </>
  )
}
