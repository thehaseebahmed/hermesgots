# What is Gots?

Gots is an app for talking to AI agents that run on your own computer. You ask from your phone, tablet or laptop; the work happens at home, and carries on when you close the app.

An AI agent is an AI that can do things, not only answer. It can read the web, write code, make files and run commands. The agents come from [Hermes Agent](https://hermesagent.com), a free program you install yourself. Gots gives each one a face, a name and a place to work with you. In Gots they're called **bots**.

![Gots on a laptop: the bot's places on the left, a chat in the middle](images/desktop.png)

## What you can do with it

- **Ask for something and leave.** The bot keeps going, and Gots tells you when it's done or has a question.
- **Say yes or no.** When a bot wants to run a risky command, you get a card with buttons.
- **Get real work back.** Code comes back as a pull request, research comes back with its sources, and a small app comes back as a page you can use.

## The four pieces

| Piece | What it is | Where it is |
| --- | --- | --- |
| **The app** | What you look at and tap. | Your phone, tablet or computer |
| **Your host** | The computer your bots live on. It has to be on for them to work. | At home, or a server you rent |
| **Hermes** | The program that runs the bots. | On your host |
| **The Gots plugin** | A small add-on that lets the app and Hermes work together. | Inside Hermes |

```text
 Gots on your phone  ──  a private connection  ──  your host
                                                    └─ Hermes
                                                        ├─ the Gots plugin
                                                        └─ your bots
```

A plain example: you ask your bot from the train to compare three heat pumps. The app hands the question to your host. Hermes does the reading there. Your phone can go in your pocket, and when the answer is ready, it buzzes.

## What about using it on two devices?

Link the same host on both. The first host you link also keeps your bot list and settings, so your phone and your laptop match. Gots calls that host the **sync server**. There is nothing extra to install.

## What it costs

Gots and Hermes are free and open source. The AI model that does the thinking may cost money, depending on which one you pick. Hermes offers a free start, a sign-in with Nous Research, or your own key from a company such as Anthropic or OpenAI. Your host also has to be a computer you own or rent.

## Is it for you?

Yes, if you want your own agents, on your own machine, and don't mind pasting a few commands once.

Not yet, if you want something that works with no computer of your own. Gots has no hosted version: without a host there are no bots.

**Next:** [Quick start](quick-start.md)
