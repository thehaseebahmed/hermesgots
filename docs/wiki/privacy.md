# Your data and privacy

Your chats, files and research live on your own host. The Gots project has no copy of them and no way to read them.

## Where each thing is

| What | Where it's kept |
| --- | --- |
| Chats, code, research, meetings, canvases, Shelf | On the host the bot lives on |
| Your bot list, settings and appearance | On your sync server, which is the first host you linked |
| A copy for quick opening | On each device |
| Your host's address and key | On each device you linked |
| Your providers' keys | On the host, in Hermes's own files |

## Who can see what

- **You, and anyone with your host's key or its disk.** Gots doesn't add encryption of its own on the host. Protect the computer as you would one with your private files on it.
- **Your model's provider.** Whatever a bot reads or writes goes to the AI model it uses, such as Anthropic or OpenAI, under that company's rules. A model that runs on your own computer keeps it there.
- **Services a bot uses.** A web search goes to the search service. A connected calendar sees what the bot asks it.
- **Notification services.** A notification's title and first lines pass through the ntfy server if you use ntfy, or through the Gots site and Google if you use those. Browser notifications are encrypted on the way.
- **The Gots project,** only if you choose to: your GitHub or Google name if you [sign in](account.md), a page you [share by link](research.md#share-it), and your counts if you join the leaderboard.

The app has no analytics and sends no crash reports. The plugin only sends crash reports if you set that up yourself.

## Stay safe

- **Treat the key and the QR code like a password.** They give full use of your bots, and your bots can run commands on your host.
- **Read before you approve.** A card shows the exact command. When in doubt, tap **Deny** and ask the bot why it needs it.
- **Be careful with what a bot reads.** A web page or email can contain text that tries to give your bot orders. Keep approvals on for bots that read things from strangers.
- **Give a bot only what it needs.** A bot for news doesn't need your GitHub token.

Found a security problem? Please don't post it in a public issue. Send a maintainer a private message on [Discord](https://discord.gg/ZfHdrEPVA) first.
