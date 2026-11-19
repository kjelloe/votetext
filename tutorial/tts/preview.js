#!/usr/bin/env node
'use strict';
// Local dev tool: renders one chapter's narration with a synthesis engine so the voice can be
// judged before the toolkit uses it. Output: tutorial/out/tts-preview/<scenario>-<lang>-chNN-<engine>/
//
//   node tutorial/tts/preview.js --scenario oslo --chapter 6 [--lang no] [--engine chatterbox|piper]
//                                [--ref tutorial/voices/no-owner.wav] [--rate 48000] [--force] [-- extra python flags]
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { chapterBeats } = require('../lib/script');
const { loadScenario } = require('../lib/seed');

const ROOT = path.join(__dirname, '..');
const PY = path.join(ROOT, '.venv', 'bin', 'python');

function parseArgs(argv) {
    const a = { scenario: 'garden', chapter: 6, lang: 'no', engine: 'chatterbox', ref: '', rate: 48000, force: false, extra: [] };
    for (let i = 0; i < argv.length; i++) {
        const v = argv[i];
        if (v === '--') { a.extra = argv.slice(i + 1); break; }
        else if (v === '--scenario') a.scenario = argv[++i];
        else if (v === '--chapter') a.chapter = parseInt(argv[++i]);
        else if (v === '--lang') a.lang = argv[++i];
        else if (v === '--engine') a.engine = argv[++i];
        else if (v === '--ref') a.ref = argv[++i];
        else if (v === '--rate') a.rate = parseInt(argv[++i]);
        else if (v === '--force') a.force = true;
        else throw new Error(`unknown option ${v}`);
    }
    if (!['chatterbox', 'piper'].includes(a.engine)) throw new Error('--engine must be chatterbox or piper');
    return a;
}

function main() {
    const args = parseArgs(process.argv.slice(2));
    if (!fs.existsSync(PY)) { console.error(`No virtual environment at ${PY} — run tutorial/tts/install.sh`); process.exit(1); }
    const scenario = loadScenario(args.scenario);
    const script = chapterBeats(args.lang, args.chapter, scenario.scripts);
    const beats = script.beats.filter(b => b.text);
    const dir = path.join(ROOT, 'out', 'tts-preview', `${args.scenario}-${args.lang}-ch${String(args.chapter).padStart(2, '0')}-${args.engine}`);
    fs.mkdirSync(dir, { recursive: true });
    const jobs = beats.map(b => ({ text: b.text, out: path.join(dir, `beat-${b.index}.wav`) }));
    const jobsFile = path.join(dir, 'jobs.json');
    fs.writeFileSync(jobsFile, JSON.stringify(jobs, null, 2));

    const py = path.join(__dirname, `${args.engine}_tts.py`);
    const flags = ['--rate', String(args.rate), ...(args.force ? ['--force'] : []), ...args.extra];
    if (args.engine === 'chatterbox') { flags.push('--lang', args.lang); if (args.ref) flags.push('--ref', args.ref); }
    console.log(`Chapter ${args.chapter} — ${script.title}: ${beats.length} beat(s) with ${args.engine}${args.ref ? ` cloning ${args.ref}` : ' (stock voice)'}`);
    console.log(`→ ${path.relative(process.cwd(), dir)}`);
    const t0 = Date.now();
    const child = spawn(PY, [py, jobsFile, ...flags], { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    child.stdout.on('data', d => { out += d; });
    child.on('close', code => {
        const done = out.split('\n').filter(l => l.startsWith('{')).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
        const speech = done.reduce((s, d) => s + d.seconds, 0);
        console.log(`${done.length} file(s), ${speech.toFixed(1)} s of speech, ${((Date.now() - t0) / 1000).toFixed(0)} s wall-clock${code ? ` — python exited ${code}` : ''}`);
        for (const b of beats) {
            const f = path.join(dir, `beat-${b.index}.wav`);
            console.log(`\n${fs.existsSync(f) ? path.relative(process.cwd(), f) : '(missing)'}\n  ${b.text}`);
        }
        process.exit(code || 0);
    });
}

main();
