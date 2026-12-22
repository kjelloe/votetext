#!/usr/bin/env node
'use strict';

// Writes src/studio/beats.json: every narrated beat of every scenario and language, with the take file name the
// recorder expects (tutorial/lib/tts.js recordedFile). The voice studio page (src/studio/) reads this file on
// the server, where specs/ and tutorial/ are not deployed. Run after a script change: npm run studio:beats
// (tests/unit.test.js fails while the file is stale).

const fs = require('fs');
const path = require('path');
const { parseChapters } = require('../tutorial/lib/script');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'src', 'studio', 'beats.json');
const LANGS = ['no', 'en'];
const HOWTO_CHAPTERS = [6];

function scenarios() {
    return fs.readdirSync(path.join(ROOT, 'tutorial', 'scenarios')).filter(f => f.endsWith('.js')).sort()
        .map(f => require(path.join(ROOT, 'tutorial', 'scenarios', f)));
}

function buildBeats() {
    const out = { howto: HOWTO_CHAPTERS, scenarios: {} };
    for (const sc of scenarios()) {
        out.scenarios[sc.name] = { outDir: sc.outDir || '', langs: {} };
        for (const lang of LANGS) {
            out.scenarios[sc.name].langs[lang] = parseChapters(lang, sc.scripts).map(ch => ({
                number: ch.number,
                title: ch.title,
                beats: ch.beats.filter(b => b.text).map(b => ({
                    index: b.index,
                    file: `ch${String(ch.number).padStart(2, '0')}-${b.index}.wav`,
                    cue: b.cue,
                    text: b.text,
                    words: b.text.split(/\s+/).filter(Boolean).length,
                })),
            }));
        }
    }
    return out;
}

function render() { return JSON.stringify(buildBeats(), null, 2) + '\n'; }

if (require.main === module) {
    fs.writeFileSync(OUT, render());
    const b = buildBeats();
    const n = Object.values(b.scenarios).reduce((s, sc) => s + sc.langs.no.reduce((t, ch) => t + ch.beats.length, 0), 0);
    console.log(`${path.relative(process.cwd(), OUT)}: ${Object.keys(b.scenarios).join(', ')} — ${n} Norwegian beats`);
}

module.exports = { buildBeats, render, OUT };
