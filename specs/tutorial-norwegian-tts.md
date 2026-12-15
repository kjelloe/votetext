# Norwegian narration by synthesis — Chatterbox Multilingual, Piper as backup (plan, 2026-11-19)

Decision 2026-11-19 (owner): instead of recording the ~51 Norwegian takes by hand or building the voice-over
service (`specs/voiceover-service.md`), synthesise them. Primary: **Chatterbox Multilingual** (Resemble AI,
MIT), which clones the owner's voice from one short Norwegian clip and speaks Norwegian. Backup: **Piper**
with the Norwegian Bokmål `talesyntese` voice (no cloning, one stock voice, tiny and fast).

Nothing changes for the toolkit's output: both engines end up as `tutorial/out/<scenario>/audio/no/chNN-<beat>.wav`
files, exactly what a hand recording would be, so chapter timing, subtitles, markers and publishing are untouched.
A hand-recorded take still wins over synthesis for any beat.

## Why these two

| | Chatterbox Multilingual | Piper (`no_NO-talesyntese-medium`) |
|---|---|---|
| Norwegian | yes (23-language model, `language_id="no"`) | yes, Bokmål, Språkbanken data |
| Voice | cloned from a 10–20 s clip of the owner | one stock male voice |
| Runs on | PyTorch, CPU or GPU; ~0.5 B parameters | ONNX, CPU, 63 MB |
| Speed on this laptop | CPU: tens of seconds per beat; the MX550 (2 GB) is too small to help | real time or faster |
| Output | 24 kHz mono | 22.05 kHz mono |
| Licence | MIT, audio carries an inaudible watermark | MIT (voice: see its model card) |
| Risk | Norwegian prosody/pronunciation quality unknown until heard; English UI words inside Norwegian sentences | robotic timbre |

Kokoro (the English engine) stays for English: it has no Norwegian and no released training pipeline. Whisper is
speech-to-text and plays no part except, optionally, as a checker (see *Later*).

## Measured 2026-11-19 (first real run, stock voice, chapter 6 of Oslo)

`tutorial/tts/install.sh` built the environment on Python 3.10 without complaint (Torch 2.6.0+cpu,
chatterbox-tts 0.1.7, 1.8 GB). The first `preview.js` run loaded the model in 16.5 minutes (download included;
a warm load is a fraction of that) and rendered the five beats in **5½ to 8½ minutes each** on the CPU,
8–11 s of speech per beat, 48 kHz mono as intended. Two beats logged Chatterbox's "forcing EOS, token
repetition" warning, which can mean a stuttered or clipped ending — listening decides. The files to listen to:
`tutorial/out/tts-preview/oslo-no-ch06-chatterbox/beat-1.wav` … `beat-5.wav`.

Consequence: a full Oslo video (≈ 51 beats) is **about 5–6 hours of unattended CPU time**, acceptable once,
not for iterating. Ways down, in order of promise: try `--device cuda` on the MX550 (2 GB VRAM; it may run
out of memory, costs nothing to try), render only changed beats (the cache does that already), or a rented
GPU hour for the full set. Piper renders the same chapter in seconds, which is the other reason it stays the
backup.

## Rendering on the RTX 4090 machine (added 2026-11-19)

`node tutorial/tts/export-jobs.js --scenario oslo --lang no --ref tutorial/voices/no-owner.wav` packs the
render scripts, the 51 beats as text, the clip and a `RUN.md` into `tutorial/out/tts-pack/oslo-no.tar.gz`
(12 KB plus the clip; no VoteText code). On the other machine, **Ubuntu under WSL2 is the easiest route**:
the same `install.sh --cuda` runs unchanged, and CUDA inside WSL2 needs only the Windows NVIDIA driver (no
CUDA toolkit; the Torch wheel brings its own runtime). Unpack on the Linux side (`~/`, not `/mnt/c/`, which
is slow), run `./install.sh --cuda`, then the one render command from `RUN.md` with `--device cuda`; a 4090
renders a beat in seconds, the whole video in a few minutes. `nvidia-smi` inside WSL must list the card
first; if it does not, the Windows driver is too old. Native Windows works too (`install.ps1 -Cuda`,
PowerShell) but gains nothing over WSL2.

Back on the laptop, `--import <folder or .tar.gz>` copies the result into `tutorial/out/oslo/audio/no/` as
`chNN-<beat>.wav`, which is what a hand recording is, so the toolkit needs no engine flag at all: a recorded
take always wins. Each take gets a `.txt` sidecar with the text it was rendered from, and the next export
lists only beats whose text changed or that have no take. This makes Step 4 (the `--engine` integration)
unnecessary for the GPU path; it stays in the plan only for the CPU-on-laptop case.

## Laptop facts that shape the plan

WSL2, Python 3.10.12, 16 cores, 15 GB RAM, GeForce MX550 (2 GB, not enough VRAM for Chatterbox; CPU rendering
is fine for 51 short beats), ffmpeg 4.4 present. Nothing is installed globally: everything below lives in a
virtual environment under `tutorial/.venv/` (gitignored), created by the owner once.

## Step 1 — the reference clip (owner, 10 minutes)

One WAV, 10–20 seconds, mono, 24 kHz or 48 kHz, of the owner reading **one of the Oslo beats in Norwegian** in
the tone the video should have (calm, explanatory). Quiet room, same microphone as any hand takes later, no
music, no long pauses. A clip in the target language is what Resemble recommends for the best result.

Save it as `tutorial/voices/no-owner.wav` (the folder is gitignored: a voice sample is personal data and
never enters the repo). Chapter 6's first beat is a good text; `npm run tutorial -- 6 --scenario oslo --lang no --list-beats`
prints it.

## Step 2 — the environment (owner runs, I write the commands into `tutorial/tts/README.md`)

```bash
python3 -m venv tutorial/.venv && tutorial/.venv/bin/pip install --upgrade pip
```

```bash
tutorial/.venv/bin/pip install chatterbox-tts
```

`chatterbox-tts` pulls PyTorch; on WSL without a usable GPU the CPU wheel is the right one, so if the default
install drags in CUDA builds (several GB), reinstall Torch from the CPU index first and then the package. If
the package refuses Python 3.10 (its docs recommend 3.11), the fallback is a 3.11 interpreter via `uv` or
`deadsnakes`, which I will ask about before suggesting, since that is a global install.

The model weights (about 2 GB) download from Hugging Face into the user cache on the first run.

## Step 3 — the render script (me, `tutorial/tts/chatterbox_tts.py`, ≈ 80 lines)

One process renders many beats, because loading the model costs more than rendering a beat:

```
tutorial/.venv/bin/python tutorial/tts/chatterbox_tts.py --ref tutorial/voices/no-owner.wav --lang no --rate 48000 jobs.json
```

`jobs.json` is `[{ "text": "...", "out": "tutorial/out/oslo/audio/no/chatterbox-<hash>.wav" }, …]`, written by the
toolkit. The script loads `ChatterboxMultilingualTTS.from_pretrained(device="cpu")`, calls
`generate(text, language_id="no", audio_prompt_path=ref, cfg_weight=…, exaggeration=…)` per job, resamples
24 kHz → `--rate` with torchaudio, peak-normalises, writes 16-bit mono WAV, and prints one JSON line per file
(path, seconds) so the toolkit can log progress. `--rate 48000` keeps the toolkit's one-rate-per-video rule even
when the owner later replaces single beats with 48 kHz hand recordings.

Two knobs matter and are exposed as flags with defaults chosen in the test run: `exaggeration` (0.3–0.5 for a
narrator) and `cfg_weight` (0.5 default; the docs say 0 reduces accent transfer when the clip's language and
the text's language differ, which is not our case).

## Step 4 — toolkit integration (me, `tutorial/lib/tts.js` + `tutorial/record.js`, ≈ 60 lines)

- A new flag `--engine kokoro|chatterbox|piper`, default per language: `en → kokoro`, `no → chatterbox`.
- `synthesise()` keeps its contract (recorded take first, cache second, render third). For Chatterbox the
  cache key is `chatterbox-<sha256(ref clip bytes + text)[:16]>.wav`, so a new reference clip re-renders
  everything and a changed sentence re-renders one beat, exactly like Kokoro's `<voice>-<hash>.wav`.
- Beats that miss the cache are collected into one `jobs.json` and rendered in one child process
  (`child_process.spawn` of the venv's Python; stderr streamed to the toolkit's log); `--silent` and `--list-beats`
  never spawn it.
- `--ref <file>` overrides the clip (default `tutorial/voices/no-<default>.wav`, configurable in
  `tutorial/record.js`), `--tts-rate` the output rate (default 48000).
- The run stops with a clear message when the venv or the clip is missing (same shape as today's "no Kokoro
  voice and no recorded take" error).
- `.gitignore`: `tutorial/.venv/`, `tutorial/voices/`.

## Step 5 — the test run (both, one evening)

```bash
npm run tutorial -- 6 --scenario oslo --lang no --engine chatterbox --burn
```

Five beats, a minute or two of CPU. The owner listens for: is it recognisably his voice, is the Norwegian
natural, how do the English interface words come out ("Propose", "Change status"), are numbers and the page
references read correctly. Adjust `exaggeration`/`cfg_weight`, re-render chapter 6, decide:

- good enough → Step 6;
- voice fine but a few words wrong → keep the engine and fix the script wording (the Norwegian scripts say "Forslagsknappen", never "Propose-knapp";
  spell out numbers), re-render only the changed beats;
- not good enough → Piper (below), same test run with `--engine piper`.

## Step 6 — the whole video (owner, mostly waiting)

```bash
npm run tutorial -- all --scenario oslo --lang no --engine chatterbox --burn
```

Roughly 51 beats × 20–40 s of CPU synthesis plus the usual fifteen minutes of screen recording. Then the
known path: `npm run tutorial:publish`, deploy, and the login page shows *Tutorial · Oslo (norsk)*. The garden
scenario gets the same treatment with `--scenario` dropped.

## Backup — Piper

```bash
tutorial/.venv/bin/pip install piper-tts
```

The voice lives in the `rhasspy/piper-voices` repository on Hugging Face under
`no/no_NO/talesyntese/medium/` (`no_NO-talesyntese-medium.onnx` + `.onnx.json`, 63 MB); `python -m piper.download_voices no_NO-talesyntese-medium`
fetches it into `tutorial/.venv/share/` or a given `--data-dir`. The render script gets a sibling
`tutorial/tts/piper_tts.py` with the same `jobs.json` interface (Piper writes 22.05 kHz; the script resamples
to `--rate`), and `--engine piper` selects it; cache key `piper-<voice>-<hash>.wav`. No reference clip, no
Torch; the whole Oslo video synthesises in under a minute.

## What is not in scope

- No engine runs in CI: `npm test` gets unit tests for engine selection, cache naming, the jobs file, the
  missing-venv error and the rate check with a stub script; synthesis itself is a local, owner-run step like
  Kokoro today.
- No fine-tuning, no training: cloning is zero-shot from the clip.
- The voice-over service stays designed, not built, unless the community route is wanted later.

## Effort and order

Me: half a day (script, integration, tests, docs). Owner: the clip (10 min), the venv (15 min plus download
time), listening (30 min), the full run (an hour of wall-clock, unattended). Order: clip and venv first, since
nothing can be judged before the chapter-6 render.

## Later, optional

Whisper (`faster-whisper`, CPU) can transcribe every rendered take and diff it against the script to catch
words the engine mangled, before anyone listens to twelve minutes of video. One script, same venv, only if
the test run shows mispronunciations worth hunting.

Sources: Chatterbox Multilingual ([model page](https://www.resemble.ai/learn/models/chatterbox-multilingual),
[README](https://cdn.jsdelivr.net/gh/resemble-ai/chatterbox@master/README.md)); Piper Norwegian voice
([rhasspy/piper-voices no_NO/talesyntese/medium](https://huggingface.co/rhasspy/piper-voices/tree/5fc01c2e94761ab2a335bd9384037bdd6e17baed/no/no_NO/talesyntese/medium));
Kokoro has no Norwegian and no training pipeline ([discussion](https://huggingface.co/hexgrad/Kokoro-82M/discussions/10)).
