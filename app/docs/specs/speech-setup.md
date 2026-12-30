# Host STT setup

An opt-in walkthrough with an opening app dialog and nonmodal coaching tips of a bot’s actual Profile, Providers, Speech to text model picker and Host STT switch. No parallel wizard edits settings. The existing per-bot controls remain usable.

- **Screen:** ProfilePlace, ProvidersPage, ModelChooser, HostSttGuide and GuideTip.
- **Stories:** Redesign/Screens/Host STT setup.

## Moments

- **Offer help** · `intro` · New in the app
  First enable opens the existing app confirmation dialog with standard neutral buttons.
- **Replay setup** · `replay-intro` · New in the app
  A deliberate Settings replay can be dismissed without changing the first-run marker.
- **Try current setup** · `configured-offer` · New in the app
  An already-configured bot offers its current setup or a full review.
- **Checking bot setup** · `checking-setup` · New in the app
  The replay waits for the real settings read before offering a next step.
- **Couldn’t read bot setup** · `setup-failed` · New in the app
  The existing settings remain untouched; retry the read or close the guide.
- **Host or cloud** · `route` · New in the app
  Branch between faster-whisper on Hermes or a cloud provider.
- **Find Add new provider** · `add-provider` · New in the app
  Highlight the profile’s actual provider row.
- **Select a speech provider** · `providers` · New in the app
  Select any listed speech provider in the actual Providers screen.
- **Keep a saved key** · `existing-key` · New in the app
  Reuse the key already held, without writing it again.
- **Configure a new provider** · `new-key` · New in the app
  Enter and save a key in the actual key editor.
- **Go back to profile** · `return` · New in the app
  A tip points to Back after successful configuration.
- **Find Speech to text** · `model` · New in the app
  Point to the real model picker row.
- **Choose a model** · `picker` · New in the app
  Pick a model in the host’s existing chooser. The spotlight fits the actual provider/model rows, not their scroll viewport.
- **One available provider** · `picker-one` · New in the app
  A single real provider row and its section heading.
- **Two available providers** · `picker-two` · New in the app
  Two rows; the spotlight ends immediately after them.
- **Four available providers** · `picker-many` · New in the app
  Four rows with ordinary scrolling when needed.
- **Speech models loading** · `picker-loading` · New in the app
  Loading rows, with the coach pointing to Refresh instead of an invented model.
- **No speech models yet** · `picker-empty` · New in the app
  Empty response, with the real refresh button highlighted.
- **Refresh model list** · `refresh` · New in the app
  When a model list cannot be read, highlight the actual refresh button, not its header.
- **Enable Host STT** · `enable` · New in the app
  Point to the actual switch after a model is chosen.
- **Try in a new thread** · `practice` · New in the app
  Optional continuation into the actual new thread’s composer, only after acceptance.

## Rules

- First activation on capable hosts offers a guide. Declining help keeps the existing settings;
  future changes use the ordinary switch. The device-local setup marker belongs to that bot and
  is removed with it. Existing older hosts cannot be offered controls they do not have.
- Only the local-versus-cloud branch is asked in a tip; individual services and models are selected
  on real app pages. Existing credentials can be kept and no masked value is sent back as a key.
  The selected model is explicitly set on its host, even while STT is off.
- Enable is a separate, explicit action on the real switch. Before entering practice, the host’s
  readiness and provider are confirmed. If it is not ready, the app does not open practice.
- After the opening dialog, tips are nonmodal; close or navigate freely. A neutral coach aligns
  to the real card and a padded non-intercepting spotlight dims the rest. Highlighted controls
  remain interactive. The provider section, password input and refresh button are precise targets.
  The provider coach occupies a real slot after the section, with a clear gap and bottom space.
  Guidance inside the key editor is immediately below its input; its saved-key action uses the
  standard app Button. The model spotlight follows actual content and is clipped by its scroll
  viewport; other modal-sheet tips stay inside their sheet.
- Host STT and device-wide on-device transcription are separate. No device model or setting is changed here.
  See [Host STT practice](host-stt-practice.md) for the actual composer test.

## Replay from Settings

- **Works today:** open Settings → Guides → Speech-to-text. The standard card is
  identical in Spotlight and Lineup. Spotlight targets the active bot; in Lineup the user
  chooses a linked, enabled bot by name and host. An unreachable or outdated host has an
  explanation; no setup toggle, saved key, or provider is changed by opening the guide.
- A previously declined or completed walkthrough can be run again without clearing a marker.
  When dictation is already configured, **Use current setup** goes straight to the practice
  offer; **Review setup** takes the full route. Practice still verifies host readiness and
  opens an unsent thread only when requested. Back or dismissal never restarts the guide.
- The card, bot picker, checking row and standard host notice are in Storybook at **Redesign/Molecules/Settings guides**. Future app- or device-level tours add
  their own actionable row inside this same card, not another section and not a bot chooser.
  Native first-run account/host linking is not a replay action.

## Visual audit

Against a running Storybook, `scripts/audit-host-stt-setup.py` measures six viewport
widths in light and dark, including the real selector drilled into one, two and four models.
It checks coach/spotlight bounds, bottom spacing, card alignment, exact key input and
standard saved-key button geometry, then saves screenshots and a metrics JSON.
Run with Python Playwright, `--base`, `--chromium` and `--out`; no actual host or credentials
are used.
