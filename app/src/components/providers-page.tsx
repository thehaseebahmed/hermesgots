/**
 * The bot's Providers page, under its profile: every model provider its host knows, with the mask
 * of the key it holds or Not set, the accounts the host signs in to through a vendor's own login,
 * the speech-to-text providers it can be told to hear with, then the custom endpoints the host
 * keeps. A key row opens a sheet that replaces the key, points the provider at another address
 * where the host has a place for one, and removes a provider's key; an account row opens the
 * sheet that signs in or signs out. The key never comes back to the app; only the host's mask and
 * its login state word do.
 *
 * Adding and editing custom endpoints isn't here yet.
 */
import { KeyRoundIcon, LogInIcon, ServerIcon } from "lucide-react"
import { lazy, Suspense, useState } from "react"

import { AccountSheet } from "@/components/account-sheet"
import { Banner, Retry } from "@/components/banner"
import { Presence } from "@/components/presence"
import { NOT_SET, SettingsRow, SettingsSection } from "@/components/profile-parts"
import { Button } from "@/components/ui/button"
import { SearchField } from "@/components/search-field"
import { AskOnce, BottomSheet, SheetHead } from "@/components/sheets"
import { Input } from "@/components/ui/input"
import {
  accountRows,
  accountTarget,
  NOT_CONNECTED,
  type LlmAccountRow,
} from "@/lib/llm-accounts"
import { useProviderAccounts } from "@/lib/llm-accounts-host"
import {
  customTarget,
  endpointRows,
  providerRows,
  submittableKey,
  type LlmProviderRow,
  type LlmProviders,
} from "@/lib/llm-providers"
import type { HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"
import {
  removeProviderKey,
  setProviderAddress,
  setProviderKey,
  useProviders,
} from "@/lib/providers-host"
import {
  removeSttProviderKey,
  setSttProviderAddress,
  setSttProviderKey,
  useSttProviders,
} from "@/lib/stt-host"
import { sttProviderOf, sttProviderRows, type SttProviderRow } from "@/lib/stt-providers"
import { tell } from "@/lib/tell"
import { play } from "@/lib/sounds"

const GuideTip = lazy(() =>
  import("@/components/setup-guide-tip").then((m) => ({ default: m.GuideTip })),
)

/** Past this many providers the page offers a search. */
const SEARCH_FROM = 8

type RowTarget = LlmProviderRow | SttProviderRow

/** The Providers page's key rows while its host reads. */
function ProvidersSkeleton({ label }: { label: string }) {
  return (
    <div role="status" data-skeleton="providers" className="m-skeleton flex flex-col gap-5">
      <span className="sr-only">{label}</span>
      <SettingsSection title="Providers">
        {[0, 1].map((row) => (
          <div key={row} aria-hidden className="flex min-h-[60px] items-center gap-3 px-5 py-3">
            <span className="m-skeleton-block size-5 shrink-0 rounded-md" />
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="m-skeleton-block h-4 w-1/3 rounded-full" />
              <span className="m-skeleton-block h-3 w-1/4 rounded-full" />
            </span>
          </div>
        ))}
      </SettingsSection>
    </div>
  )
}

export function ProvidersPage({
  name,
  host,
  llmOn,
  accountsOn,
  sttOn,
  guide,
}: {
  name: string
  host: HostConnection
  /** Whether the host lists and writes model provider keys. */
  llmOn: boolean
  /** Whether the host lists and signs in its provider accounts. */
  accountsOn: boolean
  /** Whether the host can write a speech provider's key at all. */
  sttOn: boolean
  guide?: { onReady: (provider: string) => void; onClose: () => void }
}) {
  const providers = useProviders(host, name, llmOn)
  const speech = useSttProviders(host, name, sttOn)
  const accounts = useProviderAccounts(host, name, accountsOn)
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState<string>()
  const block: LlmProviders =
    llmOn && providers.read.state === "read"
      ? providers.read.value
      : { providers: [], endpoints: [] }
  const speechRead = speech.read
  const sttProviders = speechRead.state === "read" ? speechRead.value : []
  const sttRows = speechRead.state === "read" ? sttProviderRows(sttProviders, block) : []
  const accountList = accountsOn && accounts.read.state === "read" ? accounts.read.value : []
  const accountRowsShown = accountRows(accountList)
  const rows = (() => {
    const q = query.trim().toLowerCase()
    const matches = (row: { title: string; purpose?: string }) =>
      !q ||
      row.title.toLowerCase().includes(q) ||
      (row.purpose ?? "").toLowerCase().includes(q)
    return {
      providers: providerRows(block).filter(matches),
      stt: sttRows.filter(matches),
      endpoints: endpointRows(block).filter(matches),
      accounts: accountRowsShown.filter((row) => matches({ title: row.title })),
    }
  })()

  if (
    (llmOn && providers.read.state === "reading") ||
    (sttOn && speechRead.state === "reading") ||
    (accountsOn && accounts.read.state === "reading")
  )
    return <ProvidersSkeleton label={`Reading ${name}’s providers…`} />
  if (llmOn && providers.read.state === "failed")
    return (
      <Banner action={<Retry onRetry={async () => providers.again()} />}>
        {providers.read.said}
      </Banner>
    )

  const provider = block.providers.find((p) => p.slug === open)
  const endpoint = block.endpoints.find((e) => customTarget(e.id) === open)
  const stt = sttProviders.find((p) => p.name === sttProviderOf(open ?? ""))
  const account = accountList.find((one) => accountTarget(one.id) === open)
  const llmRow = [...providerRows(block), ...endpointRows(block)].find((r) => r.target === open)
  const sttRow = sttRows.find((r) => r.target === open)
  const row: RowTarget | undefined = sttRow ?? llmRow
  const total =
    block.providers.length + block.endpoints.length + sttRows.length + accountRowsShown.length
  return (
    <div className="m-loaded flex flex-col gap-5">
      {total >= SEARCH_FROM && (
        <SearchField value={query} onChange={setQuery} label="Search providers" />
      )}
      {sttOn && speechRead.state === "failed" && (
        <Banner tone="warning" action={<Retry onRetry={async () => speech.again()} />}>
          {speechRead.said}
        </Banner>
      )}
      {accountsOn && accounts.read.state === "failed" && (
        <Banner tone="warning" action={<Retry onRetry={async () => accounts.again()} />}>
          {accounts.read.said}
        </Banner>
      )}
      <ProviderRows
        rows={rows}
        onOpen={setOpen}
        guideSlot={Boolean(guide && !row && !account)}
      />
      {total > 0 &&
        !rows.providers.length &&
        !rows.stt.length &&
        !rows.endpoints.length &&
        !rows.accounts.length && (
          <p className="py-8 text-center text-muted-foreground">
            {query ? "Nothing matches that." : `${name}’s host lists no providers.`}
          </p>
        )}
      {total === 0 && (
        <p className="py-8 text-center text-muted-foreground">{name}’s host lists no providers.</p>
      )}
      {guide && !row && !account && (
        <Suspense fallback={null}>
          <GuideTip
            anchor="host-stt-provider-list"
            alignAnchor="host-stt-provider-list"
            placement="below"
            spotlightPadding={8}
            title="Choose any speech provider"
            body="These are the speech-to-text services. Open the one you want, then add its key or reuse a saved key."
            onClose={guide.onClose}
          />
        </Suspense>
      )}
      <Presence>
        {account && (
          <AccountSheet
            key={account.id}
            host={host}
            account={account}
            onClose={() => setOpen(undefined)}
            onSignedIn={() => {
              accounts.again()
              setOpen(undefined)
            }}
            onDisconnected={(next) => {
              accounts.keep(next)
              setOpen(undefined)
            }}
          />
        )}
        {row && (
          <KeySheet
            key={row.target}
            row={row}
            keySet={Boolean(row.value) || Boolean(stt?.keySet)}
            env={stt?.env ?? provider?.env ?? endpoint?.key_env ?? ""}
            addressEnv={sttRow?.addressEnv ?? provider?.base_url_env ?? ""}
            address={sttRow?.address ?? provider?.base_url ?? ""}
            guide={
              guide && stt
                ? {
                    onClose: guide.onClose,
                    onUseExisting: () => {
                      setOpen(undefined)
                      guide.onReady(stt.name)
                    },
                  }
                : undefined
            }
            onClose={() => setOpen(undefined)}
            onSave={async (key, address) => {
              let updated = sttProviders
              if (key) {
                if (stt) {
                  updated = await setSttProviderKey(host, stt.name, key)
                  speech.keep(updated)
                } else providers.keep(await setProviderKey(host, row.target, key))
              }
              if (address !== undefined) {
                if (stt) {
                  updated = await setSttProviderAddress(host, stt.name, address)
                  speech.keep(updated)
                } else providers.keep(await setProviderAddress(host, row.target, address))
              }
              setOpen(undefined)
              if (
                guide &&
                stt &&
                updated.some((p) => p.name === stt.name && (p.keySet || p.masked))
              )
                guide.onReady(stt.name)
            }}
            onRemove={
              stt
                ? Boolean(stt.masked) || Boolean(stt.keySet)
                  ? async () => {
                      speech.keep(await removeSttProviderKey(host, stt.name))
                      setOpen(undefined)
                    }
                  : undefined
                : provider && row.value
                  ? async () => {
                      providers.keep(await removeProviderKey(host, row.target))
                      setOpen(undefined)
                    }
                  : undefined
            }
          />
        )}
      </Presence>
    </div>
  )
}

/** Shared rows so the guided story and the live Providers page use the same controls. */
export function ProviderRows({
  rows,
  onOpen,
  guideSlot = false,
}: {
  rows: {
    providers: LlmProviderRow[]
    stt: SttProviderRow[]
    endpoints: LlmProviderRow[]
    accounts?: LlmAccountRow[]
  }
  onOpen: (target: string) => void
  /** In-flow coach, with the layout's existing 20px section gap and 16px after it. */
  guideSlot?: boolean
}) {
  return (
    <>
      {rows.accounts && rows.accounts.length > 0 && (
        <SettingsSection title="Accounts">
          {rows.accounts.map((one) => (
            <SettingsRow
              key={one.target}
              icon={LogInIcon}
              title={one.title}
              value={one.value || NOT_CONNECTED}
              onClick={() => onOpen(one.target)}
            />
          ))}
        </SettingsSection>
      )}
      {rows.providers.length > 0 && (
        <SettingsSection title="Providers">
          {rows.providers.map((one) => (
            <SettingsRow
              key={one.target}
              icon={KeyRoundIcon}
              title={one.title}
              value={one.value ? `Key ${one.value}` : NOT_SET}
              onClick={() => onOpen(one.target)}
            />
          ))}
        </SettingsSection>
      )}
      {rows.stt.length > 0 && (
        <SettingsSection title="Speech-to-text providers" setupAnchor="host-stt-provider-list">
          {rows.stt.map((one) => (
            <SettingsRow
              key={one.target}
              icon={KeyRoundIcon}
              title={one.title}
              value={one.configured ? one.line : NOT_SET}
              onClick={() => onOpen(one.target)}
            />
          ))}
        </SettingsSection>
      )}
      {guideSlot && rows.stt.length > 0 && (
        <div data-setup-tip-slot="host-stt-provider-list" className="pb-4" />
      )}
      {rows.endpoints.length > 0 && (
        <SettingsSection title="Its own endpoints">
          {rows.endpoints.map((one) => (
            <SettingsRow
              key={one.target}
              icon={ServerIcon}
              title={one.title}
              sub={one.purpose}
              value={one.value ? `Key ${one.value}` : NOT_SET}
              onClick={() => onOpen(one.target)}
            />
          ))}
        </SettingsSection>
      )}
    </>
  )
}
export function KeySheet({
  row,
  keySet,
  env,
  addressEnv,
  address,
  onClose,
  onSave,
  onRemove,
  guide,
}: {
  row: { title: string; value: string }
  /** Whether the host holds a key for this provider, so the sheet says so and offers removal. */
  keySet: boolean
  env: string
  /** The variable a custom address is kept in, or empty where the provider has one address. */
  addressEnv: string
  address: string
  onClose: () => void
  /** A typed key (or empty), and a changed address (or undefined). */
  onSave: (key: string, address: string | undefined) => Promise<void>
  onRemove?: () => Promise<void>
  guide?: { onClose: () => void; onUseExisting: () => void }
}) {
  const [key, setKey] = useState("")
  const [url, setUrl] = useState(address)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const keyReady = submittableKey(key, row.value || null)
  const urlChanged = Boolean(addressEnv) && url.trim() !== address.trim()
  const can = (keyReady || urlChanged) && (!key.trim() || keyReady) && !busy
  const save = async () => {
    setBusy(true)
    try {
      await onSave(keyReady ? key.trim() : "", urlChanged ? url.trim() : undefined)
      play("success")
    } catch (error) {
      tell.error(words(error, "Couldn’t save that."))
      setBusy(false)
    }
  }
  return (
    <>
      <BottomSheet label={row.title} onClose={onClose}>
        <SheetHead
          title={row.title}
          sub={guide ? undefined : keySet ? (row.value ? `Key ${row.value}` : "Set") : "No key yet"}
          onClose={onClose}
        />
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (can) void save()
          }}
        >
          <label className="flex flex-col gap-1.5 px-1">
            <span className="text-sm font-medium">{keySet ? "New key" : "Key"}</span>
            <Input
              data-setup-anchor={guide ? "host-stt-provider-key" : undefined}
              type="password"
              autoComplete="off"
              value={key}
              placeholder={env || "Key"}
              onChange={(event) => setKey(event.target.value)}
              className="h-11"
            />
          </label>
          {guide && <div data-setup-tip-slot="host-stt-provider-key" />}
          {addressEnv && (
            <label className="flex flex-col gap-1.5 px-1">
              <span className="text-sm font-medium">
                Address<span className="text-muted-foreground"> · optional</span>
              </span>
              <Input
                type="url"
                inputMode="url"
                autoComplete="off"
                value={url}
                placeholder="The provider’s own"
                onChange={(event) => setUrl(event.target.value)}
                className="h-11"
              />
            </label>
          )}
          <div className="flex items-center gap-2 pt-1">
            {onRemove && (
              <Button
                variant="ghost"
                size="lg"
                type="button"
                disabled={busy}
                onClick={() => setAsking(true)}
                className="h-11 text-destructive-ink hover:bg-destructive/10"
              >
                Remove key
              </Button>
            )}
            <span className="flex-1" />
            <Button variant="ghost" size="lg" type="button" onClick={onClose} className="h-11">
              Cancel
            </Button>
            <Button
              variant={guide ? "secondary" : "default"}
              size="lg"
              type="submit"
              disabled={!can}
              className="h-11 px-5"
            >
              {busy ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
        {guide && (
          <Suspense fallback={null}>
            <GuideTip
              anchor="host-stt-provider-key"
              alignAnchor="host-stt-provider-key"
              placement="below"
              spotlightPadding={3}
              title={keySet ? "A key is already set" : "Add the provider’s key"}
              body={
                keySet
                  ? "Keep the saved key, or update it here if needed."
                  : "Enter your key and tap Save. The key stays with the bot’s Hermes host."
              }
              onClose={guide.onClose}
              actions={
                keySet && (
                  <Button
                    variant="secondary"
                    size="lg"
                    type="button"
                    disabled={busy}
                    onClick={guide.onUseExisting}
                  >
                    Use saved key
                  </Button>
                )
              }
            />
          </Suspense>
        )}
      </BottomSheet>
      <Presence>
        {asking && onRemove && (
          <AskOnce
            title={`Remove the ${row.title} key?`}
            body="It stops using this provider until it has a key again."
            yes="Remove"
            no="Keep it"
            onYes={async () => {
              setAsking(false)
              setBusy(true)
              try {
                await onRemove()
              } catch (error) {
                tell.error(words(error, "Couldn’t remove the key."))
                setBusy(false)
              }
            }}
            onNo={() => setAsking(false)}
          />
        )}
      </Presence>
    </>
  )
}
