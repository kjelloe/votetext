'use strict';

const { getOne } = require('../db');
const { maskName } = require('../lib/text');

const ACCESS_LEVELS = ['viewer', 'commenter', 'proposer', 'voter', 'supervisor', 'editor', 'admin'];

// THE access decision. Returns the effective access level for this request on
// this document, or null when access is denied. Every access check in the app
// (middleware, variant sub-routes, comment moderation, document reads) goes
// through here.
//
// Rules: owner and superadmin → 'admin'. Blocked → null. Drafts require an
// explicit editor+ record (default_access and anonymous never apply). Users
// without a record fall back to settings.default_access, else to 'viewer' when the
// document allows anonymous viewing (a signed-in reader never sees less than a visitor —
// and no more either: req.visitorView marks the fallback so the document routes trim the
// payload as for anonymous and keep the activity feed and resolved text to members).
// Anonymous users get 'viewer' on non-draft docs with allow_anonymous_view.
function resolveAccessLevel(doc, settings, req) {
    const userId = req.user ? req.user.id : null;
    if (!userId) {
        if (!settings.allow_anonymous_view || doc.status === 'draft') return null;
        return 'viewer';
    }
    if (doc.owner_id === userId || req.user.role === 'superadmin') return 'admin';
    const access = getOne(
        'SELECT access_level, blocked FROM user_document_access WHERE user_id = ? AND document_id = ?',
        [userId, doc.id]
    );
    if (access && access.blocked) return null;
    if (doc.status === 'draft' && (!access || ACCESS_LEVELS.indexOf(access.access_level) < ACCESS_LEVELS.indexOf('editor'))) {
        return null;
    }
    if (!access) {
        const defaultLevel = settings.default_access;
        if (defaultLevel && ACCESS_LEVELS.includes(defaultLevel)) return defaultLevel;
        if (!settings.allow_anonymous_view) return null;
        req.visitorView = true;
        return 'viewer';
    }
    return access.access_level;
}

// Level meets minLevel? Anonymous users never satisfy an elevated minLevel.
function meetsLevel(level, minLevel, req) {
    if (!minLevel) return true;
    if (!req.user && minLevel !== 'viewer') return false;
    return ACCESS_LEVELS.indexOf(level) >= ACCESS_LEVELS.indexOf(minLevel);
}

function requireDocumentAccess(minLevel) {
    return (req, res, next) => {
        const documentId = req.params.id || req.params.documentId;

        const doc = getOne('SELECT * FROM documents WHERE id = ? AND deleted_at IS NULL', [documentId]);
        if (!doc) return res.status(404).json({ error: 'Document not found' });

        let settings = {};
        try { settings = JSON.parse(doc.settings || '{}'); } catch {}

        const level = resolveAccessLevel(doc, settings, req);
        if (level === null) {
            return req.user
                ? res.status(403).json({ error: 'Access denied' })
                : res.status(401).json({ error: 'Authentication required' });
        }
        if (!meetsLevel(level, minLevel, req)) {
            return req.user
                ? res.status(403).json({ error: 'Insufficient access level' })
                : res.status(401).json({ error: 'Authentication required' });
        }

        req.document = doc;
        req.documentSettings = settings;
        req.userAccessLevel = level;
        next();
    };
}

// Documents a signed-in user sees in listings and feeds: owned, or an unblocked
// access record (drafts only with editor+). Bind the user id twice.
// Documents a signed-in user sees in the list and the global feed: own, invited
// (drafts only as editor+), and every non-draft document open to all members
// through settings.default_access — unless the user is blocked on it.
const VISIBLE_DOCUMENT_IDS_SQL = `
    SELECT d.id FROM documents d
    LEFT JOIN user_document_access uda ON uda.document_id = d.id AND uda.user_id = ?
    WHERE d.deleted_at IS NULL AND (
        d.owner_id = ?
        OR (uda.user_id IS NOT NULL AND uda.blocked = 0 AND (d.status != 'draft' OR uda.access_level IN ('editor', 'admin')))
        OR (uda.user_id IS NULL AND d.status != 'draft' AND json_extract(d.settings, '$.default_access') IN ('viewer', 'commenter', 'proposer', 'voter'))
    )`;

// Access management is supervisor business: feeds below that level skip these
// rows altogether (SQL fragment, bound to no user input).
const MANAGEMENT_ACTIONS_SQL = "('user_blocked', 'user_unblocked', 'user_access_changed', 'user_access_removed')";

// Strip activity metadata that only supervisors should read: the previous text
// of edited comments, the email addresses of invitees and how a voter voted.
const REDACTED_METADATA = ['previous_text', 'email', 'vote_value'];
function redactActivity(rows) {
    return rows.map(row => {
        let meta;
        try { meta = JSON.parse(row.metadata || '{}'); } catch { return row; }
        if (!REDACTED_METADATA.some(k => k in meta)) return row;
        for (const k of REDACTED_METADATA) delete meta[k];
        return { ...row, metadata: JSON.stringify(meta) };
    });
}

// Readers without a session see who took part only as initials: proposer, comment author and relation
// author names are masked and the proposer's organisation dropped (UC-35). The document owner's name is not
// touched — it is shown in the document panel, not here. Signed-in readers always get the real names.
const MASKED_NAME_KEYS = ['proposer_name', 'author_name', 'created_by_name'];
function maskAuthors(rows, req) {
    if (req.user) return rows;
    return rows.map(row => {
        const out = { ...row };
        for (const k of MASKED_NAME_KEYS) if (k in out) out[k] = maskName(out[k]);
        if ('proposer_org' in out) out.proposer_org = null;
        return out;
    });
}

module.exports = { requireDocumentAccess, resolveAccessLevel, meetsLevel, redactActivity, maskAuthors, ACCESS_LEVELS, VISIBLE_DOCUMENT_IDS_SQL, MANAGEMENT_ACTIONS_SQL };
