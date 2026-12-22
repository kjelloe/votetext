'use strict';

// Unit tests for the pure helpers in src/lib/text.js — no DB, no server.

const { test } = require('node:test');
const assert = require('node:assert');
const { applyVariantsToText, passesThreshold, VALID_THRESHOLDS, decideOutcomes, escapeHtml, importText, importPagedText, exportPagedText, maskName } = require('../src/lib/text');

// ── applyVariantsToText ───────────────────────────────────────────────────────

const TEXT = 'The quick brown fox jumps over the lazy dog';
//            0123456789012345678901234567890123456789012345
//                      1111111111222222222233333333334444

test('apply: replace in the middle', () => {
    const out = applyVariantsToText(TEXT, [
        { char_start: 4, char_end: 9, operation: 'replace', new_text: 'slow' },
    ]);
    assert.equal(out, 'The slow brown fox jumps over the lazy dog');
});

test('apply: insert (char_start === char_end)', () => {
    const out = applyVariantsToText(TEXT, [
        { char_start: 4, char_end: 4, operation: 'insert', new_text: 'very ' },
    ]);
    assert.equal(out, 'The very quick brown fox jumps over the lazy dog');
});

test('apply: delete removes the range and inserts nothing', () => {
    const out = applyVariantsToText(TEXT, [
        { char_start: 3, char_end: 9, operation: 'delete', new_text: 'ignored' },
    ]);
    assert.equal(out, 'The brown fox jumps over the lazy dog');
});

test('apply: multiple non-overlapping variants applied in offset order regardless of input order', () => {
    const out = applyVariantsToText(TEXT, [
        { char_start: 35, char_end: 39, operation: 'replace', new_text: 'sleepy' },
        { char_start: 4, char_end: 9, operation: 'replace', new_text: 'slow' },
    ]);
    assert.equal(out, 'The slow brown fox jumps over the sleepy dog');
});

test('apply: overlapping variant is skipped (first by char_start wins)', () => {
    const out = applyVariantsToText(TEXT, [
        { char_start: 4, char_end: 15, operation: 'replace', new_text: 'slow red' },
        { char_start: 10, char_end: 19, operation: 'replace', new_text: 'green cat' },
    ]);
    assert.equal(out, 'The slow red fox jumps over the lazy dog');
});

test('apply: adjacent ranges (end == next start) both apply', () => {
    const out = applyVariantsToText('abcdef', [
        { char_start: 0, char_end: 2, operation: 'replace', new_text: 'XX' },
        { char_start: 2, char_end: 4, operation: 'replace', new_text: 'YY' },
    ]);
    assert.equal(out, 'XXYYef');
});

test('apply: variant spanning to end of text', () => {
    const out = applyVariantsToText('abcdef', [
        { char_start: 3, char_end: 6, operation: 'replace', new_text: 'DEF' },
    ]);
    assert.equal(out, 'abcDEF');
});

test('apply: empty variant list returns original text', () => {
    assert.equal(applyVariantsToText(TEXT, []), TEXT);
});

test('apply: multi-line text keeps newlines outside the range', () => {
    const out = applyVariantsToText('line one\nline two\nline three', [
        { char_start: 9, char_end: 17, operation: 'replace', new_text: 'LINE 2' },
    ]);
    assert.equal(out, 'line one\nLINE 2\nline three');
});

// ── passesThreshold ───────────────────────────────────────────────────────────

test('threshold simple: yes > no passes, tie fails', () => {
    assert.equal(passesThreshold(2, 1, 5, 'simple'), true);
    assert.equal(passesThreshold(2, 2, 0, 'simple'), false);
    assert.equal(passesThreshold(1, 2, 0, 'simple'), false);
});

test('threshold simple: abstain does not count in the denominator', () => {
    assert.equal(passesThreshold(1, 0, 100, 'simple'), true);
});

test('threshold absolute: yes must exceed half of ALL votes incl. abstain', () => {
    assert.equal(passesThreshold(6, 2, 3, 'absolute'), true);   // 6 of 11
    assert.equal(passesThreshold(5, 2, 3, 'absolute'), false);  // exactly half of 10 → fail
    assert.equal(passesThreshold(6, 2, 4, 'absolute'), false);  // exactly half of 12 → fail
});

test('threshold two_thirds: exact boundary passes (>= two thirds)', () => {
    assert.equal(passesThreshold(8, 2, 2, 'two_thirds'), true);   // 8/12 = exactly 2/3
    assert.equal(passesThreshold(7, 2, 2, 'two_thirds'), false);  // 7/11 < 2/3
    assert.equal(passesThreshold(2, 1, 0, 'two_thirds'), true);   // 2/3 exact
});

test('threshold three_quarters: exact boundary passes (>= three quarters)', () => {
    assert.equal(passesThreshold(9, 2, 1, 'three_quarters'), true);   // 9/12 = exactly 3/4
    assert.equal(passesThreshold(8, 2, 1, 'three_quarters'), false);  // 8/11 < 3/4
    assert.equal(passesThreshold(3, 1, 0, 'three_quarters'), true);   // 3/4 exact
});

test('threshold: zero votes always fails, null/undefined treated as 0', () => {
    for (const t of VALID_THRESHOLDS) {
        assert.equal(passesThreshold(0, 0, 0, t), false, `${t} with no votes`);
        assert.equal(passesThreshold(null, null, null, t), false, `${t} with nulls`);
    }
    assert.equal(passesThreshold(undefined, undefined, undefined, 'simple'), false);
    assert.equal(passesThreshold(1, null, undefined, 'simple'), true);
});

test('threshold: unknown threshold falls back to simple majority', () => {
    assert.equal(passesThreshold(2, 1, 0, 'bogus'), true);
    assert.equal(passesThreshold(1, 1, 0, 'bogus'), false);
});

// ── importText ────────────────────────────────────────────────────────────────

test('import: char offsets are contiguous accounting for newlines', () => {
    const rows = importText('ab\ncde\n\nf', 30);
    assert.equal(rows.length, 4);
    assert.deepEqual(rows.map(r => [r.char_offset_start, r.char_offset_end]),
        [[0, 2], [3, 6], [7, 7], [8, 9]]);
    assert.deepEqual(rows.map(r => r.original_text), ['ab', 'cde', '', 'f']);
});

test('import: page numbers roll over at linesPerPage', () => {
    const rows = importText('a\nb\nc\nd\ne', 2);
    assert.deepEqual(rows.map(r => r.page_num), [1, 1, 2, 2, 3]);
    assert.deepEqual(rows.map(r => r.line_num), [1, 2, 3, 4, 5]);
});

test('import: round-trip — joining rows reproduces the original text', () => {
    const text = 'first line\n\nthird line\nlast';
    const rows = importText(text, 3);
    assert.equal(rows.map(r => r.original_text).join('\n'), text);
});

test('import + apply round-trip: offsets from import are valid apply targets', () => {
    const text = 'alpha\nbeta\ngamma';
    const rows = importText(text, 30);
    const beta = rows[1];
    const out = applyVariantsToText(text, [
        { char_start: beta.char_offset_start, char_end: beta.char_offset_end, operation: 'replace', new_text: 'BETA' },
    ]);
    assert.equal(out, 'alpha\nBETA\ngamma');
});

// ── applyVariantsToText tie-break ─────────────────────────────────────────────

test('apply: insert at the start of a replaced range survives regardless of input order', () => {
    const replace = { char_start: 4, char_end: 9, operation: 'replace', new_text: 'slow' };
    const insert = { char_start: 4, char_end: 4, operation: 'insert', new_text: 'very ' };
    assert.equal(applyVariantsToText(TEXT, [replace, insert]), 'The very slow brown fox jumps over the lazy dog');
    assert.equal(applyVariantsToText(TEXT, [insert, replace]), 'The very slow brown fox jumps over the lazy dog');
});

test('apply: an insert proposed over a selected range keeps the selected text', () => {
    const insert = { char_start: 4, char_end: 9, operation: 'insert', new_text: 'very ' };
    assert.equal(applyVariantsToText(TEXT, [insert]), 'The very quick brown fox jumps over the lazy dog');
    const later = { char_start: 6, char_end: 9, operation: 'replace', new_text: 'IET' };
    assert.equal(applyVariantsToText(TEXT, [insert, later]), 'The very quIET brown fox jumps over the lazy dog', 'the selected range is not consumed, so a later change inside it still applies');
});

// ── decideOutcomes ────────────────────────────────────────────────────────────

const V = (id, cs, ce, yes, no, extra = {}) => ({ id, char_start: cs, char_end: ce, final_yes: yes, final_no: no, final_abstain: 0, parent_variant_id: null, majority_threshold: null, ...extra });

test('outcomes: tallied roots pass or fail by the document threshold', () => {
    const r = decideOutcomes([V(1, 0, 5, 3, 1), V(2, 10, 15, 1, 3)], 'simple');
    assert.deepEqual(r.outcomes, { 1: 'approved', 2: 'rejected' });
    assert.deepEqual(r.untallied, []);
    assert.deepEqual(r.overlaps, []);
});

test('outcomes: per-proposal threshold overrides the document default', () => {
    const r = decideOutcomes([V(1, 0, 5, 6, 4, { majority_threshold: 'two_thirds' }), V(2, 10, 15, 6, 4)], 'simple');
    assert.deepEqual(r.outcomes, { 1: 'rejected', 2: 'approved' });
});

test('outcomes: child is not_applicable when its parent passes, voted when the parent fails', () => {
    const passed = decideOutcomes([V(1, 0, 5, 3, 1), V(2, 0, 5, 9, 0, { parent_variant_id: 1 })], 'simple');
    assert.deepEqual(passed.outcomes, { 1: 'approved', 2: 'not_applicable' });
    const failed = decideOutcomes([V(1, 0, 5, 1, 3), V(2, 0, 5, 9, 0, { parent_variant_id: 1 })], 'simple');
    assert.deepEqual(failed.outcomes, { 1: 'rejected', 2: 'approved' });
});

test('outcomes: proposals without a tally are reported, except children of a passed parent', () => {
    const r = decideOutcomes([
        V(1, 0, 5, 3, 1), V(2, 0, 5, null, null, { parent_variant_id: 1 }),
        V(3, 10, 15, null, null),
        V(4, 20, 25, 1, 3), V(5, 20, 25, null, null, { parent_variant_id: 4 }),
    ], 'simple');
    assert.deepEqual(r.untallied, [3, 5]);
    assert.equal(r.outcomes[2], 'not_applicable');
});

test('outcomes: overlapping passing proposals are reported; touching ranges and failed ones are not', () => {
    const r = decideOutcomes([V(1, 0, 10, 3, 1), V(2, 6, 16, 3, 1), V(3, 16, 20, 3, 1), V(4, 0, 30, 1, 3)], 'simple');
    assert.deepEqual(r.overlaps, [[1, 2]]);
});

test('outcomes: an insert inside a passing range overlaps it; an insert at its edge does not', () => {
    const inside = decideOutcomes([V(1, 0, 10, 3, 1), V(2, 5, 5, 3, 1)], 'simple');
    assert.deepEqual(inside.overlaps, [[1, 2]]);
    const edge = decideOutcomes([V(1, 0, 10, 3, 1), V(2, 10, 10, 3, 1), V(3, 0, 0, 3, 1)], 'simple');
    assert.deepEqual(edge.overlaps, []);
});

// ── maskName ──────────────────────────────────────────────────────────────────

test('maskName: first letter and five asterisks whatever the length; empty stays empty', () => {
    assert.equal(maskName('sverre sal'), 's*****');
    assert.equal(maskName('Ål'), 'Å*****');
    assert.equal(maskName('  Alice E2E  '), 'A*****');
    assert.equal(maskName(''), '');
    assert.equal(maskName(null), '');
    assert.equal(maskName(undefined), '');
});

// ── escapeHtml ────────────────────────────────────────────────────────────────

test('escapeHtml: neutralises markup and quotes, tolerates null', () => {
    assert.equal(escapeHtml('<a href="x" onclick=\'y\'>A&B</a>'), '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;A&amp;B&lt;/a&gt;');
    assert.equal(escapeHtml(null), '');
    assert.equal(escapeHtml(42), '42');
});

test('outcomes: an insert counts as a point at char_start, whatever range was selected', () => {
    const insert = V(1, 4, 9, 3, 1, { operation: 'insert' });
    assert.deepEqual(decideOutcomes([insert, V(2, 6, 12, 3, 1)], 'simple').overlaps, [], 'a replace inside the selected range does not conflict');
    assert.deepEqual(decideOutcomes([insert, V(2, 0, 12, 3, 1)], 'simple').overlaps, [[1, 2]], 'a replace that spans the insertion point does');
});

// ── importPagedText / exportPagedText ────────────────────────────────────────

const PAGED = [
    '*Page 1 - full screen picture*', '', '---', '*Page 2*', '', '## Innhold', '## Kapittel 1 ....', '', '---',
    '*Page 3*', '', '## 9.3 En by ....', '', '#   1  Kapittel 1: Mulighetenes by', '  2  Den handler om', '  3  ', '', '---',
    '*Page 4*', '', '##  4  2.1 Barnehagen', '  5  Fem', '  6  Seks', '',
].join('\n');

test('paged: pages keep the source number, unnumbered lines are skipped, headings keep their marker', () => {
    const r = importPagedText(PAGED);
    assert.equal(r.error, undefined);
    assert.equal(r.total_pages, 4);
    assert.equal(r.skipped_unnumbered, 3);
    assert.equal(r.renumbered, 0);
    assert.deepEqual(r.lines.map(l => [l.page_num, l.line_num, l.original_text]), [
        [3, 1, '# Kapittel 1: Mulighetenes by'], [3, 2, 'Den handler om'], [3, 3, ''],
        [4, 4, '## 2.1 Barnehagen'], [4, 5, 'Fem'], [4, 6, 'Seks'],
    ]);
    assert.equal(r.text, r.lines.map(l => l.original_text).join('\n'));
    assert.equal(r.lines[3].char_offset_start, r.text.indexOf('## 2.1'));
    assert.equal(r.lines[2].char_offset_start, r.lines[2].char_offset_end);
});

test('paged: keepUnnumbered puts title and contents lines on their pages and shifts the numbering', () => {
    const r = importPagedText(PAGED, { keepUnnumbered: true });
    assert.equal(r.lines.length, 9);
    assert.equal(r.skipped_unnumbered, 0);
    assert.deepEqual(r.lines.slice(0, 3).map(l => [l.page_num, l.line_num, l.original_text]), [[2, 1, '## Innhold'], [2, 2, '## Kapittel 1 ....'], [3, 3, '## 9.3 En by ....']]);
    assert.equal(r.renumbered, 9);
});

test('paged: refuses text without markers or without numbered lines; counts a numbering that does not start at 1', () => {
    assert.match(importPagedText('1  one\n2  two').error, /No page markers/);
    assert.match(importPagedText('*Page 1*\nplain text only').error, /No numbered lines/);
    assert.equal(importPagedText('*Page 1*\n5  five\n6  six').renumbered, 2);
    assert.equal(importPagedText('*Page 1*\r\n1  one\r\n2  two\r\n').lines[1].original_text, 'two');
});

test('paged: export → import round-trips lines, pages and offsets, including empty pages and empty lines', () => {
    const r = importPagedText(PAGED);
    const exported = exportPagedText(r.lines, r.total_pages);
    assert.match(exported, /^\*Page 1\*\n---\n\*Page 2\*\n---\n\*Page 3\*\n1  # Kapittel/);
    const again = importPagedText(exported);
    assert.deepEqual(again.lines, r.lines);
    assert.equal(again.total_pages, 4);
    assert.equal(again.text, r.text);
});

// ── Tutorial scripts (the [screen: …] cues are the beats of the scripted recording, plan-update.md § Phase V) ──

test('tutorial scripts: the [screen: …] cues are identical and in the same order in the EN and NO files', () => {
    const fs = require('fs');
    const path = require('path');
    const cues = f => fs.readFileSync(path.join(__dirname, '..', 'specs', f), 'utf8').split('\n').filter(l => /^\[screen: .*\]$/.test(l));
    const en = cues('tutorial-video-script.md');
    const no = cues('tutorial-video-script.no.md');
    assert.ok(en.length > 40, `expected the EN script to have its cues, found ${en.length}`);
    assert.deepStrictEqual(no, en, 'the Norwegian script must carry exactly the English [screen: …] cues, in the same order — one action script drives both recordings');
});

test('tutorial toolkit: every scenario parses to 14 chapters with one beat per cue, EN/NO parity, the same cue count per chapter across scenarios, and every action script matches', () => {
    const fs = require('fs');
    const path = require('path');
    const { parseChapters, plainText } = require('../tutorial/lib/script');
    const { loadScenario } = require('../tutorial/lib/seed');
    const dir = path.join(__dirname, '..', 'tutorial', 'chapters');
    const scenarios = fs.readdirSync(path.join(__dirname, '..', 'tutorial', 'scenarios')).filter(f => f.endsWith('.js')).map(f => loadScenario(f.replace(/\.js$/, '')));
    assert.ok(scenarios.map(s => s.name).includes('garden') && scenarios.map(s => s.name).includes('oslo'));
    const reference = parseChapters('en', loadScenario('garden').scripts);
    assert.equal(reference.length, 14);
    for (const sc of scenarios) {
        const en = parseChapters('en', sc.scripts), no = parseChapters('no', sc.scripts);
        assert.deepStrictEqual(no.map(c => [c.number, c.beats.length]), en.map(c => [c.number, c.beats.length]), `${sc.name}: NO must carry the EN cue count per chapter`);
        assert.deepStrictEqual(en.map(c => [c.number, c.beats.length]), reference.map(c => [c.number, c.beats.length]), `${sc.name}: one action script serves every scenario, so the cue count per chapter must match the garden script`);
        for (const c of en) {
            assert.ok(c.beats.length >= 1, `${sc.name} chapter ${c.number} has no cues`);
            c.beats.forEach((b, i) => assert.equal(b.index, i + 1));
            assert.ok(c.beats.filter(b => b.text).length >= 1, `${sc.name} chapter ${c.number} has no narration`);
            for (const b of [...c.beats, ...no.find(x => x.number === c.number).beats]) assert.ok(!/(^|\s)(---|\*\*\*)(\s|$)/.test(b.text), `${sc.name} chapter ${c.number} beat ${b.index}: a Markdown rule leaked into the narration`);
        }
        for (const key of ['inviteEmail', 'newUser', 'newDoc', 'readDoc', 'firstCard', 'jumpCard', 'jumpLine', 'discussCard', 'comment', 'commentMatch', 'propose', 'voteCard', 'shareCard', 'votingDoc', 'conflictA', 'conflictB', 'passedCard', 'thresholdCard', 'rootCard', 'resolvedDoc', 'modCard', 'modComment']) {
            assert.ok(sc.targets[key], `${sc.name}: targets.${key} missing`);
        }
        assert.deepStrictEqual(sc.documents.map(d => d.key), ['open', 'voting', 'final', 'resolved'], `${sc.name}: one document per lifecycle stage, keyed by stage`);
        assert.ok(sc.documents[0].variants.some(v => v.comments && v.comments.some(c => c.text.includes(sc.targets.modComment))), `${sc.name}: the moderation chapter needs its off-topic comment seeded`);
    }
    assert.equal(plainText('A **bold** word, *why* and `code` — then'), 'A bold word, why and code, then');
    for (const f of fs.readdirSync(dir)) {
        const mod = require(path.join(dir, f));
        const chapter = reference.find(c => c.number === mod.chapter);
        assert.ok(chapter, `${f}: chapter ${mod.chapter} is not in the script`);
        assert.equal(mod.beats.length, chapter.beats.length, `${f}: one action per [screen: …] cue`);
    }
});

test('tutorial toolkit: WAV round trip, narration laid onto the track at its beat offset, SRT and ASS timing, concat plan', () => {
    const fs = require('fs');
    const os = require('os');
    const path = require('path');
    const { writeWav, readWav, buildTrack } = require('../tutorial/lib/wav');
    const { writeSrt, writeAss } = require('../tutorial/lib/assemble');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-tutorial-'));
    const rate = 24000;
    const tone = new Float32Array(rate);
    for (let i = 0; i < rate; i++) tone[i] = 0.5;
    const clip = path.join(dir, 'clip.wav');
    writeWav(clip, tone, rate);
    const back = readWav(clip);
    assert.equal(back.rate, rate);
    assert.ok(Math.abs(back.duration - 1) < 1e-6);
    assert.ok(Math.abs(back.samples[10] - 0.5) < 1e-3);

    const timeline = [
        { beat: 1, cue: 'a', text: 'First sentence of the narration.', start: 500, end: 2000, audio: clip, duration: 1 },
        { beat: 2, cue: 'b', text: '', start: 2000, end: 2600, audio: null, duration: 0 },
    ];
    const track = readWav(buildTrack(timeline, 3000, path.join(dir, 'track.wav')));
    assert.equal(track.samples.length, 3 * rate);
    assert.ok(Math.abs(track.samples[Math.round(0.25 * rate)]) < 1e-3, 'silence before the beat');
    assert.ok(Math.abs(track.samples[Math.round(1.0 * rate)] - 0.5) < 1e-3, 'voice at the beat offset');
    assert.ok(Math.abs(track.samples[Math.round(2.5 * rate)]) < 1e-3, 'silence after it');

    const srt = fs.readFileSync(writeSrt(timeline, path.join(dir, 'x.srt')), 'utf8');
    assert.match(srt, /^1\n00:00:00,500 --> 00:00:01,460\nFirst sentence of the narration\.\n/);
    assert.ok(!srt.includes('\n2\n'), 'a beat without narration gets no subtitle');
    const ass = fs.readFileSync(writeAss(timeline, path.join(dir, 'x.ass'), { width: 1920, height: 1200 }), 'utf8');
    assert.match(ass, /^PlayResX: 1920$/m);
    assert.match(ass, /^PlayResY: 1200$/m);
    assert.match(ass, /^Style: Default,Liberation Sans,36,/m);
    assert.match(ass, /^Dialogue: 0,0:00:00\.50,0:00:01\.46,Default,,0,0,0,,First sentence of the narration\.$/m);
    assert.equal((ass.match(/^Dialogue:/gm) || []).length, 1);

    const { concatPlan } = require('../tutorial/lib/assemble');
    const plan = concatPlan([{ file: '/x/ch00-en.mp4', title: '0. Intro', durationMs: 40000 }, { file: "/x/it's/ch01-en.mp4", title: '1. Signing in; then = done', durationMs: 65500 }]);
    assert.equal(plan.totalMs, 105500);
    assert.match(plan.list, /^ffconcat version 1\.0\nfile '\/x\/ch00-en\.mp4'\nfile '\/x\/it'\\''s\/ch01-en\.mp4'\n$/);
    assert.match(plan.meta, /^;FFMETADATA1\n\[CHAPTER\]\nTIMEBASE=1\/1000\nSTART=0\nEND=40000\ntitle=0\. Intro\n\[CHAPTER\]\nTIMEBASE=1\/1000\nSTART=40000\nEND=105500\ntitle=1\. Signing in\\; then \\= done\n$/);
    fs.rmSync(dir, { recursive: true, force: true });
});

test('tutorial toolkit: a recorded take per chapter and beat replaces the synthesised voice, and a language without a Kokoro voice names the takes it is missing', async () => {
    const fs = require('fs');
    const os = require('os');
    const path = require('path');
    const { writeWav } = require('../tutorial/lib/wav');
    const { synthesise, recordedFile, listBeats, DEFAULT_VOICE } = require('../tutorial/lib/tts');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-tutorial-'));
    const beats = [
        { index: 1, cue: 'a', text: 'Første setning.' },
        { index: 2, cue: 'b', text: '' },
        { index: 3, cue: 'c', text: 'Tredje setning.' },
    ];
    assert.equal(DEFAULT_VOICE.no, undefined, 'Kokoro has no Norwegian voice');
    assert.equal(path.relative(dir, recordedFile(dir, 'no', 6, 3)), path.join('audio', 'no', 'ch06-3.wav'));

    const listing = listBeats(beats, { lang: 'no', chapter: 6, outDir: dir });
    assert.match(listing, /ch06-1\.wav\n  Første setning\./);
    assert.match(listing, /ch06-3\.wav\n  Tredje setning\./);
    assert.ok(!listing.includes('ch06-2'), 'a silent beat needs no take');

    await assert.rejects(synthesise(beats, { lang: 'no', chapter: 6, outDir: dir }), /ch06-1\.wav[\s\S]*ch06-3\.wav[\s\S]*--silent/);

    const take = recordedFile(dir, 'no', 6, 1);
    fs.mkdirSync(path.dirname(take), { recursive: true });
    writeWav(take, new Float32Array(12000), 24000);
    fs.copyFileSync(take, recordedFile(dir, 'no', 6, 3));
    const audio = await synthesise(beats, { lang: 'no', chapter: 6, outDir: dir });
    assert.deepStrictEqual(Object.keys(audio), ['1', '3']);
    assert.equal(audio[1].file, take);
    assert.ok(Math.abs(audio[1].duration - 0.5) < 1e-6);
    assert.match(listBeats(beats, { lang: 'no', chapter: 6, outDir: dir }), /ch06-1\.wav  \(recorded\)/);
    fs.rmSync(dir, { recursive: true, force: true });
});

test('tutorial videos: the server, the publish script and the recorder agree on the video file names', () => {
    const fs = require('fs'), path = require('path');
    const literal = f => {
        const m = fs.readFileSync(path.join(__dirname, "..", f), "utf8").match(/\/\^votetext-[^\n]*?\$\//);
        assert.ok(m, `${f}: no video-name pattern found`);
        return new RegExp(m[0].slice(1, -1));
    };
    const server = literal('src/routes/auth.js'), publish = literal('tutorial/publish.js');
    const record = fs.readFileSync(path.join(__dirname, '..', 'tutorial', 'record.js'), 'utf8');
    assert.match(record, /votetext-\$\{args\.howto \? 'howto-propose' : 'tutorial'\}-\$\{scenario\.name === 'garden' \? '' : scenario\.name \+ '-'\}\$\{args\.lang\}/, 'record.js names the video votetext-(tutorial|howto-propose)[-<scenario>]-<lang>');
    assert.match(record, /const HOWTO_CHAPTERS = \[6\];/, 'the short guide is chapter 6');
    for (const name of ['votetext-tutorial-en.subtitled.mp4', 'votetext-tutorial-no.subtitled.mp4', 'votetext-tutorial-oslo-en.subtitled.mp4', 'votetext-tutorial-oslo-no.subtitled.mp4', 'votetext-howto-propose-oslo-no.subtitled.mp4', 'votetext-howto-propose-en.subtitled.mp4']) {
        assert.ok(server.test(name) && publish.test(name), `${name} must be published and listed`);
    }
    for (const name of ['votetext-tutorial-en.mp4', 'votetext-tutorial-en.phone.subtitled.mp4', 'votetext-tutorial-en.phone.mp4', 'ch06-en.subtitled.mp4', 'votetext-howto-oslo-no.subtitled.mp4']) {
        assert.ok(!server.test(name) && !publish.test(name), `${name} is a working file, not a release`);
    }
    const m = 'votetext-tutorial-oslo-no.subtitled.mp4'.match(server);
    assert.deepStrictEqual([m[1], m[2], m[3]], ['tutorial', 'oslo', 'no'], 'the server pattern captures kind, scenario and language for the label');
    const h = 'votetext-howto-propose-no.subtitled.mp4'.match(server);
    assert.deepStrictEqual([h[1], h[2], h[3]], ['howto-propose', undefined, 'no']);
});

test('tutorial tts dev tools: the scripts parse, share the jobs.json contract and are never shipped', () => {
    const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
    const dir = path.join(__dirname, '..', 'tutorial', 'tts');
    execFileSync('bash', ['-n', path.join(dir, 'install.sh')]);
    for (const f of ['chatterbox_tts.py', 'piper_tts.py']) {
        const src = fs.readFileSync(path.join(dir, f), 'utf8');
        assert.match(src, /jobs\.json/, `${f} documents the jobs file`);
        assert.match(src, /'--rate'.*default=48000/, `${f} renders at the hand-take rate by default`);
        assert.match(src, /print\(json\.dumps\(\{'out': job\['out'\], 'seconds'/, `${f} reports one JSON line per file`);
        try { execFileSync('python3', ['-m', 'py_compile', path.join(dir, f)], { stdio: 'pipe' }); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
    const deploy = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'deploy.sh'), 'utf8');
    assert.match(deploy, /^ITEMS="src public scripts package\.json package-lock\.json schema\.sql"$/m, 'tutorial/ is not in the shipped items');
    const ignore = fs.readFileSync(path.join(__dirname, '..', '.gitignore'), 'utf8');
    assert.match(ignore, /^tutorial\/\.venv\/$/m); assert.match(ignore, /^tutorial\/voices\/$/m);
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    assert.equal(pkg.scripts['tutorial:tts-install'], 'bash tutorial/tts/install.sh');
    assert.equal(pkg.scripts['tutorial:tts-preview'], 'node tutorial/tts/preview.js');
    assert.equal(pkg.scripts['tutorial:tts-pack'], 'node tutorial/tts/export-jobs.js');
    for (const f of ['preview.js', 'export-jobs.js']) execFileSync(process.execPath, ['--check', path.join(dir, f)]);
    const exp = fs.readFileSync(path.join(dir, 'export-jobs.js'), 'utf8');
    for (const f of ['install.sh', 'install.ps1', 'chatterbox_tts.py', 'piper_tts.py', 'README.md']) {
        assert.ok(fs.existsSync(path.join(dir, f)), `${f} exists`);
        assert.ok(exp.includes(`'${f}'`), `export-jobs.js packs ${f}`);
    }
    assert.match(exp, /recordedFile\(/, 'the pack names outputs like recorded takes, so the toolkit needs no engine flag');
    assert.match(fs.readFileSync(path.join(dir, 'install.sh'), 'utf8'), /--cuda\) INDEX=https:\/\/download\.pytorch\.org\/whl\/cu126/);
});

test('importPagedText: a trailing backslash continues the numbered line on the next line as <br>, and the export writes it back the same way', () => {
    const src = ['*Page 1*', '  1  Vi vil arbeide for \\', '    å gjøre hverdagen enklere', '  2  Second \\', '    part two \\', '    part three', '  3  Typed<br>directly', 'loose line', '  4  Last'].join('\n');
    const r = importPagedText(src);
    assert.deepStrictEqual(r.lines.map(l => l.original_text), ['Vi vil arbeide for<br>å gjøre hverdagen enklere', 'Second<br>part two<br>part three', 'Typed<br>directly', 'Last']);
    assert.strictEqual(r.skipped_unnumbered, 1, 'continuation lines are not unnumbered lines');
    assert.strictEqual(r.lines[1].char_offset_start, r.lines[0].original_text.length + 1);
    const out = exportPagedText(r.lines, r.total_pages);
    assert.ok(out.includes('1  Vi vil arbeide for \\\n    å gjøre hverdagen enklere\n2  Second \\\n    part two \\\n    part three\n3  Typed \\\n    directly'), out);
    const again = importPagedText(out);
    assert.deepStrictEqual(again.lines, r.lines, 'export → import reproduces lines and offsets');
    const kept = importPagedText(src, { keepUnnumbered: true });
    assert.deepStrictEqual(kept.lines.map(l => l.original_text).slice(3), ['loose line', 'Last']);
    const dangling = importPagedText('*Page 1*\n  1  Ends with \\\n\n  2  Next');
    assert.deepStrictEqual(dangling.lines.map(l => l.original_text), ['Ends with', 'Next'], 'a backslash before an empty line is dropped');
});

test('login email: the OTP mail is Norwegian when the client asks for it, English otherwise', () => {
    const { otpMail } = require('../src/routes/auth');
    const no = otpMail('123456', 10, 'no');
    assert.equal(no.subject, 'Innloggingskoden din til VoteText');
    assert.match(no.text, /123456/);
    assert.match(no.text, /10 minutter/);
    assert.match(no.html, /123456/);
    for (const lang of ['en', undefined, 'sv']) {
        const en = otpMail('654321', 10, lang);
        assert.equal(en.subject, 'Your VoteText login code');
        assert.match(en.text, /654321[\s\S]*10 minutes/);
    }
});

// ── src/lib/wav.js and the committed beats (voice studio) ────────────────────────────────────────────────

const fs = require('fs');
const { wavInfo, wavHeader, encodeWav } = require('../src/lib/wav');
const studioBeats = require('../scripts/studio-beats');

test('wav: encodeWav round-trips through wavInfo, which rejects stereo, 8-bit, other rates and non-WAV data', () => {
    const samples = new Float32Array(48000);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.sin(i / 10) * 0.3;
    const buf = encodeWav(samples, 48000);
    assert.equal(buf.length, 44 + 96000);
    assert.deepEqual(wavInfo(buf), { rate: 48000, channels: 1, bits: 16, frames: 48000, duration: 1, dataOffset: 44 });
    assert.equal(wavInfo(buf.subarray(0, 64), buf.length).duration, 1, 'header plus total length is enough');
    assert.equal(wavInfo(encodeWav(samples, 44100)).rate, 44100);
    assert.equal(wavInfo(encodeWav(samples, 48000, 2)).error, 'The take must be mono');
    assert.equal(wavInfo(encodeWav(samples, 22050)).error, 'The take must be 44.1 or 48 kHz');
    const eight = encodeWav(samples, 48000); eight.writeUInt16LE(8, 34);
    assert.equal(wavInfo(eight).error, 'The take must be 16-bit PCM');
    assert.equal(wavInfo(Buffer.from('RIFF....WAVEjunk')).error, 'Not a WAV file');
    assert.equal(wavInfo(Buffer.alloc(10)).error, 'Not a WAV file');
    assert.equal(wavInfo('string').error, 'Not a WAV file');
    const clipped = encodeWav(new Float32Array([2, -2]), 48000);
    assert.equal(clipped.readInt16LE(44), 32767); assert.equal(clipped.readInt16LE(46), -32768);
    assert.equal(wavInfo(buf).dataOffset, 44);
    assert.equal(wavInfo(buf.subarray(0, 100)).duration, 56 / 2 / 48000, 'a header that claims more data than present is clamped to what is there');
    const list = Buffer.alloc(8 + 2001); list.write('LIST', 0); list.writeUInt32LE(2001, 4);
    const pad = Buffer.alloc(1);
    const withList = Buffer.concat([buf.subarray(0, 36), list, pad, buf.subarray(36)]);
    const info = wavInfo(withList);
    assert.equal(info.duration, 1, 'an odd-sized chunk before data is skipped with its pad byte');
    assert.equal(info.dataOffset, 36 + 8 + 2001 + 1 + 8);
    const float = encodeWav(samples, 48000); float.writeUInt16LE(3, 20); float.writeUInt16LE(32, 34);
    assert.equal(wavInfo(float).error, 'The take must be 16-bit PCM');
    const ext = encodeWav(samples, 48000); ext.writeUInt16LE(0xFFFE, 20);
    assert.equal(wavInfo(ext).error, 'The take must be 16-bit PCM', 'WAVE_FORMAT_EXTENSIBLE is not accepted');
    assert.ok(wavHeader(96000, 48000).equals(buf.subarray(0, 44)));
});

test('studio: src/studio/beats.json is what scripts/studio-beats.js renders from the four scripts (run npm run studio:beats after a script change)', () => {
    const committed = fs.readFileSync(studioBeats.OUT, 'utf8');
    assert.equal(committed, studioBeats.render(), 'beats.json is stale — run: npm run studio:beats');
    const b = JSON.parse(committed);
    for (const [name, sc] of Object.entries(b.scenarios)) {
        for (const lang of ['no', 'en']) {
            const ch6 = sc.langs[lang].find(c => c.number === 6);
            assert.ok(ch6 && ch6.beats.length >= 3, `${name}/${lang} has chapter 6 with beats`);
            for (const ch of sc.langs[lang]) for (const beat of ch.beats) {
                assert.match(beat.file, /^ch\d\d-\d+\.wav$/);
                assert.ok(beat.text.length > 0 && beat.words > 0);
            }
        }
        assert.equal(sc.langs.no.length, sc.langs.en.length, `${name}: same chapters in both languages`);
    }
});
