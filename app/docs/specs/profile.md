# The bot profile, in full

Where one bot is set up: its face and name, its files, the models it thinks and hears with, what it can use, how it reaches you, and everything else the app offers for it. Three labelled tabs: Profile, Upcoming and Devices. Today’s Threads and Approvals tabs move to the Threads place, where Today’s “Needs you” group holds every approval. Each frame is the live prototype at a different moment; its tag says whether it works today, is new in the app, needs plugin work, or is a future idea.

- **Screen:** `ProfileScreen` in `src/components/profile-screen.tsx`
- **Stories:** `Redesign/Screens/Bot profile` in `src/components/redesign-screen-profile.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the bots it draws and the device it was drawn on where they
matter (no device means a phone). The note under it is what the moment shows.
`scripts/test-redesign-screens.tsx` reads this list, so a story named, tagged or started
unlike its line here fails the tests.

### Who the bot is

- **The top** · `top` · New in the app
  Today’s face, name, host and presence line. New: labelled tabs in place of five icons, and three “Right now” tiles that open Threads.
- **Its picture** · `picture` · New in the app
  Today the pencil picks from a fixed set of pictures. New: make its face, a colour, eyes, a finish, a shape and a tone, or shuffle.
- **Rename** · `rename` · Works today
  Inline: the pencil beside the name turns into Save, with Cancel on the name’s other side. The pencil shows only where the host offers renaming.
- **When something’s off** · `outdated` · Works today
  Today’s own banners under the top bar: an old plugin, and a bot that is polling instead of streaming.

### What it runs on

- **Skills, voice and keys** · `middle` · Works today
  What it can use, Dictation and Providers: today’s rows, in plainer words. Skills and Tools open Marketplace Installed for the bot on the matching kind. A row the host hasn’t got stays hidden.
- **Notifications and the rest** · `bottom` · New in the app
  New: Mute sits in the list, not only behind ⋯, and the Show in Gots switch from Settings › Hosts is here too.
- **Advanced settings** · `advanced` · Works today
  Its own page, like Settings: the Gots ntfy page and the host’s own Hermes pages, each with its subtitle. A page the host’s plugin hasn’t got stays hidden.
- **Its connection** · `connection` · New in the app
  For a bot this device links to no host of its own: its address and API key, with Cancel beside Save on the page floor. Leaving the key blank keeps the current key.
- **Delete, asked once** · `delete` · Works today
  Today’s confirm, “Delete Hermes?”, with the sentence for a bot on a Hermes host.

### Its Hermes settings

- **A settings page** · `settings` · Works today
  Delegation, drawn from the host’s own schema: a switch writes in place, anything else opens a sheet. It leads with the Subagent model, which the host keeps apart from the page’s keys and the model chooser sets.
- **A long pick, searched** · `settingspick` · Works today
  A choice opens the host’s options with Host default on top. A long list like Timezone gets a search field, and a key the host opens only at start says “Applies when its Hermes restarts.”
- **Typing a value** · `settingsedit` · Works today
  A number or text opens a field with the host’s default as its placeholder, and Use default where the file holds a value. A wrong number says so under the field.
- **Reading it** · `settingsreading` · Works today
  Skeleton rows while the host answers, then the rows fade in.
- **When it can’t be read** · `settingsfailed` · Works today
  The host’s own reason in a banner, with Retry.
- **A page the host doesn’t keep** · `settingsnone` · Works today
  One sentence where the host answers without the page’s keys.

### Its other tabs

- **Upcoming** · `upcoming` · New in the app
  Its enabled routines in today’s Daily, Weekly and Monthly groups. New: the count on the tab, and each row opens its routine’s page.
- **Upcoming, reading** · `upcomingreading` · New in the app
  Skeleton rows while the host’s routines are read, then the rows fade in.
- **Devices** · `devices` · New in the app
  The bot's devices in one tab: what it browses with, its browser's open tabs and visits, and its phone.
- **Devices, not joined** · `devicesnone` · New in the app
  Neither device is joined: the browser asks Hermes to set it up and the phone asks to pair, in the same card with the same button and Learn more under it.
- **Devices, joining** · `devicesjoining` · New in the app
  Both devices mid-join: the browser's WebBridge address, and the phone's pairing code with Approve on the phone and Cancel.
- **Devices, waiting on you** · `deviceswaiting` · New in the app
  Each device says what it is stuck on in the accent, with the hand mark, and a tab you hold says You’re using it.
- **Devices, not answering** · `devicesfailed` · New in the app
  Each device says when it cannot be reached, in the same card: browse stopped on its host, and the phone not answering.
- **Open tabs** · `tabs` · New in the app
  For a bot that uses your Chrome through browse: the tabs it opened and the ones you lent it, over its visits. One it is stuck in comes first with what it needs. A press opens the tab; the cross closes one the bot opened.
- **A tab it is stuck in** · `tab` · New in the app
  The tab over the whole app: one bar with Close, In-app browser, Take over and …, then what the bot needs, then the page to every edge, whole, in the shape the bot sees it. A press on In-app browser turns the bar into the address with back, forward and reload; from 1024px the address stands in the bar in its place. I’m done, in …, sends the bot on when you did it at your computer.
- **A tab you took over** · `taken` · New in the app
  The page takes the size of your screen, so a phone gets the site’s phone layout. Tap, drag and type in it while the bot stays out of that tab. The typing line shows once a tap lands in a field, or from …, and a password field hides what you type. Hand back gives the page its window’s size again and sends on every chat that was waiting for it.
- **Its phone, stuck** · `phonestuck` · New in the app
  The phone over the whole app: one bar with Close, the phone’s name, Take over and …, then what the bot needs, then the phone’s screen, whole, a few pictures a second. … holds I’m done, Open in DroidPod, for the apps DroidPod keeps from bots, and Unpair the phone.
- **The phone you took over** · `phonetaken` · New in the app
  A tap, a hold or a swipe on the picture goes to the phone, and Back, Home, Recent apps and typing stand under it, while the bot stays out. Hand back sends on every chat that was waiting for the phone.
- **No browser on this host** · `nobrowser` · Works today
  Today’s sentence when the host can’t show a browser. The host’s other answers have their own sentences too.
- **One of its files** · `file` · Works today
  Soul, User and Memory open in the [Previewer](previewer.md) on Write: Save, Undo and Delete file, as today; a Gots CLI bot has only User and Memory. Leaving an edit unsaved asks “Discard changes?” first.

## Rules

The board's own measures and rules for this screen, as the canvas wrote them.

### Sizes

- Face: 120 px circle on the bot’s pale colour, the Coin 104 px inside, a 32 px pencil badge.
- Name 26 px semibold, host line 14 px with an 8 px presence dot.
- Tabs: one 48 px pill with three labelled 15 px choices and a sliding white thumb.
- Rows at least 60 px in 20 px cards, 36 px icon tiles, 16 px titles and 13 px purposes.
- Scrolled down, the top bar shows the bot’s 32 px face and name between Back and ⋯.
- A page under the profile puts its 26 px heading in the top bar beside Back.

### Motion

- Opening Profile from the face, or from a non-main-chat header's bot coin, is the container transform: the face stays continuously visible as it grows from the header to its 104 px place. The source page holds under the profile until it has loaded, then leaves; Back brings the source page back before the face shrinks, with the chat greeting face waiting until the face has landed on the main chat. On desktop the sidebar stays still while its active-row highlight fades out and fades back in.
- Moving between Profile, Upcoming and Devices slides the old tab body 64px out in the tabs' order while fading it out, then slides the new body in from the opposite side while fading it in, clipped to the body's box so the two never ghost. Under reduced motion the slide is dropped and the fade stays brief.
- A tab or subpage that waits on a host read — Upcoming, Devices, the profile subpages and the model picker — draws skeleton rows, then fades the content in. A model picker refresh draws the skeleton rows again until the host answers. Under reduced motion the rows do not pulse and content appears without a fade.

### What moved where

- Threads tab: now the Threads place, one tap from anywhere in the bot.
- Approvals tab: now Threads Today’s “Needs you” group, with the same wait text. The “Right now” tile counts them here.
- Mute notifications: still in ⋯ (a sheet below a desktop, a menu under it on a desktop), and now
  also a switch in Notifications.
- Show in Gots: the same switch as Settings › Hosts, now also on the profile. Off reads “Hidden in Gots”.
- Picture: the fixed set of pictures becomes the Face maker.
- Browser: its row leaves What it can use for the browser card on the Devices tab.
- Skills and Tools: their profile pages retire; the rows open Marketplace › Installed on the
  matching kind with this bot selected (the bot filter in Lineup), and the old `profile/skills`
  and `profile/tools` addresses redirect there. Both rows hide where the host has no Marketplace
  features for that kind, or has an older plugin without the expanded Installed list.

### An unlinked bot's connection

- A bot this device links to no host of its own (`hostId` is unset) shows Address and API key
  rows in Advanced settings' Gots section: Address reads its `baseUrl`, and API key reads
  `••••••••` when set and “Not set” otherwise. A bot with a `hostId` shows neither row.
- Either row opens Connection at `profile/connection`, with Advanced settings behind it. Address
  starts at the bot's `baseUrl`; the key field starts empty and says “Leave blank to keep the
  current key”. Cancel leaves it as it was; Save writes the trimmed address and any typed key to
  the same row id, says “Enter a valid address” in a toast when the address is empty or invalid,
  forgets host answers and media under the old address when no remaining row uses it, and returns
  to Advanced settings.

### The Profile tab, top to bottom

- Right now: needs you, working now and routines later today, each opening Threads (new).
- Who it is: Soul, User and Memory as loose tiles with no caption, each with “Not written yet” or the date it changed. A Gots CLI bot (its host names a runtime) has no Soul, so it draws User and Memory alone, two to the row: its host keeps them as Claude Code's CLAUDE.md files, User as `~/.claude/CLAUDE.md` and Memory as the bot's own under `~/.gots`.
- Models: Model, Fallback model and Speech to text — the model its takes are heard on, through the
  same model chooser, over the host’s own speech providers and their catalogues, Local first.
- What it can use, Dictation and Providers: Skills and Tools as single-line rows that open
  Marketplace › Installed for this bot on the matching kind; Providers lists
  a signed-in provider account, the model and speech-to-text providers it holds, then the
  plus-icon row Add new provider.
- Notifications, then Everything else: Advanced settings, Show in Gots and Delete.

### The Devices tab

- The tab lives at `profile/devices`; the old `profile/browser` address lands there. Two device cards sit first, Browser then Phone. Each draws one state row: the title is the device’s own name when it is ready (`Chrome`, `Pixel 4`), or its state when it is not (`No Chrome is paired yet`, `No phone paired`, `Waiting for you on the phone`, `Chrome’s extension isn’t connected`, `browse isn’t running on its host`, `The phone isn’t answering`, `Hermes’s host can’t show a browser.`).
- The accent line under the title holds the state or what you need (`Connected via browse`, `Connected via Kimi WebBridge`, the pairing code, the WebBridge address, the wait sentence). The muted line holds what puts it right (`Through Kimi WebBridge`, `Run browse status there`).
- While a device is not joined, its card holds one full-width primary `h-11` button (`Ask Hermes to set up`, `Pair a phone`) over the centered `Learn more` link. Pairing swaps that block for `Approve on the phone` and `Cancel` in the same place.
- A row waiting on you wears the hand icon on the accent tile, with the wait sentence in the accent. A row you hold says `You’re using it`.
- The browser card leads with a `Browser` row carrying the mode (`Hermes & Your Chrome`, `Your Chrome only`) above the `Chrome` state row. A press opens the Browser settings page, with Back returning to Devices; `Reaches it through` and the Kimi WebBridge rows stay on that page. Kimi WebBridge shows only with Developer’s switch on, or for a bot already on it.
- Open tabs and Visits are the browser’s use sections under the cards: one row a tab with a stuck one first, a cross to close one the bot opened, and one row a visit. A press opens the tab over the app.

### The Face maker

- The same coin as every other screen: a lobed disc in the bot’s colour with eyes (DESIGN.md, Bot coins).
- A colour, eyes, a finish, a shape and a tone, each a row of 44 px or larger radios with a name.
- Shuffle picks a new look and also turns the coin’s edge.
- A Claude or Codex bot wears its agent’s own outline, a terminal or a dewdrop, so its maker has no
  shape row and Shuffle keeps the outline; its colour, eyes, finish and tone are picked as on any coin.
- A look another bot already wears says so, since a new look should be one no other bot has.
- Save keeps it on the bot’s profile, synced to every device. Cancel leaves it as it was.

### Asking first

- Delete asks once. A bot on a Hermes host says its data there is deleted too, and it can’t be undone.
- A linked host says it unlinks with the bots it linked. A local bot says its chats go, its sessions stay.
- Hiding a bot asks nothing, since it is one tap back. The toast says its host keeps running it.
- Leaving an unsaved file asks “Discard changes?” with Discard and Keep editing.
- Renaming with the same name changes nothing.

### What this needs, honestly

- Works today: every row, page, banner, empty sentence and confirm shown here.
- New in the app: the Devices tab with its shared device card, the labelled tabs, the Right now tiles, the Face maker, Mute and Show in Gots in the list and the Upcoming count.
- Needs plugin work: nothing in this detail.
- Future: a super agent’s profile, with one list of what each member bot can use. It would need the host to say which bots it joins.
- No new plugin route is needed for anything shown here.
