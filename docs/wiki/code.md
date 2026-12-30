# Code

Tell a bot what to change in a project, and it writes the code, runs the tests and opens a pull request for you to review. You don't merge from Gots: that stays on GitHub, in your hands.

<img src="images/code.png" width="280" alt="The Code page: one command to approve, one plan to read, one question to answer">

## Before you start

- **A project on GitHub.** Gots works with GitHub repositories.
- **A GitHub sign-in on the host.** In the host's terminal, run `gh auth login` and follow it. If you don't have `gh`, [install it](https://cli.github.com) first. A GitHub token works too: `hermes config set GITHUB_TOKEN your-token`.
- **Git** on the host. Most computers have it. `git --version` tells you.

## Make a project

A project groups the repositories that belong together.

1. Open **Projects** and start a new one.
2. Give it a name, and say what it's for.
3. Pick one or more repositories from your GitHub account.

The bot downloads them to its host. You can start working once that's finished.

## Start a session

One piece of work is a **session**. Open **Code**, choose the project, and say what you want in the box: "Fix the sign-in button on small screens."

Each session gets its own copy of the project to work in, called a **branch**. So several can run at once without getting in each other's way, and none of them touches your main version.

### How much should it ask you?

Pick a mode from the **+** button:

| Mode | What the bot does |
| --- | --- |
| **Plan** | Looks around and writes a plan. Changes nothing until you say go. |
| **Accept edits** | Changes files by itself. Asks before it runs commands. |
| **Auto** | Changes files and runs commands without asking. |

Start with **Plan** if you're new to this. When the plan arrives, you can answer **Start on Auto**, **Start with Accept edits** or **Keep planning**.

## Follow along

The Code page sorts your sessions:

- **Needs you:** a command to approve, a plan to read or a question.
- **Working:** in progress, with the steps done so far.
- **Ready:** the pull request passed its checks. Your turn to look.
- **Idle:** nothing happening. Send a message to carry on.
- **Done:** finished.

Open a session to see its steps, the files it changed, and its sub-agents.

## Finish

When the bot is done, it opens a **draft pull request** on GitHub. Read it there and merge it if you're happy. Something not right? Say so in the session, and the bot changes the same pull request.

- **Resolve** a session when the work is done. It moves to Done, and you can reopen it.
- **Archive** a session to throw the work away. It closes its open pull requests and deletes its branches on GitHub. Work that was never saved to GitHub is kept on the host, and Gots tells you where.

## If it doesn't work

- **No repositories in the list:** the host isn't signed in to GitHub. Do the sign-in above, then try again.
- **A private repository is missing:** the GitHub account or token on the host can't see it.
- **A session can't start:** the project may still be downloading a repository. Wait for it to finish.
