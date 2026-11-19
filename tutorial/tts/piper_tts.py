#!/usr/bin/env python3
"""Local dev tool: renders narration beats with Piper (backup engine, stock voice, no cloning).

    tutorial/.venv/bin/python tutorial/tts/piper_tts.py jobs.json --voice no_NO-talesyntese-medium

Same jobs.json contract and output as chatterbox_tts.py: 16-bit mono WAV at --rate (default 48000;
Piper itself speaks at 22.05 kHz, ffmpeg resamples). Voices live in tutorial/.venv/piper-voices/
(tutorial/tts/install.sh --piper). Never shipped with the app.
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile
import time
import wave


def log(msg):
    print(msg, file=sys.stderr, flush=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('jobs')
    ap.add_argument('--voice', default='no_NO-talesyntese-medium')
    ap.add_argument('--voices-dir', default=os.path.join(os.path.dirname(__file__), '..', '.venv', 'piper-voices'))
    ap.add_argument('--rate', type=int, default=48000)
    ap.add_argument('--length-scale', type=float, default=1.0, help='>1 slower, <1 faster (default 1.0)')
    ap.add_argument('--force', action='store_true')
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
    onnx = os.path.join(args.voices_dir, args.voice + '.onnx')
    if not os.path.isfile(onnx):
        log(f'voice not found: {onnx} (run tutorial/tts/install.sh --piper)')
        return 2
    try:
        from piper import PiperVoice
    except ImportError as e:
        log(f'piper is not installed in this interpreter ({e}); run tutorial/tts/install.sh --piper')
        return 3

    voice = PiperVoice.load(onnx)
    log(f'piper voice {args.voice} ready; {len(todo)} beat(s) to render')
    for n, job in enumerate(todo, 1):
        t1 = time.time()
        with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
            tmp_path = tmp.name
        with wave.open(tmp_path, 'wb') as wf:
            if hasattr(voice, 'synthesize_wav'):
                from piper import SynthesisConfig
                voice.synthesize_wav(job['text'].strip(), wf, syn_config=SynthesisConfig(length_scale=args.length_scale))
            else:
                voice.synthesize(job['text'].strip(), wf, length_scale=args.length_scale)
        os.makedirs(os.path.dirname(os.path.abspath(job['out'])), exist_ok=True)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp_path, '-af', 'adelay=150|150,apad=pad_dur=0.15',
                        '-ar', str(args.rate), '-ac', '1', '-sample_fmt', 's16', job['out']], check=True)
        os.unlink(tmp_path)
        with wave.open(job['out'], 'rb') as out:
            seconds = out.getnframes() / out.getframerate()
        log(f'[{n}/{len(todo)}] {seconds:.1f} s of speech in {time.time() - t1:.1f} s: {job["out"]}')
        print(json.dumps({'out': job['out'], 'seconds': round(seconds, 2), 'render_s': round(time.time() - t1, 1)}), flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
