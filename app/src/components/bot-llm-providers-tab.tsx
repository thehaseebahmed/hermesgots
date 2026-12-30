import { useCallback, useEffect, useRef, useState } from "react"
import { useLocation, useNavigate } from "react-router"
import { ChevronDownIcon, PlusIcon } from "lucide-react"

import { Banner, Retry } from "@/components/banner"
import { ConfirmDestructive } from "@/components/confirm-destructive"
import { ProviderMark } from "@/components/provider-marks"
import { Field, KeyField } from "@/components/settings-fields"
import {
  Caption,
  FormActions,
  FormFoot,
  Group,
  PickList,
  PickSurface,
  ValueRow,
  fieldInputClass,
  fieldLabelClass,
  formColumnClass,
  useHeaderAction,
  useHeaderTitle,
} from "@/components/settings-chrome"
import { Button } from "@/components/ui/button"
import { HEADER_BUTTON } from "@/lib/layout"
import { Spinner } from "@/components/ui/spinner"
import { botSubPath, type BotSub } from "@/lib/bot-subs"
import { botTabPath } from "@/lib/bot-tabs"
import { connectionKey } from "@/lib/connection"
import type { Profile } from "@/lib/db"
import { READ_TIMEOUT_MS } from "@/lib/freshness"
import { useLarge } from "@/lib/media"
import { useReadAttempt } from "@/lib/read-attempt"
import { useUnsavedChanges } from "@/lib/unsaved"
import {
  getLlmProviders,
  removeLlmEndpoint,
  removeLlmProviderKey,
  saveLlmEndpoint,
  setLlmProviderBaseUrl,
  setLlmProviderKey,
} from "@/lib/hermes"
import {
  customEndpointId,
  editEndpointBody,
  endpointChanges,
  endpointFieldsOf,
  endpointRows,
  newEndpointBody,
  providerRows,
  saveableEndpointEdit,
  saveableProviderEdit,
  submittableEndpoint,
  submittableKey,
  customKeyEnv,
  TRANSPORTS,
  transportLabel,
  type LlmEndpoint,
  type LlmEndpointDraft,
  type LlmEndpointFields,
  type LlmProviders,
} from "@/lib/llm-providers"
import { API_KEY_LABEL, BASE_URL_LABEL, keyHint } from "@/lib/providers"
import { cn } from "@/lib/utils"

/**
 * What the page says of a write whose answer carried no block: it can't say the write landed — a form
 * emptied and a mask left as it was would read as one that did — so it says that instead, in place,
 * with what was typed still in the field and the question still open.
 */
const UNREAD_ANSWER =
  "This host's answer couldn't be read, so nothing here can say the write landed."


/**
 * The LLM Providers page: the API-key providers this bot's Hermes knows and the custom endpoints it
 * holds, each row's key drawn as the mask the host made of it (`llm_providers.py`). The key itself
 * never leaves the host, so nothing here derives, reveals or compares one — a row's value is the
 * string that arrived, and an empty one is the *Not set* `ValueRow` already draws.
 *
 * A row opens one form for its whole slot. A provider's form holds the key alone and takes the row's
 * mask as its hint, so an empty field writes nothing and only a typed key replaces one. A
 * custom endpoint's form holds every setting its row does — the name, the base URL and model, the
 * transport, the session-affinity header, and the key — filled with what the host holds, and it
 * posts only what changed. In both, the actions stand at the screen's foot: Delete on the left where
 * the slot holds something to delete, Cancel in its place where nothing does, and the back arrow
 * always the way out without a word.
 *
 * The page draws its own sub-screens, the way every page of a bot's settings does: the address tells
 * this component which of them is on screen, and a sub-screen takes the page's place at either width
 * — below 1024px the route pushed it there, and from 1024px it is the pane the page would have drawn
 * in (ADR 0055). So the page's own screens are the page's business, and the settings screen above it
 * holds nothing of what this one holds.
 */
export function LlmProvidersTab({ profile, sub }: { profile: Profile; sub?: BotSub }) {
  const navigate = useNavigate()
  // The page's own address, which is where its sub-screens return to: a form's Cancel, and a write
  // that leaves the screen behind.
  const close = useCallback(
    () => navigate(botTabPath(profile.id, "llm-providers"), { replace: true }),
    [navigate, profile.id],
  )

  // The page's own `+`: the form that adds a custom endpoint, which is a screen of its own.
  if (sub?.id === "add") return <LlmEndpointAddScreen profile={profile} close={close} />
  // One row's slot, named by the target the address carried: a provider's catalog slug, whose whole
  // setting is its key, or an endpoint's `custom:<id>`, whose setting is everything its row holds.
  if (sub?.kind === "detail" && sub.item) {
    const endpointId = customEndpointId(sub.item)
    return endpointId ? (
      <LlmEndpointScreen profile={profile} id={endpointId} />
    ) : (
      <LlmProviderScreen profile={profile} target={sub.item} close={close} />
    )
  }
  return <ProvidersPage profile={profile} />
}

/**
 * The page itself: the providers the host's catalog knows and the custom endpoints it holds. A row
 * opens its slot's form; the header's `+` adds one.
 *
 * The page is only ever reached where the host advertises `llm_providers` (the gate is the route's
 * own, `bot-settings.tsx`'s `PAGE_META`), so a host that can't list them draws no page at all.
 */
function ProvidersPage({ profile }: { profile: Profile }) {
  const navigate = useNavigate()
  const { block, problem, retry } = useLlmProviders(profile)
  // The page's own way to add one: the header's `+`, which opens the form as a sub-screen. Its
  // handler is `navigate` — stable across renders — because the header draws the node it was
  // published with and never re-renders for a change on the page below it.
  useHeaderAction(
    "llm-endpoint-add",
    <Button
      variant="outline"
      size="icon-lg"
      className={HEADER_BUTTON}
      aria-label="Add a custom endpoint"
      title="Add a custom endpoint"
      data-llm-add-endpoint
      onClick={() => navigate(botSubPath(profile.id, "llm-providers", "add"))}
    >
      <PlusIcon />
    </Button>,
  )

  if (!block)
    return (
      <ReadBody
        problem={problem}
        retry={retry}
        loading="data-llm-providers-loading"
        data-bot-llm-providers=""
      />
    )

  const rows = providerRows(block)
  // The endpoints are the same page's second list: a host with none draws no caption at all, since
  // a heading over nothing is a control that can't be pressed.
  const endpoints = endpointRows(block)
  return (
    <div className="flex flex-col gap-4" data-bot-llm-providers>
      {problem && (
        <Banner tone="warning" action={retry && <Retry onRetry={retry} />}>
          {problem}
        </Banner>
      )}
      <Caption>Providers</Caption>
      {rows.length ? (
        <Group>
          {rows.map((row) => (
            <ValueRow
              key={row.target}
              // The vendor's own artwork where the app knows it, and the Model Selector's neutral
              // glyph where it doesn't — one mark component for both lists, so the two screens can
              // never answer "which logo is this provider" differently.
              leading={<ProviderMark slug={row.target} className="size-5" />}
              title={row.title}
              purpose={row.purpose || undefined}
              // The mask, or nothing: `ValueRow` draws an empty value as *Not set*, which is the
              // truth about a provider with no key — there is no separate flag to disagree with it.
              value={row.value}
              onClick={() => navigate(botSubPath(profile.id, "llm-providers", "key", row.target))}
              data-setting={`llm-provider-${row.target}`}
            />
          ))}
        </Group>
      ) : (
        <p className="px-5 py-8 text-center text-sm text-muted-foreground">
          No providers. This bot&apos;s Hermes lists none with an API key to set.
        </p>
      )}
      {endpoints.length > 0 && (
        <>
          <Caption>Custom endpoints</Caption>
          <Group>
            {endpoints.map((endpoint) => {
              // The endpoint's own id, read back out of the address its key is written to: the row's
              // target is one fact, and the name this page knows the endpoint by is that fact read.
              const id = customEndpointId(endpoint.target)
              return (
                <ValueRow
                  key={id}
                  leading={<ProviderMark slug={id} name={endpoint.title} className="size-5" />}
                  title={endpoint.title}
                  purpose={endpoint.purpose || undefined}
                  value={endpoint.value}
                  onClick={() =>
                    navigate(botSubPath(profile.id, "llm-providers", "key", endpoint.target))
                  }
                  data-setting={`llm-endpoint-${id}`}
                />
              )
            })}
          </Group>
        </>
      )}
    </div>
  )
}

/**
 * One provider's whole slot: the screen a provider's row opens, holding the key this bot holds for it
 * and, where the host's catalog names a variable for one, the address it dials. It is the same shape
 * an endpoint's form is — the key the mask stands in for, and a URL drawn whole, since an address is
 * not a secret — and one Save writes whichever of them changed.
 *
 * The mask the row drew is the key field's hint while the key is set, and the variable it is written
 * to is the hint while it is not: an empty field writes no key at all and only something typed over it
 * replaces one. The address is the opposite — the host's own value is filled in, so a reader edits or
 * clears the address that is set rather than typing one they can't see. Clearing it takes the override
 * out again and leaves the provider dialling its own address.
 *
 * Save is dead until `saveableProviderEdit` says the form holds something worth writing — a key
 * `submittableKey` accepts, or an address that differs from the row's — and the answer to a write is
 * the fresh block, so the mask the field then shows is the host's new one rather than the app's
 * guess. The key is written first where both changed, because a refused key is the one refusal a
 * retry from this screen can fix; a refusal either way stands on the screen with the form as the
 * reader left it.
 *
 * Where the provider holds a key, the bar leads with *Delete key* — behind `ConfirmDestructive`, whose
 * question names the provider — and elsewhere with *Cancel*, which is the back arrow's own promise:
 * a screen with nothing to delete has nothing to undo. A removal refused or unreadable is said on the
 * screen, with the key still drawn.
 */
export function LlmProviderScreen({
  profile,
  target,
  close,
}: {
  profile: Profile
  target: string
  /** The page's own address: where Cancel, and a slot with nothing to cancel, lead. */
  close: () => void
}) {
  const large = useLarge()
  const { block, problem, keep, retry } = useLlmProviders(profile)
  // What a write that landed remakes the form by: a key field whose reader had revealed it goes back
  // to hidden, and no field carries what was typed beyond the block the write answered.
  const [written, setWritten] = useState(0)
  const [saving, setSaving] = useState(false)
  const [refusal, setRefusal] = useState<string>()
  // The removal's own question, and the write it is holding open: `busy` keeps the dialog up while
  // the host is asked, so a refusal is read before the question is dismissed by hand.
  const [asking, setAsking] = useState(false)
  const [removing, setRemoving] = useState(false)
  // What the form holds: a key typed over the mask, and an address the reader changed. The address
  // untouched is not a draft at all — it reads the row's own value — so a write that moved only the
  // key can't carry a URL the form happened to send back.
  const [typedKey, setTypedKey] = useState("")
  const [typedUrl, setTypedUrl] = useState<string>()
  // The heading carries the verb and names whose slot this is; the route knows only the slug. Asked
  // before the early returns, since a hook after one would run only once the block landed.
  const provider = block?.providers.find((one) => one.slug === target)
  useHeaderTitle(block ? `Edit ${provider?.label ?? target}` : undefined)
  const masked = provider?.masked ?? null
  const heldUrl = provider?.base_url ?? ""
  const draftUrl = typedUrl ?? heldUrl
  const ready = saveableProviderEdit(heldUrl, draftUrl, typedKey, masked)
  const changed = typedKey.trim().length > 0 || draftUrl.trim() !== heldUrl.trim()
  // A back would throw the form away, so the screen asks first where it is the screen: a pane beside
  // the page is the same form, and its back leaves it.
  useUnsavedChanges(!large && changed)

  if (!block)
    return (
      <ReadBody
        problem={problem}
        retry={retry}
        loading="data-llm-provider-loading"
        data-llm-provider-slot={target}
      />
    )

  // The address is reachable by hand, so a target this host doesn't list says so rather than drawing
  // a form whose write the host would refuse.
  if (!provider)
    return (
      <div className="flex flex-col gap-4" data-llm-provider-slot={target}>
        <p className="px-5 py-8 text-center text-sm text-muted-foreground">
          This bot&apos;s Hermes lists no provider by that name.
        </p>
      </div>
    )

  // A write landed: draw the block it answered, and leave the form holding nothing — the key it
  // wrote is the host's to mask, and the address is the one the host now holds. Called once the
  // last write the Save carries has answered, never between the two: an address typed beside a key
  // is still the reader's until the write that carries it has landed or refused.
  const settle = (next: LlmProviders) => {
    keep(next)
    setTypedKey("")
    setTypedUrl(undefined)
    setWritten((count) => count + 1)
  }

  const submit = async () => {
    if (!ready || saving) return
    setSaving(true)
    setRefusal(undefined)
    try {
      // The key first: a key the host refuses is the one refusal this screen's reader can answer,
      // and it leaves the address that was typed where it is.
      const wroteKey = submittableKey(typedKey, masked)
      if (wroteKey) {
        const answered = await setLlmProviderKey(profile, target, typedKey.trim())
        if (!answered) {
          // No block came back, so the write may not have landed at all: say so, and keep what was
          // typed rather than emptying the form over the mask it drew before.
          setRefusal(UNREAD_ANSWER)
          return
        }
        // The key landed and the field lets go of it, since the host's mask stands for it from here.
        // The address stays as the reader typed it: the write that carries it has not run yet.
        keep(answered)
        setTypedKey("")
      }
      if (draftUrl.trim() !== heldUrl.trim()) {
        const answered = await setLlmProviderBaseUrl(profile, target, draftUrl.trim())
        if (!answered) {
          setRefusal(UNREAD_ANSWER)
          return
        }
        settle(answered)
      } else if (wroteKey) {
        // The key's write was the whole of it: the form is made again over the block it answered.
        setWritten((count) => count + 1)
      }
    } catch (error: unknown) {
      // Said where it was read: the host's own sentence, with the form kept so a retry is a tap.
      setRefusal(error instanceof Error ? error.message : "Couldn't save that provider.")
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (removing) return
    setRemoving(true)
    setRefusal(undefined)
    await removeLlmProviderKey(profile, target)
      .then((next) => {
        if (!next) {
          // An answer with no block can't say the key went, so the question stays up with the
          // sentence that says so, and the field still holds the mask it drew.
          setRefusal(UNREAD_ANSWER)
          return
        }
        // The block the removal answered is the one the screen draws now: that row is *Not set*, the
        // field falls back to a hint, and with nothing left to delete the bar offers Cancel.
        settle(next)
        setAsking(false)
      })
      .catch((error: unknown) => {
        // Said in the question itself, which stays up: the host's words are read before it is
        // dismissed, and a retry is one tap.
        setRefusal(error instanceof Error ? error.message : "Couldn't remove that key.")
      })
      .finally(() => setRemoving(false))
  }

  return (
    <div className="flex flex-1 flex-col gap-4" data-llm-provider-slot={target}>
      {refusal && (
        <Banner tone="error">
          <span role="alert">{refusal}</span>
        </Banner>
      )}
      {/* One form for the slot, the way an endpoint's is: the key field carries what every secret in
          Settings carries — a show/hide toggle, and the mask as its hint — and the address
          stands under it where the provider has one, filled with what the host holds. The actions
          sit on the screen's floor, and the bar's left action is the key's removal where the host
          holds one — a slot with nothing to delete leads with Cancel instead. */}
      <form
        key={`llm-provider-${written}`}
        className={formColumnClass}
        data-llm-provider-form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <div className="flex flex-col gap-4">
          {/* The field is named for what it holds, and its hint says which key it writes: the
              variable while none is set, the mask once one is (ADR 0265). */}
          <KeyField
            id="llm-provider-key"
            label={API_KEY_LABEL}
            attribute="data-llm-provider-key"
            placeholder={keyHint(masked, provider.env)}
            value={typedKey}
            onChange={setTypedKey}
          />
          {provider.base_url_env && (
            <Field
              prefix="llm-provider"
              name="base-url"
              label={BASE_URL_LABEL}
              type="url"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder={provider.base_url_env}
              value={draftUrl}
              onChange={(event) => setTypedUrl(event.target.value)}
            />
          )}
        </div>
        <FormFoot>
          <FormActions
            onReset={
              masked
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
            onCancel={masked ? undefined : close}
          />
        </FormFoot>
      </form>
      <ConfirmDestructive
        open={asking}
        title={`Remove ${provider.label}'s key?`}
        description={
          refusal ? (
            <span role="alert">{refusal}</span>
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
    </div>
  )
}

/**
 * One custom endpoint's whole setting: the slot screen an endpoint's row opens, under the endpoint's
 * own name — a reader who lands here by address knows which endpoint they are editing, which their
 * target `custom:<id>` does not say — and one form holding every field the host keeps for it.
 *
 * The read is the page's own block again (`GET llm-providers`), because the endpoints' settings arrive
 * with it; a row that has gone from the host since the address was written says so rather than
 * drawing a form whose write the host would refuse. The form itself is remounted on the block each
 * write answers, so the fields it then holds are the host's, and the key field is empty with the new
 * mask as its hint, or the variable where the bot holds none.
 */
export function LlmEndpointScreen({
  profile,
  id,
}: {
  profile: Profile
  /** The endpoint this address names, read out of `custom:<id>`. */
  id: string
}) {
  const navigate = useNavigate()
  const { block, problem, keep, retry } = useLlmProviders(profile)
  const [written, setWritten] = useState(0)
  const endpoint = block?.endpoints.find((one) => one.id === id)
  // A form's heading carries the verb, and names what it edits: a provider by its label, an endpoint
  // as the custom provider it is — the route knows only the id, and the id is not a name.
  useHeaderTitle("Edit Custom Provider")
  // A removal that landed leaves this screen with nothing to report: the page draws the block that
  // removal answered, with no read in between.
  const removed = useCallback(
    (next: LlmProviders) =>
      navigate(botTabPath(profile.id, "llm-providers"), { replace: true, state: { llm: next } }),
    [navigate, profile.id],
  )

  if (!block)
    return (
      <ReadBody
        problem={problem}
        retry={retry}
        loading="data-llm-endpoint-loading"
        data-llm-endpoint-slot={id}
      />
    )

  if (!endpoint)
    return (
      <div className="flex flex-col gap-4" data-llm-endpoint-slot={id}>
        <p className="px-5 py-8 text-center text-sm text-muted-foreground">
          This bot&apos;s Hermes lists no custom endpoint by that name.
        </p>
      </div>
    )

  return (
    <EndpointForm
      key={`${id}:${written}`}
      profile={profile}
      endpoint={endpoint}
      keep={keep}
      onWrite={() => setWritten((count) => count + 1)}
      onRemoved={removed}
    />
  )
}

/**
 * One endpoint's form, as the screen the route pushed (or the pane beside the page from 1024px): a
 * field per setting the host keeps, filled with what the row holds, and the actions on the screen's
 * floor.
 *
 * Save is offered for a form that holds something worth writing — a field that differs from the row,
 * or a key typed over the mask — so opening a row and pressing Save writes nothing. What it writes is
 * `editEndpointBody`: the id, the fields that differ, and the key only where one was typed, never the
 * mask. A setting cleared is a value like any other (the transport's empty string is Automatic, the
 * header's is none), so a user can take one back off the host.
 *
 * *Delete endpoint* is the bar's left action wherever the endpoint is — its entry and its key are one
 * resource — and asks first. The host refuses the endpoint the bot's model runs on, in its own
 * sentence, which stands on this screen with the endpoint still drawn; nothing here can switch a
 * model, so a retry from here could only fail the same way.
 */
function EndpointForm({
  profile,
  endpoint,
  keep,
  onWrite,
  onRemoved,
}: {
  profile: Profile
  endpoint: LlmEndpoint
  keep: (next: LlmProviders) => void
  /** A write that landed: the screen remounts this form on the block it answered. */
  onWrite: () => void
  onRemoved: (next: LlmProviders) => void
}) {
  const large = useLarge()
  // The row as the form opened on it, and the values it holds now: the first is what "changed" is
  // measured against, so a field typed back to where it started offers no Save again.
  const [held] = useState<LlmEndpointFields>(() => endpointFieldsOf(endpoint))
  const [draft, setDraft] = useState<LlmEndpointFields>(() => endpointFieldsOf(endpoint))
  const [key, setKey] = useState("")
  const [saving, setSaving] = useState(false)
  const [refusal, setRefusal] = useState<string>()
  const [asking, setAsking] = useState(false)
  const [removing, setRemoving] = useState(false)

  const masked = endpoint.masked
  const ready = saveableEndpointEdit(held, draft, key, masked)
  const changed =
    key.trim().length > 0 || Object.keys(endpointChanges(held, draft)).length > 0
  // A back would throw the form away, so the screen asks first where it is the screen: a pane beside
  // the page is the same form, and its back leaves it.
  useUnsavedChanges(!large && changed)

  const set = (field: keyof LlmEndpointFields) => (value: string) =>
    setDraft((held) => ({ ...held, [field]: value }))

  const submit = () => {
    if (!ready || saving) return
    setSaving(true)
    setRefusal(undefined)
    void saveLlmEndpoint(profile, editEndpointBody(endpoint.id, held, draft, key, masked))
      .then((next) => {
        if (!next) {
          // The host answered without its block, so nothing here can say the write landed: say that,
          // and keep every field as the user left it rather than redrawing over the answer.
          setRefusal(UNREAD_ANSWER)
          return
        }
        keep(next)
        onWrite()
      })
      .catch((error: unknown) => {
        // Said where it was read: the host's own sentence, with the fields kept so a retry is a tap.
        setRefusal(error instanceof Error ? error.message : "Couldn't save that endpoint.")
      })
      .finally(() => setSaving(false))
  }

  const remove = async () => {
    if (removing) return
    setRemoving(true)
    setRefusal(undefined)
    await removeLlmEndpoint(profile, endpoint.id)
      .then((next) => {
        if (!next) {
          // An answer with no block can't say the endpoint went, and leaving the screen would read
          // as one that did: the sentence stands here, with the endpoint still drawn.
          setRefusal(UNREAD_ANSWER)
          setAsking(false)
          return
        }
        onRemoved(next)
      })
      .catch((error: unknown) => {
        // The host's sentence, on the screen rather than in the question: the model this endpoint
        // runs has to be switched somewhere this page can't reach, so a retry from here could only
        // fail the same way. The question is done and the endpoint is drawn as it was.
        setRefusal(error instanceof Error ? error.message : "Couldn't remove that endpoint.")
        setAsking(false)
      })
      .finally(() => setRemoving(false))
  }

  return (
    <>
      {refusal && (
        <Banner tone="error">
          <span role="alert">{refusal}</span>
        </Banner>
      )}
      <form
        className={formColumnClass}
        data-llm-endpoint-form
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <div className="flex flex-col gap-4">
          <Field
            name="name"
            label="NAME"
            autoComplete="off"
            placeholder="Home box"
            value={draft.name}
            onChange={(event) => set("name")(event.target.value)}
          />
          <Field
            name="base-url"
            label="API"
            type="url"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="http://127.0.0.1:8080/v1"
            value={draft.base_url}
            onChange={(event) => set("base_url")(event.target.value)}
          />
          <Field
            name="model"
            label="DEFAULT_MODEL"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="The model this endpoint serves"
            value={draft.model}
            onChange={(event) => set("model")(event.target.value)}
          />
          <TransportField value={draft.transport} onChange={set("transport")} />
          <Field
            name="affinity"
            label="SESSION_AFFINITY_HEADER"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="x-litellm-session-id"
            value={draft.affinity}
            onChange={(event) => set("affinity")(event.target.value)}
          />
          <KeyField
            id="llm-endpoint-key"
            label={API_KEY_LABEL}
            attribute="data-llm-endpoint-key"
            placeholder={keyHint(masked, endpoint.key_env)}
            value={key}
            onChange={setKey}
          />
        </div>
        <FormFoot>
          <FormActions
            onReset={() => {
              setRefusal(undefined)
              setAsking(true)
            }}
            resetLabel="Delete"
            destructive
            disabled={!ready}
            busy={saving}
          />
        </FormFoot>
      </form>
      <ConfirmDestructive
        open={asking}
        title={`Remove ${endpoint.name}?`}
        description="Anything pinned to it stops working."
        confirmLabel="Remove"
        busy={removing}
        staysOpen
        onOpenChange={setAsking}
        onConfirm={remove}
      />
    </>
  )
}

/**
 * A custom endpoint added: the form the page's `+` opens, drawn as a sub-screen of its own, holding
 * the same settings the row's form does. The four it needs are a name, a base URL, a model and a key;
 * the transport and the affinity header are offered where the endpoint wants them and sent only when
 * they were given (`newEndpointBody`), so a plain OpenAI-compatible endpoint is still four fields.
 *
 * The write is the host's own: it validates the URL, slugs the id, writes the entry and puts the key
 * in the bot's `.env`, so a refusal (a URL with no host, a name an endpoint already carries) is the
 * host's sentence, shown here in place with the fields kept so a retry is one tap. On success the form
 * leaves and the block that write answered is handed to the page with the navigation: the page draws
 * the new row — its id as the host slugged it, its key as the host masked it — rather than asking
 * again for what it was just told.
 */
export function LlmEndpointAddScreen({
  profile,
  close,
}: {
  profile: Profile
  /** The page's own address: where the form's Cancel and a finished write both go. */
  close: () => void
}) {
  const navigate = useNavigate()
  const [draft, setDraft] = useState<LlmEndpointDraft>({
    name: "",
    base_url: "",
    model: "",
    key: "",
    transport: "",
    affinity: "",
  })
  const [saving, setSaving] = useState(false)
  const [refusal, setRefusal] = useState<string>()
  const ready = submittableEndpoint(draft)
  // A back would throw away what was typed, so the screen holds a draft the way every other
  // Settings form does: whatever any one of the fields says is a change no Save has taken.
  useUnsavedChanges(Object.values(draft).some((held) => held.length > 0))

  const set = (field: keyof LlmEndpointDraft) => (value: string) =>
    setDraft((held) => ({ ...held, [field]: value }))

  const submit = () => {
    if (!ready || saving) return
    setSaving(true)
    setRefusal(undefined)
    void saveLlmEndpoint(profile, newEndpointBody(draft))
      .then((next) => {
        // The block the write answered is the one the page draws: it rides this navigation, so no
        // read of the page's own can stand between the write and the row it added.
        navigate(botTabPath(profile.id, "llm-providers"), {
          replace: true,
          state: next ? { llm: next } : undefined,
        })
      })
      .catch((error: unknown) => {
        // Said where it was read: the host's own sentence, with the fields kept.
        setRefusal(error instanceof Error ? error.message : "Couldn't add that endpoint.")
        setSaving(false)
      })
  }

  return (
    <>
      {refusal && (
        <Banner tone="error">
          <span role="alert">{refusal}</span>
        </Banner>
      )}
      <div data-llm-endpoint-add>
        <form
          className={formColumnClass}
          data-llm-endpoint-add-form
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <div className="flex flex-col gap-4">
            <Field
              name="name"
              label="NAME"
              autoComplete="off"
              placeholder="Home box"
              value={draft.name}
              onChange={(event) => set("name")(event.target.value)}
            />
            <Field
              name="base-url"
              label="API"
              type="url"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder="http://127.0.0.1:8080/v1"
              value={draft.base_url}
              onChange={(event) => set("base_url")(event.target.value)}
            />
            <Field
              name="model"
              label="DEFAULT_MODEL"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder="The model this endpoint serves"
              value={draft.model}
              onChange={(event) => set("model")(event.target.value)}
            />
            <TransportField
              value={draft.transport ?? ""}
              onChange={set("transport")}
            />
            <Field
              name="affinity"
              label="SESSION_AFFINITY_HEADER"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder="x-litellm-session-id"
              value={draft.affinity ?? ""}
              onChange={(event) => set("affinity")(event.target.value)}
            />
            <KeyField
              id="llm-endpoint-key"
              label={API_KEY_LABEL}
              attribute="data-llm-endpoint-key"
              placeholder={customKeyEnv(draft.name)}
              value={draft.key}
              onChange={set("key")}
            />
          </div>
          <FormFoot>
            <FormActions onCancel={close} disabled={!ready} busy={saving} />
          </FormFoot>
        </form>
      </div>
    </>
  )
}

/**
 * The transport an endpoint sends on, as a pick: the filled pill a field is, saying the choice it
 * holds, and the four the host itself names. Automatic is a choice rather than a blank — an endpoint
 * that pins nothing is the ordinary case, and the runtime then guesses from the address — and the
 * empty string is how the host spells it, so Automatic is what the pick writes back.
 */
function TransportField({
  value,
  onChange,
}: {
  value: string
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-col gap-2">
      <span id="llm-endpoint-transport-label" className={fieldLabelClass}>
        TRANSPORT
      </span>
      <button
        type="button"
        id="llm-endpoint-transport"
        aria-labelledby="llm-endpoint-transport-label"
        data-llm-endpoint-transport
        onClick={() => setOpen(true)}
        className={cn(fieldInputClass, "flex items-center justify-between gap-2 text-left")}
      >
        <span className="truncate">{transportLabel(value)}</span>
        <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
      </button>
      <PickSurface open={open} onOpenChange={setOpen} title="Transport">
        <PickList
          label="Transport"
          searchable={false}
          selected={value}
          options={TRANSPORTS.map((one) => ({ id: one.value, label: one.label }))}
          onPick={(next) => {
            onChange(next)
            setOpen(false)
          }}
        />
      </PickSurface>
    </div>
  )
}

/**
 * What a page or a slot draws where its read came back without a block: the notice carrying the
 * host's sentence and, where that read threw, the one control that asks it again — or the loader
 * while the answer is owed. One body for the page and both of its slots, since one page family
 * reads one way.
 */
function ReadBody({
  problem,
  retry,
  loading,
  ...marks
}: {
  problem?: string
  /** The same read asked again, where the last one threw — and nothing where it answered. */
  retry?: () => Promise<void>
  /** The mark the loader wears, so a test names the read it is waiting on. */
  loading: string
} & Record<`data-${string}`, string | undefined>) {
  if (!problem)
    return (
      <div className="flex items-center justify-center py-16" {...{ [loading]: true }}>
        <Spinner />
      </div>
    )
  return (
    <div className="flex flex-col gap-4" {...marks}>
      <Banner tone="warning" action={retry && <Retry onRetry={retry} />}>
        {problem}
      </Banner>
    </div>
  )
}

/**
 * The page's block, and a write's answer folded into it: one read on the connection the page belongs
 * to, and the block a write answers kept where the screen is already drawing.
 *
 * The block a page draws belongs to the read that answered it: a page asked again draws nothing
 * until its own answer lands, so a failure never stands over the rows of the answer before it. A
 * block a write answered is the exception and the point — it rides the navigation that returns to
 * the page, and is drawn once instead of read again.
 *
 * `retry` is the same read asked again, and exists only where that read threw: a host that answered
 * without listing its providers has answered, and asking again cannot change it.
 */
function useLlmProviders(profile: Profile) {
  const location = useLocation()
  const navigate = useNavigate()
  // The block a screen that wrote one hands over: read once, then let go of — so a page returned to
  // later asks for itself and a stale answer can never be drawn twice.
  const handed = useRef((location.state as { llm?: LlmProviders } | null)?.llm)
  const [block, setBlock] = useState<LlmProviders | undefined>(handed.current)
  const [problem, setProblem] = useState<string>()
  const connection = connectionKey(profile)
  const { attempt, landed, landedThrew, release, retry } = useReadAttempt(connection)
  // This screen's own address, for the replace that takes the block off the entry it rode in on.
  const here = `${location.pathname}${location.search}`

  useEffect(() => {
    let cancelled = false
    if (handed.current) {
      // Already the host's answer, and a newer one than any read could give: asking again would
      // draw the answer to a read over the answer to the write. The entry it rode on is left holding
      // nothing, though, because a history entry outlives this mount: a page returned to it later
      // must read the host rather than draw the block captured when the write happened. `quiet` says
      // the screen didn't move, so the replace doesn't animate it.
      handed.current = undefined
      navigate(here, { replace: true, state: { quiet: true } })
      return
    }
    setBlock(undefined)
    void getLlmProviders(profile, AbortSignal.timeout(READ_TIMEOUT_MS))
      .then((next) => {
        if (cancelled) return
        setProblem(next ? undefined : "This host doesn't list its LLM providers.")
        if (next) setBlock(next)
        landed()
      })
      .catch((error: unknown) => {
        if (cancelled) return
        // A read that failed is still an answer: the page says what the host said.
        setProblem(
          error instanceof Error ? error.message : "Couldn't read this bot's LLM providers.",
        )
        landedThrew()
      })
    return () => {
      cancelled = true
      release(attempt)
    }
    // The connection is what the answer belongs to: another bot's read is not this page's, and
    // `attempt` is the read asked again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id, connection, attempt])

  return {
    block,
    problem,
    /** A write answered: draw that block, and nothing of the read's refusal stands over it. */
    keep: (next: LlmProviders) => {
      setProblem(undefined)
      setBlock(next)
    },
    /** The same read, asked again — and nothing at all where the last one did not throw. */
    retry,
  }
}
