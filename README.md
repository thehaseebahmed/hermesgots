<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/hero-dark.svg">
    <img src="assets/hero-light.svg" alt="Gots: Hermes bots that got your back" width="100%">
  </picture>
</p>

<p align="center">
  <a href="docs/wiki/README.md"><img src="https://img.shields.io/badge/Read-the_wiki-3F9E2A?style=for-the-badge" alt="Read the wiki"></a>
  <a href="https://hermesgots.dev"><img src="https://img.shields.io/badge/Website-hermesgots.dev-10B981?style=for-the-badge" alt="Website"></a>
  <a href="https://discord.gg/ZfHdrEPVA"><img src="https://img.shields.io/badge/Chat-Discord-5865F2?style=for-the-badge" alt="Discord"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-green?style=for-the-badge" alt="License: MIT"></a>
</p>

**Gots is an app for AI agents that run on your own computer.** Ask from your phone, close the app, and come back to finished work. The agents run on [Hermes Agent](https://hermesagent.com), which is free and open source, like Gots.

- **[Chat](docs/wiki/chat.md):** say what you need, and come back to it done.
- **[Research](docs/wiki/research.md):** answers with their sources.
- **[Code](docs/wiki/code.md):** changes as pull requests.
- **[Canvas](docs/wiki/canvas.md):** small apps, made for you.

There's more: [routines](docs/wiki/routines.md) on a schedule, [rooms](docs/wiki/rooms.md) with several bots, [meeting notes](docs/wiki/meetings.md), [calls](docs/wiki/calls.md), and [dictation](docs/wiki/dictation.md) into any app. [See the screenshots](https://hermesgots.dev/screens).

## Get started

You need a computer that stays on, and a phone or browser. On the computer:

```bash
# 1. Install Hermes, and set it up
curl -fsSL https://hermesagent.com/install.sh | bash
hermes setup

# 2. Add the Gots plugin
hermes plugins install thehaseebahmed/hermesgots/plugin --enable

# 3. Link it, then start it in the background
hermes gots link
hermes gateway install
hermes gateway restart
```

Then [get the app](docs/wiki/get-the-app.md) for web, Android or Mac, and enter the address and key from step 3.

**Never done this before?** The [Quick start](docs/wiki/quick-start.md) explains every step, and how to reach your computer from your phone.

**Already use Claude Code?** The [gots CLI](docs/wiki/gots-cli.md) links it to Gots without Hermes, on Mac or Linux. It does less than Hermes for now:

```bash
curl -fsSL https://raw.githubusercontent.com/thehaseebahmed/hermesgots/main/cli/install.sh | bash
```

## Read more

The [wiki](docs/wiki/README.md) has everything else. It's also at [hermesgots.dev/wiki](https://hermesgots.dev/wiki), with search.

| I want to | Go to |
| --- | --- |
| Understand what this is | [What is Gots?](docs/wiki/what-is-gots.md) |
| Fix a problem | [Troubleshooting](docs/wiki/troubleshooting.md) |
| Know who can see my data | [Your data and privacy](docs/wiki/privacy.md) |
| Host the web app myself | [Self-hosting](docs/wiki/self-hosting.md) |
| Change the code | [Contributing](CONTRIBUTING.md) |

## License

[MIT](LICENSE)
