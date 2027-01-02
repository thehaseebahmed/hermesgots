/**
 * Chat: one story per moment, the live screen started at that moment, filling the canvas and laid
 * out for the width the Viewport toolbar sets. Each story is named and tagged as its moment in
 * `docs/specs/chat.md`, which holds what the moment shows; the tests hold the two together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { ChatScreen } from "./chat-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Chat",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Empty: Story = {
  name: "First open",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ChatScreen start="empty" />
    </Screen>
  ),
}

export const Loading: Story = {
  name: "Loading a chat",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ChatScreen start="loading" />
    </Screen>
  ),
}

export const Talk: Story = {
  name: "Coming back",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ChatScreen start="talk" />
    </Screen>
  ),
}

export const Working: Story = {
  name: "Working",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ChatScreen start="working" />
    </Screen>
  ),
}

export const Steps: Story = {
  name: "Open the steps",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ChatScreen start="steps" />
    </Screen>
  ),
}

export const ComposerSteps: Story = {
  name: "Steps above the composer",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ChatScreen start="composersteps" />
    </Screen>
  ),
}

export const LongCommand: Story = {
  name: "A long command",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ChatScreen start="command" />
    </Screen>
  ),
}

export const WholeCommand: Story = {
  name: "The whole command",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ChatScreen start="call" />
    </Screen>
  ),
}

export const Approval: Story = {
  name: "Asking for an OK",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ChatScreen start="approval" />
    </Screen>
  ),
}

export const Question: Story = {
  name: "Asking a question",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ChatScreen start="question" />
    </Screen>
  ),
}

export const Paused: Story = {
  name: "A held queue",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ChatScreen start="paused" />
    </Screen>
  ),
}

export const Asked: Story = {
  name: "Answered question",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ChatScreen start="asked" />
    </Screen>
  ),
}

export const AskedWork: Story = {
  name: "Question between work rows",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ChatScreen start="askedwork" />
    </Screen>
  ),
}

export const Stuck: Story = {
  name: "Stuck in Chrome",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ChatScreen start="stuck" />
    </Screen>
  ),
}

export const Browsing: Story = {
  name: "Watching it browse",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ChatScreen start="browsing" />
    </Screen>
  ),
}

export const Phoning: Story = {
  name: "Watching it use the phone",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ChatScreen start="phoning" />
    </Screen>
  ),
}

export const Busytype: Story = {
  name: "Talking while it works",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ChatScreen start="busytype" />
    </Screen>
  ),
}

export const Plus: Story = {
  name: "The + button",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ChatScreen start="plus" />
    </Screen>
  ),
}

export const Failed: Story = {
  name: "Didn’t send",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ChatScreen start="failed" />
    </Screen>
  ),
}

export const FailedTurn: Story = {
  name: "A failed turn",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ChatScreen start="failedturn" />
    </Screen>
  ),
}

export const Offline: Story = {
  name: "Bot offline",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ChatScreen start="offline" />
    </Screen>
  ),
}

export const Media: Story = {
  name: "Files in a reply",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ChatScreen start="media" />
    </Screen>
  ),
}

export const CopyAloud: Story = {
  name: "A reply's symbols",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ChatScreen start="copy" />
    </Screen>
  ),
}

export const Diagram: Story = {
  name: "A diagram",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ChatScreen start="diagram" />
    </Screen>
  ),
}

export const Compacted: Story = {
  name: "Compacted chat",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ChatScreen start="compacted" />
    </Screen>
  ),
}

export const Routine: Story = {
  name: "A routine's answer",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ChatScreen start="routine" />
    </Screen>
  ),
}

export const ScrolledUp: Story = {
  name: "Scrolled away",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ChatScreen start="scrolledup" />
    </Screen>
  ),
}

export const Super: Story = {
  name: "The super agent",
  tags: ["future"],
  render: () => (
    <Screen>
      <ChatScreen start="super" />
    </Screen>
  ),
}

export const Usage: Story = {
  name: "What this chat runs on",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <ChatScreen start="usage" />
    </Screen>
  ),
}

export const Low: Story = {
  name: "Running low",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <ChatScreen start="low" />
    </Screen>
  ),
}

export const Switched: Story = {
  name: "On its fallback",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <ChatScreen start="switched" />
    </Screen>
  ),
}

export const Spent: Story = {
  name: "Out, with no fallback",
  tags: ["needs-plugin-work"],
  render: () => (
    <Screen>
      <ChatScreen start="spent" />
    </Screen>
  ),
}

export const Silent: Story = {
  name: "A provider with no usage",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ChatScreen start="silent" />
    </Screen>
  ),
}

export const Thinking: Story = {
  name: "Effort",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ChatScreen start="thinking" />
    </Screen>
  ),
}
