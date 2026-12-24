'use strict';

// The voice studio (scripts/studio.sh): a hidden page where a voice actor records the tutorial narration beat by
// beat in the browser and uploads each take. It exists only while the STUDIO token file is present in the data
// directory: a missing file or a wrong token falls through like any unknown URL (the SPA shell for GET). Takes land under the data
// directory (data/studio/<scenario>/<lang>/chNN-N.wav) and are pulled with scripts/studio.sh pull.

const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { wavInfo, wavHeader } = require('../lib/wav');

const router = express.Router();

const DATA_DIR = path.dirname(path.resolve(process.env.DATABASE_PATH || './data/votetext.db'));
const STUDIO_FILE = process.env.STUDIO_FILE || path.join(DATA_DIR, 'STUDIO');
const TAKES_DIR = path.resolve(process.env.STUDIO_TAKES_DIR || path.join(DATA_DIR, 'studio'));
const PAGE_DIR = path.join(__dirname, '..', 'studio');
const BEATS = require('../studio/beats.json');
const MAX_TAKE_BYTES = 40 * 1024 * 1024;
const MIN_SECONDS = 0.3;
const MAX_SECONDS = 300;

function currentToken() {
    try { return fs.readFileSync(STUDIO_FILE, 'utf8').trim(); } catch { return null; }
}

function tokenMatches(given) {
    const token = currentToken();
    if (!token || !given) return false;
    const digest = v => crypto.createHash('sha256').update(String(v)).digest();
    return crypto.timingSafeEqual(digest(token), digest(given));
}

router.use('/:token', (req, res, next) => {
    if (!tokenMatches(req.params.token)) return next('router');
    res.set('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(), payment=(), usb=()');
    res.set('Cache-Control', 'no-store');
    res.set('X-Robots-Tag', 'noindex');
    next();
});

function chaptersOf(scenario, lang) {
    if (!Object.hasOwn(BEATS.scenarios, scenario)) return null;
    const sc = BEATS.scenarios[scenario];
    return Object.hasOwn(sc.langs, lang) ? sc.langs[lang] : null;
}

function beatFile(scenario, lang, file) {
    const chapters = chaptersOf(scenario, lang);
    if (!chapters) return null;
    for (const ch of chapters) for (const b of ch.beats) if (b.file === file) return b;
    return null;
}

function takePath(scenario, lang, file) { return path.join(TAKES_DIR, scenario, lang, file); }

function takeInfo(file) {
    let fd;
    try {
        const st = fs.statSync(file);
        fd = fs.openSync(file, 'r');
        const head = Buffer.alloc(Math.min(1024, st.size));
        fs.readSync(fd, head, 0, head.length, 0);
        const info = wavInfo(head, st.size);
        if (info.error) return null;
        return { duration: Math.round(info.duration * 100) / 100, size: st.size, mtime: st.mtime.toISOString() };
    } catch { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

router.get('/:token/takes.json', (req, res) => {
    const scenario = String(req.query.scenario), lang = String(req.query.lang);
    const chapters = chaptersOf(scenario, lang);
    if (!chapters) return res.status(404).json({ error: 'Not found' });
    const takes = {};
    for (const ch of chapters) {
        for (const b of ch.beats) {
            const info = takeInfo(takePath(scenario, lang, b.file));
            if (info) takes[b.file] = info;
        }
    }
    res.json({ takes });
});

router.get('/:token/takes/:scenario/:lang/:file', (req, res) => {
    const { scenario, lang, file } = req.params;
    if (!beatFile(scenario, lang, file)) return res.status(404).json({ error: 'Not found' });
    const p = takePath(scenario, lang, file);
    if (!fs.existsSync(p)) return res.status(404).json({ error: 'Not found' });
    res.type('audio/wav').sendFile(p);
});

router.put('/:token/takes/:scenario/:lang/:file', express.raw({ type: () => true, limit: MAX_TAKE_BYTES }), (req, res) => {
    const { scenario, lang, file } = req.params;
    if (!beatFile(scenario, lang, file)) return res.status(404).json({ error: 'Not found' });
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).json({ error: 'Not a WAV file' });
    const info = wavInfo(req.body);
    if (info.error) return res.status(400).json({ error: info.error });
    if (info.duration < MIN_SECONDS) return res.status(400).json({ error: 'The take is too short' });
    if (info.duration > MAX_SECONDS) return res.status(400).json({ error: 'The take is too long' });
    const dir = path.join(TAKES_DIR, scenario, lang);
    fs.mkdirSync(dir, { recursive: true });
    const data = req.body.subarray(info.dataOffset, info.dataOffset + info.frames * 2);
    const canonical = Buffer.concat([wavHeader(data.length, info.rate), data]);
    const tmp = path.join(dir, `.${file}.${process.pid}.tmp`);
    try {
        fs.writeFileSync(tmp, canonical);
        fs.renameSync(tmp, path.join(dir, file));
    } catch (err) {
        fs.rmSync(tmp, { force: true });
        throw err;
    }
    res.json({ file, duration: Math.round(info.duration * 100) / 100, size: canonical.length });
});

router.use('/:token', express.static(PAGE_DIR, { index: 'index.html', redirect: true }));
router.use('/:token', (req, res) => res.status(404).json({ error: 'Not found' }));

module.exports = router;
module.exports.STUDIO_FILE = STUDIO_FILE;
module.exports.TAKES_DIR = TAKES_DIR;
