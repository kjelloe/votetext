'use strict';

const { Router } = require('express');
const { db, getOne, getAll, run, transaction, logActivity } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { resolveAccessLevel, meetsLevel, maskAuthors } = require('../middleware/access');
const { checkText } = require('../lib/limits');
const { proposalCooldown, commentCooldown } = require('../lib/cooldown');

const router = Router();

// Every access decision needs owner_id, status and settings — always load all
// three so no sub-route can skip the draft rule by omitting a column.
function getDoc(documentId) {
    return getOne('SELECT id, owner_id, status, settings FROM documents WHERE id = ? AND deleted_at IS NULL', [documentId]);
}

function checkDocAccess(doc, req, minLevel) {
    let settings = {};
    try { settings = JSON.parse(doc.settings || '{}'); } catch {}
    const level = resolveAccessLevel(doc, settings, req);
    return level !== null && meetsLevel(level, minLevel, req);
}

// A signed-in user with a blocked access record never sees the document's content, shared or not
function blockedOn(doc, req) {
    if (!req.user) return false;
    const a = getOne('SELECT blocked FROM user_document_access WHERE user_id = ? AND document_id = ?', [req.user.id, doc.id]);
    return !!(a && a.blocked);
}

// Hidden proposals do not exist for anyone below supervisor
function hiddenFrom(variant, doc, req) {
    return !!variant.is_hidden && !(req.user && checkDocAccess(doc, req, 'supervisor'));
}

// An archived document is closed (UC-27): the resolved text stays readable, but
// its proposals, discussion and votes are shown to supervisor+ only and take no
// new comments or relations.
function closedFor(doc, req) {
    return doc.status === 'archived' && !(req.user && checkDocAccess(doc, req, 'supervisor'));
}
const CLOSED = { error: 'This document is closed' };

// When a proposal leaves the vote its children become ordinary unordered proposals
// again — otherwise no view shows them, yet they still need a tally to resolve.
function releaseChildren(variantId) {
    run("UPDATE variants SET parent_variant_id = NULL, vote_order = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE parent_variant_id = ?", [variantId]);
}

function updateTallies(variantId) {
    const t = getOne(
        `SELECT
            SUM(CASE WHEN vote_value = 1  THEN 1 ELSE 0 END) as vf,
            SUM(CASE WHEN vote_value = -1 THEN 1 ELSE 0 END) as va,
            SUM(CASE WHEN vote_value = 0  THEN 1 ELSE 0 END) as vb
         FROM votes WHERE variant_id = ?`,
        [variantId]
    );
    run(
        "UPDATE variants SET votes_for = ?, votes_against = ?, votes_abstain = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
        [t.vf || 0, t.va || 0, t.vb || 0, variantId]
    );
}

// GET /api/variants/:id
router.get('/:id', (req, res, next) => {
    try {
        const variant = getOne(
            `SELECT v.*, u.display_name as proposer_name,
                    (SELECT COUNT(*) FROM variants x WHERE x.document_id = v.document_id AND x.id <= v.id) as proposal_num
             FROM variants v JOIN users u ON u.id = v.proposed_by WHERE v.id = ?`,
            [req.params.id]
        );
        if (!variant) return res.status(404).json({ error: 'Variant not found' });

        const doc = getDoc(variant.document_id);
        if (!doc) return res.status(403).json({ error: 'Access denied' });
        const sharedOk = !!variant.allow_anonymous_share && doc.status !== 'draft' && !blockedOn(doc, req);
        if (!sharedOk && !checkDocAccess(doc, req)) return res.status(403).json({ error: 'Access denied' });
        if (closedFor(doc, req)) return res.status(403).json(CLOSED);
        if (hiddenFrom(variant, doc, req)) return res.status(404).json({ error: 'Variant not found' });

        res.json({ variant: maskAuthors([variant], req)[0] });
    } catch (err) {
        next(err);
    }
});

// PATCH /api/variants/:id/share  (proposer only — toggle allow_anonymous_share)
router.patch('/:id/share', requireAuth, (req, res, next) => {
    try {
        const variant = getOne('SELECT * FROM variants WHERE id = ?', [req.params.id]);
        if (!variant) return res.status(404).json({ error: 'Variant not found' });
        const doc = getDoc(variant.document_id);
        if (!doc) return res.status(404).json({ error: 'Document not found' });
        if (!checkDocAccess(doc, req, 'proposer')) return res.status(403).json({ error: 'Access denied' });
        if (hiddenFrom(variant, doc, req)) return res.status(404).json({ error: 'Variant not found' });
        if (variant.proposed_by !== req.user.id) return res.status(403).json({ error: 'Not your variant' });
        const val = req.body.allow_anonymous_share === true || req.body.allow_anonymous_share === 1 ? 1 : 0;
        if (val !== variant.allow_anonymous_share) {
            transaction(() => {
                run("UPDATE variants SET allow_anonymous_share = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?", [val, variant.id]);
                logActivity(req.user.id, variant.document_id, variant.id, 'variant_share_changed', { allow_anonymous_share: val });
            });
        }
        res.json({ variant: getOne('SELECT * FROM variants WHERE id = ?', [variant.id]) });
    } catch (err) { next(err); }
});

// POST /api/variants/:id/hide  (supervisor+ moderation)
router.post('/:id/hide', requireAuth, (req, res, next) => {
    try {
        const variant = getOne('SELECT * FROM variants WHERE id = ?', [req.params.id]);
        if (!variant) return res.status(404).json({ error: 'Variant not found' });
        const doc = getDoc(variant.document_id);
        if (!doc) return res.status(404).json({ error: 'Document not found' });
        if (!checkDocAccess(doc, req, 'supervisor')) return res.status(403).json({ error: 'Supervisor access required' });
        if (variant.is_hidden) return res.status(422).json({ error: 'Variant is already hidden' });
        transaction(() => {
            run("UPDATE variants SET is_hidden = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?", [variant.id]);
            releaseChildren(variant.id);
            logActivity(req.user.id, doc.id, variant.id, 'variant_hidden', { title: variant.title });
        });
        res.json({ variant: getOne('SELECT * FROM variants WHERE id = ?', [variant.id]) });
    } catch (err) { next(err); }
});

// POST /api/variants/:id/unhide  (supervisor+ moderation)
router.post('/:id/unhide', requireAuth, (req, res, next) => {
    try {
        const variant = getOne('SELECT * FROM variants WHERE id = ?', [req.params.id]);
        if (!variant) return res.status(404).json({ error: 'Variant not found' });
        const doc = getDoc(variant.document_id);
        if (!doc) return res.status(404).json({ error: 'Document not found' });
        if (!checkDocAccess(doc, req, 'supervisor')) return res.status(403).json({ error: 'Supervisor access required' });
        if (!variant.is_hidden) return res.status(422).json({ error: 'Variant is not hidden' });
        if (['resolved', 'archived'].includes(doc.status)) return res.status(422).json({ error: 'Cannot unhide a proposal once the document is resolved' });
        transaction(() => {
            run("UPDATE variants SET is_hidden = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?", [variant.id]);
            logActivity(req.user.id, doc.id, variant.id, 'variant_unhidden', { title: variant.title });
        });
        res.json({ variant: getOne('SELECT * FROM variants WHERE id = ?', [variant.id]) });
    } catch (err) { next(err); }
});

// POST /api/variants/:id/fork  (proposer+ on open; editor/admin on voting/final_voting)
router.post('/:id/fork', requireAuth, (req, res, next) => {
    try {
        const original = getOne('SELECT * FROM variants WHERE id = ?', [req.params.id]);
        if (!original) return res.status(404).json({ error: 'Variant not found' });
        const doc = getDoc(original.document_id);
        if (!doc) return res.status(404).json({ error: 'Document not found' });
        if (!['open', 'voting', 'final_voting'].includes(doc.status)) {
            return res.status(422).json({ error: 'Forking is only allowed on open, voting, or final_voting documents' });
        }
        const minLevel = ['voting', 'final_voting'].includes(doc.status) ? 'supervisor' : 'proposer';
        if (!checkDocAccess(doc, req, minLevel)) {
            return res.status(403).json({ error: ['voting', 'final_voting'].includes(doc.status) ? 'Supervisor access required during voting' : 'Proposer access required' });
        }
        if (hiddenFrom(original, doc, req)) return res.status(404).json({ error: 'Variant not found' });
        if (!['pending', 'conflict'].includes(original.status)) return res.status(422).json({ error: 'Only pending proposals can be forked' });
        const wait = proposalCooldown(req.user.id);
        if (wait) return res.status(429).json(wait);
        const { title, new_text, rationale } = req.body;
        for (const [value, key] of [[new_text, 'new_text'], [title, 'title'], [rationale, 'rationale']]) {
            const bad = checkText(value, key);
            if (bad) return res.status(400).json({ error: bad });
        }
        const newTitle = (title && title.trim()) || `Your variant of ${original.title || original.operation}`;
        const newText  = new_text != null ? new_text : original.new_text;
        const newRationale = (rationale && rationale.trim()) || '';
        const newId = transaction(() => {
            const r = run(
                "INSERT INTO variants (document_id, proposed_by, char_start, char_end, operation, new_text, title, rationale) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                [original.document_id, req.user.id, original.char_start, original.char_end, original.operation, newText, newTitle, newRationale]
            );
            run("INSERT INTO variant_relations (from_variant_id, to_variant_id, relation_type) VALUES (?, ?, 'based_on')",
                [r.lastInsertRowid, original.id]);
            logActivity(req.user.id, original.document_id, r.lastInsertRowid, 'variant_proposed', { title: newTitle, forked_from: original.id });
            return r.lastInsertRowid;
        });
        const newVariant = getOne(
            'SELECT v.*, u.display_name as proposer_name FROM variants v JOIN users u ON u.id = v.proposed_by WHERE v.id = ?',
            [newId]
        );
        res.status(201).json({ variant: newVariant });
    } catch (err) { next(err); }
});

// PATCH /api/variants/:id/threshold  (supervisor+; doc must be voting or final_voting)
router.patch('/:id/threshold', requireAuth, (req, res, next) => {
    try {
        const variant = getOne('SELECT * FROM variants WHERE id = ?', [req.params.id]);
        if (!variant) return res.status(404).json({ error: 'Variant not found' });
        const doc = getDoc(variant.document_id);
        if (!doc) return res.status(404).json({ error: 'Document not found' });
        if (!checkDocAccess(doc, req, 'supervisor')) return res.status(403).json({ error: 'Supervisor access required' });
        if (!['voting', 'final_voting'].includes(doc.status)) {
            return res.status(422).json({ error: 'Document must be in voting or final_voting status' });
        }
        const { majority_threshold } = req.body;
        const VALID = ['simple', 'absolute', 'two_thirds', 'three_quarters'];
        if (majority_threshold != null && majority_threshold !== '' && !VALID.includes(majority_threshold)) {
            return res.status(400).json({ error: 'Invalid threshold. Use simple, absolute, two_thirds, or three_quarters.' });
        }
        const value = majority_threshold || null;
        transaction(() => {
            run("UPDATE variants SET majority_threshold = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?", [value, variant.id]);
            logActivity(req.user.id, doc.id, variant.id, 'variant_threshold_changed', { threshold: value });
        });
        res.json({ variant: getOne('SELECT * FROM variants WHERE id = ?', [variant.id]) });
    } catch (err) {
        next(err);
    }
});

// PATCH /api/variants/:id
router.patch('/:id', requireAuth, (req, res, next) => {
    try {
        const variant = getOne('SELECT * FROM variants WHERE id = ?', [req.params.id]);
        if (!variant) return res.status(404).json({ error: 'Variant not found' });
        const doc = getDoc(variant.document_id);
        if (!doc) return res.status(404).json({ error: 'Document not found' });
        if (!checkDocAccess(doc, req, 'proposer') || hiddenFrom(variant, doc, req)) return res.status(403).json({ error: 'Access denied' });
        if (variant.proposed_by !== req.user.id) return res.status(403).json({ error: 'Not your variant' });
        if (variant.status !== 'pending') return res.status(422).json({ error: 'Can only edit pending variants' });
        if (!['draft', 'open'].includes(doc.status)) {
            return res.status(422).json({ error: 'Cannot edit proposals after voting has started' });
        }
        if (variant.final_yes != null) {
            return res.status(422).json({ error: 'This proposal carries a recorded tally and is locked; the tally was kept when voting was reopened' });
        }

        const { new_text, title, rationale } = req.body;
        for (const [value, key] of [[new_text, 'new_text'], [title, 'title'], [rationale, 'rationale']]) {
            const bad = checkText(value, key);
            if (bad) return res.status(400).json({ error: bad });
        }
        transaction(() => {
            run(
                "UPDATE variants SET new_text = COALESCE(?, new_text), title = COALESCE(?, title), rationale = COALESCE(?, rationale), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
                [new_text !== undefined ? new_text : null, title !== undefined ? title : null, rationale !== undefined ? rationale : null, variant.id]
            );
            logActivity(req.user.id, variant.document_id, variant.id, 'variant_updated', {});
        });
        res.json({ variant: getOne('SELECT * FROM variants WHERE id = ?', [variant.id]) });
    } catch (err) {
        next(err);
    }
});

// DELETE /api/variants/:id (withdraw)
router.delete('/:id', requireAuth, (req, res, next) => {
    try {
        const variant = getOne('SELECT * FROM variants WHERE id = ?', [req.params.id]);
        if (!variant) return res.status(404).json({ error: 'Variant not found' });
        const doc = getDoc(variant.document_id);
        if (!doc) return res.status(404).json({ error: 'Document not found' });
        if (!checkDocAccess(doc, req, 'proposer')) return res.status(403).json({ error: 'Access denied' });
        if (hiddenFrom(variant, doc, req)) return res.status(404).json({ error: 'Variant not found' });
        if (variant.proposed_by !== req.user.id && req.user.role !== 'superadmin') {
            return res.status(403).json({ error: 'Not your variant' });
        }
        if (variant.status === 'withdrawn') return res.status(422).json({ error: 'Already withdrawn' });
        if (!['draft', 'open'].includes(doc.status)) {
            return res.status(422).json({ error: 'Proposals can only be withdrawn before voting starts' });
        }
        transaction(() => {
            run("UPDATE variants SET status = 'withdrawn', vote_order = NULL, parent_variant_id = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?", [variant.id]);
            releaseChildren(variant.id);
            logActivity(req.user.id, variant.document_id, variant.id, 'variant_withdrawn', {});
        });
        res.json({ message: 'Withdrawn' });
    } catch (err) {
        next(err);
    }
});

// PATCH /api/variants/:id/review-status  (supervisor+; doc must be in 'voting' or 'final_voting')
router.patch('/:id/review-status', requireAuth, (req, res, next) => {
    try {
        const { status } = req.body;
        const allowed = ['pending', 'conflict', 'rejected', 'not_applicable', 'withdrawn'];
        if (!allowed.includes(status)) return res.status(400).json({ error: 'Invalid status' });

        const variant = getOne('SELECT * FROM variants WHERE id = ?', [req.params.id]);
        if (!variant) return res.status(404).json({ error: 'Variant not found' });

        const doc = getDoc(variant.document_id);
        if (!doc) return res.status(404).json({ error: 'Document not found' });
        if (!checkDocAccess(doc, req, 'supervisor')) return res.status(403).json({ error: 'Supervisor access required' });
        if (doc.status !== 'voting' && doc.status !== 'final_voting') {
            return res.status(422).json({ error: 'Document must be in voting or final_voting status' });
        }

        // Clear conflict ordering when removing a proposal from the vote
        const clearOrder = ['rejected', 'not_applicable', 'withdrawn'].includes(status);
        transaction(() => {
            run(
                `UPDATE variants SET status = ?${clearOrder ? ', vote_order = NULL, parent_variant_id = NULL' : ''}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
                [status, variant.id]
            );
            if (clearOrder) releaseChildren(variant.id);
            const action = status === 'withdrawn' ? 'variant_withdrawn' : 'variant_updated';
            logActivity(req.user.id, variant.document_id, variant.id, action, status === 'withdrawn' ? {} : { review_status: status });
        });
        res.json({ variant: getOne('SELECT * FROM variants WHERE id = ?', [variant.id]) });
    } catch (err) {
        next(err);
    }
});

// PATCH /api/variants/:id/conflict-order  (supervisor+; doc must be in 'voting')
router.patch('/:id/conflict-order', requireAuth, (req, res, next) => {
    try {
        const variant = getOne('SELECT * FROM variants WHERE id = ?', [req.params.id]);
        if (!variant) return res.status(404).json({ error: 'Variant not found' });

        const doc = getDoc(variant.document_id);
        if (!doc) return res.status(404).json({ error: 'Document not found' });
        if (!checkDocAccess(doc, req, 'supervisor')) return res.status(403).json({ error: 'Supervisor access required' });
        if (doc.status !== 'voting') return res.status(422).json({ error: 'Document must be in voting status to edit conflict order' });

        let { vote_order, parent_variant_id } = req.body;

        if (vote_order != null && (!Number.isInteger(vote_order) || vote_order < 1)) {
            return res.status(400).json({ error: 'vote_order must be a positive whole number or null' });
        }

        if (parent_variant_id != null) {
            if (!Number.isInteger(parent_variant_id)) return res.status(400).json({ error: 'parent_variant_id must be a variant id or null' });
            if (parent_variant_id === variant.id) return res.status(400).json({ error: 'Cannot set self as parent' });
            if (getOne("SELECT 1 FROM variants WHERE parent_variant_id = ? AND status IN ('pending', 'conflict') AND is_hidden = 0 LIMIT 1", [variant.id])) {
                return res.status(400).json({ error: 'Cannot nest more than two levels deep' });
            }
            const parent = getOne('SELECT id, parent_variant_id FROM variants WHERE id = ? AND document_id = ?', [parent_variant_id, variant.document_id]);
            if (!parent) return res.status(400).json({ error: 'Parent variant not found in this document' });
            if (parent.parent_variant_id != null) return res.status(400).json({ error: 'Cannot nest more than two levels deep' });
            if (vote_order === undefined) {
                const maxRow = getOne(
                    'SELECT MAX(vote_order) as m FROM variants WHERE parent_variant_id = ? AND id != ?',
                    [parent_variant_id, variant.id]
                );
                vote_order = (maxRow.m || 0) + 1;
            }
        }

        const newVoteOrder = vote_order !== undefined ? vote_order : variant.vote_order;
        const newParentId = parent_variant_id !== undefined ? parent_variant_id : variant.parent_variant_id;
        transaction(() => {
            run(
                "UPDATE variants SET vote_order = ?, parent_variant_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
                [newVoteOrder, newParentId, variant.id]
            );
            logActivity(req.user.id, variant.document_id, variant.id, 'variant_updated', { vote_order: newVoteOrder, parent_variant_id: newParentId });
        });
        res.json({ variant: getOne('SELECT * FROM variants WHERE id = ?', [variant.id]) });
    } catch (err) {
        next(err);
    }
});

// PATCH /api/variants/:id/final-vote  (supervisor+; doc must be in 'final_voting')
router.patch('/:id/final-vote', requireAuth, (req, res, next) => {
    try {
        const variant = getOne('SELECT * FROM variants WHERE id = ?', [req.params.id]);
        if (!variant) return res.status(404).json({ error: 'Variant not found' });

        const doc = getDoc(variant.document_id);
        if (!doc) return res.status(404).json({ error: 'Document not found' });
        if (!checkDocAccess(doc, req, 'supervisor')) return res.status(403).json({ error: 'Supervisor access required' });
        if (doc.status !== 'final_voting') return res.status(422).json({ error: 'Document must be in final_voting status' });

        const { yes, no, abstain } = req.body;
        for (const [k, v] of [['yes', yes], ['no', no], ['abstain', abstain]]) {
            if (v !== undefined && v !== null && (!Number.isInteger(v) || v < 0)) {
                return res.status(400).json({ error: `${k} must be a non-negative integer or null` });
            }
        }

        const newYes     = yes     !== undefined ? yes     : variant.final_yes;
        const newNo      = no      !== undefined ? no      : variant.final_no;
        const newAbstain = abstain !== undefined ? abstain : variant.final_abstain;
        transaction(() => {
            run(
                "UPDATE variants SET final_yes = ?, final_no = ?, final_abstain = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
                [newYes, newNo, newAbstain, variant.id]
            );
            run('INSERT INTO final_vote_log (variant_id, user_id, final_yes, final_no, final_abstain, recorded_at) VALUES (?, ?, ?, ?, ?, ?)',
                [variant.id, req.user.id, newYes, newNo, newAbstain, Date.now()]);
            logActivity(req.user.id, variant.document_id, variant.id, 'variant_updated', { final_yes: newYes, final_no: newNo, final_abstain: newAbstain });
        });
        res.json({ variant: getOne('SELECT * FROM variants WHERE id = ?', [variant.id]) });
    } catch (err) {
        next(err);
    }
});

// GET /api/variants/:id/final-vote-log  (editor/admin only)
router.get('/:id/final-vote-log', requireAuth, (req, res, next) => {
    try {
        const variant = getOne('SELECT id, document_id FROM variants WHERE id = ?', [req.params.id]);
        if (!variant) return res.status(404).json({ error: 'Variant not found' });
        const doc = getDoc(variant.document_id);
        if (!doc) return res.status(404).json({ error: 'Document not found' });
        if (!checkDocAccess(doc, req, 'supervisor')) return res.status(403).json({ error: 'Supervisor access required' });
        const logs = getAll(
            'SELECT l.*, u.display_name as user_name FROM final_vote_log l JOIN users u ON u.id = l.user_id WHERE l.variant_id = ? ORDER BY l.recorded_at',
            [variant.id]
        );
        res.json({ logs });
    } catch (err) { next(err); }
});

// GET /api/variants/:id/relations
router.get('/:id/relations', (req, res, next) => {
    try {
        const variant = getOne('SELECT id, document_id, is_hidden FROM variants WHERE id = ?', [req.params.id]);
        if (!variant) return res.status(404).json({ error: 'Variant not found' });

        const doc = getDoc(variant.document_id);
        if (!doc || !checkDocAccess(doc, req)) return res.status(403).json({ error: 'Access denied' });
        if (closedFor(doc, req)) return res.status(403).json(CLOSED);
        if (hiddenFrom(variant, doc, req)) return res.status(404).json({ error: 'Variant not found' });

        const seesHidden = !!(req.user && checkDocAccess(doc, req, 'supervisor'));
        const relations = getAll(
            `SELECT vr.*, v1.title as from_title, v2.title as to_title, u.display_name as created_by_name
             FROM variant_relations vr
             JOIN variants v1 ON v1.id = vr.from_variant_id
             JOIN variants v2 ON v2.id = vr.to_variant_id
             LEFT JOIN users u ON u.id = vr.created_by
             WHERE (vr.from_variant_id = ? OR vr.to_variant_id = ?)
               AND (? = 1 OR (v1.is_hidden = 0 AND v2.is_hidden = 0))`,
            [variant.id, variant.id, seesHidden ? 1 : 0]
        );
        res.json({ relations: maskAuthors(relations, req) });
    } catch (err) {
        next(err);
    }
});

// POST /api/variants/:id/relations
router.post('/:id/relations', requireAuth, (req, res, next) => {
    try {
        const { to_variant_id, relation_type } = req.body;
        if (!Number.isInteger(to_variant_id) || !relation_type) return res.status(400).json({ error: 'to_variant_id (a variant id) and relation_type required' });

        const validTypes = ['based_on', 'overlaps', 'conflicts', 'supersedes'];
        if (!validTypes.includes(relation_type)) return res.status(400).json({ error: 'Invalid relation type' });

        const from = getOne('SELECT * FROM variants WHERE id = ?', [req.params.id]);
        if (!from) return res.status(404).json({ error: 'Variant not found' });

        const doc = getDoc(from.document_id);
        if (!doc || !checkDocAccess(doc, req, 'proposer')) return res.status(403).json({ error: 'Proposer access required' });
        if (doc.status === 'archived') return res.status(422).json(CLOSED);

        const to = getOne('SELECT * FROM variants WHERE id = ?', [to_variant_id]);
        if (!to || to.document_id !== from.document_id) return res.status(404).json({ error: 'Target variant not found' });

        if (hiddenFrom(from, doc, req) || hiddenFrom(to, doc, req)) return res.status(404).json({ error: 'Variant not found' });
        if (from.id === to.id) return res.status(400).json({ error: 'Cannot relate a variant to itself' });

        try {
            transaction(() => {
                run('INSERT INTO variant_relations (from_variant_id, to_variant_id, relation_type, created_by) VALUES (?, ?, ?, ?)', [from.id, to.id, relation_type, req.user.id]);
                logActivity(req.user.id, from.document_id, from.id, 'variant_relation_added', { to_variant_id: to.id, relation_type });
            });
        } catch (e) {
            if (e.message.includes('UNIQUE')) return res.status(409).json({ error: 'Relation already exists' });
            throw e;
        }
        res.status(201).json({ message: 'Relation created' });
    } catch (err) {
        next(err);
    }
});

// GET /api/variants/:id/comments
router.get('/:id/comments', (req, res, next) => {
    try {
        const variant = getOne('SELECT id, document_id, is_hidden FROM variants WHERE id = ?', [req.params.id]);
        if (!variant) return res.status(404).json({ error: 'Variant not found' });

        const doc = getDoc(variant.document_id);
        if (!doc || !checkDocAccess(doc, req)) return res.status(403).json({ error: 'Access denied' });
        if (closedFor(doc, req)) return res.status(403).json(CLOSED);
        if (hiddenFrom(variant, doc, req)) return res.status(404).json({ error: 'Variant not found' });

        const canModerate = !!(req.user && checkDocAccess(doc, req, 'supervisor'));
        const rows = getAll(
            'SELECT c.*, u.display_name as author_name FROM comments c JOIN users u ON u.id = c.user_id WHERE c.variant_id = ? AND (c.is_hidden = 0 OR c.hidden_by IS NOT NULL) ORDER BY c.created_at',
            [variant.id]
        );
        const all = rows.map(c => c.is_hidden && !canModerate ? { ...c, text: '', author_name: '', user_id: null, hidden_by: null, edited_at: null } : c);
        const top = all.filter(c => !c.parent_comment_id);
        const replies = all.filter(c => c.parent_comment_id);
        const threaded = top.map(c => ({ ...c, replies: replies.filter(r => r.parent_comment_id === c.id) }));
        res.json({ comments: maskAuthors(threaded, req).map(c => ({ ...c, replies: maskAuthors(c.replies, req) })) });
    } catch (err) {
        next(err);
    }
});

// POST /api/variants/:id/comments
router.post('/:id/comments', requireAuth, (req, res, next) => {
    try {
        const { text, parent_comment_id } = req.body;
        if (!text || typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: 'Text required' });
        const tooLong = checkText(text, 'comment');
        if (tooLong) return res.status(400).json({ error: tooLong });

        const variant = getOne('SELECT * FROM variants WHERE id = ?', [req.params.id]);
        if (!variant) return res.status(404).json({ error: 'Variant not found' });

        const doc = getDoc(variant.document_id);
        if (!doc || !checkDocAccess(doc, req, 'commenter')) return res.status(403).json({ error: 'Access denied' });
        if (doc.status === 'archived') return res.status(422).json(CLOSED);
        if (hiddenFrom(variant, doc, req)) return res.status(404).json({ error: 'Variant not found' });

        const wait = commentCooldown(req.user.id);
        if (wait) return res.status(429).json(wait);

        if (parent_comment_id != null) {
            if (!Number.isInteger(parent_comment_id)) return res.status(422).json({ error: 'Invalid parent comment' });
            const parent = getOne('SELECT * FROM comments WHERE id = ?', [parent_comment_id]);
            if (!parent || parent.variant_id !== variant.id) return res.status(422).json({ error: 'Invalid parent comment' });
            if (parent.parent_comment_id) return res.status(422).json({ error: 'Only one level of replies allowed' });
        }

        const commentId = transaction(() => {
            const r = run('INSERT INTO comments (variant_id, user_id, parent_comment_id, text) VALUES (?, ?, ?, ?)', [variant.id, req.user.id, parent_comment_id || null, text.trim()]);
            logActivity(req.user.id, variant.document_id, variant.id, 'comment_added', {});
            return r.lastInsertRowid;
        });
        res.status(201).json({ comment: getOne('SELECT c.*, u.display_name as author_name FROM comments c JOIN users u ON u.id = c.user_id WHERE c.id = ?', [commentId]) });
    } catch (err) {
        next(err);
    }
});

// POST /api/variants/:id/vote
router.post('/:id/vote', requireAuth, (req, res, next) => {
    try {
        const { vote_value } = req.body;
        if (![1, -1, 0].includes(vote_value)) return res.status(400).json({ error: 'vote_value must be 1, -1, or 0' });

        const variant = getOne('SELECT * FROM variants WHERE id = ?', [req.params.id]);
        if (!variant) return res.status(404).json({ error: 'Variant not found' });

        const doc = getDoc(variant.document_id);
        if (!doc || !checkDocAccess(doc, req, 'voter')) return res.status(403).json({ error: 'Access denied' });
        if (hiddenFrom(variant, doc, req)) return res.status(404).json({ error: 'Variant not found' });
        if (['final_voting', 'resolved', 'archived'].includes(doc.status)) {
            return res.status(422).json({ error: 'Cannot vote while document is in final_voting, resolved, or archived state' });
        }
        if (['withdrawn', 'rejected', 'not_applicable', 'merged'].includes(variant.status)) {
            return res.status(422).json({ error: 'This proposal is no longer open for voting' });
        }

        const existing = getOne('SELECT id FROM votes WHERE variant_id = ? AND user_id = ?', [variant.id, req.user.id]);
        const action = existing ? 'vote_changed' : 'vote_cast';

        transaction(() => {
            run(
                "INSERT INTO votes (variant_id, user_id, vote_value) VALUES (?, ?, ?) ON CONFLICT (variant_id, user_id) DO UPDATE SET vote_value = excluded.vote_value, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
                [variant.id, req.user.id, vote_value]
            );
            updateTallies(variant.id);
            logActivity(req.user.id, variant.document_id, variant.id, action, { vote_value });
        });

        const updated = getOne('SELECT votes_for, votes_against, votes_abstain FROM variants WHERE id = ?', [variant.id]);
        res.json({ tallies: updated });
    } catch (err) {
        next(err);
    }
});

// DELETE /api/variants/:id/vote
router.delete('/:id/vote', requireAuth, (req, res, next) => {
    try {
        const variant = getOne('SELECT * FROM variants WHERE id = ?', [req.params.id]);
        if (!variant) return res.status(404).json({ error: 'Variant not found' });

        const doc = getDoc(variant.document_id);
        if (!doc || !checkDocAccess(doc, req, 'voter')) return res.status(403).json({ error: 'Access denied' });
        if (['final_voting', 'resolved', 'archived'].includes(doc.status)) {
            return res.status(422).json({ error: 'Cannot retract vote while document is in final_voting, resolved, or archived state' });
        }

        transaction(() => {
            const r = run('DELETE FROM votes WHERE variant_id = ? AND user_id = ?', [variant.id, req.user.id]);
            if (!r.changes) return;
            updateTallies(variant.id);
            logActivity(req.user.id, variant.document_id, variant.id, 'vote_retracted', {});
        });
        res.status(204).send();
    } catch (err) {
        next(err);
    }
});

// GET /api/variants/:id/votes
router.get('/:id/votes', (req, res, next) => {
    try {
        const variant = getOne('SELECT * FROM variants WHERE id = ?', [req.params.id]);
        if (!variant) return res.status(404).json({ error: 'Variant not found' });

        const doc = getDoc(variant.document_id);
        if (!doc || !checkDocAccess(doc, req)) return res.status(403).json({ error: 'Access denied' });
        if (closedFor(doc, req)) return res.status(403).json(CLOSED);
        if (hiddenFrom(variant, doc, req)) return res.status(404).json({ error: 'Variant not found' });

        // Who voted how is visible to participants who can vote themselves; others get the tallies only
        const votes = req.user && checkDocAccess(doc, req, 'voter') ? getAll(
            'SELECT v.vote_value, v.user_id, u.display_name, v.created_at, v.updated_at FROM votes v JOIN users u ON u.id = v.user_id WHERE v.variant_id = ? ORDER BY v.created_at',
            [variant.id]
        ) : [];
        res.json({ votes, tallies: { votes_for: variant.votes_for, votes_against: variant.votes_against, votes_abstain: variant.votes_abstain } });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
