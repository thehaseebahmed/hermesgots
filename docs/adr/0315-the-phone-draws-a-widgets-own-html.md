# The phone draws a widget's own HTML, behind a Developer switch

**The switch, its fallback and the refresh log are superseded by [ADR 0317](0317-widgets-are-drawn-on-the-phone-alone.md)**: this is how every
widget is drawn now. How it is drawn with the app closed, and what it can reach, stand.

**Extends ADR 0312 and ADR 0314.** The app's preview draws a widget's HTML on the device, while the
Android home screen shows either a picture its host drew in another browser or, for a widget with a
layout, four kinds of block drawn a third way. Three renderers can't agree, and only one of them is
the widget the bot wrote.

**Settings › Developer › Widgets › Draw on this device**, off by default, makes it one. With it on,
every widget is drawn from its own HTML by the phone: on the board, in the preview, and on the home
screen for its first picture, each clock refresh, a resize, a turn and a theme change. The host is
never asked for a picture, including when the phone fails; the last picture stays, or the app says it
couldn't draw. Off, everything is as ADR 0312 and 0314 left it. The host's renderer and the layout
grammar stay in the code while the switch is on trial, since off is what they serve. If the trial
holds, the switch, the layout grammar and the host's renderer go together.

**How it is drawn with the app closed.** ADR 0312 held a detached background WebView to be
unreliable. Chromium's own guidance is that drawing a WebView onto a bitmap is deprecated and that a
picture is read from a window on a virtual display, so that is what the refresh does: WorkManager's
job opens a private virtual display of the cell's pixels, puts a WebView in a window on it, reads the
frame and tears it down. The WebView loads a page of the app's own from the APK (`widget.html`, built
only for Android), which draws with the same code as the preview. One is drawn at a time, each has 30
seconds, and a picture of one flat colour counts as not drawn.

**What the widget can reach.** The same as in the preview, and less than a browser: a sandboxed frame
with an opaque origin, a policy that connects nowhere, and a WebView whose every request is answered
from the APK or refused. What it asks of its host travels over a message port that only the app's
page holds, and Android makes the call; the host's key is never in the page. Writes are refused. An
MCP tool goes to the host's call route, which answers only a tool the reader already allowed, as it
did for the host's renderer. Markup ahead of the head would run before the policy, so it is dropped
rather than sent back to the host.

**Its data.** `GET canvases/{id}/widget/source` cuts a layout widget's documents to the fields its
layout names, which its HTML can't be drawn from. `?data=whole` keeps them, and the answer's `whole`
says so; an older plugin ignores it, and there a layout widget keeps its layout, drawn on the phone.
The source is kept in the app's private storage, bound to the credential that read it, so a theme
change or a resize draws again with the host away. A drawing whose reads never reached the host
doesn't replace a picture that has its data.

**The trial's evidence.** Android decides when background work runs, so each refresh leaves a line:
when, what came of it, how long it took, whether the screen was on, the app's standby bucket and the
reason Android gave when it stopped one. Developer's *Copy refresh log* hands them over. A hand run of
the Android workflow draws a widget on an emulator with no screen open and with the screen off, and
keeps the pictures. It is not a pull request's gate: an emulator that doesn't boot says nothing about
a change.
