import { Fragment, useEffect, useRef, useState } from "react"
import {
  CheckIcon,
  CopyIcon,
  FingerprintIcon,
  KeyIcon,
  LogOutIcon,
  RefreshCwIcon,
} from "lucide-react"

import { AccountPicture } from "@/components/account-picture"
import { Refusal } from "@/components/banner"
import { ConfirmDestructive } from "@/components/confirm-destructive"
import { useCopiedCode } from "@/components/copied-code"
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { SignInButtons } from "@/components/sign-in-buttons"
import { formatRelative } from "@/lib/format"
import { forgetOrphans } from "@/lib/account"
import {
  addPasskey,
  canAddPasskey,
  canRotateRecoveryCode,
  rotateRecoveryCode,
  setUpSync,
  signOut,
  type PendingSetup,
  syncNow,
  unlockSyncWithPasskey,
  unlockSyncWithRecoveryCode,
  useSyncState,
} from "@/lib/sync"
import { failed, type AttemptFailure } from "@/lib/refusal"
import { useRefusal } from "@/lib/use-refusal"
import { cn } from "@/lib/utils"
import { supportsPasskeys } from "@/lib/vault"

/** What this screen says for a passkey the reader cancelled: the browser's own words say nothing. */
const PASSKEY_CANCELLED = "Passkey cancelled."

/**
 * A write that threw: a cancelled passkey is the screen's own sentence, said in passing because the
 * app wrote it, and anything else is the host's where it sent one and the app's where it didn't.
 */
function threw(error: unknown): AttemptFailure {
  if (error instanceof DOMException && error.name === "NotAllowedError")
    return { ok: false, caught: error, alone: PASSKEY_CANCELLED }
  return failed(error, "Something went wrong.")
}

/** Sign-in with GitHub or Google, and end-to-end encrypted sync of bots and the chat list. */
export function AccountSettings() {
  const sync = useSyncState()
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<PendingSetup>()
  const [rotation, setRotation] = useState<{ code: string; confirm: () => Promise<void> }>()
  const [asking, setAsking] = useState(false)
  /** The question about documents an address left behind, and whether they have been forgotten. */
  const [forgetting, setForgetting] = useState(false)
  const [forgotten, setForgotten] = useState(false)
  const refusal = useRefusal("account")

  const { account } = sync
  if (account.status === "loading" || account.status === "unavailable") return null

  const run = async (action: () => Promise<void>) => {
    // A button is disabled while it's busy, but Enter in a dialog's field still submits its form:
    // without this, asking for a new recovery code twice would start two of them.
    if (busy) return
    setBusy(true)
    try {
      await action()
      // The write landed, so the words of the last refusal go with it: a surface that only ever
      // hands failures would keep them standing over a card that has answered since.
      refusal.refuse({ ok: true })
    } catch (error) {
      refusal.refuse(threw(error))
    } finally {
      setBusy(false)
    }
  }

  const rotate = () =>
    canRotateRecoveryCode()
      ? void run(async () => setRotation(await rotateRecoveryCode()))
      : setAsking(true)

  return (
    <Card className="rounded-3xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">Sync</CardTitle>
        <CardDescription>
          Bots, API keys and chat titles are encrypted on your device before they're stored on the
          server.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {account.status === "signed-out" ? (
          <SignInButtons providers={account.providers} />
        ) : (
          <FieldGroup>
            <div className="flex items-center gap-3">
              <AccountPicture
                accountId={account.accountId}
                src={account.user.pictureUrl}
                className="size-10 shrink-0 rounded-full object-cover ring-1 ring-foreground/10"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {account.user.name ?? account.user.email}
                </p>
                {account.user.name && account.user.email && (
                  <p className="truncate text-sm text-muted-foreground">{account.user.email}</p>
                )}
              </div>
              <Button
                variant="ghost"
                size="icon-lg"
                className="size-11 shrink-0 rounded-full"
                aria-label="Sign out"
                title="Sign out"
                onClick={() => run(signOut)}
              >
                <LogOutIcon />
              </Button>
            </div>

            {sync.vault === "unknown" && !sync.error && <Spinner />}

            {sync.vault === "missing" && (
              <Button
                className="self-start"
                disabled={busy}
                onClick={() => run(async () => setPending(await setUpSync()))}
              >
                <FingerprintIcon data-icon="inline-start" />
                Turn on sync
              </Button>
            )}

            {sync.vault === "locked" && <UnlockSync />}

            {sync.error && (
              <p className="text-sm text-destructive" role="alert">
                {sync.error}
              </p>
            )}

            {sync.vault === "unlocked" && (
              <div className="flex flex-col gap-3">
                <LastSynced at={sync.syncedAt} />
                <div className="flex flex-wrap gap-3">
                  <Button
                    variant="outline"
                    disabled={sync.syncingChats || sync.syncingAccount}
                    onClick={() => void syncNow()}
                  >
                    <RefreshCwIcon data-icon="inline-start" />
                    Sync now
                  </Button>
                  {supportsPasskeys() && canAddPasskey() && (
                    <Button variant="outline" disabled={busy} onClick={() => run(addPasskey)}>
                      <FingerprintIcon data-icon="inline-start" />
                      Add passkey
                    </Button>
                  )}
                  <Button variant="outline" disabled={busy} onClick={rotate}>
                    <KeyIcon data-icon="inline-start" />
                    New recovery code
                  </Button>
                </div>
              </div>
            )}

            {account.orphanedAt && !forgotten && (
              // An address can settle on one sign-in and leave another of the person's behind, whose
              // documents are sealed with a key nothing here ever held (ADR 0209). Forgetting is the
              // only thing that can be done with them, so it is said plainly and asked for once.
              <div className="flex flex-col gap-2 rounded-2xl bg-muted p-4 ring-1 ring-foreground/10">
                <p className="text-sm font-medium">Documents from another sign-in</p>
                <p className="text-sm text-muted-foreground">
                  This email is signed in two ways. Documents saved under the other sign-in{" "}
                  {new Date(account.orphanedAt).toLocaleDateString("en", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}{" "}
                  can't be opened here — the key that seals them never left that device. Forgetting
                  them deletes the server's copy.
                </p>
                <Button
                  variant="outline"
                  className="self-start"
                  disabled={busy}
                  onClick={() => setForgetting(true)}
                >
                  Forget them
                </Button>
              </div>
            )}
          </FieldGroup>
        )}
      </CardContent>

      <Refusal hold={refusal} className="mx-6 mt-4 mb-0" />

      <ConfirmDestructive
        open={forgetting}
        title="Forget those documents?"
        description="They're sealed with a key this account doesn't have, so nothing it can read is lost."
        confirmLabel="Forget"
        onOpenChange={setForgetting}
        onConfirm={async () => {
          await forgetOrphans()
          setForgotten(true)
        }}
      />

      <RecoveryCodeDialog
        code={pending?.recoveryCode}
        onDone={() => {
          const setup = pending
          setPending(undefined)
          run(async () => setup?.confirm())
        }}
      />
      <RotationDialog
        open={asking || Boolean(rotation)}
        code={rotation?.code}
        busy={busy}
        onCancel={() => setAsking(false)}
        onCurrentCode={(code) =>
          void run(async () => {
            setRotation(await rotateRecoveryCode(code))
            setAsking(false)
          })
        }
        onDone={() => {
          const confirm = rotation?.confirm
          setRotation(undefined)
          // A rotation the host refused is the card's to say: `.catch` would answer with the failure
          // and then throw it away, leaving a refused new code with nothing said at all.
          if (confirm) void confirm().catch((error) => refusal.refuse(threw(error)))
        }}
      />
    </Card>
  )
}

/** Unlocks sync on this device with a passkey or the recovery code. */
export function UnlockSync({ wide = false }: { wide?: boolean }) {
  const sync = useSyncState()
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState("")
  const refusal = useRefusal("unlock")

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    try {
      await action()
    } catch (error) {
      refusal.refuse(threw(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Refusal hold={refusal} />
      {sync.passkeys && supportsPasskeys() && (
        <Button
          className={cn("self-start", wide && "w-full")}
          disabled={busy}
          onClick={() => run(unlockSyncWithPasskey)}
        >
          <FingerprintIcon data-icon="inline-start" />
          Unlock with passkey
        </Button>
      )}
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await unlockSyncWithRecoveryCode(code)
            setCode("")
          })
        }}
      >
        <Field>
          <FieldLabel htmlFor="recovery-code">Recovery code</FieldLabel>
          <Input
            id="recovery-code"
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
            className="font-mono"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </Field>
        <Button
          type="submit"
          variant={wide ? "default" : "outline"}
          className={cn("h-11", wide ? "w-full" : "self-start")}
          disabled={busy || !code.trim()}
        >
          Unlock
        </Button>
      </form>
    </>
  )
}

/** A recovery code with the copy button that marks it handled. */
export function RecoveryCode({
  code,
  copied,
  onCopied,
}: {
  code: string
  copied: boolean
  onCopied?: () => void
}) {
  const text = useRef<HTMLElement>(null)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
    } catch {
      // A browser that refuses the clipboard still gets the code selected to copy by hand.
      const range = document.createRange()
      if (text.current) range.selectNodeContents(text.current)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
    }
    onCopied?.()
  }
  const groups = code.split("-")
  return (
    <div className="flex items-center gap-1 rounded-2xl bg-muted py-3 pr-1 pl-3">
      {/* Centred, so a code too wide for the box is two tidy lines rather than one broken one. Each
          hyphen carries a break opportunity of its own: the browser won't offer one at "…-7…" (a
          hyphen before a digit is not a break in its eyes), so without a `wbr` a code runs under the
          button instead of wrapping. */}
      <code ref={text} className="min-w-0 flex-1 text-center font-mono text-sm select-all">
        {groups.map((group, index) => (
          <Fragment key={index}>
            {group}
            {index < groups.length - 1 && (
              <>
                -
                <wbr />
              </>
            )}
          </Fragment>
        ))}
      </code>
      <Button
        variant="ghost"
        size="icon-lg"
        className="size-11 shrink-0"
        aria-label="Copy recovery code"
        onClick={copy}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </Button>
    </div>
  )
}

/** The code as a card of its own: shown, held until it's been copied, and the button that goes on. */
function RecoveryCodeStep({
  code,
  title,
  action,
  onDone,
}: {
  code: string
  title: string
  action: string
  onDone: () => void
}) {
  const { copied, noteCopied } = useCopiedCode(code)
  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>
          It's the only way back into your chats on a new device.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <RecoveryCode code={code} copied={copied} onCopied={noteCopied} />
      <AlertDialogFooter>
        <AlertDialogAction disabled={!copied} onClick={onDone}>
          {action}
        </AlertDialogAction>
      </AlertDialogFooter>
    </>
  )
}

/** Asks for the code that can still open the account, before a new one replaces it. */
function AskForCode({
  busy,
  onSubmit,
  onCancel,
}: {
  busy: boolean
  onSubmit: (code: string) => void
  onCancel: () => void
}) {
  // The field goes with the step: showing the code unmounts it, so the next round starts empty
  // rather than holding the code that was just retired.
  const [current, setCurrent] = useState("")
  return (
    <form
      className="grid gap-6"
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit(current)
      }}
    >
      <AlertDialogHeader>
        <AlertDialogTitle>Enter your current recovery code</AlertDialogTitle>
      </AlertDialogHeader>
      <Input
        aria-label="Current recovery code"
        autoFocus
        autoComplete="off"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
        className="font-mono"
        value={current}
        onChange={(event) => setCurrent(event.target.value)}
      />
      <AlertDialogFooter>
        <AlertDialogCancel disabled={busy} onClick={onCancel}>
          Cancel
        </AlertDialogCancel>
        <AlertDialogAction type="submit" disabled={busy || !current.trim()}>
          Continue
        </AlertDialogAction>
      </AlertDialogFooter>
    </form>
  )
}

/**
 * Replacing a recovery code: one dialog for both steps, first asking for the code that can still open
 * the account, then showing the new one and waiting for it to be copied. A form in an AlertDialog is
 * the exception here, recorded in `docs/adr/0005-a-recovery-code-is-compulsory-a-passkey-is-optional.md`:
 * the two steps are one card, and the code the second step shows is the answer to the first.
 */
function RotationDialog({
  open,
  code,
  busy,
  onCancel,
  onCurrentCode,
  onDone,
}: {
  open: boolean
  code?: string
  busy: boolean
  onCancel: () => void
  onCurrentCode: (code: string) => void
  onDone: () => void
}) {
  return (
    <AlertDialog open={open} onOpenChange={(open) => !open && onCancel()}>
      {/* The dialog's own width is a phone's, which a code overflows: take what the screen gives. */}
      <AlertDialogContent className="data-[size=default]:max-w-[calc(100%-1.5rem)]">
        {code ? (
          <RecoveryCodeStep
            code={code}
            title="Your new recovery code"
            action="Use this code"
            onDone={onDone}
          />
        ) : (
          <AskForCode busy={busy} onSubmit={onCurrentCode} onCancel={onCancel} />
        )}
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** The code a vault this device is turning on waits on, shown over the card that asked for it. */
export function RecoveryCodeDialog({
  code,
  title = "Your recovery code",
  action = "I've saved it",
  onDone,
}: {
  code?: string
  title?: string
  action?: string
  onDone: () => void
}) {
  return (
    <AlertDialog open={Boolean(code)}>
      <AlertDialogContent>
        <RecoveryCodeStep code={code ?? ""} title={title} action={action} onDone={onDone} />
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** "Last synced 5 min. ago", kept fresh while the card is open. */
function LastSynced({ at }: { at?: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])
  if (!at) return <p className="text-sm text-muted-foreground">Not synced yet</p>
  const when = Math.max(now, at) - at < 60_000 ? "just now" : formatRelative(at, Math.max(now, at))
  return (
    <p className="text-sm text-muted-foreground">
      Last synced{" "}
      <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString()}>
        {when}
      </time>
    </p>
  )
}
