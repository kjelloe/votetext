#!/usr/bin/env python3
"""Local dev tool: renders narration beats with Chatterbox Multilingual (Resemble AI, MIT).

    tutorial/.venv/bin/python tutorial/tts/chatterbox_tts.py jobs.json --ref tutorial/voices/no-owner.wav --lang no

jobs.json: [{"text": "...", "out": "path/to/file.wav"}, ...]. The model is loaded once; every job
becomes a 16-bit mono WAV at --rate (default 48000, the rate of hand-recorded takes). One JSON line
per finished file goes to stdout ({"out", "seconds", "render_s"}); progress and warnings to stderr.
Files that already exist are skipped unless --force. Never shipped with the app.
"""
import argparse
import contextlib
import json
import os
import sys
import time


def log(msg):
    print(msg, file=sys.stderr, flush=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('jobs', help='JSON file with [{text, out}], or - for stdin')
    ap.add_argument('--ref', help='reference clip (10-20 s WAV of the voice to clone); omitted = the model\'s stock voice')
    ap.add_argument('--lang', default='no', help='ISO 639-1 language of the text (default no)')
    ap.add_argument('--rate', type=int, default=48000, help='output sample rate (default 48000)')
    ap.add_argument('--device', default='cpu', help='cpu or cuda (default cpu)')
    ap.add_argument('--exaggeration', type=float, default=0.4, help='expressiveness 0-1 (default 0.4, calm narrator)')
    ap.add_argument('--cfg-weight', type=float, default=0.5, help='guidance weight (default 0.5; 0 reduces accent transfer)')
    ap.add_argument('--temperature', type=float, default=0.6)
    ap.add_argument('--seed', type=int, default=1, help='fixed seed so a re-render of the same text sounds the same')
    ap.add_argument('--force', action='store_true', help='re-render files that exist')
    args = ap.parse_args()

    jobs = json.load(sys.stdin if args.jobs == '-' else open(args.jobs, encoding='utf-8'))
    base = os.getcwd() if args.jobs == '-' else os.path.dirname(os.path.abspath(args.jobs))
    for j in jobs:
        if not os.path.isabs(j['out']):
            j['out'] = os.path.join(base, j['out'])
    todo = [j for j in jobs if args.force or not os.path.exists(j['out'])]
    if not todo:
        log('nothing to render')
        return 0
    if args.ref and not os.path.isfile(args.ref):
        log(f'reference clip not found: {args.ref}')
        return 2

    try:
        import torch
        import torchaudio
        from chatterbox.mtl_tts import ChatterboxMultilingualTTS
    except ImportError as e:
        log(f'chatterbox is not installed in this interpreter ({e}); run tutorial/tts/install.sh')
        return 3

    torch.set_num_threads(max(1, os.cpu_count() or 1))
    log(f'loading Chatterbox Multilingual on {args.device} (first run downloads the model)')
    t0 = time.time()
    # The libraries print to stdout (the watermarker announces itself); stdout is reserved for JSON lines
    with contextlib.redirect_stdout(sys.stderr):
        model = ChatterboxMultilingualTTS.from_pretrained(device=args.device)
    log(f'model ready in {time.time() - t0:.0f} s; {len(todo)} beat(s) to render, voice: {args.ref or "stock"}')

    for n, job in enumerate(todo, 1):
        text = job['text'].strip()
        t1 = time.time()
        torch.manual_seed(args.seed)
        kwargs = dict(language_id=args.lang, exaggeration=args.exaggeration, cfg_weight=args.cfg_weight, temperature=args.temperature)
        if args.ref:
            kwargs['audio_prompt_path'] = args.ref
        with contextlib.redirect_stdout(sys.stderr):
            wav = model.generate(text, **kwargs)
        if wav.dim() == 1:
            wav = wav.unsqueeze(0)
        wav = wav[:1].to(torch.float32).cpu()
        if model.sr != args.rate:
            wav = torchaudio.functional.resample(wav, model.sr, args.rate)
        peak = float(wav.abs().max()) or 1.0
        wav = wav * (0.9 / peak) if peak > 0.9 else wav
        pad = torch.zeros(1, int(args.rate * 0.15))
        wav = torch.cat([pad, wav, pad], dim=1)
        os.makedirs(os.path.dirname(os.path.abspath(job['out'])), exist_ok=True)
        torchaudio.save(job['out'], wav, args.rate, encoding='PCM_S', bits_per_sample=16)
        seconds = wav.shape[1] / args.rate
        log(f'[{n}/{len(todo)}] {seconds:.1f} s of speech in {time.time() - t1:.0f} s: {job["out"]}')
        print(json.dumps({'out': job['out'], 'seconds': round(seconds, 2), 'render_s': round(time.time() - t1, 1)}), flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
