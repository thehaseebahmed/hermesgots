/** Signing in to an MCP server, as the Marketplace and a bot's Tools page both offer it. */
import { useEffect, useEffectEvent, useState } from "react"

import { startSignIn } from "@/lib/mcp-access"
import { siteUrl } from "@/lib/native"
import { openLink } from "@/lib/open-link"
import type { HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"
import type { MarketItem } from "./market-item"
import { SignInSheet } from "./market-sheets"

/**
 * A server's sign-in. The address is asked for as the sheet opens, so the button opens it at once: a
 * browser blocks a window opened after a wait.
 */
export function McpSignIn({
  botId,
  host,
  item,
  who,
  server,
  onClose,
  onSignedIn,
}: {
  botId: string
  host: HostConnection
  item: MarketItem
  /** The bot it is for, where that isn't plain. */
  who?: string
  server: string
  onClose: () => void
  /** The access the host holds still works, so there is nothing to open. */
  onSignedIn: () => void
}) {
  const [address, setAddress] = useState<string>()
  const [said, setSaid] = useState<string>()
  const done = useEffectEvent(onSignedIn)
  useEffect(() => {
    let gone = false
    startSignIn(host, botId, server, siteUrl()).then(
      (url) => {
        if (gone) return
        if (url) setAddress(url)
        else done()
      },
      (error: unknown) => {
        if (!gone) setSaid(words(error, "Couldn’t start the sign-in."))
      },
    )
    return () => {
      gone = true
    }
  }, [host, botId, server])
  return (
    <SignInSheet
      item={item}
      who={who}
      site={item.signIn ?? (address ? new URL(address).hostname : "")}
      state={said ? { said } : address ? undefined : "reading"}
      onClose={onClose}
      onGo={() => {
        if (address) openLink(address)
        onClose()
      }}
    />
  )
}
