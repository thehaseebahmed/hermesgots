/**
 * One device on the profile's Devices tab: a card with the device's setting row above or below its
 * state row, and the one press and way in or out a join needs.
 */
import { ExternalLinkIcon, type LucideIcon } from "lucide-react"
import type { ReactNode } from "react"

import { SettingsRow, SettingsSection } from "@/components/profile-parts"
import { Button } from "@/components/ui/button"
import { openLink } from "@/lib/open-link"

export interface DeviceActionProps {
  label: string
  onPress: () => void
  disabled?: boolean
  /** The page the Learn more link under the press opens. */
  learnMore?: { href: string; about: string }
  /** The way out of a join already started. */
  cancel?: string
  onCancel?: () => void
}

/** The press a device shows while it is not joined, and the way out of a join under way. */
export function DeviceAction({
  label,
  onPress,
  disabled,
  learnMore,
  cancel,
  onCancel,
}: DeviceActionProps) {
  return (
    <div className="flex flex-col gap-1 px-4 py-3">
      <Button
        className="h-11 w-full bg-(--hub) hover:bg-(--hub)/85"
        disabled={disabled}
        onClick={onPress}
      >
        {label}
      </Button>
      {learnMore && (
        <a
          href={learnMore.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Learn more about ${learnMore.about}`}
          onClick={(event) => {
            event.preventDefault()
            openLink(learnMore.href)
          }}
          className="-mb-2 flex h-11 items-center justify-center gap-1.5 rounded-full text-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground"
        >
          Learn more <ExternalLinkIcon className="size-4" aria-hidden />
        </a>
      )}
      {cancel && (
        <button
          type="button"
          onClick={onCancel}
          className="h-11 rounded-full text-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground"
        >
          {cancel}
        </button>
      )}
    </div>
  )
}

export function DeviceCard({
  name,
  icon,
  state,
  value,
  sub,
  accent,
  onClick,
  action,
  lead,
  children,
}: {
  /** The card's caption: the device's own name. */
  name: string
  icon: LucideIcon
  /** The device's name when ready, or its state when it is not. */
  state?: string
  value?: string
  sub?: string
  accent?: boolean
  onClick?: () => void
  action?: DeviceActionProps
  /** A setting row that leads the card, above the state row. */
  lead?: ReactNode
  children?: ReactNode
}) {
  return (
    <SettingsSection title={name}>
      {lead}
      {state && (
        <SettingsRow icon={icon} title={state} value={value} sub={sub} accent={accent} onClick={onClick} />
      )}
      {action && <DeviceAction {...action} />}
      {children}
    </SettingsSection>
  )
}
