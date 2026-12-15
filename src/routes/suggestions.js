'use strict';

const { Router } = require('express');
const { getOne, getAll, run } = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { checkText } = require('../lib/limits');

const router = Router();

const sendLog = new Map();
const SUGGESTIONS_PER_HOUR = 10;

function hourlyLimited(map, key, max) {
    const now = Date.now();
    const recent = (map.get(key) || []).filter(t => now - t < 3600000);
    if (recent.length >= max) { map.set(key, recent); return true; }
    recent.push(now);
    map.set(key, recent);
    return false;
}

// POST /api/suggestions — any signed-in user
router.post('/', requireAuth, (req, res, next) => {
    try {
        const { title, text, page } = req.body;
        for (const [value, key] of [[title, 'title'], [text, 'suggestion']]) {
            const bad = checkText(value, key, { required: true });
            if (bad) return res.status(400).json({ error: bad });
        }
        if (page !== undefined && (typeof page !== 'string' || page.length > 200)) return res.status(400).json({ error: 'page must be a short text' });
        if (hourlyLimited(sendLog, req.user.id, SUGGESTIONS_PER_HOUR)) {
            return res.status(429).json({ error: `You can send at most ${SUGGESTIONS_PER_HOUR} suggestions per hour.` });
        }
        const r = run('INSERT INTO suggestions (user_id, title, text, page) VALUES (?, ?, ?, ?)', [req.user.id, title.trim(), text.trim(), page || null]);
        res.status(201).json({ suggestion: getOne('SELECT * FROM suggestions WHERE id = ?', [r.lastInsertRowid]) });
    } catch (err) {
        next(err);
    }
});

// GET /api/suggestions — superadmin, newest first
router.get('/', requireAuth, requireRole('superadmin'), (req, res, next) => {
    try {
        const suggestions = getAll(
            `SELECT s.*, u.display_name as user_name, u.email as user_email, u.organization as user_org
             FROM suggestions s JOIN users u ON u.id = s.user_id
             ORDER BY s.created_at DESC, s.id DESC`
        );
        res.json({ suggestions });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
