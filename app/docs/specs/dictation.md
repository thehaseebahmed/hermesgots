# Dictation, its card, and the two places it hears from

Settings › Dictation's AI Dictation section, as the Dictation board draws it. One card holds the
whole feature: the bot's coin and switch, and the two places a take can be heard — the mark the bot
floats over the keyboard in any app, and the phone's own voice input, Gots Voice Typing, the
voice-only keyboard the reader picks in the phone's keyboard list (ADR 0352). The section also shows the four Android permissions the mark needs while it is
off or a grant is missing, one setup step at a time while it is being turned on, and the Transcription Bot row once it runs. Below the
card is History, every bot's dictations under Today, Yesterday and the day they were said on, 25 at
a time as the reader scrolls.
Every frame says what the app does today and what is new.

- **Screen:** `DictationScreen` in `src/components/dictation-screen.tsx`
- **Stories:** `Redesign/Screens/Dictation` in `src/components/redesign-screen-dictation.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the bots it draws and the device it was drawn on where they
matter (no device means a phone). The note under it is what the moment shows.
`scripts/test-redesign-screens.tsx` reads this list, so a story named, tagged or started
unlike its line here fails the tests.

- **Off** · `off` · New in the app
  The card with the bot's offline coin, “AI Dictation”, the Bubble row's switch, and the four Android grants: Microphone Allowed, Float over apps, Type into apps and Keep running Not yet. The On this device row stays hidden until every permission is Allowed, and the voice input warning is gone because the phone is set to Gots.
- **Turning it on** · `setup` · New in the app
  One grant at a time: the dots, “Step 4 of 4”, what the battery exemption is for, and Allow beside Not now.
- **On** · `on` · Works today
  The ready coin, the Bubble row on, the On this device switch, the Transcription Bot row (“Hears your recordings”) and, under the card, the line that it works with Gots closed.
- **Permission missing** · `grant` · New in the app
  The Bubble row on with the four grants below it: Type into apps Not yet; the On this device row and the Transcription Bot row stay hidden until every permission is Allowed again.
- **Bubble, Resize** · `resize` · New in the app
  The card on with Resize pressed under its rows: in place, the Bubble at rest as it floats over other apps, its dark disc and the bot's coin, at the size it has on the phone (115%) over a wallpaper of dunes that shows through the disc (30%), a rounded bracket round each corner to drag, then the Transparency slider; the button above reads Done.
- **Transcription Bot** · `pick` · Works today
  The sheet of bots grouped by host, each with its speech model or “Dictation off”.
- **On this device** · `local` · New in the app
  On this device switched on, with the Model row (Fluid Speech Pro and its chevron) and the Cleanup row (Smart and its chevron) over the line, under the card, that it works with Gots closed; the Transcription Bot row is removed.
- **Not selected** · `empty` · New in the app
  On this device on before any model is downloaded: the Model row reads “Not selected”, the Cleanup row reads Normal, the sheet is closed, and the Transcription Bot row stays removed.
- **Model, nothing downloaded** · `missing` · New in the app
  The Model sheet with no transcription model downloaded: Fluid Speech Pro over “1.2 GB · Slower, more accurate transcription”, Fluid Speech Pro Lite over “0.7 GB · Faster, good for everyday use” and the experimental Peel Listen 1 over “71 MB · Experimental: quick, English only”, each row starting its own download, and no model ticked or selectable; under Cleanup, Normal is chosen and Smart offers its Download.
- **Model** · `models` · New in the app
  The Model sheet with Fluid Speech Pro Lite chosen and showing its delete icon, Fluid Speech Pro and the experimental Peel Listen 1 over their static lines, each line starting with its size and no Recommended or phone wording; under Cleanup, Normal is chosen and Smart says it cleans up filler words and punctuation.
- **Smart cleanup** · `smart` · New in the app
  The Model sheet with the Smart cleanup model downloaded and chosen: Smart wears the tick over its “0.5 GB · Cleans up filler words and punctuation.” line and its delete icon, Normal is not ticked, and the card's Cleanup row reads Smart.
- **Smart cleanup off** · `nosmart` · New in the app
  Developer › Dictation › Smart Cleanup is off: On this device on with the Model row and the Model sheet open, no Cleanup row on the card and no Cleanup section or Smart row on the sheet.
- **Cleaned up** · `changed` · Works today
  A take a host heard and tidied: Transcribed over the words as heard, then Cleaned up over the words that landed, with “Medium” between them.
- **Voice input** · `voice` · New in the app
  The warning above the card while the phone’s keyboard is not Gots Voice Typing: “Set Gots Voice Typing as your keyboard to dictate in any app.” with its Set up button.
- **Cleaned up, nothing to change** · `unchanged` · New in the app
  A take's sheet where Smart cleanup answered with the words it was given: Transcribed over the words as heard, then Cleaned up over “Smart · nothing to change” and no second copy of the words.
- **Hold to dictate** · `hold` · New in the app · desktop
  The Mac app's card on: the waveform disc, “Hold or tap a key and talk into any app.”, the switch, then On this device on, Model (Fluid Speech Pro Lite), Cleanup (Normal), Key (Right ⌥) and the two Overlay pictures, Dune chosen, with Resize under them; under the card, centred, the line that it works with the window closed, then History.
- **Hold to dictate, a bot hears it** · `hold-bot` · New in the app · desktop
  On this device off: the Model and Cleanup rows give way to the Transcription Bot (“Hears your recordings”, Hermes), whose row opens the phone's Transcription Bot sheet; Key and the Overlay pictures follow as before.
- **Hold to dictate, Apple Speech** · `hold-apple` · New in the app · desktop
  The Model sheet on a Mac with macOS 26: Fluid Speech Pro and Fluid Speech Pro Lite, then Apple Speech (“On this Mac · Built into macOS”) wearing the tick and no delete icon; the card's Model row reads Apple Speech.
- **Hold to dictate, not allowed yet** · `hold-allow` · New in the app · desktop
  The card on before macOS allows it: “Paste where you type” and “Hear the key in other apps”, each with Allow, a gap under the Overlay pictures.
- **Hold to dictate, restart to hear the key** · `hold-restart` · New in the app · desktop
  Allow pressed on “Hear the key in other apps” and macOS hasn't handed the grant to this launch: that row's button reads Restart; “Paste where you type” still reads Allow.
- **Hold key** · `hold-key` · New in the app · desktop
  The Key sheet recording: a dashed box holding the keys pressed so far as keycaps (⌃ Space) over “Press the keys you want to hold”.
- **Hold to dictate, Resize** · `hold-resize` · New in the app · desktop
  Resize pressed: in place under the Overlay pictures, the chosen look (Dune) as a take draws it, at the size it has on screen (60%) over a wallpaper of dunes that shows through it (30%), a rounded bracket round each corner to drag, then the Transparency slider; the button above reads Done.
- **Hold to dictate, Resize compact** · `hold-resize-compact` · New in the app · desktop
  The same with Compact chosen: its pill at its own size (80%) and transparency (0%).
- **Holding, Dune** · `hold-dune` · New in the app · desktop
  The key held over another app: a 448 px card at the bottom centre of the screen with the Dune mound, the words as they are heard, and at its bottom left, where the composer keeps its +, the app the words will be pasted into (its icon, here its initial).
- **Holding, compact** · `hold-compact` · New in the app · desktop
  The compact look with nothing focused: a 256 px pill with the clipboard icon, the live level bars and the clock, like a hosted take's.

## Rules

- The card is one 24 px card with 18 px padding: a 56 px dark disc holding the 42 px coin,
  “AI Dictation” over “Talk into any app, from the mark or your keyboard’s mic.”, and no switch at its
  end: the Bubble's switch is the card's first row. While On this device is on the disc holds a
  neutral Lucide waveform instead of the coin.
- The card lists the 4 permissions as rows of 48 px: a 32 px mark, the grant, and an Allowed or
  Not yet pill, while the Bubble is off and whenever a grant is missing. While a grant is missing
  the Transcription Bot row is not drawn, even with the Bubble on. Grants stay Allowed after the
  Bubble is turned off. The card re-reads the phone's grants when Gots returns to the front.
- Turning on asks only the grants still missing, in order: microphone (Allow), float over apps
  (Open), type into apps (Open), battery exemption (Allow). Not now leaves the Bubble off.
- The Transcription Bot hears both inputs: the Bubble's take and a take from the phone's keyboard mic
  go to the same bot, and there is one choice of it. Picking another bot changes both.
- Once the Bubble is on, Resize sits under the card's rows, 16 px under the hairline, and opens in
  place, closing with Done. It draws the mark at rest, one dp to a pixel, over the same wallpaper as
  the Mac's Resize, and any of its four corners sizes it about its bottom centre from 85% (a 44 px
  target) to 130% (the take's pill, grown with it, still inside a 360 dp phone); the arrow keys size
  it by 5%. Transparency runs from 0 to 80% in tenths and fades the disc, never the coin, the
  waveform or a take's controls. The phone keeps both; a change is saved as the pointer lets go, a
  mark at rest is built again at the new size, and a take that is running keeps the size it started
  at until it ends.
- The card's first row is Bubble — “Floats over your keyboard” — and its switch turns the mark on and
  off, in both states. The grant walk follows that switch; the four permissions' list shows while it
  is off or a grant is missing; Resize follows the switch.
- Voice input is a warning and never a row: while the phone’s answer is not Gots Voice Typing — nothing
  picked, or another keyboard — a warning banner stands above the card, outside it, reading “Set Gots
  Voice Typing as your keyboard to dictate in any app.” with a Set up button that opens the phone’s
  keyboard list, where Gots Voice Typing is picked beside Google Voice Typing and Samsung Keyboard
  (ADR 0352). Once the phone answers Gots Voice Typing the banner is gone: nothing is left to say.
- Gots Voice Typing is a voice-only keyboard: its panel has no letters, its tap starts one **Take**
  through the Bubble's engine, its words land in the focused field through the input connection, and
  its errors and History row are the Bubble's (ADR 0352). Its panel is the app’s Dune voice surface:
  it fills the keyboard window in the palette's page colour (AMOLED true white or true black for the
  phone's mode), with no card, rounded border or shadow and one border across its top edge in the
  palette's border colour. The Dune dots look builds its mound — the app's 5 dp cell grid of big,
  mid and tiny dots and loose grains, in the bot's hue with a soft glow gathered at its foot — rising
  with the room's level while listening and breathing low while writing. The small “Gots Voice Typing”
  label sits over one 17 sp state line (“Tap to talk”, “Listening…”, “Writing…”), and a tabular clock
  tops the right while listening. A 48 dp round mic button at the bottom right starts a take at rest;
  while listening it becomes the Bubble's green circle with its white tick to stop and type, while
  writing it shows three pulsing dots. A 48 dp ghost cross at the bottom left cancels while a take is
  live. The panel clears the system navigation inset.
- The On this device switch sits under the Bubble row, once every permission is
  Allowed, above the Transcription Bot row once the card is on: Title “On this device”, Subtext “Transcribe your recordings here.”
  When On this device is on, the Transcription Bot row is removed entirely. The Transcription Bot row carries no coin (the
  coin is in the card's header), and changing the bot shows no toast. While the Bubble is on, a line
  under the card, centred and outside it, reads: “Works with Gots closed. To turn it off, drag it to
  the bottom or use the notification.”
- When the Bubble is on and On this device is on, a Model section replaces the Transcription Bot row above
  the end of the card: Title “Model”, Subtext “Local model for transcription”, the chosen model's name
  and a chevron on the right; below it, while Developer settings' Smart Cleanup switch is on, a
  Cleanup row: Title “Cleanup”, Subtext “How your recordings are cleaned up”, the choice (“Normal”
  or “Smart”) and a chevron; off, no Cleanup row is drawn and the stored choice stays. Tapping
  either row opens the Model sheet. The picker has no explanatory line, and each transcription
  row's line starts with its size and ends in one static line, the same on every phone: Pro says
  “Slower, more accurate transcription”, Lite says “Faster, good for everyday use”, and the
  experimental Peel Listen 1 says “Experimental: quick, English only”; no row says Recommended or
  names older or newer phones, and Peel is never the model the phone recommends. While the Smart
  Cleanup switch is on, under a “Cleanup” heading the sheet lists Normal (“Transcribe your
  recordings as spoken”) and Smart
  (“0.5 GB · Cleans up filler words and punctuation.”); off, the heading and both rows are not
  drawn, no take runs Smart, and the stored choice is kept. Pressing a missing model's row (a ghost
  download icon closes it) chooses it and starts its download at once: a transcription model
  closes the sheet as a pick does, Smart leaves it open. Until the download lands the row wears the
  chosen tint, its percent and a Stop button (a filled square), which stops the download and drops
  its partial files; the card's Model or Cleanup row reads the model's name and percent, as
  “Fluid Speech Pro · 42%” or “Smart · 42%”, and takes keep using what was chosen before. When it
  lands, the device chooses it. Only one model downloads at a time, so the other missing rows wait.
  A ready model shows an icon-only delete button (never a Downloaded text), and the chosen model or
  cleanup choice wears a tick. No transcription model is chosen without a press: the Model row reads
  “Not selected” until one is. Normal is the default cleanup, and deleting Smart returns the choice
  to Normal. On a phone and a Mac alike the Smart model is Muesli Cleanup 0.8B's Q4_K_M GGUF (0.5 GB,
  `Muesli-HQ/qwen35-0.8b-muesli-cleanup-v12-gguf`) unless Developer › Dictation › Smart model picks
  Coot Scribe 0.8B (0.5 GB), Emberon-2 350M (0.2 GB) or SpeakoFlow Mini 0.8B (0.5 GB) (ADR 0318, ADR 0342, ADR 0341); Smart keeps its name and its row either
  way, and its size follows the model behind it. It runs on the phone through llama.cpp as a separate
  cleanup step from the transcription model. The Smart Cleanup switch lives under Developer settings' Dictation group,
  off by default (ADR 0279); off, the composer's local takes skip the Smart step too, and turning it
  on returns every surface as it was. Downloads continue in the background with an ongoing
  notification showing progress and Cancel, and resume after a dropped connection. Fluid Speech Pro
  (Full, 1.2 GB) is recommended from 8 GB of RAM; Fluid Speech Pro Lite (0.7 GB) under 8 GB. Only the
  20 s encoder and mel files are downloaded for each set; audio over 20 s is cut into consecutive
  20 s windows and the texts joined. The experimental Peel Listen 1 (71 MB) is a third row a reader
  downloads and chooses like the others: three ONNX graphs run through ONNX Runtime on the phone
  (`BananaPeelLabs/peel-listen-1`, its `71mb` folder, at the commit the catalogue pins), English
  only, and its words land as the model heard them — capitals and full stops folded on, numbers
  still spelled out — so Smart cleanup is what writes “53” (ADR 0349). In the composer a local take
  also ends a piece at a short pause, so each heard phrase streams into the Dune panel while the
  reader is still talking.
  Normal types Fluid Speech Pro's words as heard. Smart sends the finished words into the cleanup
  model in the turn that model was trained on (`SmartTurn`): Coot Scribe's own prompt from
  `res/raw/smart_cleanup_prompt.txt` and the model card's `<transcript>…</transcript>` user wrapper,
  Muesli's one user turn, or the system message Emberon and SpeakoFlow Mini read, CPU-only, greedy and thinking off. The fixed
  instructions are read once per load, and prompt lookup decoding proposes tokens from the take
  itself, keeping only those greedy decoding would pick. A deterministic pass,
  `SmartPass`, sits around the model and writes the shapes it cannot (ADR 0287): a list the speaker
  names becomes one `- ` item a line (or `1. ` for one the speaker counts, "Number one"), a correction
  said between two items replaces the one before it, and a counted run said as words lands as digits.
  A bare comma list in ordinary speech stays a sentence. The pass acts only on what is plainly a
  command and leaves the rest to the model (ADR 0342): "the notice period" and "a trailing comma" keep
  their words, "no wait" replaces a sentence only when it is started over, and never what came before
  that sentence. The same Smart step runs on the composer's
  local takes and on the Bubble's, once over the joined words. It falls back to the words as heard
  when the model is missing, fails or answers nothing; the bundled llama.cpp runtime ships for
  arm64-v8a, so another ABI takes that fallback.
  The other on-device model stays loaded across a load only while the phone has room for both, by
  its own free-memory reading with a margin; otherwise it is released first, and both are released
  when the system asks for memory (ADR 0318, superseding ADR 0284's one-at-a-time rule).
  Before release, `python3 -m bench.smart_cleanup --engine <coot|muesli|emberon|speakoflow>` runs the same
  prompt, turn, pass and model over the fixtures and `--eval` suite in `bench/smart_cleanup/`, through
  the phone's own turn built for the host, and `--no-pass` runs the model alone.
- History is not a page of its own: it sits below the Bubble card on the Dictation page. Rows are
  grouped under Today, Yesterday, then the day and month (“Dec 15”), each row the first two lines of
  the words over “<bot> · <N> words”. 25 rows load at a time; the next 25 load when the bottom
  scrolls into view. The Smart Cleanup switch never hides or changes a row already logged: one
  cleaned up still draws its Cleaned up block and its Smart level.
- A row opens its sheet: the time as its title; **Transcribed** as a title with
  “<bot> · <N> words · <duration> spoken · <provider>/<model>” as its subtext (a local take reads
  just its model, “Fluid Speech Pro”), then the words as heard; **Cleaned up** as a
  title with the level that ran — “Medium”, “Smart”, and never the model that heard the take, which
  is named under Transcribed — as its subtext, then the words that landed when they differ; or, where
  the cleanup ran and left the words as they were heard, that subtext alone, ending “· nothing to
  change”, so a take Smart cleaned says so however little it changed; then Delete and Copy. Delete
  asks “Delete this dictation?” first.
- The Transcription Bot sheet says “This phone only. Switching chats won’t change it.”, a host
  heading over its bots, and a 36 px coin by each name; the chosen bot wears a tick.
- The page is centred at 600 px at its widest, on a phone and a tablet alike.
- A browser has no Bubble window or accessibility service: there the row and the section are not
  drawn at all.

## Hold to dictate, on the Mac

The card is the same feature, and its own copy: a Mac or Windows machine has no keyboard to hand a
microphone key to, so nothing here names one. The phone's card is the one that offers the two inputs.

The Mac app (ADR 0308) has no Bubble: Settings › Dictation holds the Hold to dictate card instead,
over the same History (ADR 0310).

- The card is the Bubble card's shape: the 56 px dark disc with a neutral waveform, “Hold to
  dictate” over “Hold or tap a key and talk into any app.”, and the switch. Below it is Local
  Transcription, the phone's switch: on, the Model and Cleanup rows, which open the phone's Model
  sheet with the same models, sizes and Smart cleanup; off, the Transcription Bot row, which opens the phone's Bot
  sheet, and the bot's host hears every take as it hears the phone's — its own speech-to-text, a
  cloud provider included, and its own cleanup. The pick is the phone's one bot for dictation on
  this device. Before the switch is first touched it reads on where a model is chosen. A Mac that can
  run no model of its own draws no switch and only the Transcription Bot row. Then, while it is on, Key (“Hold it to talk”), which opens the Key sheet, and Overlay, the two
  looks as picture cards side by side like Appearance's, the chosen one ringed. Turning it on with
  no model chosen opens the Model sheet. “Works while Gots is open, even with its window closed.”
  sits under the card, centred, not in it, and History follows, as on the phone. Turning it on with
  AI Dictation off and no bot linked says “Link a bot first.”
- Key is a shortcut the person records: the Key sheet is a dashed box that says “Press the keys you
  want to hold”, and every key pressed while any is held joins it as a keycap; letting go of the
  last one saves it and closes the sheet. A shortcut is modifiers (either side's ⌃ ⌥ ⇧ ⌘, told
  apart, so Right ⌥ is not Left ⌥) and at most one other key; a key on its own must be a modifier or
  F1–F20, so holding it types nothing. A shortcut that breaks that stays in the box with the reason
  in place of the line. Escape alone closes the sheet. While the sheet is open the saved shortcut
  starts nothing. Right ⌥ is the default.
- The shortcut talks two ways, told apart by how long it is down. Held, it is push to talk: the take
  starts once it has been down 150 ms and stops when any of its keys is let go, if it was down
  300 ms or longer. Tapped (let go sooner), it starts a take that runs hands free; the next press of
  the shortcut stops it and keeps what was said. Escape, during a take held or hands free, throws it
  away: nothing is pasted, copied or logged. Any other key or modifier
  pressed while the shortcut is down makes the press an app's shortcut, which starts nothing, or
  cancels the take it started; keys typed during a hands-free take are the person's own. Where
  Accessibility is allowed, the shortcut's own key (Space in ⌃ Space), and an Escape that throws a
  take away, are kept from the app in front.
- Overlay is Dune (the default) or Compact. Either shows, the first time, at the bottom centre of the
  screen the pointer is on, 12 pt above the Dock, in a window that never takes focus, over
  full-screen apps too. Dragging the card moves it and dragging one of its corners resizes it, about
  its bottom centre, between a quarter and the whole of its full size; letting go keeps the place and
  the size for every take after, the place for both looks and the size for the one that showed. The press never reaches the app below, and needs Accessibility.
  While the model hears the last piece or Smart tidies the take, the Dune view says Writing or
  Tidying and the compact pill a spinner with the same word, centred on the pill. Both show where the words are going: the icon of the app
  in front when a take starts, where something in it has keyboard focus and Accessibility is
  allowed, or a clipboard icon where the words will only be copied — in the Dune view where the
  composer keeps its +, at the start of the compact pill. Pasted words need no word of their own, so
  the overlay just goes; otherwise one chip says “Copied” or “Didn’t hear anything” first. A take stops itself at 10 minutes.
- The words always go to the clipboard. ⌘V is pressed for the person only where Accessibility is
  allowed and something in the app in front has keyboard focus; otherwise the words stay on the
  clipboard and the chip reads Copied. The take is logged to History as a composer take the Mac
  heard.
- macOS has to allow two things, each a row with Allow while it is missing: Accessibility (“Paste
  where you type”) and Input Monitoring (“Hear the key in other apps”). Accessibility also hears the
  key in every app, so once it is allowed both rows go. macOS hands an Input Monitoring grant only to
  a new launch, so once its Allow was pressed and it is still missing, that row offers Restart
  instead; Accessibility is read live, so its row keeps Allow. The card reads the grants again every
  2 seconds while one is missing. The microphone is asked the
  first time a key is held.
- Resize, under the Overlay pictures and 24 px clear of them (16 px above the preview once open), opens in place for the chosen look and closes with Done. It
  draws the overlay itself, one of its points to a pixel (smaller only where the largest card has no
  room), over a wallpaper drawn in the theme's colours, and any of its four corners sizes it about its bottom centre between the same quarter and whole; the
  arrow keys size it by 5%. Transparency runs from 0 to 80% in tenths and fades the card, never its
  words. Each look keeps its own size and transparency. A change is saved as the pointer lets go and
  reaches a take that is showing; a corner dragged on the overlay itself moves the preview.
- The compact pill's bars are the last 22 readings of the mic, read 20 times a second as a hosted
  take's are, whoever hears the take.
- The overlay page is laid out at 640 × 240 and drawn at a zoom, 0.375 until it is resized, in
  a window that size times the zoom; the window is lifted so its card stands 12 pt above the Dock.
  The ⌘V that pastes comes from a source of its own with ⌘ pressed and let go around V, so no ⌘
  stays down after it.
- The models run on the Mac through LiteRT 2.4.1, the version the phone pins, with the Metal
  accelerator tried first for Fluid Speech Pro, and Smart cleanup through llama.cpp on Metal. Only an
  Apple Silicon Mac on macOS 14 or later can load them. Both models stay loaded only while the Mac
  has room for both, and both are released when macOS asks for memory, as on the phone (ADR 0341).
- On macOS 26, where the Speech framework says the Mac can run it and knows the Mac's language, the
  Model sheet also lists Apple Speech (SpeechTranscriber, ADR 0313) after the two Fluid Speech Pro
  sets, as “On this Mac · Built into macOS”. Its download arrow asks macOS for the language's model,
  which macOS keeps and shares with other apps, so a chosen Apple Speech has no delete icon, and
  while macOS downloads it the row shows its percent with no Stop, since that download cannot be
  stopped from Gots. It hears
  the same pieces Fluid Speech Pro does, and Smart cleanup tidies its words the same way.
- It works while Gots is open, even with its window closed: closing the window hides it while Hold
  to dictate is on, and the Dock icon brings it back.
- The composer's mic in the Mac app follows AI Dictation too: the Mac's model where it is on,
  the chat's bot's host where it is off.
- A hosted held take says the host's own sentence where it refuses one, as the composer does, and
  is logged to History under the bot that heard it.

## What the phone draws over other apps

- Rest: a 52 px dark disc with the bot's 40 px coin — or, while AI Dictation is on, a
  neutral waveform — docked to the left or right edge, 20 px in.
  It shows while the keyboard is up, during a take, and 5 s after; a one-time tip beside it says
  “Tap to talk” and “Drag to the bottom to turn off”.
- Listening: a 252 px pill with a cancel cross, live level bars in a neutral grey (no bot image)
  filling the pill from the cross to the clock, a `m:ss` clock and the green Done. Tap Done or the
  pill to stop; a take stops at 10 minutes.
- Turning into text: the bot's 40 px coin in `thinking` inside a spinning ring while the host hears
  the take, or the app's working thinking orb while the local model transcribes; tap cancels it.
- Typed: the coin in `done` — or the neutral waveform while AI Dictation is on — for a
  moment while the words land in the focused field, once.
- Turning off: dragging onto the 56 px bottom-centre circle turns it red. The notification says
  “<bot> is ready for dictation” and keeps its Turn off action.
- Toasts: “Didn’t hear anything” and “Couldn’t type here. Saved to History.”

## What’s already in the app

- The Bubble over other apps, the drag to turn off, the notification and the grants.
- Typing into the focused field, with a paste fallback, never retried.
- Recordings written to History by the phone itself, even with Gots closed.
- Its own bot, picked on this phone, never moved by opening a chat.

## What changes

- The grey disc with a wave becomes the bot's coin; with AI Dictation on it stays a neutral
  waveform, the pill drops the coin and the local wait is the app's working orb.
- The composer's mic follows the AI Dictation switch: on with a ready model, the phone's
  model transcribes the take, and the chosen Cleanup (Normal or Smart) tidies it; off, the host does.
  A take that finishes in the composer is a row in History either way: its words as heard, what
  tidied them, and, where the cleanup ran and changed nothing, a Cleaned up line saying so.
- A clock in the pill, a smile when words land, and a one-time tip.
- A warning above the card while the phone's keyboard is not Gots Voice Typing, with a Set up button
  that opens the phone's keyboard list where the reader picks it. It is not a switch: the phone
  chooses, and the banner goes away once it has. Gots Voice Typing is a voice-only keyboard, listed
  beside Google Voice Typing and Samsung Keyboard (ADR 0352). The panel is a voice surface: its tap
  starts one **Take** through the Bubble's engine and types its words into the focused field.
- Settings shows the four Android grants and asks for one at a time.
- The battery exemption keeps Android from stopping the Bubble in the background.
- A phone reboot or opening Gots restores the Bubble when it was left on.
- History sits on the Dictation page under the Bubble card, grouped by day, 25 rows at a time, with
  a detail sheet that can Copy or Delete a take.
- Toast words get shorter.

- The first enable of AI Dictation, where the model bridge is available, offers the optional [AI Dictation setup](ai-dictation-setup.md) coach through the real device controls. Settings › Guides › AI Dictation opens the Dictation page and starts its guide only on a device without setup, and leaving the guide keeps the page on screen.
