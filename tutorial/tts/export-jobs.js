#!/usr/bin/env node
'use strict';
// Local dev tool: packs everything a stronger machine needs to render a scenario's narration, and
// imports the result. The rendered files are named like recorded takes (chNN-<beat>.wav), so the
// toolkit uses them as they are: no --engine flag, no cache, a recorded take always wins.
//
//   node tutorial/tts/export-jobs.js --scenario oslo [--lang no] [--ref tutorial/voices/no-owner.wav] [--all]
//       → tutorial/out/tts-pack/<scenario>-<lang>/  (tts scripts, jobs.json, voices/, empty out/) + a .tar.gz next to it
//         Only beats without a take, or whose text changed since the take was rendered, are listed; --all lists every beat.
//   node tutorial/tts/export-jobs.js --scenario oslo [--lang no] --import <dir-or-tar.gz>
//       → copies out/chNN-<beat>.wav (+ .txt sidecar with the text it was rendered from) into tutorial/out/<scenario>/audio/<lang>/
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chapterBeats } = require('../lib/script');
const { loadScenario } = require('../lib/seed');
const { recordedFile } = require('../lib/tts');

const ROOT = path.join(__dirname, '..');
const CHAPTER_FILE = /^ch(\d{2})-.*\.js$/;
const chapters = () => fs.readdirSync(path.join(ROOT, 'chapters')).map(f => f.match(CHAPTER_FILE)).filter(Boolean).map(m => parseInt(m[1])).sort((a, b) => a - b);

function parseArgs(argv) {
    const a = { scenario: 'garden', lang: 'no', ref: '', all: false, import: '' };
    for (let i = 0; i < argv.length; i++) {
        const v = argv[i];
        if (v === '--scenario') a.scenario = argv[++i];
        else if (v === '--lang') a.lang = argv[++i];
        else if (v === '--ref') a.ref = argv[++i];
        else if (v === '--all') a.all = true;
        else if (v === '--import') a.import = argv[++i];
        else throw new Error(`unknown option ${v}`);
    }
    return a;
}

function beatsOf(scenario, lang) {
    const out = [];
    for (const n of chapters()) {
        const script = chapterBeats(lang, n, scenario.scripts);
        for (const b of script.beats) if (b.text) out.push({ chapter: n, index: b.index, text: b.text, name: path.basename(recordedFile('', lang, n, b.index), '.wav') });
    }
    return out;
}

function exportPack(args) {
    const scenario = loadScenario(args.scenario);
    const audioDir = path.join(ROOT, 'out', scenario.outDir || '', 'audio', args.lang);
    const beats = beatsOf(scenario, args.lang);
    const jobs = beats.filter(b => {
        if (args.all) return true;
        const take = recordedFile(path.join(ROOT, 'out', scenario.outDir || ''), args.lang, b.chapter, b.index);
        const sidecar = take.replace(/\.wav$/, '.txt');
        if (!fs.existsSync(take)) return true;
        return fs.existsSync(sidecar) && fs.readFileSync(sidecar, 'utf8').trim() !== b.text.trim();
    }).map(b => ({ name: b.name, text: b.text, out: `out/${b.name}.wav` }));

    const packDir = path.join(ROOT, 'out', 'tts-pack', `${args.scenario}-${args.lang}`);
    fs.rmSync(packDir, { recursive: true, force: true });
    fs.mkdirSync(path.join(packDir, 'out'), { recursive: true });
    fs.mkdirSync(path.join(packDir, 'voices'), { recursive: true });
    for (const f of ['install.sh', 'install.ps1', 'chatterbox_tts.py', 'piper_tts.py', 'README.md']) fs.copyFileSync(path.join(__dirname, f), path.join(packDir, f));
    fs.writeFileSync(path.join(packDir, 'jobs.json'), JSON.stringify(jobs, null, 2));
    let refNote = 'no reference clip packed: pass --ref, or copy the clip into voices/ on the other machine';
    if (args.ref) {
        if (!fs.existsSync(args.ref)) throw new Error(`reference clip not found: ${args.ref}`);
        fs.copyFileSync(args.ref, path.join(packDir, 'voices', path.basename(args.ref)));
        refNote = `reference clip: voices/${path.basename(args.ref)}`;
    }
    const refArg = args.ref ? `--ref voices/${path.basename(args.ref)} ` : '';
    fs.writeFileSync(path.join(packDir, 'RUN.md'), `# Render ${args.scenario} (${args.lang}) on this machine

${jobs.length} beat(s) to render (${beats.length} in the script). ${refNote}.

Linux / WSL2 with an NVIDIA driver:

    ./install.sh --cuda
    .venv/bin/python chatterbox_tts.py jobs.json ${refArg}--lang ${args.lang} --device cuda

Windows PowerShell (NVIDIA driver installed, Python 3.10+ from python.org):

    .\\install.ps1 -Cuda
    .\\.venv\\Scripts\\python chatterbox_tts.py jobs.json ${refArg}--lang ${args.lang} --device cuda

Without a GPU drop --device cuda (and --cuda / -Cuda): the CPU path works, 5-8 minutes per beat.
Then copy this whole folder (or just out/) back and import it on the laptop:

    node tutorial/tts/export-jobs.js --scenario ${args.scenario} --lang ${args.lang} --import <this folder>
`);
    const tar = `${packDir}.tar.gz`;
    execFileSync('tar', ['-czf', tar, '-C', path.dirname(packDir), path.basename(packDir)]);
    console.log(`${jobs.length} of ${beats.length} beat(s) to render → ${path.relative(process.cwd(), packDir)}/ and ${path.relative(process.cwd(), tar)}`);
    console.log(refNote);
    if (!jobs.length) console.log('every beat already has a take with unchanged text; use --all to re-render everything');
}

function importPack(args) {
    const scenario = loadScenario(args.scenario);
    let dir = args.import;
    if (/\.tar\.gz$/.test(dir)) {
        const tmp = fs.mkdtempSync(path.join(ROOT, 'out', 'tts-import-'));
        execFileSync('tar', ['-xzf', dir, '-C', tmp]);
        dir = path.join(tmp, fs.readdirSync(tmp)[0]);
    }
    const jobs = JSON.parse(fs.readFileSync(path.join(dir, 'jobs.json'), 'utf8'));
    const audioDir = path.join(ROOT, 'out', scenario.outDir || '', 'audio', args.lang);
    fs.mkdirSync(audioDir, { recursive: true });
    let n = 0; const missing = [];
    for (const j of jobs) {
        const src = path.join(dir, j.out);
        if (!fs.existsSync(src)) { missing.push(j.name); continue; }
        fs.copyFileSync(src, path.join(audioDir, `${j.name}.wav`));
        fs.writeFileSync(path.join(audioDir, `${j.name}.txt`), j.text + '\n');
        n++;
    }
    console.log(`${n} take(s) imported into ${path.relative(process.cwd(), audioDir)}/`);
    if (missing.length) console.log(`not rendered: ${missing.join(', ')}`);
    console.log(`next: npm run tutorial -- all --scenario ${args.scenario} --lang ${args.lang} --list-beats   (every beat should read "(recorded)")`);
}

const args = parseArgs(process.argv.slice(2));
if (args.import) importPack(args); else exportPack(args);
