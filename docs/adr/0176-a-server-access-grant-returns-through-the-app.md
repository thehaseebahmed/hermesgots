# A Server access grant comes back through a page on the Gots site

**Amended by [ADR 0324](0324-a-sign-in-comes-back-to-the-app-that-is-no-web-page.md)**: the Android and
Mac apps name the site they were built for.

An MCP server's OAuth flow needs a redirect the provider will return the browser to. Hermes's card
start binds a one-shot `127.0.0.1` receiver on the bot's host, and only a browser running on that host
can reach it, while the screen's whole point is a phone: the paste that carried the answer back
asked the user to
finish the flow in a tab that dies and copy its address into a field.

The flow's redirect is now the Gots site's own page for that server, `<site>/mcp/callback/<server>`,
minted by the plugin through Hermes's own `DashboardOAuthFlow` and driven by Hermes's worker on the
plugin's thread — the machinery the host's own dashboard uses for its public callback, and the reason
the plugin no longer calls the card start, which validates a loopback redirect and pins
`reconnect_live` off.

That page is a route of the app, mounted outside the setup gate, because the browser a provider
returns to may hold no bot at all. When it holds the flow's bot it posts the address it ended on to
that bot's host over the connection the app already has (`POST mcp/<name>/access/callback`), which
checks the address names the running flow's own page and hands it to the flow; the flow enforces its
`state` in constant time and refuses a second delivery. When it holds no bot — the phone's Custom Tab
is a different origin — it hands the address to the app through `gots://mcp`, the way sign-in already
hands back through `gots://auth`, and the app posts it with the record it kept of the flow it started.

## Consequences

- The flow stays the bot's host's: the app carries an address, never the code's exchange, and no
  access is kept on the device.
- The redirect lives on that one flow. Nothing is written to the bot's configuration, so a finished
  flow leaves nothing behind in it and the next attempt mints its own page.
- A server that pins its own loopback client, or declares its own `oauth.redirect_uri`, can never end
  on the site's page. The row offers it no Server access and a start refuses it in words; it is still
  finishable in a browser on the host itself.
- The flow returns to the site the app that started it is served from, since that app is the browser
  holding the flow's record. A site it names is used only when the request's own `Origin` (or `Host`)
  bears it out, so a caller can't register a redirect for a site it isn't; a bot with no site the
  request can account for falls back to its own link record, and one with neither is refused rather
  than given a flow with nowhere to return to.
- A grant that lands brings its own server up: the follow-up Hermes's card start performs with
  `reconnect_live`, run by the plugin because a bot may be served by another process. The row reads on
  by itself, which is what the switch off and on used to be for.
- A browser that is neither the app's own nor able to reach it has nothing to hand the grant to, and
  the paste that used to be that way back is gone by decision. Such a flow ends at the server's own
  `oauth.timeout`.
