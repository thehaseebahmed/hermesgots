# A bot with no chat opens on its chat, and its profile over one draws one bar and holds its pages

ADR 0219 gave a bot a profile over its own chat, and [ADR 0211](0211-a-bots-door-opens-only-the-hosts-chat.md)
gave a bot's door three endings. Living with both showed three places where the screen a reader got was
not the screen they pressed:

- A bot whose host names no **Main** landed the bot's settings page with a toast. What the reader pressed
  was a face on their way into a conversation, and they got a page of settings with an empty `Threads`
  tab and a *New thread* button under a message that disappears in three seconds.
- The drawer drew the pop-up's own header — an empty strip, `sr-only` title and all, with a close button —
  above the profile's bar, which has a close of its own. Two blank bars and two X's over one chat.
- MCP and Skills, on the profile's `Profile` tab, were addresses to the bot's settings pages: pressing one
  left the drawer, the chat and the conversation behind for a page three screens away.

**The decision: a bot with no chat opens on its chat, drawn without one; the profile's drawer draws one
bar, and its capability pages stand inside it.**

**A door that opens no chat draws the chat, blocked.** `/b/<bot>` still asks its host once for a Main, and
still makes no chat ([ADR 0211](0211-a-bots-door-opens-only-the-hosts-chat.md) stands: a chat of the app's
own would not be the bot's chat). Where the answer names none, the door draws a chat-shaped screen instead
of leaving for settings: the bot's bar, the greeting a chat nothing was said in draws, and — in the
composer's place — the card every chat that cannot go on already wears (`NoticeCard`: blocked, resolved,
discarded), with an error mark and the one sentence, *This bot's host couldn't make a chat.*, and *Try
again* where those cards keep their one action. A chat in a blocked state is what this is; a centred
sentence over an empty pane was the shape of an error page, not of a conversation. There is no field,
because there is nothing to send into, and the address stays the bot's, so the profile is a press on the
header, as it is over any of the bot's chats: the drawer from 1024px, the profile's screen below it.

*Try again* is not decoration. The host is the only thing standing between this screen and a chat, its
answer changes when a bot comes back or a plugin is installed, and the app's empty-state rule owes one
action where the screen can make one. A bot the last chat-list pass found away is still not asked on the
way in — a blank door for the merge's own bound would delay the same screen — but *Try again* asks it.
The door stands while that ask is out, and its button says *Trying…*: a retry that emptied the pane
would hand the reader a blank screen for as long as the host takes to answer, which is the fault this
record is about. And the ask belongs to the bot whose address it is: a changed id remounts the door, so
the second bot's visit asks its own host rather than inheriting the first's answer.

**One bar, and it is the profile's.** The pop-up's header keeps its job — it names the dialog for a screen
reader — and takes the form a pop-up needs when its content draws the app's own bar (`PopupHeader bare`):
no strip, no padding, no close of its own. The profile's bar already carries the way out and the bot's
menu, and it is the app's one bar (`ChatHeader`), so the drawer adds none.

**A bar takes the surface it stands on.** A pop-up is its own ground (`bg-popover`), over a page whose own
is `bg-background`; in the dark they are two greys, and the profile's bar and the page's bar inside the
drawer were drawn in the page's, which read as a different panel across the drawer's top. Both ask the
pop-up they are in (`usePopupSurface`) and take its fill. A bar outside a pop-up keeps the page's, so the
same components are unchanged on a screen — a phone's profile, a chat, a settings page.

**Its capability pages stand inside it.** The drawer keeps the page it is showing: pressing MCP or Skills
draws the page's own bar — its name, a way back onto the profile, and the page's own control — over the
same body `Advanced settings` draws for it (`BotSettingsPage`), with the chat still the screen and the
address unmoved. The page's own rows are presses there too: a server or a skill's note opens in the
drawer, its back stepping out of that screen and then out of the page. A page whose rows ejected the
chat would be the fault this record fixes, one rung down. The profile's rows are presses only in the
drawer and links everywhere else: a profile that is a screen has no pages inside it, since a page there
is an address of its own, and a typed link keeps working.

## What this costs, said plainly

- The profile's drawer has no X of its own any more: the close is the bar's *Close*, at the top left, as
  it is on the profile's own screen. A reader who learned "X at the top right" finds it moved.
- While a capability page is open, leaving the chat takes two presses: back onto the profile, then its
  close. The Android back press still walks out in the same steps, and the drawer's swipe and Escape still
  dismiss it whole.
- The door's *Try again* is a second ask of a host that may be flatly away, so a reader can press it into
  the same sentence. It says nothing new, and nothing it says is wrong.
- **Bot Chat v1's split width still draws its list, not the door.** Below 1024px, and on every width
  under the app's own layout, a Mainless bot's address draws this screen. At 1280px and wider under
  v1 the shell opens the Side Chat List and reserves the item lane for a **Main**, and a bot with none
  opens no lane — so the list stands alone and the door is not drawn. That is v1's own pane rule
  (`lib/pane.ts`: a Main-less address opens no item lane), and this record does not change it: v1 is
  the legacy layout behind a Developer switch, and the door is one screen further than its split
  allows. A reader there has the bot's list and the setting that turns v1 off.

## Alternatives considered

- **A chat the app makes for a Mainless bot.** Rejected still, with ADR 0211: the plugin is Main's only
  writer, so a record the app made is an ordinary chat of the bot's and never its Main, and every press
  would make another.
- **Landing the bot's settings with a banner instead of a toast.** Tried in the reading of this record and
  rejected: a settings page is not what a reader pressed, and a banner there still leaves them nowhere
  near a conversation. It also puts a bot's two failures — no chat, and a host to configure — on one page.
- **A second drawer on top of the profile's.** Rejected: the page and the profile are one surface, and a
  stacked drawer needs a second bar over the first, which is the fault this record fixes.
- **The profile's bar inside a full-height pop-up that keeps the pop-up's close only.** Rejected: it is the
  same two bars with the roles swapped, and the profile's bar would lose its own way out on a phone.
- **A `New thread` on the door's screen.** Rejected: that press makes an ordinary chat of the bot's, which
  is honest from the profile's `Threads` tab and a lie from the bot's own door, which opens no chat.
