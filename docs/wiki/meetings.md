# Meetings

Give your bot a recording, and it writes up what was said: a short summary, what was decided, who has to do what, and what's still open.

## Record or upload

Open **Meetings** and pick one:

- **Record** listens through your device, for up to three hours.
- **Upload** takes a sound file, an MP4 or WebM video, or a text transcript.

> [!IMPORTANT]
> Tell people you're recording. In many places the law says you must.

The bot turns the sound into text on its own host, then writes it up. You can close the app. The recording isn't sent to a speech company, though the text goes to the bot's [model](words.md) for the summary.

## Read it

- **Summary:** the short version.
- **Decided**, **To do** and **Left open:** each one with the time it was said. Tap the time to hear it.
- **Topics** and the **transcript:** what was talked about, and every word.

**Ask** a question at the bottom, such as "What did we say about the budget?" For a to-do about software, **Start** opens a [code session](code.md) for it.

## Good to know

- Gots doesn't know who said what. A to-do names a person only if someone said the name.
- Long meetings take a while on a slow host. Meetings are worked on in five-minute parts, so if one stops, **Try again** carries on from there.
- An unfinished recording is kept. You can send it or throw it away.

## If it can't hear

Recordings need a free speech program on the host, called faster-whisper. If a meeting fails and says the host has no local speech-to-text, ask your bot:

> Set up local speech-to-text with faster-whisper on this computer, and turn it on.

Then tap **Try again**.
