import { useState, type ReactNode } from "react"
import { CircleAlertIcon, InfoIcon, RotateCwIcon, TriangleAlertIcon, XIcon } from "lucide-react"

import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import type { RefusalHold } from "@/lib/refusal"
import { cn } from "@/lib/utils"

const TONES = {
  info: { Icon: InfoIcon, className: "bg-muted/60 *:[svg]:text-muted-foreground" },
  warning: { Icon: TriangleAlertIcon, className: "bg-warning/10 *:[svg]:text-warning" },
  error: { Icon: CircleAlertIcon, className: "bg-destructive/10 *:[svg]:text-destructive" },
}

/** What the retry is called: it draws no label, so these words are all a reader has of it. */
const TRY_AGAIN = "Try again"

/** What the dismiss is called, for the same reason. */
const DISMISS = "Dismiss"

/**
 * The notice's own control: one tap asks the read again, and no second tap lands while that read is
 * out — every reload answers with a promise, which settles when its read lands or the effect behind
 * it is torn down, so the guard can never leave the button dead.
 */
export function Retry({ onRetry }: { onRetry: () => Promise<void> }) {
  const [retrying, setRetrying] = useState(false)
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-lg"
      className="size-11 rounded-full"
      aria-label={TRY_AGAIN}
      title={TRY_AGAIN}
      disabled={retrying}
      onClick={() => {
        setRetrying(true)
        void Promise.resolve(onRetry()).finally(() => setRetrying(false))
      }}
    >
      <RotateCwIcon />
    </Button>
  )
}

/**
 * The notice's other control: one tap takes the words away for good. It is `Retry`'s twin — the
 * same 44px ghost circle, named for a reader who cannot see it — because a refusal and a failed
 * read stand in the same place and are both answered by a thumb.
 */
export function Dismiss({ onDismiss }: { onDismiss: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-lg"
      className="size-11 rounded-full"
      aria-label={DISMISS}
      title={DISMISS}
      onClick={onDismiss}
    >
      <XIcon />
    </Button>
  )
}

/**
 * A failed write, where it was made: the host's own words in an error banner, with the one control
 * that takes them away. Nothing is drawn while there is nothing to say, and nothing moves focus —
 * `Alert`'s own `role="alert"` is what announces it, which is what the toast it replaces did.
 */
export function Refusal({
  hold,
  className,
}: {
  /**
   * The words a surface holds, and the way the reader asks for them to go: the hold's own type, so a
   * field renamed there is a compile error here rather than a notice that quietly draws nothing.
   */
  hold: Pick<RefusalHold, "words" | "dismiss"> & { words: string | undefined }
  className?: string
}) {
  if (!hold.words) return null
  return (
    <Banner tone="error" className={className} action={<Dismiss onDismiss={hold.dismiss} />}>
      {hold.words}
    </Banner>
  )
}

/** A short notice at the top of a screen or sheet, above what it's about. */
export function Banner({
  tone = "warning",
  className,
  action,
  actionKind = "icon",
  icon = true,
  children,
}: {
  tone?: keyof typeof TONES
  className?: string
  /** A control at the end, such as a dismiss, or the `Retry` a failed read hands its own reload. */
  action?: ReactNode
  /**
   * What the action is: an icon-sized control tucked in the corner, or a labelled button, which
   * stands in the alert's own right padding so the words run up to it and wrap as prose.
   */
  actionKind?: "icon" | "button"
  /** False for a notice whose colour and words already say what it is, and whose room is tight. */
  icon?: boolean
  children: ReactNode
}) {
  const { Icon, className: toneClass } = TONES[tone]
  return (
    <Alert
      className={cn(
        "rounded-2xl border-0 px-4 py-3",
        actionKind === "button" && "has-data-[slot=alert-action]:pr-22",
        toneClass,
        className,
      )}
    >
      {icon && <Icon aria-hidden />}
      {/* A notice's words are a host's own, and a host's own include paths, slugs and error names:
          a token no line breaks at a space. `wrap-anywhere` lets one break where it must, so the
          notice asks for no more width than the surface holding it has. */}
      <AlertDescription
        className={cn("wrap-anywhere text-foreground", actionKind === "button" && "text-pretty")}
      >
        {children}
      </AlertDescription>
      {action && (
        <AlertAction
          className={cn(
            "top-1/2 -translate-y-1/2",
            actionKind === "button" ? "right-3" : "right-1",
          )}
        >
          {action}
        </AlertAction>
      )}
    </Alert>
  )
}
