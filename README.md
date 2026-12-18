# WednesdayAI skills

Optional skills for [WednesdayAI](https://github.com/ExpansionX/WednesdayAI-core) agents,
mostly wrappers for personal command-line tools (1Password, Apple Notes, Hue, Sonos, Spotify,
Whisper and more).

## Install a skill

```bash
wednesdayai skills install <id>
```

WednesdayAI checks every download: the tarball must match the sha256 pinned in
[`catalog.json`](catalog.json), and its provenance must be signed by this repository's release
workflow on `main`. Run `wednesdayai skills --help` for the other commands.

Most skills also need their command-line tool. `wednesdayai skills check` lists what is missing.

## Contribute

See [AGENTS.md](AGENTS.md) for the layout, checks and release flow. Report problems at
hello@expansionx.com.au.

The skills started in upstream OpenClaw and keep its MIT license ([LICENSE](LICENSE)).
