# The Bubble starts as specialUse and holds the microphone only when visible

The Bubble's service needs a foreground type on Android 14 and newer. A `microphone` foreground
service may only be created while the app is visible or by a system component: Android 14 and newer
throw when a background or boot start tries it, and Android 17's background audio hardening wants a
foreground service with while-in-use capability before audio APIs run. Starting the idle Bubble as
`microphone` made every reboot, process rebirth and background recovery a start the phone must
refuse.

**So `BubbleService` starts as `specialUse`.** The boot receiver, the accessibility service's
rebind recovery and any background start create the window-only type, which Android allows from
`BOOT_COMPLETED` and from the visible overlay grant. The service adds `FOREGROUND_SERVICE_TYPE_MICROPHONE`
only when the app is visible or the user taps the Bubble, and falls back to a clear message when
the phone still refuses. The idle Bubble needs no microphone capability; a take does, from that
tap onward.

**The Bubble's mark is re-read from the phone on every start.** A start or refresh reads the
current keyboard state, applies it and runs the watch; losing the accessibility binding hides the
mark without clearing the saved On choice. Only the user's off action clears it. Gots opening or
resuming reconciles the saved On state with a running service when every grant exists.

**Battery optimization exemption is the fourth setup grant**, asked after accessibility like the
other grants and read from Android's own exemption. Battery management otherwise stops the
accessibility service and the Bubble in the background.

## Consequences

- `specialUse` needs a Play Console declaration and justification. If it is refused, the bootstrap
  moves into `GotsAccessibilityService`'s overlay window, a larger change.
- A take tapped after a boot start may be refused the microphone type on some phones; the service
  keeps the Bubble and asks for Gots to be opened once, then adds it from the visible app.
- The service no longer returns `START_STICKY`: recovery comes from the boot receiver, the
  accessibility rebind and app open/resume, so Android's background restart of a microphone
  service is never attempted.
