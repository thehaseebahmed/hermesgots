---
status: accepted
---

# A sign-in comes back to the app that is no web page

An MCP server's sign-in returns to the Gots site's own page, which hands the answer to the app
([ADR 0176](0176-a-server-access-grant-returns-through-the-app.md)). The host took the site a request
named only where the request's own `Origin` was that site, and otherwise the site on its link record.
The host no longer keeps a link record, and the Android and Mac apps' pages sit on `https://localhost`
and `tauri://localhost`, so the host refused every sign-in started from either. The Mac app also had
no way to be handed the answer.

- **The two apps name the site they were built for.** A request from one of their origins
  (`link.SHELL_ORIGINS`) may name any https site. No browser page can send those origins, and a caller
  that isn't a browser needs the bot's key, with which it could already change the bot's servers. A
  request from anywhere else is still held to its own origin.
- **The Mac app is built with `VITE_SITE_URL`**, as the Android app is, and answers `gots://` links
  through Tauri's deep-link plugin. The site's page is the same for both: it holds no record of the
  sign-in, so it offers Open Gots, and the app posts the address to the host.

## Consequences

- The host needs plugin 0.170.0. An older one still refuses the sign-in in words.
- A Mac app built without `VITE_SITE_URL`, as a local build is, has no site to name and is refused.
- macOS takes the scheme from the installed bundle's `Info.plist`, so `pnpm desktop:dev` never gets a
  link back.
- `gots://link` and the app's other links open the Mac app too, by the same way in.
