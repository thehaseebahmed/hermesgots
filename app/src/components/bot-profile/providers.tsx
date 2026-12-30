/**
 * A bot's providers on its profile (ADR 0256): the model providers it thinks with and the speech
 * providers it can hear a take with, each row opening the screen that holds that provider's two
 * connection settings — its key, and the address it dials where the host reads one for it.
 *
 * The section lists what the bot has been given. Its last row adds a provider: the sheet every pick
 * is drawn by lists each provider the host knows, LLM and speech, and a pick opens that provider's
 * screen — so a bot can be given a provider it never had, and once the write lands the section shows
 * it. Nothing here asks for a key or builds a mask: a row's value is the string the host sent.
 */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { PlusIcon } from "lucide-react"

import { BackButton } from "@/components/back-button"
import { Banner, Retry } from "@/components/banner"
import { ConfirmDestructive } from "@/components/confirm-destructive"
import { PickGroup, PickRow } from "@/components/pick-row"
import { ProviderMark } from "@/components/provider-marks"
import { SearchField } from "@/components/search-field"
import { Field, KeyField } from "@/components/settings-fields"
import {
  Caption,
  FormActions,
  FormFoot,
  Group,
  PickSurface,
  Screen,
  ValueRow,
  formColumnClass,
  useLeaveGuard,
} from "@/components/settings-chrome"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { connectionKey } from "@/lib/connection"
import type { Profile } from "@/lib/db"
import { usePluginFeatureOn } from "@/lib/features"
import { READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from "@/lib/freshness"
import {
  getLlmProviders,
  removeLlmProviderKey,
  removeSttKey,
  setLlmProviderBaseUrl,
  setLlmProviderKey,
  setSttBaseUrl,
  setSttKey,
} from "@/lib/hermes"
import type { SpeechRead } from "@/lib/host-speech"
import { useLarge } from "@/lib/media"
import {
  LLM_PROVIDERS,
  saveableProviderEdit,
  submittableKey,
  type LlmProviders,
} from "@/lib/llm-providers"
import {
  cachedLlmProviders,
  hearLlmProviders,
  keepLlmProviders,
  llmProvidersVersion,
} from "@/lib/provider-cache"
import {
  API_KEY_LABEL,
  BASE_URL_LABEL,
  configuredRows,
  keyHint,
  llmRows,
  readTarget,
  rowOf,
  sttRows,
  type ProviderRow,
} from "@/lib/providers"
import type { SttProvider, SttSettings } from "@/lib/stt-settings"
import { useUnsavedChanges } from "@/lib/unsaved"


/** What a write whose answer carried no block is answered with: it can't say the write landed. */
const UNREAD_ANSWER =
  "This host's answer couldn't be read, so nothing here can say the write landed."

/**
 * One bot's model providers as a section draws them: the block, the connection it belongs to, and
 * whether the host has answered at all — a failure is an answer too, so a section says so rather than
 * drawing a loader for a question already answered.
 */
interface ProviderAnswer {
  /** The connection the block belongs to, so a profile that moved to another bot draws none of it. */
  key: string
  /** The block, where one has landed. */
  llm?: LlmProviders
  /** Whether the host has answered — with a block, with nothing, or with a refusal. */
  answered: boolean
}

/**
 * What the section and its screen read: the model providers' block, the speech providers the host
 * declares, and the sentence of a read that failed.
 *
 * The two halves are read by the paths the app already has — `getLlmProviders` for the catalog, and
 * the speech read the profile tab hands in for the `stt` block — and each is asked only where the host
 * advertises it, so a bot on an older plugin asks nothing and draws nothing.
 *
 * The model providers' half is kept for a minute once it lands (`provider-cache.ts`): the section and
 * the form a row opens draw one answer, so a reader who opens a provider, comes back and opens the
 * next one asks their host once rather than once a press (ADR 0264).
 */
function useProviderBlocks(profile: Profile, speech: SpeechRead) {
  const llmOn = usePluginFeatureOn(profile, LLM_PROVIDERS)
  const connection = connectionKey(profile)
  // Whether the answer is owed again: a retry asks both halves, since a screen that failed to read
  // one of them has no way to know the other answered.
  const [attempt, setAttempt] = useState(0)
  // The answer drawn, whether one has answered at all — a failure is an answer too, and the screen
  // says so rather than drawing a loader for a question already answered — and the connection it
  // belongs to: a profile that moved to another bot draws nothing of the one it left.
  const [answer, setAnswer] = useState<ProviderAnswer>(() => {
    const kept = llmOn ? cachedLlmProviders(connection) : undefined
    return { key: connection, llm: kept, answered: kept !== undefined }
  })
  const [problem, setProblem] = useState<string>()
  // Another bot's answer is not this one's to draw, so a connection that changed starts unanswered.
  const drawn =
    answer.key === connection ? answer : { key: connection, llm: undefined, answered: false }

  // A write lands the block the host now holds, and every section over this bot draws that one: the
  // profile behind a card, and the card itself, without either of them reading a second time.
  const version = useSyncExternalStore(hearLlmProviders, llmProvidersVersion)
  const heard = useRef(version)
  useEffect(() => {
    if (heard.current === version) return
    heard.current = version
    const kept = llmOn ? cachedLlmProviders(connection, { trusted: false }) : undefined
    if (!kept) return
    setAnswer((now) =>
      now.key === connection && now.llm === kept
        ? now
        : { key: connection, llm: kept, answered: true },
    )
    setProblem(undefined)
  }, [version, connection, llmOn])

  useEffect(() => {
    if (!llmOn) return
    // Nothing has moved since this host answered: the cache is the answer, and asking again would put
    // a loader over a list that is already right. A retry asks the host whatever is held.
    const kept = attempt === 0 ? cachedLlmProviders(connection) : undefined
    if (kept) {
      setAnswer({ key: connection, llm: kept, answered: true })
      return
    }
    let cancelled = false
    void getLlmProviders(profile, AbortSignal.timeout(READ_TIMEOUT_MS))
      .then((next) => {
        if (cancelled) return
        setProblem(next ? undefined : "This host doesn't list its LLM providers.")
        if (next) keepLlmProviders(connection, next)
        setAnswer((now) => ({
          key: connection,
          llm: next ?? (now.key === connection ? now.llm : undefined),
          answered: true,
        }))
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setProblem(
          error instanceof Error ? error.message : "Couldn't read this bot's LLM providers.",
        )
        setAnswer((now) => ({
          key: connection,
          llm: now.key === connection ? now.llm : undefined,
          answered: true,
        }))
      })
    return () => {
      cancelled = true
    }
    // The connection is what the answer belongs to: another bot's read is not this one's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id, connection, llmOn, attempt])

  // The speech half needs a host that can write a provider's key: without it there is no screen to
  // open, so no row is offered either — not on the section, and not in the sheet that adds one.
  const speechOn = speech.supported && speech.keys
  return {
    /** Whether the host can list each half at all. */
    llmOn,
    speechOn,
    /** The model providers' block, where the host lists one. */
    llm: drawn.llm,
    /** The speech providers the host declares, in its own order, where a key can be written at all. */
    stt: speechOn ? (speech.settings?.stt?.providers ?? ([] as SttProvider[])) : [],
    /** Asks both reads again, for a screen that answered with the host's own refusal. */
    retry: async () => {
      setAttempt((n) => n + 1)
      await speech.retry?.()
    },
    /** Whether a read is still owed, so a screen can say it is reading rather than draw nothing. */
    reading: (llmOn && !drawn.answered) || (speechOn && speech.loading),
    /** The read's own sentence, where one failed. */
    problem: problem ?? speech.readProblem ?? undefined,
  }
}

/**
 * The profile's providers: one caption and one card holding the providers this bot has been given —
 * the model providers it thinks with, then the voices it hears with, each block A to Z — and the row
 * that adds one last, since it adds either kind and belongs to neither block.
 */
export function ProfileProviders({
  profile,
  speech,
  onOpen,
}: {
  profile: Profile
  /** The host's speech read, taken once by the profile tab and handed to both of its sections. */
  speech: SpeechRead
  /** Where a row opens its provider's screen: the profile's own sub-screen. */
  onOpen: (target: string) => void
}) {
  const blocks = useProviderBlocks(profile, speech)
  const [adding, setAdding] = useState(false)
  const llm = configuredRows(llmRows(blocks.llm))
  const stt = configuredRows(sttRows(blocks.stt, blocks.llm))
  // A host that lists neither half has nothing to show and nothing to add.
  if (!blocks.llmOn && !blocks.speechOn) return null

  return (
    <div className="flex flex-col gap-4" data-profile-providers>
      {blocks.problem && <Banner tone="warning">{blocks.problem}</Banner>}
      {/* One card, one caption: every provider this bot has been given — the model providers it thinks
          with first, then the voices it hears with — and the row that adds one last, since a reader
          looking for any of them looks in the one place they are all called by. */}
      <Caption>Providers</Caption>
      <Group>
        {llm.map((row) => (
          <ProviderValueRow key={row.target} row={row} onOpen={onOpen} />
        ))}
        {stt.map((row) => (
          <ProviderValueRow key={row.target} row={row} onOpen={onOpen} />
        ))}
        <ValueRow
          leading={<PlusIcon className="size-5 text-muted-foreground" />}
          title="Add Provider"
          onClick={() => setAdding(true)}
          data-setting="provider-add"
        />
      </Group>
      <ProviderSheet
        open={adding}
        onOpenChange={setAdding}
        blocks={blocks}
        onPick={(target) => {
          setAdding(false)
          onOpen(target)
        }}
      />
    </div>
  )
}

/** One provider's row: its mark, its name, and the key the host masked — or *Not set*. */
function ProviderValueRow({ row, onOpen }: { row: ProviderRow; onOpen: (target: string) => void }) {
  return (
    <ValueRow
      leading={<ProviderMark slug={readTarget(row.target)?.id} className="size-5" />}
      title={row.title}
      value={row.line}
      onClick={() => onOpen(row.target)}
      data-setting={`provider-${row.target}`}
    />
  )
}

/**
 * The sheet the Add Provider row opens: every provider the host knows, the model providers first and
 * the speech providers under their own heading, each row a way into that provider's screen. A search
 * stands over a list long enough to need one, and a provider the bot already holds says the key it
 * holds on its row, so a reader can see what is there before opening it.
 */
function ProviderSheet({
  open,
  onOpenChange,
  blocks,
  onPick,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  blocks: ReturnType<typeof useProviderBlocks>
  onPick: (target: string) => void
}) {
  const [query, setQuery] = useState("")
  const llm = llmRows(blocks.llm)
  const stt = sttRows(blocks.stt, blocks.llm)
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (row: ProviderRow) =>
    words.every((word) => row.title.toLowerCase().includes(word))
  const shown = { llm: llm.filter(matches), stt: stt.filter(matches) }
  const total = llm.length + stt.length
  const found = shown.llm.length + shown.stt.length

  return (
    <PickSurface
      open={open}
      onOpenChange={(next) => {
        if (!next) setQuery("")
        onOpenChange(next)
      }}
      title="Add Provider"
      bare
    >
      <div className="flex flex-col gap-5 px-6 pt-2 pb-4 text-[15px]">
        {total > 8 && (
          <SearchField
            value={query}
            onChange={setQuery}
            label="Search providers"
            className="min-w-0 flex-1"
          />
        )}
        {shown.llm.length > 0 && (
          <PickGroup mode="open" surface="plate" heading="LLM">
            {shown.llm.map((row) => (
              <ProviderPickRow key={row.target} row={row} onPick={onPick} />
            ))}
          </PickGroup>
        )}
        {shown.stt.length > 0 && (
          <PickGroup mode="open" surface="plate" heading="Speech-to-text">
            {shown.stt.map((row) => (
              <ProviderPickRow key={row.target} row={row} onPick={onPick} />
            ))}
          </PickGroup>
        )}
        {!found && <p className="px-1 text-sm text-muted-foreground">No providers match.</p>}
      </div>
    </PickSurface>
  )
}

/** One provider the sheet offers: its mark, its name, and the key the bot holds where it holds one. */
function ProviderPickRow({ row, onPick }: { row: ProviderRow; onPick: (target: string) => void }) {
  return (
    <PickRow
      leading={<ProviderMark slug={readTarget(row.target)?.id} className="size-5" />}
      title={row.title}
      line={row.line || undefined}
      onPick={() => onPick(row.target)}
      data={{ "data-provider-pick": row.target }}
    />
  )
}

/**
 * One provider's screen: the key this bot holds for it and, where the host reads an address for that
 * provider, the address it dials.
 *
 * The mask the row drew is the key field's hint while a key is set, and the variable it is written to
 * is the hint while none is: an empty field writes no key at all and only something typed over it
 * replaces one. The address is the opposite — the host's value is filled in, so a reader edits or
 * clears the address that is set rather than typing one they can't see; clearing it takes the override
 * out and leaves the provider dialling its own.
 *
 * Save writes whichever of the two changed, the key first: a refused key is the one refusal a retry
 * from this screen can fix, and it leaves the address where the reader typed it. The bar's left
 * action is the key's removal where the host holds one — behind a question — and Cancel where it
 * holds none.
 *
 * The speech read is the profile's, handed in as the section's is: one bot's `GET speech` is asked
 * once by the page the form stands on, so opening a provider's screen and stepping back asks the host
 * nothing (ADR 0264).
 */
export function ProviderScreen({
  profile,
  speech,
  target,
  onClose,
}: {
  profile: Profile
  /** The profile's own speech read, the one the section behind this form draws. */
  speech: SpeechRead
  /** The provider this address names: `llm:<slug>` or `stt:<name>`. */
  target: string
  /** The way back: the profile tab the row stands on. */
  onClose: () => void
}) {
  const blocks = useProviderBlocks(profile, speech)
  const connection = connectionKey(profile)
  const named = readTarget(target)
  const [key, setKey] = useState("")
  const [typedAddress, setTypedAddress] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [refusal, setRefusal] = useState<string>()
  const [asking, setAsking] = useState(false)
  const [removing, setRemoving] = useState(false)
  // What the host answered last is what the form draws: a write lands its block in the cache the
  // section behind reads, so one answer serves both rather than the form keeping a copy of its own.
  const row = rowOf(blocks.llm, blocks.stt, target)
  const draftAddress = typedAddress ?? row?.address?.value ?? ""
  const ready = row
    ? saveableProviderEdit(row.address?.value ?? "", draftAddress, key, row.mask)
    : false
  const changed =
    Boolean(row) &&
    (key.trim().length > 0 || draftAddress.trim() !== (row?.address?.value ?? "").trim())
  const guard = useLeaveGuard(onClose)
  // From 1024px the form is a card over the profile a reader pressed, as every edit on a bot's page is
  // (`BotEditScreen`'s own rule), so pressing a provider never leaves the profile behind: the pick, the
  // form and the profile are one flow. Below it the form is the screen the route pushes.
  const surface: "screen" | "card" = useLarge() ? "card" : "screen"
  // A back would throw the form away, so a screen asks first where it holds a change. A card is closed
  // rather than committed, and the app's own rule says a pop-up takes no guard with it.
  useUnsavedChanges(surface === "screen" && changed)

  // A write's answer is landed where every section draws from — the cache for a model provider, the
  // page's own speech read for a voice — so the form shows the mask and the address the host now
  // holds, and the section behind it draws them too, rather than either keeping a copy of its own.
  const keepLlm = (next: LlmProviders) => keepLlmProviders(connection, next)
  const keepStt = (next: SttSettings) => speech.land(next)

  const submit = async () => {
    if (!row || !named || !ready || saving) return
    setSaving(true)
    setRefusal(undefined)
    // Whose write this is, read once: the key and the address go to the same provider, and a kind
    // that changed under the form would write one bot's setting to another's screen.
    const llm = named.kind === "llm"
    const id = named.id
    try {
      // One deadline a write: the key and the address are two requests, and a slow first one must
      // not eat the second's time.
      if (submittableKey(key, row.mask)) {
        const answer = llm
          ? await setLlmProviderKey(profile, id, key.trim(), AbortSignal.timeout(WRITE_TIMEOUT_MS))
          : await setSttKey(profile, id, key.trim(), AbortSignal.timeout(WRITE_TIMEOUT_MS))
        if (!answer) {
          // No block came back, so the write may not have landed at all: say so, and keep what was
          // typed rather than emptying the form over the mask it drew before.
          setRefusal(UNREAD_ANSWER)
          return
        }
        if (llm) keepLlm(answer as LlmProviders)
        else keepStt(answer as SttSettings)
        setKey("")
      }
      const address = draftAddress.trim()
      if (address !== (row.address?.value ?? "").trim()) {
        const answer = llm
          ? await setLlmProviderBaseUrl(profile, id, address, AbortSignal.timeout(WRITE_TIMEOUT_MS))
          : await setSttBaseUrl(profile, id, address, AbortSignal.timeout(WRITE_TIMEOUT_MS))
        if (!answer) {
          setRefusal(UNREAD_ANSWER)
          return
        }
        if (llm) keepLlm(answer as LlmProviders)
        else keepStt(answer as SttSettings)
        setTypedAddress(undefined)
      }
    } catch (error: unknown) {
      // Said where it was read: the host's own sentence, with the form kept so a retry is a tap.
      setRefusal(error instanceof Error ? error.message : "Couldn't save that provider.")
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!named || removing) return
    setRemoving(true)
    setRefusal(undefined)
    const llm = named.kind === "llm"
    const id = named.id
    try {
      const answer = llm
        ? await removeLlmProviderKey(profile, id, AbortSignal.timeout(WRITE_TIMEOUT_MS))
        : await removeSttKey(profile, id, AbortSignal.timeout(WRITE_TIMEOUT_MS))
      if (!answer) {
        // An answer with no block can't say the key went, so the question stays up with the sentence.
        setRefusal(UNREAD_ANSWER)
        return
      }
      if (llm) keepLlm(answer as LlmProviders)
      else keepStt(answer as SttSettings)
      setAsking(false)
    } catch (error: unknown) {
      setRefusal(error instanceof Error ? error.message : "Couldn't remove that key.")
    } finally {
      setRemoving(false)
    }
  }

  // Nothing has answered yet: the surface says it is reading rather than drawing a form of blanks.
  const reading = (
    <div className="flex items-center justify-center py-16" data-provider-loading>
      <Spinner />
    </div>
  )

  // The address is reachable by hand, so a target this host doesn't list says so rather than drawing
  // a form whose write the host would refuse. A read that failed says what the host said instead: a
  // provider it never listed and a host that wouldn't answer are two different facts.
  const missing = (
    <div className="flex flex-col items-center gap-4 px-5 py-8 text-center">
      <p className="text-sm text-muted-foreground">
        {blocks.problem ?? "This bot's Hermes lists no provider by that name."}
      </p>
      {blocks.problem && <Retry onRetry={blocks.retry} />}
    </div>
  )

  // One surface, two shapes: the card a wide screen gets and the screen a phone pushes, both holding
  // the same form and the same foot.
  const framed = (content: ReactNode, name: string) =>
    surface === "card" ? (
      <Dialog
        open
        onOpenChange={(open) => {
          // A question stands over this card while a key is being removed: a press outside it answers
          // the question's backdrop, not this card's.
          if (!open && !asking) onClose()
        }}
      >
        <DialogContent data-provider-card={target} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{name}</DialogTitle>
          </DialogHeader>
          {content}
        </DialogContent>
      </Dialog>
    ) : (
      <Screen
        title={name}
        leading={<BackButton label="Back" onClick={guard.back} />}
        action={saving && row ? <Spinner className="mr-3" /> : undefined}
      >
        {content}
      </Screen>
    )

  if (!row && blocks.reading) return framed(reading, "Provider")
  if (!row || !named) return framed(missing, "Provider")

  const actions = (
    <FormActions
      onReset={
        row.mask
          ? () => {
              setRefusal(undefined)
              setAsking(true)
            }
          : undefined
      }
      resetLabel="Delete"
      destructive
      disabled={!ready}
      busy={saving}
      onCancel={row.mask ? undefined : onClose}
    />
  )

  const form = (
    <>
      {refusal && !asking && (
        <Banner tone="error">
          <span role="alert">{refusal}</span>
        </Banner>
      )}
      <form
        className={surface === "card" ? "flex min-h-0 flex-col gap-5" : formColumnClass}
        data-provider-form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <div className="flex flex-col gap-4">
          {/* The field is named for what it holds, and its hint says which key it writes: the
              variable while none is set, the mask once one is (ADR 0265). */}
          <KeyField
            id="provider-key"
            label={API_KEY_LABEL}
            attribute="data-provider-key"
            placeholder={keyHint(row.mask, row.keyVariable)}
            value={key}
            onChange={setKey}
          />
          {row.address && (
            <Field
              prefix="provider"
              name="base-url"
              label={BASE_URL_LABEL}
              type="url"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder={row.address.variable}
              value={draftAddress}
              onChange={(event) => setTypedAddress(event.target.value)}
            />
          )}
        </div>
        {/* The bar's own ground is the page's, which is the screen's colour and not a card's: inside
            the card the actions stand on the card, as `EditForm` already draws them. */}
        {surface === "screen" ? <FormFoot>{actions}</FormFoot> : actions}
      </form>
    </>
  )

  return (
    <>
      <div className="flex flex-1 flex-col gap-4" data-provider-screen={target}>
        {framed(form, `Edit ${row.title}`)}
      </div>
      <ConfirmDestructive
        open={asking}
        title={`Remove ${row.title}'s key?`}
        description={
          refusal ? (
            <span role="alert">{refusal}</span>
          ) : row.sharedWith ? (
            `This is the key ${row.sharedWith} thinks with, so removing it takes it from both.`
          ) : (
            "Anything using it stops working until a new key is set."
          )
        }
        confirmLabel="Remove"
        busy={removing}
        staysOpen
        onOpenChange={setAsking}
        onConfirm={remove}
      />
      {guard.dialog}
    </>
  )
}
