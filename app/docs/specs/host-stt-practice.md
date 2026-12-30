# Host STT practice

After you accept the Host STT setup guide’s invitation to practice, a real new thread opens
with an empty draft. A coachmark points to the actual composer’s mic, not another setup
screen. The host can only hear a take once you deliberately start it.

- **Screen:** HostSttPracticePreview (the real thread chrome, composer and HostSttPracticeTip, with simulated recording results).
- **Stories:** Redesign/Screens/Host STT practice.

## Moments

- **Try the real composer** · `mic` · New in the app
  The new thread, actual mic control and invitation to record, with Skip.
- **Stop your recording** · `listening` · New in the app
  The real recording bar and a prompt to finish with Stop.
- **Stop live cloud dictation** · `live` · New in the app
  The actual Dune transcript stays visible under a message aligned above the composer, with only Stop illuminated.
- **Writing your words** · `processing` · New in the app
  The already stopped recording shows the actual Dune writing status. The coach stays above the composer without a spotlight while it waits for words.
- **Words in your draft** · `heard` · New in the app
  The editable unsent transcript and Done.
- **Try recording again** · `failed` · New in the app
  The real failed recorder’s Retry control, a matching coachmark and an exit.

## Rules

- The invitation is voluntary. Opening the new thread does not create a chat on the host,
  open the mic, or send a message. The normal chat starts only with an explicit Send.
- Practice uses the selected bot’s host, not any enabled on-device transcription preference.
  It uses the real recording bar, including Dune for the live cloud providers the host advertises.
- Practice Stop leaves words in the editable draft, without sending to chat or writing
  a dictation history entry. The recording bar cannot send directly during the guide.
- Closing, skipping, navigating away or pressing Back all leave the user free; an active recording
  is cancelled. Finishing the guide keeps the draft editable and restores the normal mic route.
- The coach message aligns to the actual composer card and sits above it. A neutral spotlight
  follows only the real mic, Stop, Retry or editable words; during passive writing there is no dim.
  The spotlight has no pointer capture; controls remain interactive.
- The interactive Storybook simulates the recorder so no microphone or provider is accessed.
