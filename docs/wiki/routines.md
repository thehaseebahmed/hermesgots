# Routines

A routine is a job your bot does by itself, on a schedule: a news summary at 7, a backup check every night, a reminder on Fridays.

Routines run on the host, so your phone can be off. The host can't.

## Make one

Open **Routines** and say what you want and when:

> Every weekday at 7, tell me the weather and my first meeting.

You can also ask for one in any chat. Or tap **Form** to fill it in yourself:

- **Name**
- **What it does:** write it as a complete request. A routine starts fresh each time and doesn't remember your chats.
- **When**
- **Where the answer lands:** the bot's main chat, or another one.
- **Skills** it may use.

**Check it worked.** Open the routine and tap **Run now**, rather than waiting for the morning.

> [!TIP]
> Times follow the host's time zone. If a routine runs at the wrong hour, check the clock there, or name a zone when you ask: "at 7, Amsterdam time".

## Look after it

Open a routine to see its last answer and every run.

- **Pause** and **Resume** stop it for a while. There's no way to skip a single run.
- **Edit** changes what it does or when.
- **Delete** removes it.

## When one fails

It moves to **Needs you**, with the error. **Ask … to fix it** hands the problem to the bot. **Run again** tries once more.

If none of your routines run, Hermes isn't running on the host. Check with `hermes gateway status`.
