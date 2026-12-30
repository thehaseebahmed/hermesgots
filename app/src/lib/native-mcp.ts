// The app's half of a Server access flow, for a browser that finished the provider's redirect
// without any of the app's data: the site's return page hands the address it ended on to
// `gots://mcp`, and this takes it from there — the bot out of this device's own record of the flow,
// the server out of the address — and posts it to that bot's host. The shape `gots://auth` already
// has, and the two handlers never answer for each other's link.
import { Browser } from "@capacitor/browser"

import { handedOver, returnOf } from "@/lib/mcp-access"
import { deliverFlow } from "@/lib/mcp-flows"
import { onAppLink } from "@/lib/native"

/**
 * Takes a handoff. Answers whether the link was one, which is what keeps another handler off an
 * address this one is already finishing. The record is let go of only once the Host has answered for
 * it, so a link opened twice posts the same single-use code again — the Host refuses the second,
 * which is the console line below rather than a second grant.
 *
 * A delivery that failed cannot be shown here. This link arrives in a listener with no page of its
 * own — the reader is looking at the app, whose MCP screen draws the row's own state and the access
 * sheet's wait — so there is no surface to put a refusal on, and the console line at the end is for
 * a host's failure to be found at rather than the reader's answer. The site's return page is the
 * half that can say why, and it does; this is the path a browser holding no bot takes, and its bot
 * is this app's from then on.
 */
export function takeHandoff(link: string): boolean {
  const endedOn = handedOver(link)
  if (!endedOn) return false
  const target = returnOf(endedOn)
  if (!target) return false
  // The tab, or the Custom Tab, has done its part once this app holds the flow, so it is closed once
  // the delivery has been attempted: the reader is looking at Gots while the exchange runs, and a
  // flow whose bot this browser no longer holds is not the dead tab's to explain.
  void deliverFlow(target.state, target.name, endedOn)
    .then((delivered) => {
      void Browser.close().catch(() => {})
      if (delivered.kind === "refused" || delivered.kind === "unreachable")
        console.debug("[gots] mcp handoff ended without the grant", delivered.reason)
    })
    .catch((error: unknown) => {
      console.debug("[gots] mcp handoff failed", error)
    })
  return true
}

/** Starts the handoff listener, once per app however many callers ask. */
export function startMcpHandoff() {
  onAppLink(takeHandoff)
}
