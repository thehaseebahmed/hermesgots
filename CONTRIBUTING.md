# Contributing to Gots

Thanks for helping! Bug reports, ideas, fixes to these docs and code are all welcome.

- **Found a bug, or have an idea?** [Open an issue](https://github.com/thehaseebahmed/hermesgots/issues), or ask on [Discord](https://discord.gg/ZfHdrEPVA) first.
- **Want to change something?** Run the app on your machine:

  ```bash
  cd app-next
  pnpm install
  pnpm dev
  ```

  [Development](docs/wiki/development.md) has the rest: a pretend host to test with, the checks to run, and how to send your change.
- **Looking for a file?** See [Where things live](docs/wiki/repo-map.md).

Before you open a pull request, from `app-next/`:

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

Use [Conventional Commits](https://www.conventionalcommits.org) for messages, such as `fix(chat): keep the draft when the host goes offline`, and fill in the pull request template.

Please be kind. Our [code of conduct](CODE_OF_CONDUCT.md) applies everywhere in this project.
