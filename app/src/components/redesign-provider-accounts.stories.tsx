import type { Meta, StoryObj } from "@storybook/react-vite"

import type { LlmAccount } from "@/lib/llm-accounts"

import { AccountSheetView, type AccountFlow } from "./account-sheet"
import { Screen, SCREEN_PARAMETERS } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Provider accounts",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const SIGNED_OUT: LlmAccount = {
  id: "nous",
  name: "Nous Portal",
  status: { logged_in: false, account_tier: null, free_tier: false },
  hint: null,
}
const SIGNED_IN: LlmAccount = {
  ...SIGNED_OUT,
  status: { logged_in: true, account_tier: "pro", free_tier: false },
}
const HINTED: LlmAccount = {
  ...SIGNED_IN,
  hint: "Signed in through the default profile; disconnect it there.",
}
const SESSION = {
  session_id: "sid-1",
  user_code: "ABCD-1234",
  verification_url: "https://portal.nousresearch.com/device?code=ABCD-1234",
  expires_in: 600,
  poll_interval: 5,
}

function Sheet({
  account,
  flow = { k: "idle" },
  asking = false,
  busy = false,
  copied = false,
}: {
  account: LlmAccount
  flow?: AccountFlow
  asking?: boolean
  busy?: boolean
  copied?: boolean
}) {
  return (
    <Screen>
      <AccountSheetView
        account={account}
        flow={flow}
        asking={asking}
        busy={busy}
        copied={copied}
        onSignIn={() => undefined}
        onTryAgain={() => undefined}
        onSignOut={() => undefined}
        onAsk={() => undefined}
        onCopy={() => undefined}
        onClose={() => undefined}
      />
    </Screen>
  )
}

export const SignedOut: Story = {
  name: "Sign in",
  tags: ["new-in-the-app"],
  render: () => <Sheet account={SIGNED_OUT} />,
}

export const Waiting: Story = {
  name: "Waiting for approval",
  tags: ["new-in-the-app"],
  render: () => <Sheet account={SIGNED_OUT} flow={{ k: "waiting", session: SESSION }} />,
}

export const Refused: Story = {
  name: "Sign-in refused",
  tags: ["new-in-the-app"],
  render: () => (
    <Sheet
      account={SIGNED_OUT}
      flow={{ k: "failed", message: "This Portal refused the code." }}
    />
  ),
}

export const Connected: Story = {
  name: "Signed in",
  tags: ["new-in-the-app"],
  render: () => <Sheet account={SIGNED_IN} />,
}

export const AskToSignOut: Story = {
  name: "Ask to sign out",
  tags: ["new-in-the-app"],
  render: () => <Sheet account={SIGNED_IN} asking />,
}

export const Hinted: Story = {
  name: "Host hint in place of Sign out",
  tags: ["new-in-the-app"],
  render: () => <Sheet account={HINTED} />,
}

export const Starting: Story = {
  name: "Signing in…",
  tags: ["new-in-the-app"],
  render: () => <Sheet account={SIGNED_OUT} flow={{ k: "starting" }} />,
}

export const Copied: Story = {
  name: "Code copied",
  tags: ["new-in-the-app"],
  render: () => <Sheet account={SIGNED_OUT} flow={{ k: "waiting", session: SESSION }} copied />,
}

export const SigningOut: Story = {
  name: "Signing out",
  tags: ["new-in-the-app"],
  render: () => <Sheet account={SIGNED_IN} asking busy />,
}
