import { useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from "react"
import { KeyRoundIcon, LockIcon, LockOpenIcon, RotateCwIcon, type LucideIcon } from "lucide-react"
import { FLAT_CARD } from "@/components/chat/session-cards"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { useAgentsSource } from "@/lib/agents"
import { usePluginFeature } from "@/lib/features"
import { READ_TIMEOUT_MS } from "@/lib/freshness"
import { getVaultSources, hostAnswered, unlockVault, type HermesConfig } from "@/lib/hermes"
import { failed } from "@/lib/refusal"
import { tell } from "@/lib/tell"
import { lockedSources, type VaultSource } from "@/lib/vault-unlock"

/**
 * The card a `browser_vault` call draws when it left a password manager locked: Hermes asks for a
 * master password only through a surface's own masked prompt, and a Gots run has none, so the app
 * is that surface — the way Hermes's Desktop unlocks one from Settings (`plugin/vault.py`). The
 * card reads which managers are locked from the bot's host, never from the call's words, and holds
 * the form itself: the password is typed into the card's own masked field and sent on one request
 * to the bot's plugin. It is never a message, and the field is emptied the moment it is sent.
 *
 * What the card says is about the managers its first read found locked, so it never claims an
 * unlock it didn't see. Not now puts one manager's form away on this screen; the bot is told
 * nothing, since no turn waits on it.
 */
export function VaultUnlockCard() {
  const host = useAgentsSource()?.server
  const baseUrl = host?.baseUrl
  const apiKey = host?.apiKey
  // Keyed on the host, not the object: a screen rebuilds that object on every poll of its agents.
  const server = useMemo(
    () => (baseUrl ? { baseUrl, apiKey: apiKey ?? "" } : undefined),
    [baseUrl, apiKey],
  )
  const offered = usePluginFeature(server, "vault_unlock")
  const [read, setRead] = useState<Read>({ kind: "reading" })
  const [attempt, setAttempt] = useState(0)
  const [asked, setAsked] = useState<string[]>()
  const [declined, setDeclined] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    if (!server || offered !== "yes") return
    const controller = new AbortController()
    getVaultSources(
      server,
      AbortSignal.any([controller.signal, AbortSignal.timeout(READ_TIMEOUT_MS)]),
    )
      .then((sources) => {
        setRead({ kind: "read", sources })
        setAsked((held) => held ?? lockedSources(sources).map((source) => source.name))
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setRead({ kind: "failed", words: hostWords(error) ?? AWAY })
      })
    return () => controller.abort()
  }, [server, offered, attempt])

  if (!server || offered === "unknown") return null
  const view = viewOf(offered, read, asked, declined)
  const sources = read.kind === "read" ? read.sources : []
  const Icon = view.icon
  return (
    <Card size="sm" className={FLAT_CARD} data-slot="vault-unlock-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <Icon className="size-4" />
          {view.title}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-[15px]">
        {view.body !== undefined && <p>{view.body}</p>}
        {read.kind === "reading" && offered === "yes" && <Spinner />}
        {read.kind === "failed" && (
          <Button
            size="lg"
            className="h-11"
            onClick={() => {
              setRead({ kind: "reading" })
              setAttempt((n) => n + 1)
            }}
          >
            <RotateCwIcon data-icon="inline-start" />
            Try again
          </Button>
        )}
        {view.rows &&
          asked?.map((name) => {
            const source = sources.find((s) => s.name === name)
            if (!source) return null
            if (source.unlocked) return <p key={name}>{source.displayName} is unlocked.</p>
            if (declined.has(name)) return <p key={name}>{source.displayName} left locked.</p>
            if (!source.installed)
              return (
                <p key={name}>
                  {source.displayName} isn't installed on the bot's host, so it can't be unlocked
                  from here.
                </p>
              )
            return (
              <UnlockForm
                key={name}
                server={server}
                source={source}
                onDecline={() => setDeclined((held) => new Set(held).add(name))}
                onUnlocked={() =>
                  setRead((now) =>
                    now.kind === "read"
                      ? {
                          kind: "read",
                          sources: now.sources.map((s) =>
                            s.name === name ? { ...s, unlocked: true } : s,
                          ),
                        }
                      : now,
                  )
                }
              />
            )
          })}
      </CardContent>
    </Card>
  )
}

const AWAY = "The bot's host didn't answer."

/** The host's own sentence (a wrong password, a CLI that isn't signed in), or none where it sent none. */
function hostWords(error: unknown): string | undefined {
  if (!hostAnswered(error)) return undefined
  const answer = failed(error, "")
  return "said" in answer ? answer.said : undefined
}

type Read =
  { kind: "reading" } | { kind: "failed"; words: string } | { kind: "read"; sources: VaultSource[] }

/** The card's head and its one line, from one state; `rows` draws a line or a form per manager asked. */
type View = { icon: LucideIcon; title: string; body?: string; rows?: true }

const LOCKED = "Password manager locked"
const NONE_ON = "This bot has no password manager turned on."
const UNLOCKED = "Password manager unlocked"

function viewOf(
  offered: string,
  read: Read,
  asked: string[] | undefined,
  declined: ReadonlySet<string>,
): View {
  if (offered === "no")
    return {
      icon: KeyRoundIcon,
      title: LOCKED,
      body: "Update this bot's Gots plugin to unlock a password manager from here.",
    }
  if (read.kind === "reading") return { icon: KeyRoundIcon, title: LOCKED }
  if (read.kind === "failed")
    return { icon: KeyRoundIcon, title: "Couldn't read the password managers", body: read.words }
  if (!asked || asked.length === 0) {
    // The first read found nothing locked: unlocked elsewhere before the card drew, or never on.
    const open = read.sources.filter((s) => s.enabled && s.unlocked).map((s) => s.displayName)
    return open.length > 0
      ? {
          icon: LockOpenIcon,
          title: UNLOCKED,
          body: `${listed(open)} ${open.length === 1 ? "is" : "are"} already unlocked.`,
        }
      : { icon: LockIcon, title: "No password manager turned on", body: NONE_ON }
  }
  const state = (name: string) => read.sources.find((s) => s.name === name)
  if (asked.every((name) => state(name)?.unlocked))
    return { icon: LockOpenIcon, title: UNLOCKED, rows: true }
  const waiting = asked.some((name) => !state(name)?.unlocked && !declined.has(name))
  return { icon: waiting ? KeyRoundIcon : LockIcon, title: LOCKED, rows: true }
}

const listed = (names: string[]) =>
  names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`

type Outcome = { kind: "refused"; words: string } | { kind: "timeout" } | { kind: "away" }

function UnlockForm({
  server,
  source,
  onDecline,
  onUnlocked,
}: {
  server: HermesConfig
  source: VaultSource
  onDecline: () => void
  onUnlocked: () => void
}) {
  const id = useId()
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<Outcome>()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!password || busy) return
    setBusy(true)
    setOutcome(undefined)
    const typed = password
    setPassword("")
    try {
      await unlockVault(server, source.name, typed)
      tell.success(`${source.displayName} is unlocked`)
      onUnlocked()
    } catch (error) {
      const words = hostWords(error)
      if (words) setOutcome({ kind: "refused", words })
      else if (error instanceof DOMException && error.name === "TimeoutError")
        setOutcome({ kind: "timeout" })
      else setOutcome({ kind: "away" })
    } finally {
      setBusy(false)
    }
  }

  if (outcome?.kind === "timeout" || outcome?.kind === "away")
    return (
      <div className="space-y-3">
        <Problem>
          {outcome.kind === "timeout"
            ? `The unlock timed out before ${source.displayName} answered.`
            : AWAY}
        </Problem>
        <Actions onDecline={onDecline}>
          <Button size="lg" className="h-11" onClick={() => setOutcome(undefined)}>
            <RotateCwIcon data-icon="inline-start" />
            Try again
          </Button>
        </Actions>
      </div>
    )

  return (
    <form className="space-y-3" onSubmit={(event) => void submit(event)}>
      <Field>
        <FieldLabel htmlFor={`${id}-master`}>{source.displayName} master password</FieldLabel>
        <Input
          id={`${id}-master`}
          type="password"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          className="h-11 md:text-base"
          value={password}
          disabled={busy}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Field>
      {outcome?.kind === "refused" && <Problem>{outcome.words}</Problem>}
      <Actions onDecline={onDecline} busy={busy}>
        <Button type="submit" size="lg" className="h-11" disabled={!password || busy}>
          {busy && <Spinner data-icon="inline-start" />}
          Unlock
        </Button>
      </Actions>
    </form>
  )
}

function Problem({ children }: { children: ReactNode }) {
  return <p className="text-sm text-destructive">{children}</p>
}

/** Not now beside the one thing the form does next. */
function Actions({
  onDecline,
  busy = false,
  children,
}: {
  onDecline: () => void
  busy?: boolean
  children: ReactNode
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <Button
        type="button"
        variant="outline"
        size="lg"
        className="h-11"
        disabled={busy}
        onClick={onDecline}
      >
        Not now
      </Button>
      {children}
    </div>
  )
}
