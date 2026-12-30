---
status: accepted
---

# Local transcription looks neutral, hears the composer, and names itself in History

When **Local Transcription** is on, no bot is drawn for the Bubble. Settings › Dictation's Bubble
card header shows a neutral Lucide `AudioWaveform` icon in place of the bot's coin, and the phone's
Bubble mark is a neutral waveform on the same dark disc at rest and after words land. The listening
pill drops the bot coin in both modes and its level bars are the neutral clock grey rather than
green. A host's wait draws only the outside spinning ring — the coin and the thinking ring it wore
are gone — and a local model's wait draws the app's `working` thinking orb as a native view
(`WorkingOrb` / `WorkingOrbView`), the same dotted sphere and sweeping ring of light as
`src/components/ui/thinking-orbs.tsx`.

The **Model** sheet drops the phone-dependent wording: no row says Recommended or names older and
newer phones. Each row's single line is its size and one static line — Fluid Speech Pro (Pro):
“Slower, more accurate transcription”; Fluid Speech Pro Lite (Lite): “Faster, good for everyday
use”. `recommendedModelId` stays on the phone (it still reports a recommendation) but no screen
phrases it. A model that isn't downloaded has no separate download button: its whole row is the
Download control, closing in a ghost download icon, and a downloading row shows its percent in
place of the icon and takes no press. A ready row chooses the model and carries the icon-only
delete button.

The **composer's mic follows the Settings switch**. With Local Transcription on and a ready model
chosen, the page records 16 kHz mono PCM from the microphone, cuts it into 20 s pieces and sends
each as a base64 WAV to the phone's `LocalStt.transcribe`, which runs `LocalSttEngine` off
Capacitor's plugin thread and answers the words; the words land in the composer like a hosted
take's. With the switch off the take stays on the bot's host. With the switch on and no model
chosen, the press says “Choose a transcription model first.” rather than silently using the host.

**History names the transcriber and the model.** A local Bubble take stores `provider = "Local"`
and `model = <model title>` (“Fluid Speech Pro” or “Fluid Speech Pro Lite”) on its row (host log and
the phone's kept takes alike), and the Transcribed subtext of a dictation's sheet ends with
`provider/model` whenever the row carries them — a local take reads `Fluid Speech Pro` (its row
still stores `provider = "Local"`, which the sheet doesn't print), a hosted one names its speech
model. A take with neither draws the subtext it drew before.

- **Smart cleanup keeps the transcription model in provider/model**: a local take tidied by the Smart
  model stores `level = "smart"` with the same `provider = "Local"` and transcription model's title,
  so the History sheet's Transcribed subtext stays `Fluid Speech Pro` and the Cleaned up subtext
  reads `Smart · Fluid Speech Pro`. Cloud takes keep the host's STT provider/model as before.
- **Picker copy**: supersedes the recommendation wording in [ADR 0276](0276-local-transcription-hears-the-take-on-the-phone.md)
  (one static line per model, no Recommended / older / newer wording); 0276's model sets,
  download, verification and clean-mode rules stand.
- **The waveform and the orb are neutral on purpose**: a local take is not the bot's, so no bot
  coin appears while it records or transcribes, and the loader is the app's own work-in-progress
  orb rather than a second ring around the coin.
- **The phone keeps one orb implementation**: `WorkingOrb` is import-free arithmetic ported from
  the `working` state, unit-tested in `WorkingOrbTest`; `WorkingOrbView` ticks only while shown and
  honours `areAnimatorsEnabled()`.
- **A host's wait wears the bot again** ([ADR 0348](0348-a-hosts-wait-wears-the-bots-working-face.md)):
  the coin in `thinking` returns to the disc inside the ring, and the pill's bars fill the slot
  between the cross and the clock. The local wait's orb and the neutral waveform stand.
- **Pieces are transcribed as they are cut**: `LocalTake` queues each 20 s piece as it closes, so
  stopping waits only for the last piece, and `finish()` re-asks any piece that failed — that is
  Retry.
