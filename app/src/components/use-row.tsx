/**
 * A row for something a bot can use (a skill, an MCP server): its icon, name and a line about it,
 * where the name opens it and a separate switch turns it on or off. `SettingsRow` is one or the
 * other, never both, so this one keeps the two targets apart.
 */
import type { LucideIcon } from "lucide-react"

import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"

export function UseRow({
  icon: Icon,
  title,
  sub,
  failed,
  checked,
  saving,
  onSwitch,
  onOpen,
}: {
  icon: LucideIcon
  title: string
  sub?: string
  /** The line says what went wrong. */
  failed?: boolean
  checked?: boolean
  saving?: boolean
  onSwitch?: (on: boolean) => void
  onOpen?: () => void
}) {
  const text = (
    <>
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
        <Icon className="size-4.5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base">{title}</span>
        {sub && (
          <span
            className={cn(
              "block truncate text-[13px]",
              failed ? "text-destructive-ink" : "text-muted-foreground",
            )}
          >
            {sub}
          </span>
        )}
      </span>
    </>
  )
  return (
    <div className="flex min-h-[60px] items-center gap-2 pr-4">
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3 py-2 pl-4 text-left hover:bg-accent"
        >
          {text}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-3 py-2 pl-4">{text}</div>
      )}
      {onSwitch && (
        <Switch
          checked={Boolean(checked)}
          disabled={saving}
          onCheckedChange={onSwitch}
          aria-label={`Use ${title}`}
          className="data-checked:bg-(--hub)"
        />
      )}
    </div>
  )
}
