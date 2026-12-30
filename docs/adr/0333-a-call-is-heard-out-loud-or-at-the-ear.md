# A call is heard out loud or at the ear

(2026-12-24)

Continuous Talk played through whatever the phone picked, which is the loudspeaker. A call in
company needs the earpiece, as a phone call has.

**A phone's call has a Speaker button: on is the loudspeaker, off is the earpiece.** The choice is
kept on the device, so a call taken at the ear never starts out loud.

- **The route is the microphone.** A page can't choose a phone's output. Chromium on Android lists
  the phone's call devices as microphones ("Speakerphone", "Headset earpiece") and moves the sound
  of a call to the one that is opened. A native `AudioManager` switch was the alternative; it would
  set the same device Chromium sets for itself, each undoing the other, and would do nothing in a
  browser.
- **No choice, no button.** It shows only where both are listed. A headset takes the call and hides
  it; the kept choice comes back when the headset goes.
- **The screen goes dark at the ear** in the Android app, through the proximity lock the
  `EarScreen` plugin holds, so a cheek can't mute or end the call. A browser has no such lock.
- **Mute at the ear keeps a live provider's mic held, silenced.** With no mic open the phone moves
  the sound back to the loudspeaker, and a live provider can still be talking. Nothing is sent, but
  Android goes on showing its microphone mark.

The names are Chromium's own and not a standard. If they change, the button goes away and the call
plays as it did before.
