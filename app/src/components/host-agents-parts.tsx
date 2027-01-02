/**
 * Host detail, Hermes peers, and External agents UI components:
 * - `HostDetailView`: Settings › Hosts › <Host> — bots on this host, its Hermes peers (scoped to
 *   this host only, each with an enable/disable toggle and tap-to-edit), and its external agents.
 * - `PeerEditor`: full-page screen for adding or editing a Hermes peer on this host, with header
 *   Delete on edit and Samsung One UI `Cancel | Save` actions on the page floor.
 * - `ExternalAgentEditor`: full-page screen with Outbound | Inbound tabs, consistent 48 px filled
 *   fields and Kind dropdown, header Delete on edit, Bearer token generation/regeneration, and the
 *   same Samsung One UI `Cancel | Save` actions on the page floor.
 */
import {
  ArrowLeftIcon,
  CableIcon,
  CheckCircle2Icon,
  CheckIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  CircleArrowUpIcon,
  CopyIcon,
  KeyRoundIcon,
  PlusIcon,
  PuzzleIcon,
  RefreshCwIcon,
  ServerIcon,
  TerminalIcon,
  Trash2Icon,
  ZapIcon,
} from "lucide-react"
import { useRef, useState, type ReactNode } from "react"

import { CoinFace } from "@/components/coin-face"
import { FloatButton } from "@/components/float-button"
import { MoreButton, OptionsMenu } from "@/components/options-menu"
import { BackButton } from "@/components/page-frame"
import { Presence } from "@/components/presence"
import { NOT_SET, SettingsRow, SettingsSection } from "@/components/profile-parts"
import { ProviderMark } from "@/components/provider-marks"
import { useDevice } from "@/components/responsive"
import { Segmented } from "@/components/segmented"
import { AskOnce, SheetRow } from "@/components/sheets"
import type { HostStreamState as HostStreamConnection } from "@/lib/host-stream"
import type { HostRuntime } from "@/lib/plugin-info"
import { updateAvailable } from "@/lib/plugin-release"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Switch } from "@/components/ui/switch"
import { agentKindAllowed } from "@/lib/developer-settings"
import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { play } from "@/lib/sounds"

export type ExternalAgentKind = "anthropic" | "openai" | "a2a" | "mcp"

export interface HostPeerItem {
  name: string
  url: string
  keySet: boolean
  /** Mirrors `bot_peers.<name>.enabled` in the host's config; toggled in place on the host page. */
  enabled: boolean
  /** Profile names on the peer host this peer's key reaches; absent on an older plugin. */
  profiles?: string[]
}

export interface ExternalAgentItem {
  id: string
  name: string
  kind: ExternalAgentKind
  url: string
  apiKeyEnv?: string
  model?: string
  hasOutbound: boolean
  hasInbound: boolean
}

const KIND_OPTIONS: readonly {
  value: ExternalAgentKind
  label: string
  namePlaceholder: string
  slug?: string
  defaultUrl?: string
  defaultModel?: string
  defaultEnv?: string
}[] = [
  {
    value: "anthropic",
    label: "Anthropic",
    namePlaceholder: "Claude",
    slug: "anthropic",
    defaultUrl: "https://api.anthropic.com/v1/messages",
    defaultModel: "claude-sonnet-4-5",
    defaultEnv: "ANTHROPIC_API_KEY",
  },
  {
    value: "openai",
    label: "OpenAI",
    namePlaceholder: "ChatGPT",
    slug: "openai",
    defaultUrl: "https://api.openai.com/v1/chat/completions",
    defaultModel: "gpt-4o",
    defaultEnv: "OPENAI_API_KEY",
  },
  {
    value: "a2a",
    label: "A2A",
    namePlaceholder: "A2A agent",
    defaultUrl: "https://agent.example.com/.well-known/agent.json",
  },
  {
    value: "mcp",
    label: "MCP",
    namePlaceholder: "MCP agent",
    defaultUrl: "https://mcp.example.com/mcp",
  },
]

const KIND_LABELS: Record<ExternalAgentKind, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  a2a: "A2A",
  mcp: "MCP",
}

const FIELD =
  "h-12 w-full rounded-full bg-muted px-4 text-base text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"

const ACTION_CLASS =
  "flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-base whitespace-nowrap text-foreground transition-colors hover:bg-background/40 disabled:opacity-50"

function Field({
  id,
  label,
  children,
}: {
  id?: string
  label: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="px-4 text-sm font-medium text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  )
}

/** Sticky page-floor foot for edit screens (ADR 0266). */
function FormFoot({ children }: { children: ReactNode }) {
  return (
    <div
      data-form-foot
      className="sticky bottom-0 z-10 mt-auto -mb-[max(2rem,var(--safe-bottom))] flex shrink-0 flex-col bg-gradient-to-t from-background from-40% via-background/95 to-transparent px-1 pt-4 pb-[max(2rem,var(--safe-bottom))]"
    >
      {children}
    </div>
  )
}

/**
 * Samsung One UI edit action bar (ADR 0105): one neutral muted pill holding Cancel (regular) and
 * Save (medium), separated by a hairline with clear spacing so the buttons never touch it.
 */
function FormActions({
  onCancel,
  onSave,
  saveLabel = "Save",
  disabled,
  submit,
}: {
  onCancel?: () => void
  onSave?: () => void
  saveLabel?: string
  disabled?: boolean
  submit?: boolean
}) {
  return (
    <div
      data-form-actions
      className="mx-auto flex w-fit max-w-full items-center gap-1 rounded-full bg-muted p-1"
    >
      <button type="button" onClick={onCancel} className={ACTION_CLASS}>
        Cancel
      </button>
      <span aria-hidden className="mx-1 h-6 w-px shrink-0 bg-border" />
      <button
        type={submit ? "submit" : "button"}
        disabled={disabled}
        onClick={submit ? undefined : onSave}
        className={cn(ACTION_CLASS, "font-medium")}
      >
        {saveLabel}
      </button>
    </div>
  )
}

function agentSubtitle(agent: ExternalAgentItem): string {
  const kind = KIND_LABELS[agent.kind]
  if (agent.hasOutbound && agent.hasInbound) return `Outbound · Inbound · ${kind}`
  if (agent.hasInbound) return `Inbound · ${kind}`
  return `Outbound · ${kind}`
}

function agentStatus(agent: ExternalAgentItem): string {
  if (agent.hasOutbound && agent.hasInbound) return "Two-way"
  if (agent.hasInbound) return "Token active"
  return agent.url ? "Ready" : NOT_SET
}

/**
 * The Gots a host runs: the plugin on Hermes, and the CLI on a host that names its runtime, whose
 * own `cli/package.json` answers what an update lands, beside the host's change-stream state.
 */
function GotsRows({
  version,
  runtime,
  latest,
  connection,
}: {
  version?: string
  runtime?: HostRuntime
  latest?: string
  connection?: HostStreamConnection
}) {
  const update = updateAvailable(version, latest)
  return (
    <SettingsSection title="Gots">
      {version && (
        <SettingsRow
          icon={update ? CircleArrowUpIcon : runtime ? TerminalIcon : PuzzleIcon}
          title={runtime ? "Gots version" : "Plugin version"}
          value={update ? `${version} · Update available (${latest})` : version}
        />
      )}
      {connection && (
        <SettingsRow
          icon={CableIcon}
          title="Connection"
          value={`${connection.stateLabel} (${connection.reasonLabel})`}
        />
      )}
    </SettingsSection>
  )
}

export function HostDetailView({
  hostName,
  hostUrl,
  apiKeySet = false,
  bots,
  peers,
  agents,
  plugin,
  connection,
  apiAgentsShown = false,
  peersSupported = true,
  agentsSupported = true,
  initialAskDelete = false,
  deleteBody = "Its bots leave this device. Their chats stay on your server.",
  onBack,
  onDeleteHost,
  onToggleBot,
  onTogglePeer,
  onAddPeer,
  onEditPeer,
  onAddAgent,
  onEditAgent,
  onEditAddress,
}: {
  hostName: string
  hostUrl: string
  /** Whether the host's representative profile has an API key. */
  apiKeySet?: boolean
  bots: (Bot & { shown: boolean })[]
  peers: HostPeerItem[]
  agents: ExternalAgentItem[]
  /**
   * The Gots the host runs and the newest one published; the row waits for the host's answer, and
   * names an update only once the newest is read and is newer. A host that names a runtime runs the
   * Gots CLI, and the row names its version rather than the plugin's.
   */
  plugin?: { version?: string; runtime?: HostRuntime; latest?: string }
  /** The host's one change-stream state and its reason, for the Connection row. */
  connection?: HostStreamConnection
  /** Whether OpenAI and Anthropic agents show; A2A and MCP always do. */
  apiAgentsShown?: boolean
  /** Hidden when the host's plugin `/info` does not advertise `hermes_peers`. */
  peersSupported?: boolean
  /** Hidden when the host's plugin `/info` does not advertise `external_agents` or `mcp_bridge`. */
  agentsSupported?: boolean
  /** Seeds the delete confirmation open for Storybook review. */
  initialAskDelete?: boolean
  /** The delete question's body, which says whether the removal reaches other devices. */
  deleteBody?: string
  onBack?: () => void
  onDeleteHost?: () => void | Promise<void>
  onToggleBot?: (botId: string, shown: boolean) => void
  onTogglePeer?: (name: string, enabled: boolean) => void
  onAddPeer?: () => void
  onEditPeer?: (peer: HostPeerItem) => void
  onAddAgent?: () => void
  onEditAgent?: (agent: ExternalAgentItem) => void
  onEditAddress?: () => void
}) {
  const wide = useDevice() !== "phone"
  const shownAgents = agents.filter((agent) => agentKindAllowed(agent.kind, apiAgentsShown))
  const [menuOpen, setMenuOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(initialAskDelete)
  const menuFrom = useRef<HTMLElement | null>(null)
  return (
    <div className="mx-auto flex w-full max-w-[600px] flex-col gap-6 pb-8">
      <div className="flex min-h-14 items-center gap-2">
        {wide ? (
          <BackButton to="Hosts" onClick={onBack} />
        ) : (
          <FloatButton aria-label="Back" onClick={onBack}>
            <ArrowLeftIcon />
          </FloatButton>
        )}
        <div className="min-w-0 flex-1 px-1">
          <h1 className="truncate text-[26px] leading-tight font-semibold tracking-tight">
            {hostName}
          </h1>
        </div>
        <MoreButton
          label="Host options"
          onOpen={(button) => {
            menuFrom.current = button
            setMenuOpen(true)
          }}
        />
      </div>

      {(plugin?.version || connection) && (
        <GotsRows
          version={plugin?.version}
          runtime={plugin?.runtime}
          latest={plugin?.latest}
          connection={connection}
        />
      )}

      <SettingsSection title="Host">
        <SettingsRow
          icon={ServerIcon}
          title="Address"
          value={hostUrl.replace(/^https?:\/\//, "")}
          onClick={onEditAddress}
        />
        <SettingsRow
          icon={KeyRoundIcon}
          title="API key"
          value={apiKeySet ? "••••••••" : NOT_SET}
          onClick={onEditAddress}
        />
      </SettingsSection>

      <SettingsSection title="Bots on this host">
        {bots.map((bot) => (
          <label key={bot.id} className="flex min-h-[60px] items-center gap-3 px-4 py-2">
            <span className="inline-flex size-9 shrink-0 items-center justify-center">
              <CoinFace coin={bot} size={32} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-base">{bot.name}</span>
              <span className="block truncate text-[13px] text-muted-foreground">
                {bot.shown ? "Shown in Gots" : "Hidden in Gots"}
              </span>
            </span>
            <Switch
              checked={bot.shown}
              onCheckedChange={(on) => onToggleBot?.(bot.id, on)}
              aria-label={`Show ${bot.name} in Gots`}
              className="data-checked:bg-(--hub)"
            />
          </label>
        ))}
      </SettingsSection>

      {peersSupported && (
        <SettingsSection title="Hermes peers">
          {peers.map((peer) => (
            <div key={peer.name} className="flex min-h-[60px] items-stretch">
              <button
                type="button"
                onClick={() => onEditPeer?.(peer)}
                className="flex min-w-0 flex-1 items-center gap-3 py-2 pr-2 pl-4 text-left hover:bg-accent"
              >
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                  <ServerIcon className="size-4.5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base">{peer.name}</span>
                  <span
                    className={cn(
                      "block truncate text-[13px]",
                      peer.enabled ? "text-(--hub-fg)" : "text-muted-foreground",
                    )}
                  >
                    {peer.enabled ? "On" : "Off"}
                  </span>
                  <span className="block truncate text-[13px] text-muted-foreground">
                    {peer.url.replace(/^https?:\/\//, "")}
                  </span>
                  {peer.profiles && (
                    <span className="block truncate text-[13px] text-muted-foreground">
                      {peer.profiles.length > 0
                        ? `Reaches ${peer.profiles.join(", ")}`
                        : "Reaches no profiles"}
                    </span>
                  )}
                </span>
              </button>
              <div className="flex shrink-0 items-center pr-4 pl-2">
                <Switch
                  checked={peer.enabled}
                  onCheckedChange={(on) => onTogglePeer?.(peer.name, on)}
                  aria-label={`Enable ${peer.name}`}
                  className="data-checked:bg-(--hub)"
                />
              </div>
            </div>
          ))}
          <SettingsRow icon={PlusIcon} title="Add Hermes peer" onClick={onAddPeer} />
        </SettingsSection>
      )}

      {agentsSupported && (
        <SettingsSection title="External agents">
          {shownAgents.map((agent) => (
            <button
              key={agent.id}
              type="button"
              onClick={() => onEditAgent?.(agent)}
              className="flex min-h-[60px] w-full items-center gap-3 px-4 py-2 text-left hover:bg-accent"
            >
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                <ProviderMark slug={agent.kind} name={agent.name} className="size-4.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-base">{agent.name}</span>
                <span className="block truncate text-[13px] text-(--hub-fg)">
                  {agentStatus(agent)}
                </span>
                <span className="block truncate text-[13px] text-muted-foreground">
                  {agentSubtitle(agent)}
                </span>
              </span>
            </button>
          ))}
          <SettingsRow icon={PlusIcon} title="Add external agent" onClick={onAddAgent} />
        </SettingsSection>
      )}
      <Presence>
        {menuOpen && (
          <OptionsMenu
            label="Host options"
            title={hostName}
            anchor={menuFrom}
            onClose={() => setMenuOpen(false)}
          >
            <SheetRow
              icon={Trash2Icon}
              title="Delete host"
              danger
              onClick={() => {
                setMenuOpen(false)
                setConfirmDelete(true)
              }}
            />
          </OptionsMenu>
        )}
      </Presence>
      <Presence>
        {confirmDelete && (
          <AskOnce
            title={`Delete ${hostName}?`}
            body={deleteBody}
            yes="Delete"
            no="Keep it"
            onYes={() => {
              setConfirmDelete(false)
              void onDeleteHost?.()
            }}
            onNo={() => setConfirmDelete(false)}
          />
        )}
      </Presence>
    </div>
  )
}

export function PeerEditor({
  peer,
  initialAskDelete = false,
  onBack,
  onSave,
  onRemove,
}: {
  /** Present when editing an existing peer; omitted when adding one. */
  peer?: HostPeerItem
  /** Seeds the remove confirmation open for Storybook review. */
  initialAskDelete?: boolean
  onBack?: () => void
  onSave?: (draft: { name: string; url: string; apiKey: string }) => void
  onRemove?: (name: string) => void
}) {
  const device = useDevice()
  const wide = device !== "phone"
  const desktop = device === "desktop"
  const editing = Boolean(peer)

  const [name, setName] = useState(peer?.name ?? "")
  const [url, setUrl] = useState(peer?.url ?? "")
  const [apiKey, setApiKey] = useState("")
  const [confirmRemove, setConfirmRemove] = useState(initialAskDelete)
  const canSave = Boolean(name.trim() && url.trim())

  return (
    <>
      <form
        className="mx-auto flex min-h-full w-full max-w-[600px] flex-col gap-5 pb-[max(2rem,var(--safe-bottom))]"
        onSubmit={(e) => {
          e.preventDefault()
          if (!canSave) return
          onSave?.({ name: name.trim(), url: url.trim(), apiKey: apiKey.trim() })
        }}
      >
        <div className="flex min-h-14 items-center gap-2">
          {wide ? (
            <BackButton to="Host" onClick={onBack} />
          ) : (
            <FloatButton aria-label="Back" onClick={onBack}>
              <ArrowLeftIcon />
            </FloatButton>
          )}
          <h1 className="min-w-0 flex-1 truncate px-1 text-[26px] leading-tight font-semibold tracking-tight">
            {editing ? peer?.name : "Add Hermes peer"}
          </h1>
          {editing &&
            (desktop ? (
              <button
                type="button"
                onClick={() => setConfirmRemove(true)}
                className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium whitespace-nowrap text-destructive-ink hover:bg-destructive/10"
              >
                <Trash2Icon className="size-4" aria-hidden />
                Remove
              </button>
            ) : (
              <FloatButton
                aria-label={`Remove ${peer?.name}`}
                onClick={() => setConfirmRemove(true)}
                className="text-destructive-ink"
              >
                <Trash2Icon />
              </FloatButton>
            ))}
        </div>

        <div className="flex flex-col gap-4">
          <Field id="peer-name" label="Name">
            <input
              id="peer-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="mac-mini"
              disabled={editing}
              className={cn(FIELD, editing && "opacity-60")}
            />
          </Field>
          <Field id="peer-url" label="URL">
            <input
              id="peer-url"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://mac-mini.ts.net:8642"
              className={FIELD}
            />
          </Field>
          <Field id="peer-key" label="API key">
            <input
              id="peer-key"
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={peer?.keySet ? "Key set — enter to replace" : "Optional bearer key"}
              className={FIELD}
            />
          </Field>
        </div>

        <FormFoot>
          <FormActions onCancel={onBack} disabled={!canSave} submit />
        </FormFoot>
      </form>

      <Presence>
        {confirmRemove && peer && (
          <AskOnce
            title={`Remove ${peer.name}?`}
            body="This host will no longer reach that peer or send handoffs to it."
            yes="Remove"
            no="Cancel"
            onYes={() => {
              setConfirmRemove(false)
              onRemove?.(peer.name)
            }}
            onNo={() => setConfirmRemove(false)}
          />
        )}
      </Presence>
    </>
  )
}

export function HostConnectionEditor({
  hostUrl,
  title = "Host connection",
  backTo = "Host",
  validateOnSave = false,
  onBack,
  onSave,
}: {
  hostUrl: string
  /** The page's heading; a bot's own connection names itself Connection. */
  title?: string
  /** Where the back control says it goes. */
  backTo?: string
  /** Lets the caller refuse an empty address with its own error toast. */
  validateOnSave?: boolean
  onBack?: () => void
  onSave?: (draft: { address: string; apiKey: string }) => void | Promise<void>
}) {
  const wide = useDevice() !== "phone"
  const [address, setAddress] = useState(hostUrl)
  const [apiKey, setApiKey] = useState("")
  const canSave = Boolean(address.trim()) || validateOnSave

  return (
    <form
      className="mx-auto flex min-h-full w-full max-w-[600px] flex-col gap-5 pb-[max(2rem,var(--safe-bottom))]"
      onSubmit={(e) => {
        e.preventDefault()
        if (!canSave) return
        void onSave?.({ address: address.trim(), apiKey: apiKey.trim() })
      }}
    >
      <div className="flex min-h-14 items-center gap-2">
        {wide ? (
          <BackButton to={backTo} onClick={onBack} />
        ) : (
          <FloatButton aria-label="Back" onClick={onBack}>
            <ArrowLeftIcon />
          </FloatButton>
        )}
        <h1 className="min-w-0 flex-1 truncate px-1 text-[26px] leading-tight font-semibold tracking-tight">
          {title}
        </h1>
      </div>

      <div className="flex flex-col gap-4">
        <Field id="host-address" label="Address">
          <input
            id="host-address"
            type="url"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="https://mac-mini.ts.net:8642"
            className={FIELD}
          />
        </Field>
        <Field id="host-api-key" label="API key">
          <input
            id="host-api-key"
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="Leave blank to keep the current key"
            className={FIELD}
          />
        </Field>
      </div>

      <FormFoot>
        <FormActions onCancel={onBack} disabled={!canSave} submit />
      </FormFoot>
    </form>
  )
}

export type AgentTab = "outbound" | "inbound"

export function ExternalAgentEditor({
  hostUrl,
  agent,
  apiAgentsShown = false,
  initialTab = "outbound",
  initialToken,
  initialHasToken,
  initialTestResult,
  initialAskRegenerate = false,
  initialAskDelete = false,
  onBack,
  onSave,
  onDelete,
  onMintToken,
  onTestConnection,
}: {
  hostUrl: string
  agent?: ExternalAgentItem
  /** Whether OpenAI and Anthropic kinds show; A2A and MCP always do. */
  apiAgentsShown?: boolean
  initialTab?: AgentTab
  /** Present right after generating a token (hides Regenerate until user leaves and returns). */
  initialToken?: string
  /** Whether a token already exists on the host when opening this screen to edit. */
  initialHasToken?: boolean
  /** Seeds connection test feedback for Storybook review. */
  initialTestResult?: { ok: boolean; message: string }
  initialAskRegenerate?: boolean
  initialAskDelete?: boolean
  onBack?: () => void
  onSave?: (draft: {
    name: string
    kind: ExternalAgentKind
    url: string
    apiKeyEnv: string
    model: string
    hasInbound: boolean
  }) => void
  onDelete?: (id: string) => void
  /** Mints or rotates an inbound MCP bearer token on the host and returns it once. */
  onMintToken?: (name: string) => Promise<string>
  /** Tests reachability of the outbound URL. */
  onTestConnection?: (draft: {
    url: string
    kind: ExternalAgentKind
  }) => Promise<{ ok: boolean; message: string }>
}) {
  const device = useDevice()
  const wide = device !== "phone"
  const desktop = device === "desktop"
  const editing = Boolean(agent)
  const allowedKinds = KIND_OPTIONS.filter((k) => agentKindAllowed(k.value, apiAgentsShown))
  const firstAllowed = allowedKinds[0] ?? KIND_OPTIONS[0]

  const [tab, setTab] = useState<AgentTab>(initialTab)
  const [name, setName] = useState(agent?.name ?? "")
  const [kind, setKind] = useState<ExternalAgentKind>(agent?.kind ?? firstAllowed.value)
  const [url, setUrl] = useState(agent?.url ?? firstAllowed.defaultUrl ?? "")
  const [apiKeyEnv, setApiKeyEnv] = useState(agent?.apiKeyEnv ?? firstAllowed.defaultEnv ?? "")
  const [model, setModel] = useState(agent?.model ?? firstAllowed.defaultModel ?? "")
  const [testResult, setTestResult] = useState(initialTestResult)
  const [testing, setTesting] = useState(false)

  const [generatedToken, setGeneratedToken] = useState<string | undefined>(initialToken)
  const [hasToken, setHasToken] = useState(
    initialHasToken ?? Boolean(agent?.hasInbound || initialToken),
  )
  const [minting, setMinting] = useState(false)
  const [mintError, setMintError] = useState<string>()
  const [copiedUrl, setCopiedUrl] = useState(false)
  const [copiedToken, setCopiedToken] = useState(false)
  const [askRegenerate, setAskRegenerate] = useState(initialAskRegenerate)
  const [askDelete, setAskDelete] = useState(initialAskDelete)

  const mcpUrl = `${hostUrl.replace(/\/+$/, "")}/api/plugins/gots/peers/mcp`
  const kindOption = KIND_OPTIONS.find((k) => k.value === kind) ?? firstAllowed
  const showModel = kind === "anthropic" || kind === "openai"
  const canSave = Boolean(name.trim())

  const handleKindChange = (next: string) => {
    const picked = allowedKinds.find((k) => k.value === next)
    if (!picked) return
    setKind(picked.value)
    if (!editing) {
      if (picked.defaultUrl) setUrl(picked.defaultUrl)
      if (picked.defaultEnv !== undefined) setApiKeyEnv(picked.defaultEnv)
      if (picked.defaultModel !== undefined) setModel(picked.defaultModel)
    }
  }

  const mintNewToken = async () => {
    if (minting || !onMintToken) return
    setMintError(undefined)
    setMinting(true)
    try {
      const token = await onMintToken(name.trim() || agent?.name || "agent")
      setGeneratedToken(token)
      play("success")
      setHasToken(true)
      setCopiedToken(true)
      void navigator.clipboard?.writeText(token).catch(() => {})
    } catch (err) {
      setMintError(err instanceof Error ? err.message : "Couldn’t generate token")
      play("failure")
    } finally {
      setMinting(false)
    }
  }

  const runTest = async () => {
    if (testing) return
    if (onTestConnection) {
      setTesting(true)
      try {
        const result = await onTestConnection({ url: url.trim(), kind })
        setTestResult(result)
        play(result.ok ? "connect" : "failure")
      } catch (err) {
        setTestResult({
          ok: false,
          message: err instanceof Error ? err.message : "Couldn’t reach endpoint",
        })
        play("failure")
      } finally {
        setTesting(false)
      }
      return
    }
    setTestResult({ ok: true, message: "Connected · 142 ms" })
  }

  const copyText = (value: string, mark: (on: boolean) => void) => {
    mark(true)
    void navigator.clipboard?.writeText(value).then(
      () => play("copy"),
      () => play("failure"),
    )
    window.setTimeout(() => mark(false), 1800)
  }

  return (
    <>
      <div className="mx-auto flex min-h-full w-full max-w-[600px] flex-col gap-5 pb-[max(2rem,var(--safe-bottom))]">
        <div className="flex min-h-14 items-center gap-2">
          {wide ? (
            <BackButton to="Host" onClick={onBack} />
          ) : (
            <FloatButton aria-label="Back" onClick={onBack}>
              <ArrowLeftIcon />
            </FloatButton>
          )}
          <h1 className="min-w-0 flex-1 truncate px-1 text-[26px] leading-tight font-semibold tracking-tight">
            {editing ? agent?.name : "Add external agent"}
          </h1>
          {editing &&
            (desktop ? (
              <button
                type="button"
                onClick={() => setAskDelete(true)}
                className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium whitespace-nowrap text-destructive-ink hover:bg-destructive/10"
              >
                <Trash2Icon className="size-4" aria-hidden />
                Delete
              </button>
            ) : (
              <FloatButton
                aria-label={`Delete ${agent?.name}`}
                onClick={() => setAskDelete(true)}
                className="text-destructive-ink"
              >
                <Trash2Icon />
              </FloatButton>
            ))}
        </div>

        <Segmented
          label="Agent direction"
          value={tab}
          onChange={setTab}
          options={[
            { value: "outbound", label: "Outbound" },
            { value: "inbound", label: "Inbound" },
          ]}
        />

        {tab === "outbound" ? (
          <div className="flex flex-col gap-4">
            <Field id="agent-name" label="Name">
              <input
                id="agent-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={kindOption.namePlaceholder}
                className={FIELD}
              />
            </Field>

            <Field label="Kind">
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label="Kind"
                  className={cn(
                    FIELD,
                    "inline-flex items-center justify-between gap-2 text-left whitespace-nowrap hover:bg-accent",
                  )}
                >
                  <span className="inline-flex min-w-0 items-center gap-2.5">
                    <ProviderMark
                      slug={kindOption.slug}
                      name={kindOption.label}
                      className="size-4.5 shrink-0"
                    />
                    <span className="truncate">{kindOption.label}</span>
                  </span>
                  <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-60">
                  <DropdownMenuRadioGroup value={kind} onValueChange={handleKindChange}>
                    {allowedKinds.map((opt) => (
                      <DropdownMenuRadioItem key={opt.value} value={opt.value}>
                        <ProviderMark slug={opt.slug} name={opt.label} className="size-4" />
                        {opt.label}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </Field>

            <Field id="agent-url" label="URL">
              <input
                id="agent-url"
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={kindOption.defaultUrl ?? ""}
                className={FIELD}
              />
            </Field>

            <Field id="agent-env" label="API key env">
              <input
                id="agent-env"
                value={apiKeyEnv}
                onChange={(e) => setApiKeyEnv(e.target.value)}
                placeholder={kindOption.defaultEnv ?? "AGENT_API_KEY"}
                className={cn(FIELD, "font-mono")}
              />
            </Field>

            {showModel && (
              <Field id="agent-model" label="Model">
                <input
                  id="agent-model"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder={kindOption.defaultModel ?? "Model"}
                  className={FIELD}
                />
              </Field>
            )}

            <div className="pt-1">
              <SettingsSection title="">
                <button
                  type="button"
                  disabled={testing}
                  onClick={() => void runTest()}
                  className="flex min-h-[60px] w-full items-center gap-3 px-4 py-2 text-left hover:bg-accent disabled:opacity-60"
                >
                  <span
                    className={cn(
                      "inline-flex size-9 shrink-0 items-center justify-center rounded-xl",
                      !testResult
                        ? "bg-muted text-muted-foreground"
                        : testResult.ok
                          ? "bg-success/10 text-success-ink"
                          : "bg-destructive/10 text-destructive-ink",
                    )}
                  >
                    {!testResult ? (
                      <ZapIcon className="size-4.5" aria-hidden />
                    ) : testResult.ok ? (
                      <CheckCircle2Icon className="size-4.5" aria-hidden />
                    ) : (
                      <CircleAlertIcon className="size-4.5" aria-hidden />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base">
                      {testing ? "Testing…" : "Test connection"}
                    </span>
                    {testResult && !testing && (
                      <span
                        className={cn(
                          "block truncate text-[13px]",
                          testResult.ok ? "text-success-ink" : "text-destructive-ink",
                        )}
                      >
                        {testResult.message}
                      </span>
                    )}
                  </span>
                </button>
              </SettingsSection>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            <SettingsSection title="MCP URL">
              <div className="flex min-h-[60px] items-center gap-3 px-4 py-3">
                <code className="min-w-0 flex-1 break-all font-mono text-[13px] leading-relaxed text-foreground">
                  {mcpUrl}
                </code>
                <button
                  type="button"
                  aria-label="Copy MCP URL"
                  data-sound="none"
                  onClick={() => copyText(mcpUrl, setCopiedUrl)}
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-accent"
                >
                  {copiedUrl ? (
                    <CheckIcon className="size-4.5 text-success-ink" aria-hidden />
                  ) : (
                    <CopyIcon className="size-4.5 text-muted-foreground" aria-hidden />
                  )}
                </button>
              </div>
            </SettingsSection>

            {generatedToken ? (
              <section className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between px-5">
                  <h3 className="text-sm font-semibold text-muted-foreground">Bearer token</h3>
                </div>
                <div className="flex min-h-[60px] items-center gap-3 rounded-[20px] bg-card px-4 py-3 ring-1 ring-border">
                  <code className="min-w-0 flex-1 break-all font-mono text-[13px] leading-relaxed text-foreground">
                    {generatedToken}
                  </code>
                  <button
                    type="button"
                    aria-label="Copy bearer token"
                    data-sound="none"
                    onClick={() => copyText(generatedToken, setCopiedToken)}
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-accent"
                  >
                    {copiedToken ? (
                      <CheckIcon className="size-4.5 text-success-ink" aria-hidden />
                    ) : (
                      <CopyIcon className="size-4.5 text-muted-foreground" aria-hidden />
                    )}
                  </button>
                </div>
                <p className="m-0 pt-1 text-center text-sm text-warning-ink">
                  Copied. Closing this screen hides the token.
                </p>
              </section>
            ) : hasToken ? (
              <SettingsSection title="Bearer token">
                <div className="flex items-center justify-between gap-3 p-4">
                  <span className="text-sm text-muted-foreground">Token active on this host</span>
                    <button
                      type="button"
                      disabled={minting || !onMintToken}
                      onClick={() => setAskRegenerate(true)}
                      className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-secondary px-4 text-sm font-medium whitespace-nowrap text-secondary-foreground hover:bg-accent disabled:opacity-50"
                    >
                      <RefreshCwIcon className="size-4" aria-hidden />
                      {minting ? "Regenerating…" : "Regenerate token"}
                    </button>
                  </div>
                </SettingsSection>
              ) : (
                <section className="flex flex-col gap-2">
                  <div className="flex items-baseline justify-between px-5">
                    <h3 className="text-sm font-semibold text-muted-foreground">Bearer token</h3>
                  </div>
                  <button
                    type="button"
                    disabled={minting || !onMintToken}
                    onClick={() => void mintNewToken()}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-(--hub) px-5 text-sm font-semibold whitespace-nowrap text-primary-foreground disabled:opacity-50"
                  >
                    <KeyRoundIcon className="size-4" aria-hidden />
                    {minting ? "Generating…" : "Generate token"}
                  </button>
                {mintError && (
                  <p className="m-0 pt-1 text-center text-sm text-destructive-ink">{mintError}</p>
                )}
              </section>
            )}
          </div>
        )}

        <FormFoot>
          <FormActions
            onCancel={onBack}
            disabled={!canSave}
            onSave={() =>
              onSave?.({
                name: name.trim(),
                kind,
                url: url.trim(),
                apiKeyEnv: apiKeyEnv.trim(),
                model: model.trim(),
                hasInbound: hasToken,
              })
            }
          />
        </FormFoot>
      </div>

      <Presence>
        {askRegenerate && (
          <AskOnce
            title="Regenerate token?"
            body="The existing token stops working right away."
            yes="Regenerate"
            sound="refresh"
            no="Cancel"
            onYes={() => {
              setAskRegenerate(false)
              mintNewToken()
            }}
            onNo={() => setAskRegenerate(false)}
          />
        )}
      </Presence>

      <Presence>
        {askDelete && agent && (
          <AskOnce
            title={`Delete ${agent.name}?`}
            body="Removes this external agent and revokes its inbound token if one is set."
            yes="Delete"
            no="Cancel"
            onYes={() => {
              setAskDelete(false)
              onDelete?.(agent.id)
            }}
            onNo={() => setAskDelete(false)}
          />
        )}
      </Presence>
    </>
  )
}
