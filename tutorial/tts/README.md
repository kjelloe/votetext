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
| `export-jobs.js` | packs the scripts, the beats to render and the reference clip for a stronger machine (`tutorial/out/tts-pack/<scenario>-<lang>/` + `.tar.gz`), and imports the rendered takes back (`--import`) |
| `install.ps1` | the installer for a Windows machine (`-Cuda`, `-Piper`) |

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

## Rendering on a stronger machine (the RTX 4090 path)

On the laptop a beat takes 5–8 minutes on the CPU; a 4090 does it in seconds. The package contains no
VoteText code, only the scripts above, the beats as text and the reference clip:

```bash
node tutorial/tts/export-jobs.js --scenario oslo --lang no --ref tutorial/voices/no-owner.wav
```

Copy `tutorial/out/tts-pack/oslo-no.tar.gz` to the other machine, unpack, and follow its `RUN.md`
(`./install.sh --cuda` or `.\install.ps1 -Cuda`, then the one render command with `--device cuda`). Copy the
folder back and:

```bash
node tutorial/tts/export-jobs.js --scenario oslo --lang no --import /path/to/oslo-no
```

The takes land as `tutorial/out/oslo/audio/no/chNN-<beat>.wav`, which is exactly what a hand recording would
be, so `npm run tutorial -- all --scenario oslo --lang no --burn` uses them without any flag. A `.txt` sidecar
next to each take holds the text it was rendered from: a later export lists only beats whose text changed
or that have no take, so a script edit means one beat on the GPU, not fifty-one.
