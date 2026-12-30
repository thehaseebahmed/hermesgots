import { SearchField } from "@/components/search-field"
import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react"
import { CheckIcon, CircleAlertIcon, LockIcon, PlusIcon, XIcon } from "lucide-react"

import { BotPicker } from "@/components/chat/bot-picker"
import { CopyBlock } from "@/components/copy-block"
import { Popup, PopupContent, PopupHeader, PopupTitle } from "@/components/popup"
import { ScrollFrame } from "@/components/scroll-frame"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import type { Profile } from "@/lib/db"
import {
  createProject,
  getGitHubStatus,
  listGitHubRepos,
  type GitHubRepo,
  type GitHubStatus,
  type HermesConfig,
  type HermesProject,
} from "@/lib/hermes"
import { cn } from "@/lib/utils"

const REPO_RE = /^[\w-]+\/[\w.-]+$/
const CONNECT_GITHUB = "gh auth login"

/** The words the sheet keeps across a bot: its name and its description. */
interface Draft {
  name: string
  description: string
}

/** Creates a Hermes Project on a bot's server, with the chosen GitHub repos cloned into it. */
export function NewProjectPopup({
  open,
  onOpenChange,
  profiles,
  checking = false,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Bots whose server has the Gots plugin. */
  profiles: Profile[]
  /**
   * Whether a Host may still answer for projects: a screen that offers this pick before its Hosts
   * have answered says it is looking, rather than telling the reader they need a plugin they may have.
   */
  checking?: boolean
  /** The bot it was made on, the name it was given, and the project the host answered with (null
   * where the answer could not be read) — what a screen opens, or says about the row. */
  onCreated: (profile: Profile, name: string, project: HermesProject | null) => void
}) {
  const [profileId, setProfileId] = useState<string>()
  const profile = profiles.find((p) => p.id === profileId) ?? profiles[0]

  return (
    <Popup open={open} onOpenChange={onOpenChange}>
      <PopupContent className="max-h-[90dvh]">
        <PopupHeader className="pb-2">
          <PopupTitle>New project</PopupTitle>
        </PopupHeader>
        {profile ? (
          <ProjectForm
            profile={profile}
            profiles={profiles}
            onPickBot={setProfileId}
            onCreated={(name, project) => {
              onCreated(profile, name, project)
              onOpenChange(false)
            }}
          />
        ) : checking ? (
          // A Host that hasn't answered may yet name projects, so nothing is claimed about it: a host
          // that is away has said nothing rather than "no" (`features.ts`).
          <p className="flex items-center gap-2 px-6 pt-1 pb-6 text-sm text-muted-foreground">
            <Spinner className="size-4" /> Checking your bots…
          </p>
        ) : (
          // Nothing to name a project on: a foot's pick is offered whether or not a Host can make one
          // (ADR 0248), so the sheet says what stands in the way rather than opening empty.
          <p className="px-6 pt-1 pb-6 text-sm text-muted-foreground">
            Making a project needs the Gots plugin on one of your bots' servers.
          </p>
        )}
      </PopupContent>
    </Popup>
  )
}

/**
 * The sheet's draft, and the bot it is being written for. The draft is this component's state, so it
 * outlives a bot switch; everything that is a read of the bot lives in `BotFields`, keyed by the
 * bot's id, so pressing another card rebuilds it before the paint rather than after it.
 */
function ProjectForm({
  profile,
  profiles,
  onPickBot,
  onCreated,
}: {
  profile: Profile
  profiles: Profile[]
  onPickBot: (profileId: string) => void
  onCreated: (name: string, project: HermesProject | null) => void
}) {
  const [draft, setDraft] = useState<Draft>({ name: "", description: "" })
  // The bot's connection alone, so a sync rewriting the bots table with a new object for the same
  // bot neither empties the picks nor reads its repositories again.
  const server = useMemo(
    () => ({ baseUrl: profile.baseUrl, apiKey: profile.apiKey }),
    [profile.baseUrl, profile.apiKey],
  )

  return (
    <BotFields
      key={profile.id}
      server={server}
      botName={profile.name}
      currentId={profile.id}
      profiles={profiles}
      onPickBot={onPickBot}
      draft={draft}
      onDraft={setDraft}
      onCreated={onCreated}
    />
  )
}

/**
 * The bot's half of New project: its cards, its GitHub account and repositories, the search over
 * them, the picks and Create. Every piece of state here is a read of the bot, so one key on its id
 * empties all of it — including the picks, which name that bot's repositories — while the draft
 * beside it, which is the sheet's own, stays.
 */
function BotFields({
  server,
  botName,
  currentId,
  profiles,
  onPickBot,
  draft,
  onDraft,
  onCreated,
}: {
  /** The bot's connection, memoised by its URL and key: the same bot as a new object reads nothing. */
  server: HermesConfig
  botName: string
  currentId: string
  profiles: Profile[]
  onPickBot: (profileId: string) => void
  draft: Draft
  onDraft: Dispatch<SetStateAction<Draft>>
  onCreated: (name: string, project: HermesProject | null) => void
}) {
  const [github, setGitHub] = useState<GitHubStatus>()
  const [repos, setRepos] = useState<GitHubRepo[]>()
  const [picked, setPicked] = useState<string[]>([])
  const [query, setQuery] = useState("")
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The card pressed while picks would be spent on the switch: the question holds it until the
  // reader says Change bot. A press that costs nothing never sets it.
  const [changingTo, setChangingTo] = useState<Profile>()

  const pick = (bot: Profile) => {
    if (bot.id === currentId) return
    if (picked.length > 0) setChangingTo(bot)
    else onPickBot(bot.id)
  }

  useEffect(() => {
    let cancelled = false
    getGitHubStatus(server)
      .then(async (status) => {
        if (cancelled) return
        setGitHub(status)
        if (!status.connected) return
        const list = await listGitHubRepos(server)
        if (!cancelled) setRepos(list)
      })
      .catch((reason) => {
        if (cancelled) return
        setGitHub({ connected: false, error: reason instanceof Error ? reason.message : undefined })
      })
    return () => {
      cancelled = true
    }
  }, [server])

  const toggle = (repo: string) => {
    setError(null)
    setPicked((current) =>
      current.includes(repo) ? current.filter((r) => r !== repo) : [...current, repo],
    )
  }

  const typed = query.trim()
  const canAdd = !github?.connected && REPO_RE.test(typed) && !picked.includes(typed)
  const add = () => {
    if (!canAdd) return
    setPicked((current) => [...current, typed])
    setQuery("")
  }

  const valid = draft.name.trim() !== ""

  const submit = async () => {
    if (!valid || creating) return
    setCreating(true)
    setError(null)
    try {
      const created = await createProject(server, {
        name: draft.name.trim(),
        description: draft.description.trim() || undefined,
        repos: picked,
      })
      onCreated(draft.name.trim(), created)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't create the project.")
      setCreating(false)
    }
  }

  const needle = typed.toLowerCase()
  const shown = (repos ?? []).filter((r) => !needle || r.fullName.toLowerCase().includes(needle))

  return (
    // From lg the sheet is a side drawer with a definite height, so the form is a column that fills
    // it: the fields keep their size, the repositories take what is left, and Create sits at the
    // drawer's foot. `min-h-0` lets a short drawer give the height back to the pop-up's own Scroll
    // rather than pushing Create off the sheet. Below lg none of it applies — a bottom sheet is its
    // content's height — so every class here is `lg:`.
    <form
      className="px-6 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <fieldset className="flex min-w-0 flex-col gap-5 lg:min-h-0 lg:flex-1" disabled={creating}>
        {profiles.length > 1 && (
          <Field>
            <FieldLabel htmlFor="project-bot">Bot</FieldLabel>
            <BotPicker
              id="project-bot"
              variant="field"
              profile={profiles.find((one) => one.id === currentId)}
              options={profiles}
              onPick={pick}
            />
          </Field>
        )}

        <Field>
          <FieldLabel htmlFor="project-name">Name</FieldLabel>
          <Input
            id="project-name"
            className="h-11"
            autoComplete="off"
            value={draft.name}
            onChange={(event) => onDraft((current) => ({ ...current, name: event.target.value }))}
          />
        </Field>

        <Field>
          <FieldLabel htmlFor="project-description">Description</FieldLabel>
          <Textarea
            id="project-description"
            placeholder="Optional"
            rows={2}
            value={draft.description}
            onChange={(event) =>
              onDraft((current) => ({ ...current, description: event.target.value }))
            }
          />
        </Field>

        {/* The repositories are the one field that grows: from lg it takes whatever the fields above
            it and Create leave, and hands it to the list. */}
        <Field className="lg:min-h-0 lg:flex-1">
          <FieldLabel htmlFor="project-repo">
            Repositories
            {picked.length > 0 && (
              <span className="font-normal text-muted-foreground">{picked.length}</span>
            )}
          </FieldLabel>
          {picked.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {picked.map((repo) => (
                <li key={repo}>
                  <span className="flex h-9 items-center gap-1 rounded-full bg-muted pr-0.5 pl-3 text-sm">
                    <span className="max-w-56 truncate">{repo}</span>
                    {/* The chip is 36px; the button's hit area reaches 44px past it. */}
                    <button
                      type="button"
                      onClick={() => toggle(repo)}
                      aria-label={`Remove ${repo}`}
                      className="relative flex size-8 items-center justify-center rounded-full text-muted-foreground outline-none after:absolute after:-inset-1 hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <XIcon className="size-4" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {!github ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner className="size-4" /> Checking GitHub…
            </p>
          ) : github.connected ? (
            <div className="flex flex-col gap-2 lg:min-h-0 lg:flex-1">
              <SearchField
                id="project-repo"
                label={github.login ? `Search ${github.login}'s repositories` : "Search"}
                value={query}
                onChange={setQuery}
              />
              <ScrollFrame className="max-h-64 lg:max-h-full lg:min-h-64">
                {!repos ? (
                  <li className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground">
                    <Spinner className="size-4" /> Loading repositories…
                  </li>
                ) : shown.length === 0 ? (
                  <li className="px-3 py-3 text-sm text-muted-foreground">No matches.</li>
                ) : (
                  shown.map((r) => {
                    const on = picked.includes(r.fullName)
                    return (
                      <li key={r.fullName}>
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={on}
                          onClick={() => toggle(r.fullName)}
                          className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span
                            className={cn(
                              "flex size-5 shrink-0 items-center justify-center rounded-md border",
                              on && "border-primary bg-primary text-primary-foreground",
                            )}
                          >
                            {on && <CheckIcon className="size-3.5" />}
                          </span>
                          <span className="flex min-w-0 flex-col">
                            <span className="flex items-center gap-1.5 text-sm font-medium">
                              <span className="min-w-0 truncate">{r.fullName}</span>
                              {r.private && (
                                <LockIcon className="size-3 shrink-0 text-muted-foreground" />
                              )}
                            </span>
                            {r.description && (
                              <span className="truncate text-xs text-muted-foreground">
                                {r.description}
                              </span>
                            )}
                          </span>
                        </button>
                      </li>
                    )
                  })
                )}
              </ScrollFrame>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex gap-2">
                <Input
                  id="project-repo"
                  className="h-11 flex-1"
                  placeholder="owner/name"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return
                    event.preventDefault()
                    add()
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon-lg"
                  className="size-11 rounded-full"
                  onClick={add}
                  disabled={!canAdd}
                  aria-label="Add repository"
                >
                  <PlusIcon />
                </Button>
              </div>
              <div className="flex flex-col gap-2 rounded-2xl bg-muted/60 p-3 text-sm">
                <p>
                  {github.error ?? `No GitHub account on ${botName}'s server.`} Sign in there to
                  pick from your repositories and clone private ones:
                </p>
                <CopyBlock label="Copy sign-in command" text={CONNECT_GITHUB} />
              </div>
            </div>
          )}
        </Field>

        {error && (
          <p className="flex items-start gap-2 text-sm text-destructive" role="alert">
            <CircleAlertIcon className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 break-words">{error}</span>
          </p>
        )}

        <Button type="submit" size="lg" className="h-11 rounded-full" disabled={!valid || creating}>
          {creating ? (
            <>
              <Spinner /> Creating…
            </>
          ) : (
            "Create project"
          )}
        </Button>
      </fieldset>

      {/* The press that spends the picks asks first. It is a confirmation, not a deletion, so the
          button that goes ahead is the plain one; Cancel leaves the bot and every pick as they are,
          and a press that has nothing to lose never reaches here. */}
      <AlertDialog
        open={Boolean(changingTo)}
        onOpenChange={(open) => !open && setChangingTo(undefined)}
      >
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Change bot?</AlertDialogTitle>
            <AlertDialogDescription>
              Your picked repositories will be cleared.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const next = changingTo
                setChangingTo(undefined)
                if (next) onPickBot(next.id)
              }}
            >
              Change bot
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  )
}
