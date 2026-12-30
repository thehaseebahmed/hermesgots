# Calls

A persistent conversation with a selected bot, independent from its other sessions. This is a
**live feature** behind the host capability `continuous_talk`, the name its ids, routes and files keep. Storybook moments remain fixtures
showing the same call surface, with no microphone, audio or host writes. The app opens the call from
the selected bot’s Main chat with the waveform launcher beside the dictation mic; Lineup opens the chosen bot first. The app's authenticated Hermes profile is enough; a separate Gots host link or Charm token is not required. The selected app bot id labels the call and its chats, while the host's authenticated profile determines their store and access.

- **Screen:** `ContinuousTalkPreview` in `src/components/continuous-talk-preview.tsx`
- **Stories:** `Redesign/Screens/Calls`
- Shared design: [DESIGN.md](../../DESIGN.md).

## Moments

- **Listening** · `listening` · New in the app · phone
  Fullscreen call: the bot's coin large in the middle wearing the state, a wave under it, one
  status word, the latest line, one background-work summary and three controls, plus
  Speaker where the phone lists both an earpiece and a loudspeaker. The header holds only the bot's name, the call's time and minimize. On tablet widths and desktop the medium
  experience floats over the current Place.
- **Speaking** · `speaking` · New in the app · desktop
  The coin talks and the wave moves in the bot's colour; the line under it is what the bot is
  saying. Where the call plays the voice itself, tapping the coin stops the bot.
- **Compact call** · `compact` · New in the app · phone
  Compact floating pill above the dock, with bot, state, timer, expansion, mute and end. Wide
  displays place it at the right, above the composer. The underlying place remains usable.
- **Transcript** · `transcript` · New in the app · phone
  The recent dialogue on demand. Closing it returns to the listening or speaking surface.
- **Background work** · `activity` · New in the app · desktop
  Three real-shaped session rows with type, status and destination. Tapping one minimizes the call
  and opens the corresponding sample session; that navigation is demonstrative, not a host write.
- **Needs you** · `needs` · New in the app · phone
  A question or approval raised by a background session has a prominent row and opens the existing
  Code approval board after minimizing. Never treat a generic spoken yes as permission.
- **Microphone muted** · `muted` · New in the app · phone
  Unambiguous muted signal and action to unmute; the call and unrelated work continue.
- **Phone call mode** · `earpiece` · New in the app · phone
  Speaker is off and the call plays at the ear. On the Android app the screen goes dark while the
  phone is held there.
- **Reconnecting** · `reconnecting` · New in the app · tablet
  Show a truthful connection state rather than a live listening cue; end remains available.
- **Call interrupted** · `ended` · New in the app · desktop
  A call the app or host ended (a dropped connection, a denied mic, the time limit) says why, with
  Call again or Back to app. Pressing End never shows this: the call closes, a toast says it ended,
  and you are where you were. Work keeps running either way.

- **Onboarding welcome** · `onboarding-welcome` · New in the app · phone
  The first call launch on the synced app opens a short introduction, even if the selected bot already
  has a live or chained voice configured. A neutral confirmation offers a local practice call and identifies the ready mode.
- **Practice conversation** · `onboarding-practice` · New in the app · phone
  A clearly marked practice call uses sample requests rather than a microphone or host. The reader
  tries a sample turn and sees the call state change.
- **Practice call controls** · `onboarding-controls` · New in the app · tablet
  The sample reply appears automatically. Use the actual mute and transcript controls; no captions switch.
- **Practice background work** · `onboarding-work` · New in the app · desktop
  Try a simulated request for parallel Code, Research and Chat sessions; their ordinary call rows
  show how to open work separately. No session or approval is actually created.
- **Practice compact call** · `onboarding-compact` · New in the app · phone
  The same minimized call lets the reader return to the app and restore its appropriate size.
- **Tour complete** · `onboarding-complete` · New in the app · desktop
  Ending practice explains that delegated work would keep running; Start call is an explicit real
  launch, Done returns to the app. A Settings replay has no live launch action.

## Rules

- The tour's completion (or deliberate Skip tour) is one app-wide record in the sync group's
  `settings` document, not a bot field. Not now, closing or exiting practice do not complete it; replay in
  Settings › Guides › Calls never erases completion or requires another bot's setup.
  The practice is local, ephemeral, and never starts a microphone, provider or real work. A live
  request needs a separate explicit Start call action after the tour, or a later ordinary launch.

- Use existing bot coin and theme colours; do not make a second bot avatar or a decorative
  assistant persona. State text accompanies the wave; respect reduced motion. All call controls
  have explicit accessible labels and at least 44 px hit targets.
- Exactly two presentations at each width: below 768 px, fullscreen or compact; at tablet width
  (768 px) and above, a 352 px medium floating card or compact. The underlying Gots navigation
  still uses its existing breakpoints; a compact pill clears the dock on upright tablets.
  The medium panel is nonmodal. Expand restores the width-appropriate presentation without
  restarting the conversation. No intermediate floating phone card or fullscreen tablet mode.
- A phone that lists both a loudspeaker and an earpiece adds Speaker, on or off as in a phone call.
  It starts out loud and then keeps the last choice. With a headset on, or anywhere else, there is
  no choice and no button.
- Three controls everywhere: mute/unmute, transcript, end. Speaker is a fourth where the rule above
  shows it. The latest line is always under the status, muted when it is yours; the whole transcript is on demand. No provider names and no copy that explains
  what the call is doing: the status word and the coin say it.
  Do not interrupt speech for routine work updates. Keep the one attention row visible when needed.
- End call ends only the call, never a Code session, chat, or research mission. The selected profile
  is pinned for the lifetime of the call; start and work status come from the host, Code uses its
  normal Accept edits mode, and research opens at its ordinary brief. Open a waiting session for
  its ordinary approval card. The host keeps the dedicated chat and the admitted background work.
  The current call transcript is in memory, separate from the durable delegated turns in the normal chat.
- Configured upstream live voice is GPT-Live (WebRTC), Grok Voice, Gemini Live or ElevenLabs Realtime
  (ephemeral WebSocket credentials). Hosts without that upstream helper use continuous local turn
  detection with the selected Hermes speech-to-text and speech output. Mute releases input, end releases
  media, and a denied mic or failed voice connection stops the call without stopping the work. A transient GPT-Live disconnect shows Reconnecting and allows ten seconds for recovery; foreground voice turns continue recovering while the app is hidden. Fast-arriving socket audio stays queued in order until playback or interruption. Real vendor
  credentials and physical-device audio focus are not part of fixture validation. Calls end after two hours or an explicit disconnect; the host and client enforce the same limit. Mute stops the mic track and unmute obtains a new one, except with a live provider at the ear, where the silenced mic stays held so the phone does not move the bot to the loudspeaker. Background work polling runs only while visible and work is active or needs a refresh.
