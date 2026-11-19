# tutorial/tts — Norwegian narration engines (local dev tools)

Everything here runs on the developer's laptop only. `scripts/deploy.sh` ships `src/`, `public/` and
`scripts/`, so none of this reaches the VoteText server. The plan and the reasoning:
`specs/tutorial-norwegian-tts.md`.

| File | What |
|---|---|
| `install.sh` | creates `tutorial/.venv/` (gitignored) and installs `chatterbox-tts` with the CPU build of Torch; `--piper` adds Piper and the Norwegian Bokmål voice; `--check` reports what is installed |
| `chatterbox_tts.py` | renders a `jobs.json` list of beats with Chatterbox Multilingual, cloning the voice in `--ref` (or the stock voice), 16-bit mono WAV at `--rate` (48 kHz) |
| `piper_tts.py` | the same contract with Piper's `no_NO-talesyntese-medium` voice (backup engine) |
| `preview.js` | renders one chapter of a scenario into `tutorial/out/tts-preview/` so the voice can be judged |

```bash
npm run tutorial:tts-install
```

```bash
npm run tutorial:tts-preview -- --scenario oslo --chapter 6 --ref tutorial/voices/no-owner.wav
```

The reference clip (10–20 s of the owner reading one Norwegian beat, mono WAV) lives in
`tutorial/voices/`, gitignored. The first Chatterbox run downloads the model (about 2 GB) into
`~/.cache/huggingface`. Rendering is CPU-only on this laptop: expect tens of seconds per beat.

`jobs.json` contract, shared by both engines: `[{ "text": "…", "out": "path.wav" }, …]`; files that exist are
skipped unless `--force`; one JSON line per rendered file on stdout, progress on stderr.
