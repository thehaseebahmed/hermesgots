/**
 * Hosts and agents: one story per moment, the live screen started at that moment, filling the
 * canvas and laid out for the width the Viewport toolbar sets. Each story is named and tagged as
 * its moment in `docs/specs/hosts.md`, which holds what the moment shows; the tests hold the two
 * together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { HostsScreen } from "./hosts-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Hosts and agents",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Host: Story = {
  name: "A host",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostsScreen start="host" />
    </Screen>
  ),
}

export const HostAddress: Story = {
  name: "Host connection editor",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostsScreen start="host-address" />
    </Screen>
  ),
}

export const HostDelete: Story = {
  name: "Delete host question",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostsScreen start="host-delete" />
    </Screen>
  ),
}

export const HostApi: Story = {
  name: "With OpenAI and Anthropic agents",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostsScreen start="host-api" />
    </Screen>
  ),
}

export const PluginUpdate: Story = {
  name: "Plugin update available",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostsScreen start="plugin-update" />
    </Screen>
  ),
}

export const CliHost: Story = {
  name: "A Gots CLI host",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostsScreen start="cli-host" />
    </Screen>
  ),
}

export const Empty: Story = {
  name: "No peers or agents yet",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostsScreen start="empty" />
    </Screen>
  ),
}

export const PeerAdd: Story = {
  name: "Add a Hermes peer",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostsScreen start="peer-add" />
    </Screen>
  ),
}

export const PeerEdit: Story = {
  name: "Edit a Hermes peer",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostsScreen start="peer-edit" />
    </Screen>
  ),
}

export const AgentOutbound: Story = {
  name: "External agent, outbound",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostsScreen start="agent-outbound" />
    </Screen>
  ),
}

export const AgentOutboundApi: Story = {
  name: "External agent, API kind",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostsScreen start="agent-outbound-api" />
    </Screen>
  ),
}

export const AgentTested: Story = {
  name: "Connection tested",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostsScreen start="agent-tested" />
    </Screen>
  ),
}

export const AgentInbound: Story = {
  name: "External agent, inbound",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostsScreen start="agent-inbound" />
    </Screen>
  ),
}

export const AgentToken: Story = {
  name: "Token generated",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostsScreen start="agent-token" />
    </Screen>
  ),
}

export const AgentRegenerate: Story = {
  name: "Regenerate token",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostsScreen start="agent-regenerate" />
    </Screen>
  ),
}

export const AgentDelete: Story = {
  name: "Delete external agent",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <HostsScreen start="agent-delete" />
    </Screen>
  ),
}
