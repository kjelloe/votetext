# Voice-over recording service — design (2026-11-18, not built)

Owner's question: *"Could we separately design a small recording service app alongside VoteText which I can
turn on/off from the terminal, to allow people in the community to provide voice-overs to VoteText videos?"*

This is the design. Nothing here is built; the work item is V.5 in `plan-update.md`.

## What it is for

The tutorial videos are narrated beat by beat (`specs/tutorial-norwegian-recording.md`): one WAV per narrated
beat, named `chNN-<beat>.wav`, mono, one sample rate per video. Today the owner records those takes alone.
The service lets invited community members record them in the browser, one beat at a time, with the text in
front of them; the owner listens, picks the best take per beat, and the tutorial toolkit builds the video from
the picks exactly as it does from the owner's own takes. No change to the toolkit, no change to VoteText.

## Shape

A second, independent Node process in `voiceover/` of this repo (same rules: CommonJS, Express, no build
step, no new dependency — Express and better-sqlite3 are already here, ffmpeg is already required by the
tutorial toolkit). It never touches the VoteText database or code; it reads the chapter scripts through
`tutorial/lib/script.js` and the scenario list through `tutorial/scenarios/`, so the beats it offers are the
beats the toolkit will ask for.

```
voiceover/
  server.js        Express app: token check, beat list, upload, review, picks (≈ 300 lines)
  public/          one page (vanilla JS): beat list, recorder, review (≈ 400 lines + CSS)
  data/            gitignored: takes/<scenario>/<lang>/chNN-<beat>/<name>-<time>.webm + meta.json
                   picks/<scenario>/<lang>/chNN-<beat>.wav  (converted, what the toolkit consumes)
  tokens.json      gitignored: { "<token>": { "name": "Kari", "role": "contributor" | "owner" } }
```

`npm run voiceover` starts it on port 3003 in the foreground; Ctrl-C stops it. That is the on/off switch when
it runs on the laptop. On the VM it is a second systemd unit, `votetext-voiceover`, started and stopped with
`systemctl` (see *Where it runs*).

## Where it runs — the one real decision

The browser gives microphone access only on HTTPS (or localhost), so "running it on the laptop" means
exposing it over HTTPS somehow. Three ways:

| Option | On/off from the terminal | HTTPS | Where the takes land | Cost |
|---|---|---|---|---|
| **A. Second unit on the VM**, nginx `location /voiceover/` proxying to port 3003 | `sudo systemctl start\|stop votetext-voiceover` (as `vtadmin`, or two more lines in the deploy user's sudoers) | the site's certificate | on the VM; one `rsync` pulls `picks/` to the laptop | one nginx block, one unit, `scripts/deploy.sh` ships `voiceover/` with the release (it is in the repo) |
| B. Laptop + SSH reverse tunnel to the VM (`ssh -R 3003:localhost:3003`), same nginx block | start/stop the tunnel and the process | the site's certificate | on the laptop, directly where the toolkit reads | nginx block as in A, plus the tunnel must stay up while people record |
| C. Laptop + Cloudflare Tunnel / Tailscale Funnel | start/stop the process | the tunnel's certificate | on the laptop | a third-party account and client; nothing on the VM |

**Recommended: A.** It is the only option where "on" does not depend on the laptop being awake, it reuses
the domain and certificate people already trust, and the hardened layout (B.2) gives it the same service user,
`ProtectSystem=strict` sandbox (with `ReadWritePaths=/opt/votetext/voiceover/data`) and sudo pattern. It
waits for B.2; running a second internet-facing process on the current full-sudo layout would double the
exposure the review just reduced.

## Pages

1. **Beat list** `/voiceover/?t=<token>` — scenario and language pickers (garden/oslo × no/en…), then every
   chapter with its beats: the text to read (first line), a status dot (no take · your take · picked), and
   the count of takes from others. The owner's own WAVs in `tutorial/out/` are not consulted here; the
   review page is where picks are made.
2. **Recorder** `/voiceover/beat?...` — the narration large and readable, the screen cue underneath in grey
   (so the reader knows what is happening on screen), a 3-2-1 countdown, **Record / Stop**, a level meter
   (`AnalyserNode`), playback of the take, **Use this take** (upload) or **Again**. Space toggles recording.
   `MediaRecorder` with `audio/webm;codecs=opus`, falling back to `audio/mp4` on Safari. Takes longer than
   60 s are refused before upload. Keyboard-only and phone layouts both work (the page is one column).
3. **Review** `/voiceover/review?t=<owner-token>` — per beat, every take with the contributor's name, a
   player, and a **Pick** button. Picking converts the take to the toolkit's format and writes it to
   `picks/<scenario>/<lang>/chNN-<beat>.wav`; picking another take overwrites it. A **Missing** filter lists
   beats without a pick, in the same order as `--list-beats`.

## Server rules

- Every request carries `?t=<token>` (or the `X-Voiceover-Token` header); unknown token → 404 for the whole
  app, so the service is invisible without a link. Tokens are random, one per person, handed out by the
  owner; `role: owner` unlocks review and picks. No accounts, no email, no VoteText session.
- Upload: `express.raw({ type: /^audio\//, limit: '12mb' })`; the server runs `ffprobe` on the file and
  refuses anything that is not audio, longer than 60 s, or not decodable. Per token: at most 5 takes per beat
  and 300 uploads per day. Files are written under a name the server makes (`<name>-<timestamp>.<ext>`),
  never the client's.
- Pick: `ffmpeg -i take -ac 1 -ar 48000 -sample_fmt s16 -af loudnorm=I=-18:TP=-2 chNN-<beat>.wav`, so every
  pick has the same rate, channel count and loudness and the toolkit's "one sample rate per video" rule is
  met by construction.
- Headers: its own `Content-Security-Policy` (`media-src 'self' blob:`, `script-src 'self'`), and
  `Permissions-Policy: microphone=(self)`. VoteText itself sends `microphone=()`; that is fine because the
  nginx location proxies to a different process whose responses carry their own headers.
- Nothing is deleted by the service; the owner prunes `data/takes/` by hand.

## Getting the picks into a video

```
rsync -a vtadmin@votetext.kjell.solutions:/opt/votetext/voiceover/data/picks/oslo/no/ tutorial/out/oslo/audio/no/
npm run tutorial -- all --scenario oslo --lang no --list-beats
npm run tutorial -- all --scenario oslo --lang no --burn
```

`--list-beats` then shows `(recorded)` next to every beat that has a pick and the missing ones remain the
owner's to record or to ask for.

## Tests

- `node:test`: the beat list for each scenario × language equals what `--list-beats` prints (same source);
  the token middleware (unknown → 404, contributor cannot review); upload validation against a generated
  2-second WAV and a text file renamed `.webm`; the pick conversion produces a mono 16-bit 48 kHz file that
  `tutorial/lib/wav.js` accepts.
- Playwright, Chromium only: `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream` records a
  take end to end, uploads it, and the review page lists it.
- `tests/deploy.test.js`: the unit file for `votetext-voiceover` in the hardened template parses and runs as
  `votetext`; the sudoers rules name it exactly.

## Effort and order

Medium: two to three days (server ≈ 300 lines, page ≈ 400 lines, unit + nginx block + sudoers lines, tests).
Order: after B.2 (hardened VM), before the Norwegian recording round if contributors are expected; otherwise
the owner records alone as the guide describes and the service waits.

## The cheap alternative

No service: share the printed take list (`npm run tutorial -- all --scenario oslo --lang no --list-beats`)
as a text file, let people record on their phones with any WAV recorder, and have them send the files named
as printed. The toolkit does not care who recorded a take. That covers one or two helpers; the service is for
a community of many, where naming, format and collection are the real work.
