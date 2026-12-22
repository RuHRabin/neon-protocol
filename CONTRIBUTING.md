# Contributing

Thank you for wanting to help. Bug reports, benchmark numbers, better wording, new NeonOS options and code are all welcome.

## Without writing code

- **Something is broken:** open a *bug report*. On the title screen, **System check** → **Copy report** collects the technical part.
- **How it runs on your computer:** pause menu → **Run benchmark** → **Copy report**, then paste it into an issue. Slow computers are the most useful ones.
- **A command behaves differently from a real Linux terminal:** say what you typed, what NeonOS printed and what a real terminal prints.
- **A hint or an explanation confused you:** that is a bug too.

## With code

```bash
npm ci
npm run dev                     # http://localhost:5173
npm run typecheck && npm run lint && npm test
npm run smoke                   # plays the built game in Chrome; run npm run build first
```

Start with [DEVELOPMENT](docs/DEVELOPMENT.md): it shows where things are and how to add a command, a mission or a place.

1. **For anything bigger than a small fix, open an issue first,** so nobody does work twice or builds something that doesn't fit.
2. Fork the repository, make a branch, and keep one pull request to one subject.
3. Add a test for what you change. A new command or option also needs recorded output from the real tool ([COMMANDS](docs/COMMANDS.md)).
4. Look at the game after a visual change, on **Low** as well as **Medium**, and put a screenshot in the pull request.

## Rules the project keeps

- **NeonOS is only a simulation.** Nothing in `src/sim/` may run real commands, read real files or use the network. Lint and a test check it.
- **It teaches real Linux.** Output and errors match the real tools. Differences that are meant are listed in [COMMANDS](docs/COMMANDS.md).
- **Missions look at the result, never at the typed command.** Any correct way to solve one counts.
- **Weak computers come first.** The game has to stay playable with 4 GB of memory and integrated graphics. The Low preset may look plainer, but it
  never loses story, controls or information.
- **No tracking and no outside servers.**
- **Plain language.** Many players are learning Linux and reading English as a second language.

## Assets

Only **CC0, CC-BY, OFL and MIT-style** licences. Name the author, the source and the licence in [CREDITS](docs/CREDITS.md). Nothing NonCommercial,
NoDerivatives, unclear, or taken from other games.

## Licence of your contribution

The project is under the [MIT licence](LICENSE). By opening a pull request you agree that your contribution is under the same licence, and you confirm that you may give it.

Everyone here follows the [code of conduct](CODE_OF_CONDUCT.md).
