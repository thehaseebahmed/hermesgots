/**
 * Settings › Sign in (signed out) and Settings › Account (signed in). Signed out, the Sign in card
 * explains what an account enables and carries the provider buttons and short FAQ; there is no
 * separate Account page to open. Signed in, the Account page holds the profile, sign-out, the
 * Revoke hosts row for an Identity session and the orphaned-documents prompt. Setup never asks for
 * an account.
 */
import {
  BellIcon,
  ChevronDownIcon,
  LinkIcon,
  LogOutIcon,
  TrophyIcon,
  UnplugIcon,
  UserIcon,
} from "lucide-react"
import { useState } from "react"

import { GitHubMark, GoogleMark } from "@/components/brand-marks"
import { Presence } from "@/components/presence"
import { SettingsRow, SettingsSection } from "@/components/profile-parts"
import { AskOnce } from "@/components/sheets"
import type { Provider } from "@/lib/account"
import { revokeAccountHosts } from "@/lib/account-hosts"
import { LEADERBOARD_URL } from "@/lib/community"
import {
  beginSignIn,
  forgetOrphanDocuments,
  signOutAccount,
  useAccountSession,
} from "@/lib/account-session"
import { dateWords } from "@/lib/format"
import { tell } from "@/lib/tell"

const LABELS: Record<Provider, string> = {
  github: "Sign in with GitHub",
  google: "Sign in with Google",
}

const BENEFITS = [
  {
    icon: BellIcon,
    title: "Native Push Notifications",
    href: undefined,
  },
  {
    icon: TrophyIcon,
    title: "Community Leaderboard",
    href: LEADERBOARD_URL,
  },
] as const

const QUESTIONS = [
  {
    q: "Why should I sign in?",
    a: "It enables Native Push Notifications on Android and the Community Leaderboard. Everything else works without an account.",
  },
  {
    q: "Is my data synced?",
    a: "No. Your chats, projects and documents stay on your hosts — signing in doesn’t upload or sync them to an account.",
  },
  {
    q: "What happens when I sign out?",
    a: "This device turns Native Push Notifications off and hides Community. The host stays connected until its last signed-in device signs out.",
  },
] as const

function wordsOf(error: unknown, fallback: string): string {
  const words = error instanceof Error ? error.message.trim() : ""
  return words || fallback
}

/** The signed-out Settings card: two benefits, provider buttons and three answers, in one place. */
export function SignInSettings() {
  const account = useAccountSession()
  const [refusal, setRefusal] = useState<string>()

  if (account.status !== "signed-out") return null

  const signIn = (provider: Provider) => {
    setRefusal(undefined)
    try {
      beginSignIn(provider)
    } catch (error) {
      setRefusal(wordsOf(error, "Couldn’t start sign-in."))
    }
  }

  return (
    <>
      <SettingsSection title="Sign in">
        <div className="flex flex-col gap-4 px-4 py-4">
          <p className="m-0 text-sm leading-relaxed text-muted-foreground">
            Optional. Signing in connects this host and turns on two extras.
          </p>
          <ul className="m-0 flex list-none flex-col gap-0 p-0">
            {BENEFITS.map(({ icon: Icon, title, href }) => (
              <li
                key={title}
                className="flex min-h-6 items-center gap-2.5 text-sm font-medium text-foreground"
              >
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0">{title}</span>
                {href && (
                  <a
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open the community leaderboard"
                    className="inline-flex size-11 -my-2.5 -ml-4 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <LinkIcon className="size-4" aria-hidden />
                  </a>
                )}
              </li>
            ))}
          </ul>
          <div className="grid grid-cols-1 gap-2 self-center pt-1">
            {account.providers.map((provider) => (
              <button
                key={provider}
                type="button"
                onClick={() => signIn(provider)}
                className="flex h-11 items-center justify-center gap-2.5 rounded-full bg-card px-4 text-sm font-medium whitespace-nowrap text-foreground ring-1 ring-border ring-inset transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {provider === "google" ? <GoogleMark /> : <GitHubMark />}
                {LABELS[provider]}
              </button>
            ))}
          </div>
          {refusal && (
            <p role="alert" className="m-0 text-sm text-destructive-ink">
              {refusal}
            </p>
          )}
        </div>
      </SettingsSection>
      <SettingsSection title="Frequently Asked Questions">
        {QUESTIONS.map(({ q, a }) => (
          <details key={q} className="group">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-left text-[15px] font-medium select-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
              {q}
              <ChevronDownIcon
                className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
                aria-hidden
              />
            </summary>
            <p className="m-0 px-4 pb-4 text-sm leading-relaxed text-muted-foreground">{a}</p>
          </details>
        ))}
      </SettingsSection>
    </>
  )
}

export function AccountSettings() {
  const account = useAccountSession()
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState<string>()
  const [forgetting, setForgetting] = useState(false)
  const [forgotten, setForgotten] = useState(false)
  const [revoking, setRevoking] = useState(false)

  if (account.status !== "signed-in") return null

  const run = async (action: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setRefusal(undefined)
    try {
      await action()
    } catch (error) {
      setRefusal(wordsOf(error, "Something went wrong."))
    } finally {
      setBusy(false)
    }
  }

  const name = account.user.name ?? ""
  const email = account.user.email ?? ""
  return (
    <>
      <SettingsSection title="Signed in">
        <div className="flex min-h-[72px] items-center gap-3 px-4 py-3">
          {account.user.pictureUrl ? (
            <img
              src={account.user.pictureUrl}
              alt=""
              className="size-10 shrink-0 rounded-full object-cover ring-1 ring-border"
            />
          ) : (
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <UserIcon className="size-5" aria-hidden />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-semibold">{name || email}</p>
            {name && email && (
              <p className="truncate text-[13px] text-muted-foreground">{email}</p>
            )}
          </div>
        </div>
        <SettingsRow
          icon={LogOutIcon}
          title="Sign out"
          danger
          disabled={busy}
          onClick={() => void run(signOutAccount)}
        />
      </SettingsSection>
      {account.session !== "device" && (
        <SettingsSection title="Hosts">
          <SettingsRow
            icon={UnplugIcon}
            title="Revoke hosts"
            danger
            disabled={busy}
            onClick={() => setRevoking(true)}
          />
        </SettingsSection>
      )}
      {account.orphanedAt && !forgotten && (
        <section className="flex flex-col gap-2 rounded-[20px] bg-muted p-4 ring-1 ring-border">
          <p className="text-sm font-semibold">Documents from another sign-in</p>
          <p className="text-sm text-muted-foreground">
            This email is signed in two ways. Documents saved under the other sign-in{" "}
            {dateWords(account.orphanedAt, "en", {
              day: "numeric",
              month: "short",
              year: "numeric",
            })}{" "}
            can’t be opened here — the key that seals them never left that device. Forgetting
            them deletes the server’s copy.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => setForgetting(true)}
            className="h-11 self-start rounded-full px-4 text-sm font-medium hover:bg-accent disabled:opacity-50"
          >
            Forget them
          </button>
        </section>
      )}
      {refusal && (
        <p role="alert" className="px-1 text-sm text-destructive-ink">
          {refusal}
        </p>
      )}
      <Presence>
        {revoking && (
          <AskOnce
            title="Revoke all hosts?"
            body="Disconnects every host from this account. Your bots and chats stay as they are."
            yes="Revoke"
            no="Cancel"
            onYes={() => {
              setRevoking(false)
              void run(async () => {
                await revokeAccountHosts()
                tell("Hosts revoked", "success")
              })
            }}
            onNo={() => setRevoking(false)}
          />
        )}
        {forgetting && (
          <AskOnce
            title="Forget those documents?"
            body="They're sealed with a key this account doesn't have, so nothing it can read is lost."
            yes="Forget"
            no="Cancel"
            onYes={() => {
              setForgetting(false)
              void run(async () => {
                await forgetOrphanDocuments()
                setForgotten(true)
              })
            }}
            onNo={() => setForgetting(false)}
          />
        )}
      </Presence>
    </>
  )
}
