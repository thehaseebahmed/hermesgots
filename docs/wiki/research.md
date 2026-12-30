# Research

Ask a question that needs real reading. The bot searches the web, reads what it finds, and writes an answer that shows where each claim comes from.

<img src="images/research.png" width="280" alt="A finished guide on how transformers work, with 22 sources and 61 claims">

## Pick a kind

| Kind | Good for | What you get |
| --- | --- | --- |
| **Learn & understand** | "How do heat pumps work?" | A guide, a quiz and a glossary |
| **Compare & decide** | "Which of these three laptops?" | A pick, scores and reasons |
| **Verify a claim** | "Is this headline true?" | A verdict, with evidence for and against |
| **Literature review** | "What do studies say about naps?" | Published papers, sorted and summed up |
| **Visit a place** | "Three days in Porto" | What to see, where to eat and where to stay |

## Run one

1. Open **Research**, choose a kind, and write your question.
2. The bot writes back a **brief**: what it understood and will look for. Fix anything that's off, then tap **Confirm brief**.
3. It shows an **outline** of what it plans to cover. Change it if you like, then tap **Start reading**.
4. Close the app if you want. You'll be told when it's ready.

The two stops are there because fixing a plan takes seconds, and a wrong answer wastes the whole job.

## Read the result

Each statement is tied to a source you can open. Anything the bot couldn't back up is marked **No source**, so you know not to lean on it. It can still misread a page, so check the source before you make a big decision.

**Missed something?** sends it back to read more on one point, and rewrites the result. The older version is kept.

## Share it

**Share** makes a link anyone can open, for 1, 7, 14 or 30 days. You need to be [signed in](account.md). Shared links are listed only on the device that made them.

## What the host needs

- **Web search.** Hermes comes with a free one. If it's slow or runs out, run `hermes tools` on the host and pick another.
- **For literature reviews,** nothing more. They use [OpenAlex](https://openalex.org), a free index of published papers. If it says the daily limit is used up, get a free key from OpenAlex, then run `hermes config set OPENALEX_API_KEY your-key` on the host.

If a job stops halfway, **Try again** picks up with what it already read.
