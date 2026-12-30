/**
 * Settings › Appearance: the colour mode as three preview cards, and the theme as two cards that
 * draw each palette's own look. The mode stays on this device through next-themes; the theme is the
 * store in `lib/theme.ts`, which the account carries between devices. `SoundSettings` is the page's
 * last part: whether this device makes the app's sounds.
 */
import { Volume2Icon } from "lucide-react"
import { useTheme } from "next-themes"
import { useSyncExternalStore, type ReactNode } from "react"
import { useMuted } from "tonette"

import {
  THEMES,
  THEME_PREVIEWS,
  currentTheme,
  setThemeChoice,
  subscribeTheme,
  type ThemeName,
  type ThemePreview,
} from "@/lib/theme"
import { syncNow } from "@/lib/sync"
import { cn } from "@/lib/utils"
import { SettingsRow, SettingsSection } from "./profile-parts"

type ModeValue = "light" | "dark" | "system"

const MODES: { value: ModeValue; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
]

export function AppearanceSettings() {
  const { theme: mode, resolvedTheme, setTheme } = useTheme()
  const pickedTheme = useSyncExternalStore(subscribeTheme, currentTheme, currentTheme)
  const pickedMode = isMode(mode) ? mode : "system"
  const dark = resolvedTheme === "dark"
  return (
    <div className="flex flex-col gap-6">
      <div role="group" aria-label="Mode" className="grid grid-cols-3 gap-3">
        {MODES.map(({ value, label }) => (
          <PickerCard
            key={value}
            label={label}
            pressed={pickedMode === value}
            onPress={() => setTheme(value)}
          >
            <ModePreview mode={value} theme={pickedTheme} />
          </PickerCard>
        ))}
      </div>
      <section aria-label="Theme" className="flex flex-col gap-2">
        <h3 className="px-5 text-sm font-semibold text-muted-foreground">Theme</h3>
        <div className="grid grid-cols-3 gap-3">
          {THEMES.map(({ value, label }) => (
            <PickerCard
              key={value}
              label={label}
              pressed={pickedTheme === value}
              onPress={() => {
                setThemeChoice(value)
                void syncNow()
              }}
            >
              <MiniApp preview={THEME_PREVIEWS[value][dark ? "dark" : "light"]} />
            </PickerCard>
          ))}
        </div>
      </section>
    </div>
  )
}

/** The app's own sounds, on until this device turns them off. */
export function SoundSettings() {
  const [muted, setMuted] = useMuted()
  return (
    <SettingsSection title="Sound">
      <SettingsRow
        icon={Volume2Icon}
        title="Interface sounds"
        checked={!muted}
        onCheckedChange={(on) => setMuted(!on)}
      />
    </SettingsSection>
  )
}

function isMode(value: string | undefined): value is ModeValue {
  return value === "light" || value === "dark" || value === "system"
}

export function PickerCard({
  label,
  pressed,
  onPress,
  children,
}: {
  label: string
  pressed: boolean
  onPress: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      data-sound="select"
      onClick={onPress}
      className={cn(
        "flex flex-col gap-2 rounded-[20px] bg-card p-2 text-left focus-visible:outline-none",
        pressed
          ? "ring-2 ring-foreground"
          : "ring-1 ring-border hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
      )}
    >
      <span className="block h-[76px] overflow-hidden rounded-xl border border-border">
        {children}
      </span>
      <span
        className={cn(
          "px-0.5 pb-0.5 text-sm whitespace-nowrap",
          pressed ? "font-semibold" : "font-medium text-muted-foreground",
        )}
      >
        {label}
      </span>
    </button>
  )
}

/** The miniature app a mode card shows: a sidebar, two lines and an accent action. */
function MiniApp({ preview }: { preview: ThemePreview }) {
  return (
    <span aria-hidden className="flex h-full w-full" style={{ background: preview.background }}>
      <span
        className="h-full w-[30%]"
        style={{ background: preview.card, borderRight: `1px solid ${preview.border}` }}
      />
      <span className="flex min-w-0 flex-1 flex-col justify-between p-[9%]">
        <span className="flex flex-col gap-1.5">
          <span className="h-1.5 w-4/5 rounded-full" style={{ background: preview.muted }} />
          <span className="h-1.5 w-3/5 rounded-full" style={{ background: preview.muted }} />
        </span>
        <span
          className="h-2.5 w-2/5 self-end rounded-full"
          style={{ background: preview.accent }}
        />
      </span>
    </span>
  )
}

function ModePreview({ mode, theme }: { mode: ModeValue; theme: ThemeName }) {
  const palette = THEME_PREVIEWS[theme]
  if (mode === "light") return <MiniApp preview={palette.light} />
  if (mode === "dark") return <MiniApp preview={palette.dark} />
  return (
    <span className="relative block h-full w-full">
      <MiniApp preview={palette.light} />
      <span
        aria-hidden
        className="absolute inset-0 block"
        style={{ clipPath: "polygon(100% 0, 100% 100%, 0 100%)" }}
      >
        <MiniApp preview={palette.dark} />
      </span>
    </span>
  )
}
