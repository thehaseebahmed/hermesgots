/**
 * A coding session's mode in the composer: the badge on + when the mode is Plan or Accept edits,
 * and the Mode part of the + menu, in every state the hand-off spec's table names. Storybook's Mode
 * global gives light and dark; its Viewport toolbar gives a phone's bottom sheet or the menu beside
 * + on a tablet or desktop.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"
import { useRef, useState } from "react"

import type { SessionMode } from "@/lib/session-work"
import { BOTS } from "./bots"
import { Composer } from "./composer"
import { Toast } from "./hub"
import { HubScope } from "./hub-scope"
import { Responsive } from "./responsive"
import { PlusSheet } from "./sheets"

const meta = {
  title: "Redesign/Molecules/Composer mode",
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <Responsive className="h-dvh w-full overflow-hidden bg-background text-foreground">
        <HubScope bot={BOTS[0]} className="relative flex size-full flex-col justify-end">
          <Story />
        </HubScope>
      </Responsive>
    ),
  ],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** Auto: no badge on +, and the Mode switch on Auto in the + menu. */
export const Auto: Story = {
  render: () => <Box mode="auto" open />,
}
/** Plan: the map badge, and the Mode switch on Plan with its line. */
export const Plan: Story = {
  render: () => <Box mode="plan" open />,
}
/** Accept edits: the plain ringed pencil badge, and the widest label in the switch. */
export const AcceptEdits: Story = {
  name: "Accept edits",
  render: () => <Box mode="accept_edits" open />,
}
/** A new session before its first turn: Auto by default, so + wears no mode badge. */
export const NewSession: Story = {
  name: "New session, before its first turn",
  render: () => <Box mode="auto" open />,
}
/** Typing: the Plan badge stays on + and the words take the room the pill used to hold. */
export const Typing: Story = {
  render: () => (
    <Box
      mode="plan"
      value="Check the failing tests on the sync branch and fix what they show."
    />
  ),
}
/** Working: Stop replaces send, and + wears no badge on Auto. */
export const Working: Story = {
  name: "Working (bot busy)",
  render: () => <Box mode="auto" busy />,
}
/** Saving a change: the picked part moves at once, spins before its word, and the others disable. */
export const SavingChange: Story = {
  name: "Saving a change",
  render: () => <Box mode="plan" saving open />,
}
/** Change failed: the switch slides back to the old mode; the app's ordinary failure toast shows. */
export const ChangeFailed: Story = {
  name: "Change failed",
  render: () => <Box mode="auto" open toast="Couldn’t reach Home server" />,
}
/** Resolved session: no badge on +, and no Mode part in the + menu. */
export const ResolvedSession: Story = {
  name: "Resolved session",
  render: () => <Box open />,
}
/** Plain chat or thread: no badge and no Mode part. */
export const PlainChat: Story = {
  name: "Plain chat or thread",
  render: () => <Box open />,
}

/** One composer with its + menu, as a coding session or a plain chat draws it. */
function Box({
  mode,
  saving = false,
  value = "",
  busy = false,
  open = false,
  toast,
}: {
  mode?: SessionMode
  saving?: boolean
  value?: string
  busy?: boolean
  open?: boolean
  toast?: string
}) {
  const [text, setText] = useState(value)
  const [now, setNow] = useState<SessionMode>(mode ?? "auto")
  const [shown, setShown] = useState(open)
  const plus = useRef<HTMLButtonElement>(null)
  return (
    <>
      <div className="mx-auto w-full max-w-[672px] px-4 pb-4">
        <Composer
          botName="Hermes"
          value={text}
          onChange={setText}
          busy={busy}
          mode={mode ? now : undefined}
          onPlus={() => setShown((was) => !was)}
          plusAnchor={plus}
          plusOpen={shown}
        />
      </div>
      {shown && (
        <PlusSheet
          botName="Hermes"
          anchor={plus}
          onClose={() => setShown(false)}
          mode={
            mode
              ? {
                  value: now,
                  saving,
                  onChange: async (next) => {
                    setNow(next)
                    return true
                  },
                }
              : undefined
          }
        />
      )}
      {toast && <Toast>{toast}</Toast>}
    </>
  )
}
