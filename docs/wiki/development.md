# Development

How to run Gots on your own machine, change it, and send the change back. You don't need a Hermes host for most of it.

New to the code? [Where things live](repo-map.md) is a map.

## Get it running

You need [Git](https://git-scm.com), [Node.js 22](https://nodejs.org) and pnpm 10 (`npm install -g pnpm@10`).

```bash
git clone https://github.com/thehaseebahmed/hermesgots.git
cd hermesgots/app-next
pnpm install
pnpm dev
```

Open `http://localhost:5173`. You should see the welcome screen.

### Give it something to talk to

**A pretend host** is enough for most work. In a second terminal:

```bash
cd hermesgots/app
pnpm install
pnpm mock
```

In the app, link the host address `http://localhost:8642` with any API key. Send "clean up" to see a bot ask for permission. The pretend host lives in `app/`, the folder of the previous app, and it doesn't know every newer feature.

**Your own host** works too. Link it as usual, and let it accept your development address:

```bash
hermes gots link --origin http://localhost:5173
hermes gateway restart
```

### See each screen by itself

Every screen and part is drawn in Storybook with example data, so you can work on one without setting anything up:

```bash
cd app-next
pnpm storybook
```

It opens at `http://localhost:6006`. The [online copy](https://storybook--hermesgots.netlify.app) follows `main`.

## Check your change

From `app-next/`:

| Command | What it checks |
| --- | --- |
| `pnpm lint` | Common mistakes |
| `pnpm typecheck` | Types |
| `pnpm test` | Unit and component tests |
| `pnpm build` | That it builds |
| `pnpm format` | Nothing: it tidies the code's layout for you |

For the plugin, from the repository's main folder. You need Python 3.13:

```bash
python3 -m pip install cryptography aiohttp websockets
python3 -m unittest discover -s plugin/tests -t .
```

For the website and this wiki:

```bash
cd website
pnpm install
pnpm dev
```

To run exactly what GitHub runs, use `bash .github/scripts/checks.sh` with one of `app-next`, `plugin`, `website` or `ci`.

### Which kind of test?

Write the cheapest one that would catch the mistake:

1. **Unit:** one rule, no screen.
2. **Component:** one screen, with a pretend host.
3. **End to end:** a real browser. Only when the first two can't show the problem. These still run against the previous app: `cd app && pnpm e2e list`.

## Use the ready-made toolbox

If you have Docker, one image has everything installed, a browser included:

```bash
docker run --rm -it -p 5173:5173 -v "$PWD:/workspace" -w /workspace \
  ghcr.io/thehaseebahmed/gots-dev:latest
```

Inside it, start the app with `cd app-next && pnpm install && pnpm dev --host 0.0.0.0`.

To run every check in it:

```bash
docker run --rm -v "$PWD:/workspace" -w /workspace \
  ghcr.io/thehaseebahmed/gots-dev:latest bash .github/scripts/checks.sh all
```

## Send your change

1. Fork the repository, and make a branch.
2. Keep to one change per pull request. For something big, open an issue first, so nobody works for nothing.
3. Write commit messages as [Conventional Commits](https://www.conventionalcommits.org): a type, a colon, and what it does.

   ```text
   fix(chat): keep the draft when the host goes offline
   ```

   Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`. Keep the first line under 72 characters.
4. Open the pull request and fill in the template. For anything you can see, add pictures on a phone and a tablet, in light and dark.
5. Wait for the checks. They have to pass.

If a command refuses because of `docs/plans/`, move your notes to `.scratch/`. Plans don't go in the repository.

## Change these docs

The wiki is plain text files in [`docs/wiki`](https://github.com/thehaseebahmed/hermesgots/tree/main/docs/wiki). The website shows the same files, so a page is only written once.

- To add a page, add the file and list it in `docs/wiki/README.md`. The website takes its menu from that list.
- `pnpm build` in `website/` stops if a link goes nowhere or a page isn't on the list.
- Write for someone who has never used Hermes. Say what to do, how to tell it worked, and what to do when it didn't.
- Put each fact on one page, and link to it from the others.
