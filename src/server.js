'use strict';

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const path = require('path');
const fs = require('fs');

const { getOne, purgeExpired } = require('./db');
const { optionalAuth } = require('./middleware/auth');
const { errorHandler } = require('./middleware/errors');
const { escapeHtml } = require('./lib/text');

const authRoutes = require('./routes/auth');
const documentsRoutes = require('./routes/documents');
const variantsRoutes = require('./routes/variants');
const commentsRoutes = require('./routes/comments');
const activityRoutes = require('./routes/activity');
const usersRoutes = require('./routes/users');
const suggestionsRoutes = require('./routes/suggestions');
const studioRoutes = require('./routes/studio');

const app = express();
const PORT = parseInt(process.env.PORT || '3000');

const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:3000').split(',').map(s => s.trim());

app.set('trust proxy', 1);
app.disable('x-powered-by');

const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
app.use((req, res, next) => {
    res.set('Content-Security-Policy', CSP);
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    res.set('Referrer-Policy', 'same-origin');
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    if (process.env.NODE_ENV === 'production') res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
});

// Lockdown (scripts/lockdown.sh): while the MAINTENANCE file exists in the data directory every page
// is the maintenance notice and every API call a 503 — for everyone. /healthz keeps answering.
const MAINTENANCE_FILE = process.env.MAINTENANCE_FILE || path.join(path.dirname(path.resolve(process.env.DATABASE_PATH || './data/votetext.db')), 'MAINTENANCE');
const MAINTENANCE_PAGE = fs.readFileSync(path.join(__dirname, '..', 'public', 'maintenance.html'), 'utf8');
app.use((req, res, next) => {
    if (req.path === '/healthz') return next();
    let note;
    try { note = fs.readFileSync(MAINTENANCE_FILE, 'utf8').trim(); } catch { return next(); }
    res.set('Retry-After', '600');
    res.set('Cache-Control', 'no-store');
    if (req.path.startsWith('/api/')) return res.status(503).json({ error: 'The site is down for maintenance' });
    res.status(503).type('html').send(MAINTENANCE_PAGE.replace('{{note}}', note ? `<p class="note">${escapeHtml(note)}</p>` : ''));
});

app.use(cors({
    origin: allowedOrigins,
    credentials: true,
}));
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use(optionalAuth);

app.use('/api/auth', authRoutes);
app.use('/api/documents', documentsRoutes);
app.use('/api/variants', variantsRoutes);
app.use('/api/comments', commentsRoutes);
app.use('/api/activity', activityRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/suggestions', suggestionsRoutes);
// Voice studio (scripts/studio.sh): present only while data/STUDIO holds the token in the URL; otherwise it falls through like any unknown URL
app.use('/studio', studioRoutes);

app.get('/healthz', (req, res, next) => {
    try {
        getOne('SELECT 1');
        res.json({ ok: true });
    } catch (err) {
        next(err);
    }
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// SPA fallback
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

app.use(errorHandler);

if (require.main === module) {
    if (process.env.NODE_ENV === 'production') {
        for (const key of ['SESSION_SECRET', 'RESEND_API_KEY', 'VOTETEXT_URL']) {
            if (!process.env[key]) {
                console.error(`${key} is not set. Add it to .env before starting in production.`);
                process.exit(1);
            }
        }
    }
    purgeExpired();
    setInterval(() => { try { purgeExpired(); } catch (err) { console.error('purgeExpired failed:', err); } }, 24 * 3600000).unref();
    const onListen = () => console.log(`VoteText running on http://localhost:${PORT}`);
    if (process.env.NODE_ENV === 'production') app.listen(PORT, '127.0.0.1', onListen);
    else app.listen(PORT, onListen);
}

module.exports = app;
