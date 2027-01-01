# Setup

First run, until this device has a bot and Gots opens. Storybook: `Redesign/Screens/Setup`.
Why it moves when nothing else does is [ADR 0361](../../../docs/adr/0361-first-run-moves-for-its-own-sake.md).

## Moments

- **Welcome** · `welcome` · New in the app
  The threads run into the app mark. One headline, one button.
- **Welcome in the Mac app** · `mac-welcome` · New in the app · desktop
  The Mac app can also set up the computer it runs on.
- **Linking a host** · `link` · New in the app
  The threads gather into a cable that stops short of the card. The card is one address field and **Sign in with Hermes**. Five taps on that disabled button reveal, under it, the small link **Sign in with API key instead**.
- **Waiting for the host** · `linking` · New in the app
  The cable plugs in and light runs down it.
- **A refused key** · `wrong` · New in the app
  On the API key side. The cable springs back out and its lines turn red. The words say why, and both fields keep what was typed.
- **Asking where to sign in** · `asking` · New in the app
  **Sign in with Hermes** turns its loader from the press until the host's sign-in page is open: in this tab on the web, in a Custom Tab in the Android app and in the browser from a desktop app.
- **Linking with an API key instead** · `api-key` · New in the app
  The API key field and **Link** take the button's place, and **Sign in with Hermes** under Link goes back. The typed address stays. The command is written once, above the fields, with what to do with what it prints: scan it on a phone or tablet, paste it on a computer (a screen with a mouse, whatever its width).
- **A host with no Hermes sign-in** · `no-hermes` · New in the app
  The same refusal as a wrong key, with the reason this host can't sign in.
- **Another address signed you in** · `address` · New in the app
  Back from the host, when it names another address than the one typed: both are shown, and nothing is sent until **Send code**.
- **A sign-in to start again** · `start-again` · New in the app
  A return this device didn't start, or one it has used: one line and **Go to Gots**.
- **Confirm a host link** · `confirm-link` · New in the app
  An external `gots://link` address asks before anything is sent: origin, connection warning on plain HTTP, sync impact and account impact.
- **Setting up this Mac** · `mac` · New in the app · desktop
  The Mac app’s own setup in the same card, with the same cable.
- **One bot joined** · `one` · New in the app
  The threads ring its outline in its colour. Its name is typed under its coin, and the coin is the picker’s preview.
- **Another bot’s look** · `four` · New in the app
  A tap on a bot brings it to the middle. A face another bot wears can’t be picked.
- **A bot whose host is away** · `away` · New in the app
  It sleeps, without its colour, and its host is named under it. Its name can’t be changed, since only its host can.
- **Bots that already have faces** · `synced` · New in the app
  From a second device: nothing to pick, so the card is a heading and its button. A tap on a bot still opens the picker.
- **A change that wasn’t saved** · `unsaved` · New in the app
  The bot it concerns comes to the middle with the reason, and Skip opens Gots without the change.

## Hermes sign-in

- The form shows one way in at a time, here, in the New bot sheet and on the Hosts page. The command
  is on the API key side alone, and the Hosts page draws none. A page with no Web Crypto (plain
  `http`) is the API key side with no switch. A pasted `gots://link?url=&key=` fills both fields and
  shows the API key side.
- The Hermes side hides its **Sign in with API key instead** link until five taps on the disabled
  **Sign in with Hermes** button. The API key side keeps its **Sign in with Hermes** link as the way
  back.
- An address typed with no scheme is https; a local, private or tailnet one that https doesn't
  answer is tried over http, where the app may call it. A Nous Portal host is refused before anything
  is sent.
- Where the host's own page has to wait for a press, it is this step's next moment
  (`plugin/dashboard/signin.html`): the same card and cable, in the default theme, with the host, where
  it links to and **Link**. The cable plugs in on the press. Its threads are a copy of the cable in
  `setup-threads.ts`; change both.
- `/link/return` stands outside first run, so a device that holds nothing finishes there and goes on
  to meet its bot. The Android and desktop apps reach it from a `gots://link` address with a code.
- An app that can't open the browser says so under the fields and stays on the form.

## Threads

- One set of lines runs through every step and only changes shape: into the app mark on the welcome,
  into a cable while a host is linked, then round the bots that joined. 52 lines below 1024px, 96
  from there.
- They show where the link stands, so the page doesn't also write it: a gap is waiting, plugged in
  with light running down it is asking, red and sprung back is refused.
- Welcome and linking draw them in the app mark's own sweep (`--thread-from`, `--thread-mid`,
  `--thread-to`). With the bots they take the colour of the bot in the middle, and each other bot has
  three rings in its own.
- They bend away from the pointer, and a press on the page sends a ring through them. They take no
  press from a control.

## Layout

- One card holds the step's words and controls. On a phone it is a sheet at the foot of the
  page. From 768px it floats there, 460px wide on every step. From 1024px it stands in the middle of
  the page, under the mark or the bots, with the cable coming in from both sides while linking.
- **Only the threads grow with the display.** The card and the words keep one size from 1024px up,
  and the coins stop at their largest; a short window makes the mark and the middle coin smaller.
- The headline is one line each for its two halves on a phone and one line across at 26px from
  768px.
- The bot in the middle is as large as fits: up to 76% of the width or 40% of the
  height on a phone, whichever is less, giving up some of that when other bots joined with it. From
  768px it is at most 240px, as is the app mark. The others stand in a row below at 72px.
- Nothing is said twice. A bot's name is written only under its coin, which is also where it is typed.

## Motion

- Every control works from its first frame. Entrances only bring in what is drawn, and the one wait is
  the half second a linked host's cable stays plugged in before its bots come out of it.
- Open Gots carries the coin in the middle to the chat's header, with the bot profile's own move
  (`morphFace`).
- With reduced motion the threads are one still picture per step, and the card fades.
- A phone that can't draw the lines in time draws them at a lower resolution, never at fewer frames.
