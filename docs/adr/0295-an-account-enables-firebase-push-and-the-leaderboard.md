---
status: accepted
---

# An account enables Firebase push and the leaderboard

**Amended by [ADR 0372](0372-the-community-page-is-the-leaderboard.md): the Community page draws the live
board, and a day-three invitation can join it too.**

**Amends [ADR 0281](0281-the-registry-link-is-retired.md).** ADR 0281 stopped the old code-link
host claim, the ten-minute check-in loop and the community leaderboard upload, and left Android
Firebase push and the leaderboard for a later flow. This record is that flow: the new app signs in
from Settings after setup, using the deploy's Netlify Identity providers and its invite-only
registration, and the account enables the two things that need a credential — native Firebase push
on Android and the Community leaderboard. Sign-in is a host setting: a new device linked to a host
that is already signed in inherits that connection as a signed-in device, and the host is
disconnected from Netlify only when the last signed-in device signs out.

## Decision

- **The new app keeps Identity sign-in in Settings, after setup.** Setup stays without login. A
  signed-out Settings follows **This device** with a **Sign in** card: what signing in enables
  (**Native Push Notifications** and the **Community Leaderboard**, the second carrying a link icon
  to the board), one button per provider Netlify Identity enables and no signup form, then a
  **Frequently Asked Questions** card answering why to sign in, whether data is synced and what happens when
  signing out. There is no separate Account page signed out; its address opens the Settings list.
  A signed-in account shows its picture, name and email on the Account page with **Sign out** and
  the orphaned-documents prompt; the Community page's header carries a link icon to the board.
  When Identity has no provider and no linked host inherits an account, the sign-in area is
  hidden. One account session starts at the app entry, reads Identity on load and watches its
  changes for the whole app.
- **Only approved accounts sign in, through Identity's invite-only registration.** No separate
  email or role allowlist is added on the site; the deploy keeps Identity's registration invite
  only. The existing account resolver and Netlify account functions are reused, with one account
  id and no parallel auth.
- **Sign-in is a host setting, with one signed-in device record per device.** When an Identity
  device signs in, it registers itself with the registry (`POST registry?route=signed-in-devices`)
  and receives a device token (`md_`). A linked bot profile stores the account profile metadata
  beside its host credential (`POST /account`: name, email, picture URL, provider, account id) and
  the plugin can enrol a device through that host credential (`POST /api/plugins/gots/account/device`
  calls `POST registry?route=host-device`). A device linked to that host inherits the account
  without another Identity prompt: its account session takes a device token and profile from the
  plugin and shows Account, Community and signed-in Firebase. Device tokens authorise Community and
  the push-device routes (and this device's sign-out), never vault, sealed documents, owner/forget,
  bot publishing or host-credential minting. Concurrent enrollment shares one request so a token
  cannot rotate under itself.
- **One account-minted host credential per linked bot profile.** Signing in gives every linked bot
  profile its own credential: the app reads the plugin's stored credential (`GET account`), mints
  a fresh `hostId` and token or rotates an owned host's token through the account function
  (`POST registry?route=host`), and stores it in the profile's private file through the plugin's
  `POST account` route with the profile metadata. A host linked while signed in is given one too.
  A plain app open with an existing Identity session mints nothing, so signing out on another
  device is not undone by opening the app here. The credential authorizes only relay push, push
  dismissal, widget refresh, the Community joined-state and report routes, and host-device
  enrollment; legacy host tokens stay refused with 410.
- **Signing out removes only this device; the last device disconnects the host.** The app calls
  `POST registry?route=signed-in-device/signout` with its device id and Android push device id. The
  registry removes that device and its push record, answers the remaining device count, and only
  when the last device is gone revokes every account host credential. A refused sign-out leaves the
  account signed in and shows the site's refusal. Once the site answers, the app resets the
  delivery choice to ntfy, turns Firebase off locally, unregisters this phone's notice keys and
  local Firebase registration, clears the Community cache, deletes the local device session, logs out of Identity when
  the session came from Identity, and clears or keeps linked host credentials according to the
  remaining count (clear on the last device, keep while another remains). Leaderboard membership is
  left unchanged. The device keeps a local opt-out so reopening it does not immediately re-inherit
  a still-connected host until it signs in again; a successful Identity sign-in clears the opt-out.
- **Firebase is offered only to a signed-in account.** A signed-out Android build offers ntfy
  alone, hides the Delivery selector and has ntfy in use; a signed-in Firebase APK can choose
  Firebase or ntfy, and the selector is hidden while one transport is offered. Enabling Firebase gives each linked
  host its credential first (an inherited device skips that, since the host already holds one),
  checks the host can relay, and registers this device with the account. On sign-out the last
  device's revocation stops the relay. Browser Web Push and ntfy keep working signed out.
- **Community lives in Settings only while signed in and starts off.** Signing in gives no consent
  to report; joining is an explicit switch on the Community page, with the sharing notes shown
  while off. While joined the page shows the name row, today's, 7-day and 30-day totals, the
  proved GitHub-name row when it differs, and the board link; the name edit saves through the
  board's `POST name` route and shows the board's refusal beside the row. Each host's periodic
  Community pass checks the joined state and sends changed counts only after the site accepts
  them, keeping the last-sent hash; the legacy check-in loop stays retired.

## Considered options

- **Restore the old code-link host claim and check-in loop.** Rejected: the code link is retired
  (ADR 0281), and a host credential minted by the signed-in account is scoped to the two features
  that need it without bringing back bot publishing or the inbox.
- **Keep identity sign-in per device, with no host inheritance.** Rejected: the user's sign-in is
  host-wide, so a device with the host link key must inherit the connection without another
  Identity prompt; per-device sign-in would leave a new device showing Sign in while the host is
  already connected.
- **Revoke every host credential as soon as any one device signs out.** Rejected: with several
  signed-in devices, signing out on one would disconnect the host for all of them; the host is
  disconnected only when the last signed-in device signs out.
- **Keep one host credential for every profile on a host.** Rejected: each profile owns its own
  report record, and the board sums one report per host, so a shared credential would overwrite
  another profile's report.
- **Join the leaderboard automatically on sign-in, or leave it on sign-out.** Rejected: signing in
  is not a consent screen, and the account's choice belongs on the board until changed there.
- **Offer Firebase while signed out and fall back silently.** Rejected: the relay authenticates
  with the account's host credential, so a signed-out install has no host relay to use; ntfy is
  the signed-out Android transport.

## Consequences

- The site's Identity registration must stay invite-only; open registration would let any Identity
  account mint host credentials.
- A device holding the host link key can inherit the account connection and enrol itself as a
  signed-in device; the host link key is trusted at the same level as control of the host.
- A last-device sign-out revokes every account host credential; a host that was offline clears its
  stale credential when the registry next refuses it. A refused sign-out leaves the device counted.
- The per-device opt-out lives in that device's local storage; clearing site data removes it and the
  device may inherit again while the host stays connected.
- Firebase still needs a Firebase APK config and `FIREBASE_SERVICE_ACCOUNT` on the Netlify site.
- The legacy code link, host tokens and check-in loop stay gone; the deprecated app is untouched.
