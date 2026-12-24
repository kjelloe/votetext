'use strict';

/* ===== State ===== */
const state = {
    user: null,
    config: {},
    docLines: {},        // docId → { page → lines[] }
    lang: 'en',          // interface language: localStorage vt_lang, else config.default_lang (Phase L)
    docCache: {},        // docId → document
    pendingVariantJump: null,  // { docId, page, lineStart } — consumed once by viewDocument
    afterLogin: null,          // hash to return to after signing in (a shared link opened cold)
    loginReason: null,         // 'propose' switches the login card's subtitle to the sign-up hint (UC-35)
    linkedLineClear: null,     // the one-shot listener that removes the shared-line mark
    commentSort: 'chrono',     // sort mode for comment thread on variant page
    commentAuthorId: null,     // user_id of the variant proposer (for Author's filter)
    lastActivityTime: null,    // ISO timestamp of newest activity event seen
    votingBannerInterval: null,// setInterval handle for voting countdown banner
    activityUnread: 0,
    activitySeenTime: null,
};

/* ===== Utilities ===== */
const ACCESS_LEVELS = ['viewer', 'commenter', 'proposer', 'voter', 'supervisor', 'editor', 'admin'];

// Site role gate for POST /documents and copy-data — mirrors requireRole('creator', 'superadmin')
function canCreateDocuments() {
    return !!state.user && ['creator', 'superadmin'].includes(state.user.role);
}

function hasLevel(doc, minLevel) {
    return !!(doc && doc.my_access_level) && ACCESS_LEVELS.indexOf(doc.my_access_level) >= ACCESS_LEVELS.indexOf(minLevel);
}

function esc(str) {
    if (str == null) return '';
    return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c]));
}

// Interface text: the key is the English string; public/i18n.js holds the other languages. {name} placeholders
// are filled from vars as given — pass escaped values where the result goes into HTML, as with any template.
function t(key, vars) {
    const dict = (typeof I18N !== 'undefined' && I18N[state.lang]) || {};
    let s = dict[key] || (typeof I18N !== 'undefined' && I18N.en && I18N.en[key]);
    if (!s && typeof key === 'string' && typeof I18N !== 'undefined' && I18N.patterns && I18N.patterns[state.lang]) {
        // Server messages with a number or a name in them (L.3): captures are translated in turn
        for (const p of I18N.patterns[state.lang]) {
            const m = key.match(p.re);
            if (m) { s = p.text.replace(/\{(\d+)\}/g, (_, i) => t(m[i])); break; }
        }
    }
    s = s || key;
    return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;
}

function timeAgo(isoDate) {
    if (!isoDate) return '';
    const diff = Date.now() - new Date(isoDate).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return t('just now');
    if (mins < 60) return t('{n}m ago', { n: mins });
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return hrs === 1 ? t('1h ago') : t('{n}h ago', { n: hrs });
    const days = Math.floor(hrs / 24);
    return days === 1 ? t('1d ago') : t('{n}d ago', { n: days });
}

function statusBadge(status) {
    return `<span class="status-badge status-${esc(status)}">${esc(t(status.replace('_', ' ')))}</span>`;
}

function startCooldown(btn, label, seconds) {
    let remaining = seconds;
    btn.disabled = true;
    btn.textContent = `${label} (${remaining}s)`;
    const iv = setInterval(() => {
        remaining--;
        if (remaining <= 0) {
            clearInterval(iv);
            btn.disabled = false;
            btn.textContent = label;
        } else {
            btn.textContent = `${label} (${remaining}s)`;
        }
    }, 1000);
}

async function api(method, path, body = null) {
    const opts = { method, credentials: 'same-origin', headers: {} };
    if (body !== null) {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(body);
    }
    const res = await fetch('/api' + path, opts);
    if (res.status === 204) return null;
    const data = await res.json();
    if (res.status === 503 && data.error === 'The site is down for maintenance') { location.reload(); return new Promise(() => {}); }
    if (res.status === 401 && state.user) {
        state.user = null;
        updateHeader();
        closeModal();
        location.hash = '#/login';
    }
    if (!res.ok) {
        const err = new Error(data.error ? t(data.error) : `HTTP ${res.status}`);
        err.status = res.status;
        err.data = data;
        throw err;
    }
    return data;
}

function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (k === 'class') node.className = v;
        else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
        else if (k === 'html') node.innerHTML = v;
        else node.setAttribute(k, v);
    }
    for (const child of children) {
        if (child == null) continue;
        node.append(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return node;
}

function setMain(node) {
    const main = document.getElementById('app-main');
    main.innerHTML = '';
    main.append(typeof node === 'string' ? (() => { const d = document.createElement('div'); d.innerHTML = node; return d; })() : node);
    document.body.classList.toggle('has-bottom-bar', !!main.querySelector('.doc-bottom-bar'));
}

function showError(container, msg) {
    const existing = container.querySelector('.alert-error');
    if (existing) existing.remove();
    const alert = el('div', { class: 'alert alert-error' }, msg);
    container.prepend(alert);
}

// link: a document id (renders "View") or { href, label }
function showToast(msg, link, dismissSeconds) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const id = 'toast-' + Date.now();
    const toast = el('div', { class: 'toast', id });
    const linkHtml = link && typeof link === 'object' ? ` <a href="${esc(link.href)}" class="toast-link">${esc(link.label || t('Open'))}</a>`
        : link ? ` <a href="#/documents/${esc(link)}" class="toast-link">${t('View')}</a>` : '';
    toast.innerHTML = `<span>${esc(msg)}</span>${linkHtml}<button class="toast-dismiss" title="${t('Dismiss')}" aria-label="${t('Dismiss')}">×</button>`;
    container.append(toast);
    toast.querySelector('.toast-dismiss').addEventListener('click', () => toast.remove());
    const a = toast.querySelector('.toast-link');
    if (a) a.addEventListener('click', () => toast.remove());
    setTimeout(() => { if (toast.parentNode) toast.remove(); }, (dismissSeconds || 30) * 1000);
}

async function pollActivity() {
    if (!state.user) return;
    try {
        // After the first fetch only the rows newer than the newest seen are asked for (up to 100), so a busy
        // meeting cannot push an event past the poll (Phase W.5)
        const since = state.lastActivityTime;
        const data = await api('GET', since ? `/activity?since=${encodeURIComponent(since)}` : '/activity');
        const events = data.activity || [];
        if (!events.length) return;
        const newest = events[0].created_at;
        if (state.lastActivityTime && newest > state.lastActivityTime) {
            const dismissSecs = (state.config && state.config.toast_dismiss_seconds) || 30;
            for (const e of events) {
                if (e.created_at <= state.lastActivityTime) break;
                if (e.action === 'voting_scheduled') {
                    let meta = {};
                    try { meta = JSON.parse(e.metadata || '{}'); } catch {}
                    const mins = meta.countdown_minutes;
                    const docLabel = e.document_title || 'a document';
                    const msg = `⏱ Voting for "${docLabel}" opens in ${mins} minute${mins !== 1 ? 's' : ''}`;
                    showToast(msg, e.document_id, dismissSecs);
                }
            }
        }
        state.lastActivityTime = newest;
        if (state.activitySeenTime) {
            const unseen = events.filter(e => e.created_at > state.activitySeenTime && e.user_id !== state.user.id).length;
            state.activityUnread = since ? (state.activityUnread || 0) + unseen : unseen;
            updateHeader();
        }
    } catch {}
}

/* ===== Proposal list order and filter (remembered per device) ===== */
function proposalPrefs() {
    const prefs = { filter: 'all', sort: 'doc' };
    try { Object.assign(prefs, JSON.parse(localStorage.getItem('vt_proposal_prefs') || '{}')); } catch {}
    if (!['all', 'page', 'unvoted'].includes(prefs.filter)) prefs.filter = 'all';
    if (!['doc', 'discussed', 'voted', 'newest'].includes(prefs.sort)) prefs.sort = 'doc';
    return prefs;
}

function saveProposalPrefs(prefs) {
    try { localStorage.setItem('vt_proposal_prefs', JSON.stringify(prefs)); } catch {}
}

function sortProposals(list, mode) {
    const byDoc = (a, b) => a.char_start !== b.char_start ? a.char_start - b.char_start : new Date(a.created_at) - new Date(b.created_at);
    const votes = v => (v.votes_for || 0) + (v.votes_against || 0) + (v.votes_abstain || 0);
    const sorted = [...list];
    if (mode === 'discussed') sorted.sort((a, b) => (b.comment_count || 0) - (a.comment_count || 0) || byDoc(a, b));
    else if (mode === 'voted') sorted.sort((a, b) => votes(b) - votes(a) || byDoc(a, b));
    else if (mode === 'newest') sorted.sort((a, b) => b.id - a.id);
    else sorted.sort(byDoc);
    return sorted;
}

// A proposal still open to votes that the signed-in voter has not voted on
function isUnvoted(v) {
    return v.my_vote == null && !['withdrawn', 'rejected', 'not_applicable', 'merged'].includes(v.status);
}

// Mirrors POST /variants/:id/vote: a signed-in voter on a document that still takes ballots
function votingOpen(doc) {
    return !!state.user && hasLevel(doc, 'voter') && ['draft', 'open', 'voting'].includes(doc.status);
}

/* ===== Modal ===== */
// Every modal is a dialog: focus moves in on open and back to the opener on close, Escape cancels, Tab wraps (Phase K)
const MODAL_TEXT = 'input:not([type]), input[type="text"], textarea';
const MODAL_FOCUSABLE = 'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
let modalOpener = null;
let modalKeysWired = false;
let modalInitial = new Map();

function openModal(contentHtml, title = '') {
    const overlay = document.getElementById('modal-overlay');
    const box = document.getElementById('modal-box');
    // Fresh node per modal: listeners a previous modal attached to the content must not fire for this one
    const content = document.getElementById('modal-content').cloneNode(false);
    document.getElementById('modal-content').replaceWith(content);
    content.innerHTML = title ? `<div class="modal-title" id="modal-title">${esc(title)}</div>${contentHtml}` : contentHtml;
    if (overlay.classList.contains('hidden')) modalOpener = document.activeElement;
    overlay.classList.remove('hidden');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('tabindex', '-1');
    if (title) box.setAttribute('aria-labelledby', 'modal-title'); else box.removeAttribute('aria-labelledby');
    document.getElementById('modal-close').onclick = closeModal; document.getElementById('modal-close').setAttribute('aria-label', t('Close'));
    overlay.onclick = e => { if (e.target === overlay) requestCloseModal(); };
    content.addEventListener('click', e => { if (e.target.closest('.modal-cancel')) closeModal(); });
    modalInitial = new Map([...content.querySelectorAll(MODAL_TEXT)].map(n => [n, n.value]));
    wireModalKeys();
    // Phone sheet: focus the sheet itself so the on-screen keyboard does not open before the reader has seen it
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const first = coarse ? null : [...content.querySelectorAll(MODAL_FOCUSABLE)].find(n => !n.classList.contains('modal-cancel'));
    (first || box).focus();
}

// Escape and a click on the dim overlay are easy to hit by accident; ask before dropping typed text (K.4)
function requestCloseModal() {
    const dirty = [...modalInitial].some(([n, v]) => document.contains(n) && n.value !== v);
    if (dirty && !confirm(t('Discard what you typed?'))) return;
    closeModal();
}

function closeModal() {
    modalInitial = new Map();
    document.getElementById('modal-overlay').classList.add('hidden');
    document.getElementById('modal-content').innerHTML = '';
    const opener = modalOpener;
    modalOpener = null;
    if (opener && opener !== document.body && document.contains(opener)) opener.focus();
    else { const main = document.getElementById('app-main'); if (main) { main.setAttribute('tabindex', '-1'); main.focus(); } }
}

function wireModalKeys() {
    if (modalKeysWired) return;
    modalKeysWired = true;
    document.addEventListener('keydown', e => {
        const overlay = document.getElementById('modal-overlay');
        if (!overlay || overlay.classList.contains('hidden')) return;
        if (e.key === 'Escape') { e.preventDefault(); requestCloseModal(); return; }
        if (e.key !== 'Tab') return;
        const box = document.getElementById('modal-box');
        const nodes = [...box.querySelectorAll(MODAL_FOCUSABLE)].filter(n => n.offsetParent !== null);
        if (!nodes.length) { e.preventDefault(); box.focus(); return; }
        const first = nodes[0], last = nodes[nodes.length - 1], active = document.activeElement;
        if (e.shiftKey && (active === first || active === box)) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
        else if (!box.contains(active)) { e.preventDefault(); first.focus(); }
    });
}

/* ===== Header ===== */
function updateHeader() {
    const loginBtn = document.getElementById('login-btn');
    const userMenu = document.getElementById('user-menu');
    const nameSpan = document.getElementById('user-name-display');
    if (state.user) {
        loginBtn.classList.add('hidden');
        userMenu.classList.remove('hidden');
        nameSpan.textContent = state.user.display_name || state.user.email;
    } else {
        loginBtn.classList.remove('hidden');
        userMenu.classList.add('hidden');
    }
    const badge = document.getElementById('act-badge');
    if (badge) { badge.textContent = state.activityUnread || ''; badge.classList.toggle('hidden', !state.activityUnread); }
    const usersLink = document.getElementById('nav-users-link');
    if (usersLink) usersLink.classList.toggle('hidden', !(state.user && state.user.role === 'superadmin'));
    const feedbackLink = document.getElementById('nav-feedback-link');
    if (feedbackLink) feedbackLink.classList.toggle('hidden', !(state.user && state.user.role === 'superadmin'));
    const suggestBtn = document.getElementById('suggest-btn');
    if (suggestBtn) suggestBtn.classList.toggle('hidden', !state.user);
}

/* ===== Router ===== */
const routes = [
    [/^#\/login$/, () => viewLogin()],
    [/^#\/documents$/, viewDocumentList],
    [/^#\/documents\/(\d+)\/conflicts$/, params => viewConflictResolution(params[1])],
    [/^#\/documents\/(\d+)\/final-vote$/, params => viewFinalVoting(params[1])],
    [/^#\/documents\/(\d+)\/resolved-text$/, params => viewResolvedText(params[1])],
    [/^#\/documents\/(\d+)\/review$/, params => viewDocumentReview(params[1])],
    [/^#\/documents\/(\d+)\/moderation$/, params => viewModeration(params[1])],
    [/^#\/admin\/users$/, () => viewUserAdmin()],
    [/^#\/feedback$/, () => viewFeedback()],
    [/^#\/documents\/(\d+)$/, params => viewDocument(params[1])],
    [/^#\/documents\/(\d+)\/line\/(\d+)$/, params => viewDocument(params[1], parseInt(params[2]))],
    [/^#\/variants\/(\d+)$/, params => viewVariant(params[1])],
    [/^#\/activity$/, viewActivity],
    [/^#\/profile$/, () => viewProfile()],
];

async function router() {
    if (state.votingBannerInterval) { clearInterval(state.votingBannerInterval); state.votingBannerInterval = null; }
    const hash = location.hash || '#/login';
    if (hash !== '#/login') state.loginReason = null;
    for (const a of document.querySelectorAll('#app-nav .nav-link')) {
        if (hash.startsWith(`#/${a.dataset.route}`)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    for (const [pattern, handler] of routes) {
        const m = hash.match(pattern);
        if (m) {
            setMain(el('div', { class: 'loading-spinner', role: 'status' }, t('Loading…')));
            try { await handler(m); } catch (err) {
                // A shared link opened without a session: sign in, then come back here
                if (!state.user && (err.status === 401 || err.status === 403)) { state.afterLogin = hash; location.hash = '#/login'; return; }
                setMain(`<div class="page-container"><div class="alert alert-error">${esc(err.message)}</div></div>`);
            }
            return;
        }
    }
    location.hash = '#/documents';
}

// Serialise navigations: a new route waits for the previous handler to finish,
// so a still-running view cannot replace the DOM out from under the next one.
let routerQueue = Promise.resolve();
function runRoute() {
    routerQueue = routerQueue.then(router);
    return routerQueue;
}

/* ===== View: Document List ===== */
async function viewDocumentList() {
    if (!state.user) { location.hash = '#/login'; return; }

    const data = await api('GET', '/documents');
    const docs = data.documents || [];

    const canCreate = canCreateDocuments();
    const wrap = el('div', { class: 'page-container' });
    wrap.innerHTML = `
        <div class="page-header">
            <h1 class="page-title">${t('Documents')}</h1>
            ${canCreate ? `<button id="create-doc-btn" class="btn btn-primary">${t('+ New document')}</button>` : ''}
        </div>
        ${canCreate ? '' : `<p id="creator-notice" class="text-muted mb-2">${t('You can take part in documents you are invited to. Ask the site administrator for permission to create documents.')}</p>`}
        <div id="doc-list"></div>
    `;

    const list = wrap.querySelector('#doc-list');
    if (docs.length === 0) {
        list.innerHTML = canCreate
            ? `<div class="empty-state"><h3>${t('No documents yet')}</h3><p>${t('Create a document to get started.')}</p></div>`
            : `<div class="empty-state"><h3>${t('No documents yet')}</h3><p>${t('Documents appear here once you are invited to one, or when an owner opens one to all members.')}</p></div>`;
    } else {
        list.innerHTML = `<div class="doc-grid">${docs.map(d => `
            <a href="#/documents/${esc(d.id)}" class="doc-card">
                <div class="doc-card-title">${esc(d.title)}</div>
                <div class="doc-card-meta">
                    <span>${statusBadge(d.status)}</span>
                    <span>${t('{lines} lines · {pages} pages', { lines: esc(d.total_lines), pages: esc(d.total_pages) })}</span>
                    <span>${t('by {name}', { name: esc(d.owner_name) })}</span>
                    <span>${timeAgo(d.updated_at)}</span>
                </div>
            </a>`).join('')}
        </div>`;
    }

    setMain(wrap);

    const createBtn = document.getElementById('create-doc-btn');
    if (createBtn) createBtn.addEventListener('click', () => openCreateDocModal());
}

/* ===== View: Document ===== */
async function viewDocument(docId, linkedLine = null) {
    const [docData, variantData] = await Promise.all([
        api('GET', `/documents/${docId}`),
        api('GET', `/documents/${docId}/variants`).catch(() => ({ variants: [] })),
    ]);

    const doc = docData.document;
    if (variantData.closed) return viewResolvedText(docId, { closed: true });
    const rawVariants = variantData.variants || [];
    const heatConfig = variantData.comment_heat || { orange: 10, red: 25 };
    const variants = rawVariants;
    const canPropose = hasLevel(doc, ['voting', 'final_voting'].includes(doc.status) ? 'supervisor' : 'proposer') && !['resolved', 'archived'].includes(doc.status);
    const proposeNeedsLogin = !state.user && doc.status === 'open';

    // Overlap map: variantId → [{id, num}] for all pairs whose char ranges intersect (rebuilt after a new proposal)
    const overlapMap = {};
    function rebuildOverlaps() {
        for (const k of Object.keys(overlapMap)) delete overlapMap[k];
        // variants arrive sorted by char_start, so the inner loop can stop at the first one starting after a ends (Phase W.6)
        for (let i = 0; i < variants.length; i++) {
            const a = variants[i];
            for (let j = i + 1; j < variants.length; j++) {
                const b = variants[j];
                if (b.char_start >= a.char_end && b.char_start > a.char_start) break;
                if (a.char_start < b.char_end && a.char_end > b.char_start) {
                    (overlapMap[a.id] = overlapMap[a.id] || []).push({ id: b.id, num: b.proposal_num });
                    (overlapMap[b.id] = overlapMap[b.id] || []).push({ id: a.id, num: a.proposal_num });
                }
            }
        }
    }
    rebuildOverlaps();
    state.docCache[docId] = doc;

    let parsedSettings = {};
    try { parsedSettings = typeof doc.settings === 'object' ? doc.settings : JSON.parse(doc.settings || '{}'); } catch {}
    let currentPage = parsedSettings.skip_empty_pages !== false && doc.first_text_page > 1 ? doc.first_text_page : 1;

    const linesData = await api('GET', `/documents/${docId}/lines?page=${currentPage}`);
    const lines = linesData.lines || [];
    state.docLines[docId] = state.docLines[docId] || {};
    state.docLines[docId][currentPage] = lines;

    const autoPaged = parsedSettings.lines_per_page === 'auto';

    const wrap = el('div', { class: 'doc-layout' });

    // Text panel
    const textPanel = el('div', { class: 'doc-text-panel' });
    textPanel.innerHTML = `
        <div class="doc-text-header">
            <div>
                <h2>${esc(doc.title)}</h2>
                <span>${statusBadge(doc.status)}</span>
            </div>
            <div class="flex gap-1 items-center">
                ${(doc.status === 'voting' || doc.status === 'final_voting') && hasLevel(doc, 'supervisor') ? `<a href="#/documents/${esc(String(docId))}/review" class="btn btn-primary btn-sm">${t('Review')}</a>` : ''}${(['resolved', 'archived'].includes(doc.status) && state.user) || (doc.status === 'final_voting' && hasLevel(doc, 'supervisor')) ? `<a href="#/documents/${esc(String(docId))}/resolved-text" class="btn btn-ghost btn-sm">${t('Resolved text')}</a>` : ''}
                ${hasLevel(doc, 'editor') ? `<button class="btn btn-ghost btn-sm" id="doc-settings-btn">${t('Settings')}</button>` : ''}
                ${hasLevel(doc, 'editor') && doc.status === 'draft' ? `<button class="btn btn-ghost btn-sm" id="doc-edit-text-btn">${t('Edit text')}</button>` : ''}
                ${doc.owner_id === (state.user && state.user.id) && canCreateDocuments() ? `<button class="btn btn-ghost btn-sm" id="doc-copy-btn">${t('Copy')}</button>` : ''}
                ${hasLevel(doc, 'supervisor') ? `<button class="btn btn-ghost btn-sm" id="doc-status-btn">${t('Change status')}</button>` : ''}
                ${state.user ? `<span class="menu-anchor">
                    <button class="btn btn-ghost btn-sm" id="doc-export-btn" aria-haspopup="menu" aria-expanded="false">${t('Export')}</button>
                    <div class="menu-overlay hidden" id="doc-export-menu" role="menu">
                        <button class="menu-item" role="menuitem" data-export="all">${t('All proposals (CSV)')}</button>
                        <button class="menu-item" role="menuitem" data-export="mine">${t('My proposals (CSV)')}</button>
                        ${hasLevel(doc, 'admin') ? `<button class="menu-item" role="menuitem" data-export="markdown">${t('Text as markdown')}</button>` : ''}
                    </div>
                </span>` : ''}
            </div>
        </div>
        <div class="doc-text-body" id="doc-lines-container"></div>
        <div class="pagination" id="doc-pagination"></div>
    `;

    renderLines(textPanel.querySelector('#doc-lines-container'), lines, variants);
    renderPagination(textPanel.querySelector('#doc-pagination'), currentPage, doc.total_pages, docId);

    // Sidebar
    const sidebar = el('div', { class: 'doc-sidebar' });

    // Document meta
    const metaSection = el('div', { class: 'sidebar-section' });
    metaSection.innerHTML = `
        <div class="sidebar-header">${t('Document info')}</div>
        <div class="sidebar-body">
            <p class="text-muted mb-1">${esc(doc.description) || `<em>${t('No description')}</em>`}</p>
            <p class="text-muted">${t('Owner: {name}', { name: `<span class="author-tip" title="${esc([doc.owner_name, doc.owner_organization].filter(Boolean).join(' · '))}">${esc(doc.owner_name)}</span>` })}</p>
            <p class="text-muted">${t('{lines} lines · {pages} pages', { lines: doc.total_lines, pages: doc.total_pages })}</p>
            ${hasLevel(doc, 'supervisor') ? `<button class="btn btn-ghost btn-sm mt-2" id="access-btn">${t('Manage access')}</button> <a href="#/documents/${esc(String(docId))}/moderation" class="btn btn-ghost btn-sm mt-2">${t('Moderation')}</a>` : ''}
        </div>
    `;


    // Proposal list: filter (All · This page · Not yet voted by me) and order, remembered per device.
    // Rendered into the sidebar and, on phones, into the proposals sheet opened from the bottom bar.
    const prefs = proposalPrefs();
    const canFilterUnvoted = votingOpen(doc);

    function getPageVariants() {
        const pageLines = state.docLines[docId][currentPage] || [];
        if (!pageLines.length) return [];
        const pageStart = pageLines[0].char_offset_start;
        const pageEnd = pageLines[pageLines.length - 1].char_offset_end;
        return variants.filter(v => v.char_start < pageEnd && v.char_end > pageStart);
    }

    function activeFilter() { return prefs.filter === 'unvoted' && !canFilterUnvoted ? 'all' : prefs.filter; }

    function controlsHtml() {
        return `<div class="proposal-controls">
            <select class="proposal-filter" aria-label="${t('Show')}">
                <option value="all">${t('All ({n})', { n: variants.length })}</option>
                <option value="page">${t('This page ({n})', { n: getPageVariants().length })}</option>
                ${canFilterUnvoted ? `<option value="unvoted">${t('Not yet voted by me ({n})', { n: variants.filter(isUnvoted).length })}</option>` : ''}
            </select>
            <select class="proposal-sort" aria-label="${t('Order')}">
                <option value="doc">${t('Document order')}</option>
                <option value="discussed">${t('Most discussed')}</option>
                <option value="voted">${t('Most voted')}</option>
                <option value="newest">${t('Newest')}</option>
            </select>
        </div>`;
    }

    function renderVariantList() {
        const filter = activeFilter();
        const base = filter === 'page' ? getPageVariants() : filter === 'unvoted' ? variants.filter(isUnvoted) : variants;
        const displayed = sortProposals(base, prefs.sort);
        const totalComments = variants.reduce((s, v) => s + (v.comment_count || 0), 0);
        const emptyText = filter === 'page' ? t('No proposals on this page.') : filter === 'unvoted' ? t('You have voted on every open proposal.') : t('No proposals yet.');
        const html = displayed.length === 0
            ? `<p class="text-muted">${emptyText}</p>`
            : displayed.map(v => renderVariantCard(v, overlapMap[v.id] || [], totalComments, heatConfig)).join('');
        // The controls are built once per holder and only their counts and values refreshed, so an open select keeps focus
        const counts = { all: t('All ({n})', { n: variants.length }), page: t('This page ({n})', { n: getPageVariants().length }), unvoted: t('Not yet voted by me ({n})', { n: variants.filter(isUnvoted).length }) };
        for (const holder of document.querySelectorAll('.proposal-controls-holder')) {
            if (!holder.querySelector('.proposal-controls')) {
                holder.innerHTML = controlsHtml();
                holder.querySelector('.proposal-filter').addEventListener('change', e => { prefs.filter = e.target.value; saveProposalPrefs(prefs); renderVariantList(); });
                holder.querySelector('.proposal-sort').addEventListener('change', e => { prefs.sort = e.target.value; saveProposalPrefs(prefs); renderVariantList(); });
            }
            const filterSel = holder.querySelector('.proposal-filter');
            for (const opt of filterSel.options) opt.textContent = counts[opt.value];
            filterSel.value = filter;
            holder.querySelector('.proposal-sort').value = prefs.sort;
        }
        for (const list of document.querySelectorAll('#variants-list, #variants-list-sheet')) list.innerHTML = html;
        const bottomBtn = document.getElementById('bottom-proposals-btn');
        if (bottomBtn) bottomBtn.textContent = variants.length === 1 ? t('{n} proposal', { n: 1 }) : t('{n} proposals', { n: variants.length });
    }

    const varSection = el('div', { class: 'sidebar-section' });
    varSection.innerHTML = `
        <div class="sidebar-header">
            <span>${t('Proposals')}</span>
            ${canPropose ? `<button class="btn btn-primary btn-sm" id="propose-btn">${t('Propose')}</button>` : proposeNeedsLogin ? `<button class="btn btn-primary btn-sm propose-login-btn" id="propose-login-btn">${t('Propose a change')}</button>` : ''}
        </div>
        <div class="proposal-controls-holder"></div>
        <div class="sidebar-body" id="variants-list"></div>
    `;

    // Phone-only sticky bar: the sidebar stacks below the whole text on narrow screens
    const bottomBar = el('div', { class: 'doc-bottom-bar', id: 'doc-bottom-bar' });
    bottomBar.innerHTML = `<button class="btn btn-ghost" id="bottom-proposals-btn">${variants.length === 1 ? t('{n} proposal', { n: 1 }) : t('{n} proposals', { n: esc(variants.length) })}</button>${canPropose ? `<button class="btn btn-primary" id="bottom-propose-btn">${t('Propose')}</button>` : proposeNeedsLogin ? `<button class="btn btn-primary propose-login-btn" id="bottom-propose-login-btn">${t('Propose a change')}</button>` : ''}`;

    sidebar.append(metaSection, varSection);
    wrap.append(textPanel, sidebar, bottomBar);
    setMain(wrap);

    // Voting countdown banner
    if (doc.voting_scheduled_at && doc.status === 'open') {
        const scheduledMs = new Date(doc.voting_scheduled_at).getTime();
        const canCancel = hasLevel(doc, 'supervisor');
        const banner = el('div', { class: 'voting-banner', id: 'voting-banner' });
        banner.innerHTML = `<span id="voting-banner-countdown"></span>${canCancel ? `<button class="btn btn-ghost btn-sm" id="voting-banner-cancel">${t('Cancel')}</button>` : ''}`;
        textPanel.querySelector('.doc-text-header').insertAdjacentElement('afterend', banner);

        function tickBanner() {
            const countdown = document.getElementById('voting-banner-countdown');
            if (!countdown) return;
            const remaining = scheduledMs - Date.now();
            if (remaining <= 0) {
                // The server flips the status on its own clock — poll it instead of reloading in a loop
                clearInterval(state.votingBannerInterval);
                countdown.textContent = t('⏱ Voting is opening…');
                state.votingBannerInterval = setInterval(async () => {
                    try { const d = await api('GET', `/documents/${docId}`); if (d.document.status !== 'open' || !d.document.voting_scheduled_at) location.reload(); } catch {}
                }, 5000);
                return;
            }
            const totalMins = Math.floor(remaining / 60000);
            const secs = Math.floor((remaining % 60000) / 1000);
            const hrs = Math.floor(totalMins / 60);
            const mins = totalMins % 60;
            const display = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}:${String(secs).padStart(2, '0')}`;
            countdown.textContent = t('⏱ Voting opens in {time}', { time: display });
        }
        tickBanner();
        state.votingBannerInterval = setInterval(tickBanner, 1000);

        if (canCancel) {
            document.getElementById('voting-banner-cancel').addEventListener('click', async () => {
                try {
                    await api('POST', `/documents/${docId}/status`, { cancel_schedule: true });
                    location.reload();
                } catch (err) { alert(err.message); }
            });
        }
    }

    renderVariantList();

    // Events: variant list — click, hover highlight, goto-page
    const variantsList = wrap.querySelector('#variants-list');
    if (variantsList) {
        variantsList.addEventListener('click', async e => {
            const overlapBtn = e.target.closest('.overlap-indicator');
            if (overlapBtn) {
                e.stopPropagation();
                const card = overlapBtn.closest('.variant-card');
                const ids = (overlapBtn.dataset.overlapIds || '').split(',').filter(Boolean);
                const groupCards = [card, ...ids.map(id => variantsList.querySelector(`.variant-card[data-id="${id}"]`)).filter(Boolean)];
                const wasHighlighted = card.classList.contains('overlap-highlight');
                variantsList.querySelectorAll('.overlap-highlight').forEach(c => c.classList.remove('overlap-highlight'));
                if (!wasHighlighted) groupCards.forEach(c => c.classList.add('overlap-highlight'));
                return;
            }
            const link = e.target.closest('.goto-link[data-page]');
            if (link) {
                e.stopPropagation();
                const card = link.closest('.variant-card');
                const lineStart = card ? parseInt(card.dataset.lineStart) : NaN;
                await navigatePage(parseInt(link.dataset.page), isNaN(lineStart) ? null : lineStart);
                return;
            }
            const card = e.target.closest('.variant-card[data-id]');
            if (card) location.hash = `#/variants/${card.dataset.id}`;
        });

        variantsList.addEventListener('keydown', e => {
            const card = e.target.closest('.variant-card[data-id]');
            if (card && e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); location.hash = `#/variants/${card.dataset.id}`; }
        });

        variantsList.addEventListener('mouseover', e => {
            const card = e.target.closest('.variant-card[data-id]');
            if (!card) return;
            const charStart = parseInt(card.dataset.charStart);
            const charEnd = parseInt(card.dataset.charEnd);
            const currentLines = (state.docLines[docId] || {})[currentPage] || [];
            const onPage = currentLines.some(l => l.char_offset_start < charEnd && l.char_offset_end > charStart);
            if (onPage) {
                textPanel.querySelector('#doc-lines-container').querySelectorAll('.line-text').forEach(span => {
                    const cs = parseInt(span.dataset.charStart), ce = parseInt(span.dataset.charEnd);
                    if (cs < charEnd && ce > charStart) span.classList.add('hover-highlight');
                });
            }
            const targetPage = parseInt(card.dataset.pageStart);
            if (!isNaN(targetPage)) {
                const gotoLink = card.querySelector('.goto-link');
                if (gotoLink) { gotoLink.textContent = t('↗ p.{n}', { n: targetPage }); gotoLink.dataset.page = targetPage; gotoLink.style.display = ''; }
            }
            const overlapIndicator = card.querySelector('.overlap-indicator');
            if (overlapIndicator) overlapIndicator.style.display = '';
        });

        variantsList.addEventListener('mouseout', e => {
            const card = e.target.closest('.variant-card[data-id]');
            if (!card || card.contains(e.relatedTarget)) return;
            textPanel.querySelector('#doc-lines-container').querySelectorAll('.hover-highlight').forEach(el => el.classList.remove('hover-highlight'));
            const gotoLink = card.querySelector('.goto-link');
            if (gotoLink) { gotoLink.style.display = 'none'; delete gotoLink.dataset.page; }
            const overlapIndicator = card.querySelector('.overlap-indicator');
            if (overlapIndicator) overlapIndicator.style.display = 'none';
        });
    }

    // Event: clicking a highlighted line
    textPanel.querySelector('#doc-lines-container').addEventListener('click', e => {
        const lineEl = e.target.closest('.line-text[data-variant-id]');
        if (lineEl && window.getSelection().isCollapsed) location.hash = `#/variants/${lineEl.dataset.variantId}`;
    });

    // Pagination
    const paginationEl = textPanel.querySelector('#doc-pagination');

    async function navigatePage(page, scrollToLine) {
        page = Math.max(1, Math.min(doc.total_pages, page));
        const lc = textPanel.querySelector('#doc-lines-container');
        if (page !== currentPage) {
            currentPage = page;
            const ld = await api('GET', `/documents/${docId}/lines?page=${page}`);
            state.docLines[docId][page] = ld.lines;
            lc.querySelectorAll('.hover-highlight').forEach(el => el.classList.remove('hover-highlight'));
            renderLines(lc, ld.lines, variants);
            renderPagination(paginationEl, page, doc.total_pages, docId);
        }
        renderVariantList();
        if (scrollToLine) {
            const target = lc.querySelector(`.doc-line[data-line-num="${scrollToLine}"]`);
            if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }

    paginationEl.addEventListener('click', async e => {
        const btn = e.target.closest('button[data-page]');
        if (btn) { await navigatePage(parseInt(btn.dataset.page)); return; }
        if (e.target.closest('button[data-action="jump"]')) {
            const input = paginationEl.querySelector('#page-jump-input');
            await navigatePage(parseInt(input.value) || currentPage);
        }
    });

    paginationEl.addEventListener('keydown', async e => {
        if (e.key === 'Enter' && e.target.id === 'page-jump-input') {
            await navigatePage(parseInt(e.target.value) || currentPage);
        }
    });

    // Settings button
    const settingsBtn = textPanel.querySelector('#doc-settings-btn');
    if (settingsBtn) settingsBtn.addEventListener('click', () => openDocSettingsModal(doc));

    const editTextBtn = textPanel.querySelector('#doc-edit-text-btn');
    if (editTextBtn) editTextBtn.addEventListener('click', () => openEditTextModal(doc, autoPaged));

    // Copy button — opens New Document modal pre-filled with this document's text and title
    const copyBtn = textPanel.querySelector('#doc-copy-btn');
    if (copyBtn) copyBtn.addEventListener('click', async () => {
        copyBtn.disabled = true; copyBtn.textContent = t('Loading…');
        try {
            const { text } = await api('GET', `/documents/${docId}/text${autoPaged ? '?format=paged' : ''}`);
            openCreateDocModal({ title: t('{title} (copy)', { title: doc.title }), text, linesPerPage: parsedSettings.lines_per_page, copyFrom: doc.id });
        } finally {
            copyBtn.disabled = false; copyBtn.textContent = t('Copy');
        }
    });

    // Export menu (signed-in readers only): proposals as CSV in the committee's column form, the text as markdown for admins
    if (state.menuListener) { document.removeEventListener('click', state.menuListener); document.removeEventListener('keydown', state.menuListener); state.menuListener = null; }
    const exportBtn = textPanel.querySelector('#doc-export-btn');
    const exportMenu = textPanel.querySelector('#doc-export-menu');
    const closeExportMenu = () => { exportMenu.classList.add('hidden'); exportBtn.setAttribute('aria-expanded', 'false'); };
    if (exportBtn) exportBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = exportMenu.classList.toggle('hidden');
        exportBtn.setAttribute('aria-expanded', String(!open));
    });
    if (exportBtn) {
        state.menuListener = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !exportMenu.contains(e.target)) closeExportMenu(); };
        document.addEventListener('click', state.menuListener);
        document.addEventListener('keydown', state.menuListener);
    }
    if (exportMenu) exportMenu.addEventListener('click', async (e) => {
        const item = e.target.closest('[data-export]');
        if (!item) return;
        closeExportMenu();
        const safe = doc.title.replace(/[^a-z0-9]/gi, '_');
        try {
            if (item.dataset.export === 'markdown') {
                const { text } = await api('GET', `/documents/${docId}/text${autoPaged ? '?format=paged' : ''}`);
                downloadFile(`${safe}.md`, text, 'text/markdown;charset=utf-8;');
                return;
            }
            const mine = item.dataset.export === 'mine';
            const { text } = await api('GET', `/documents/${docId}/text`);
            const rows = proposalsCsvRows(doc, variants.filter(v => !mine || v.proposed_by === state.user.id), text);
            downloadFile(`${safe}_${mine ? 'my_' : ''}proposals.csv`, csvText(rows), 'text/csv;charset=utf-8;');
        } catch (err) { alert(err.message); }
    });

    // Status button
    const statusBtn = textPanel.querySelector('#doc-status-btn');
    if (statusBtn) statusBtn.addEventListener('click', () => openStatusModal(doc));

    // Access button
    const accessBtn = metaSection.querySelector('#access-btn');
    if (accessBtn) accessBtn.addEventListener('click', () => openAccessModal(docId));

    // Text selection → char offset tracking
    let pendingSelection = null;
    const linesContainer = textPanel.querySelector('#doc-lines-container');
    const captureSelection = () => {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        // A collapse (e.g. the mousedown on a button) keeps the captured range; a new selection elsewhere drops it
        if (!linesContainer.contains(sel.anchorNode)) { if (!sel.isCollapsed) pendingSelection = null; return; }
        if (sel.isCollapsed || !sel.toString().trim()) { pendingSelection = null; return; }
        const anchor = resolveSelectionOffset(sel.anchorNode, sel.anchorOffset);
        let focus = resolveSelectionOffset(sel.focusNode, sel.focusOffset);
        if (focus === null && !linesContainer.contains(sel.focusNode)) {
            // Dragged past the text panel: clamp to the first or last line on the page
            const lines = linesContainer.querySelectorAll('.line-text');
            const forward = sel.anchorNode.compareDocumentPosition(sel.focusNode) & Node.DOCUMENT_POSITION_FOLLOWING;
            focus = lines.length ? parseInt(forward ? lines[lines.length - 1].dataset.charEnd : lines[0].dataset.charStart) : null;
        }
        if (anchor === null || focus === null) { pendingSelection = null; return; }
        const text = sel.toString().replace(/\n+$/, '');
        const charStart = Math.min(anchor, focus);
        const charEnd = Math.min(Math.max(anchor, focus), charStart + text.length);
        if (charStart >= charEnd) { pendingSelection = null; return; }
        pendingSelection = { char_start: charStart, char_end: charEnd, text };
    };
    if (state.selectionListener) document.removeEventListener('selectionchange', state.selectionListener);
    state.selectionListener = captureSelection;
    document.addEventListener('selectionchange', captureSelection);
    linesContainer.addEventListener('mouseup', captureSelection);

    // After a proposal or variant is created the reader stays put: refresh highlights + list, offer the page in a toast
    async function onProposalCreated(created) {
        try {
            const vd = await api('GET', `/documents/${docId}/variants`);
            variants.length = 0;
            variants.push(...(vd.variants || []));
            rebuildOverlaps();
        } catch {}
        renderLines(linesContainer, state.docLines[docId][currentPage] || [], variants);
        renderVariantList();
        const mine = variants.find(x => x.id === created.id);
        showToast(t('Proposal #{n} added', { n: mine ? mine.proposal_num : created.id }), { href: `#/variants/${created.id}`, label: t('Open') });
    }

    // Propose: sidebar button, phone bottom bar, and the floating selection toolbar (selection.js)
    const proposeBtn = varSection.querySelector('#propose-btn');
    if (proposeBtn) proposeBtn.addEventListener('click', () => openProposeModal(doc, pendingSelection, onProposalCreated));
    if (proposeBtn) wireSelectionToolbar({ doc, linesContainer, variants, getSelection: () => pendingSelection, onCreated: onProposalCreated });
    const bottomProposeBtn = bottomBar.querySelector('#bottom-propose-btn');
    if (bottomProposeBtn) bottomProposeBtn.addEventListener('click', () => openProposeModal(doc, pendingSelection, onProposalCreated));
    // Visitors: the same spot carries a button that explains the login and brings them back here afterwards
    for (const btn of wrap.querySelectorAll('.propose-login-btn')) btn.addEventListener('click', () => { state.afterLogin = location.hash; state.loginReason = 'propose'; location.hash = '#/login'; });

    // Phone: the proposal list as a sheet with the same filter and order controls
    bottomBar.querySelector('#bottom-proposals-btn').addEventListener('click', () => {
        openModal('<div class="proposal-controls-holder"></div><div id="variants-list-sheet" class="sheet-list"></div>', t('Proposals'));
        renderVariantList();
        document.getElementById('modal-content').addEventListener('click', e => {
            const card = e.target.closest('.variant-card[data-id]');
            if (card) { closeModal(); location.hash = `#/variants/${card.dataset.id}`; }
        });
    });

    // Consume back-from-variant scroll target
    const jump = state.pendingVariantJump;
    if (jump && String(jump.docId) === String(docId)) {
        state.pendingVariantJump = null;
        await navigatePage(jump.page, jump.lineStart);
    }

    // A shared link to a line (UC-34): open its page, scroll to it and mark it until the reader acts
    clearLinkedLine();
    if (linkedLine) {
        try {
            const ld = await api('GET', `/documents/${docId}/lines?line=${linkedLine}`);
            await navigatePage(ld.page, linkedLine);
            markLinkedLine(linkedLine);
        } catch (err) { showToast(err.message); }
    }
    // Clicking a line number copies a link to that line and marks it
    linesContainer.addEventListener('click', e => {
        const num = e.target.closest('.line-num');
        if (!num) return;
        const n = num.parentElement.dataset.lineNum;
        const url = `${location.origin}${location.pathname}#/documents/${docId}/line/${n}`;
        if (navigator.clipboard) navigator.clipboard.writeText(url).catch(() => {});
        markLinkedLine(n);
        showToast(t('Link to line {n} copied', { n }), null, 4);
    });
}

function markLinkedLine(lineNum) {
    clearLinkedLine();
    const target = document.querySelector(`.doc-line[data-line-num="${lineNum}"]`);
    if (!target) return;
    target.classList.add('line-linked');
    // The mark stays until the reader starts a selection in the text or presses a control in the view
    state.linkedLineClear = e => {
        if (!e.target.closest('#app-main')) return;
        if (!e.target.closest('#doc-lines-container, button, a, select, input, textarea, .variant-card')) return;
        clearLinkedLine();
    };
    document.addEventListener('pointerdown', state.linkedLineClear, true);
}

function clearLinkedLine() {
    document.querySelectorAll('.line-linked').forEach(x => x.classList.remove('line-linked'));
    if (state.linkedLineClear) { document.removeEventListener('pointerdown', state.linkedLineClear, true); state.linkedLineClear = null; }
}

// Basic markdown look for a stored line: # to #### headings, **bold**/__bold__,
// *italic*/_italic_. The markers stay in the DOM (dimmed) so the span's text content
// equals the stored line and selection offsets keep pointing at the stored characters.
const MD_INLINE = /(\*\*|__)(?=\S)(.+?)(?<=\S)\1|(?<![\w*])(\*|_)(?=\S)(.+?)(?<=\S)\3(?![\w*])|(<br\s*\/?>)/gi;
function renderMarkdownLine(textEl, text) {
    const heading = text.match(/^(#{1,4}) (?=\S)/);
    let body = text;
    if (heading) {
        textEl.classList.add(`md-h${heading[1].length}`);
        textEl.append(el('span', { class: 'md-mark' }, heading[0]));
        body = text.slice(heading[0].length);
    }
    let last = 0;
    for (const m of body.matchAll(MD_INLINE)) {
        if (m.index > last) textEl.append(body.slice(last, m.index));
        if (m[5]) {
            textEl.append(el('span', { class: 'md-mark' }, m[5]), el('br'));
            last = m.index + m[0].length;
            continue;
        }
        const mark = m[1] || m[3];
        const inner = m[2] || m[4];
        textEl.append(el('span', { class: 'md-mark' }, mark), el(m[1] ? 'strong' : 'em', {}, inner), el('span', { class: 'md-mark' }, mark));
        last = m.index + m[0].length;
    }
    if (last < body.length || !textEl.childNodes.length) textEl.append(body.slice(last));
}

function _csvCell(val) {
    let s = val == null ? '' : String(val).replace(/\r?\n/g, ' ');
    if (typeof val === 'string' && /^[=+\-@\t]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
}

function csvText(rows) {
    return '\ufeff' + rows.map(r => r.map(_csvCell).join(';')).join('\r\n');
}

function downloadFile(name, content, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
}

// The submission form of a programme committee: one row per proposal, the
// columns it asks for first, then the proposal number, title and status
const PROPOSALS_CSV_HEADER = ['Jeg sender inn forslag som', 'Ditt navn / navn på forslagsstillere', 'Din forening', 'Jeg sender inn forslag på vegne av', 'Kapittel i programmet (oppgi kun hovedkapittel)', 'Type endring', 'Fra linje nummer', 'Til linje nummer', 'Skriv inn ditt endringsforslag', 'Eventuell begrunnelse til redaksjonskomiteen', 'Forslag nr.', 'Tittel', 'Status'];
function proposalsCsvRows(doc, variants, text) {
    const rows = [PROPOSALS_CSV_HEADER];
    const lineAt = (offset) => text.slice(0, offset).split('\n').length;
    for (const v of variants) {
        const original = text.slice(v.char_start, v.char_end);
        const from = v.line_start ?? lineAt(v.char_start);
        const to = v.line_end ?? lineAt(Math.max(v.char_start, v.char_end - 1));
        const kind = v.operation === 'insert' ? 'Legge til' : v.operation === 'delete' ? 'Stryke' : 'Endre';
        const change = v.operation === 'insert' ? v.new_text
            : v.operation === 'delete' ? `Stryke: "${original}"`
            : `Endre fra: "${original}" til: "${v.new_text}"`;
        rows.push(['Enkeltmedlem(mer)', v.proposer_name, v.proposer_org || '', 'Meg selv', doc.title, kind,
            from, v.operation === 'insert' ? '' : to, change, v.rationale || '', v.proposal_num, v.title || '', v.status]);
    }
    return rows;
}

function renderLines(container, lines, variants) {
    container.innerHTML = '';
    if (!lines.length) {
        container.appendChild(el('p', { class: 'text-muted empty-page-note' }, t('No numbered text on this page (a title or contents page in the source document).')));
        return;
    }
    for (const line of lines) {
        const overlapping = variants.filter(v =>
            v.status !== 'withdrawn' &&
            v.char_start < line.char_offset_end &&
            v.char_end > line.char_offset_start
        );
        const lineEl = el('div', { class: 'doc-line', 'data-line-num': String(line.line_num) });
        const numEl = el('span', { class: 'line-num', title: t('Copy link to this line') }, String(line.line_num));

        const firstVariant = overlapping[0];
        let textClass = 'line-text';
        if (firstVariant) {
            textClass += ` has-variant line-highlighted-${esc(firstVariant.status === 'approved' ? 'approved' : firstVariant.status === 'rejected' ? 'rejected' : 'pending')}`;
        }
        const textEl = el('span', { class: textClass });
        renderMarkdownLine(textEl, line.original_text || ' ');
        textEl.dataset.charStart = line.char_offset_start;
        textEl.dataset.charEnd = line.char_offset_end;
        if (firstVariant) {
            textEl.dataset.variantId = firstVariant.id;
            textEl.title = `Proposal${overlapping.length > 1 ? 's' : ''} ${overlapping.map(x => '#' + x.proposal_num).join(', ')}`;
        }

        lineEl.append(numEl, textEl);
        container.append(lineEl);
    }
}

function renderPagination(container, currentPage, totalPages, docId) {
    if (totalPages <= 1) { container.innerHTML = ''; return; }
    const jumpControl = totalPages > 10
        ? `<input id="page-jump-input" type="number" min="1" max="${totalPages}" value="${currentPage}" style="width:4rem;padding:.25rem .4rem;border:1px solid var(--color-border);border-radius:var(--radius);font-size:.875rem;text-align:center">
           <button class="btn btn-ghost btn-sm" data-action="jump">${t('Go')}</button>`
        : '';
    container.innerHTML = `
        <button class="btn btn-ghost btn-sm" data-page="${currentPage - 1}" ${currentPage <= 1 ? 'disabled' : ''}>${t('← Prev')}</button>
        <span class="pagination-info">${t('Page {n} of {total}', { n: currentPage, total: totalPages })}</span>
        <button class="btn btn-ghost btn-sm" data-page="${currentPage + 1}" ${currentPage >= totalPages ? 'disabled' : ''}>${t('Next →')}</button>
        ${jumpControl}
    `;
}

function renderVariantCard(v, overlaps = [], totalComments = 0, heatConfig = { orange: 10, red: 25 }) {
    const numPrefix = v.proposal_num ? `<span class="variant-num">#${esc(v.proposal_num)}</span> ` : '';
    const lineRange = v.line_start != null
        ? (v.line_start === v.line_end ? t('line {n}', { n: esc(v.line_start) }) : t('lines {a}–{b}', { a: esc(v.line_start), b: esc(v.line_end) }))
        : '';
    const authorTip = state.user ? esc([v.proposer_name, v.proposer_org].filter(Boolean).join(' · ')) : esc(t('Log in to see who proposed this'));
    const author = `<span class="author-tip" title="${authorTip}">${t('by {name}', { name: esc(v.proposer_name) })}</span>`;
    const meta = [statusBadge(v.status), lineRange, author, timeAgo(v.created_at)].filter(Boolean).join(' · ');
    const overlapNums = overlaps.map(o => `#${o.num}`).join(', ');
    const overlapIndicator = overlaps.length
        ? `<span class="overlap-indicator" style="display:none" data-overlap-ids="${esc(overlaps.map(o => o.id).join(','))}" title="${t('Overlaps with {nums}', { nums: esc(overlapNums) })}">⊕ ${esc(overlapNums)}</span>`
        : '';
    const cc = v.comment_count || 0;
    const pct = totalComments > 0 ? (cc / totalComments) * 100 : 0;
    const heatClass = pct >= heatConfig.red ? 'comment-heat-red' : pct >= heatConfig.orange ? 'comment-heat-orange' : '';
    const commentBubble = `<span class="comment-bubble ${heatClass}" title="${cc === 1 ? t('{n} comment', { n: 1 }) : t('{n} comments', { n: esc(cc) })}">💬 ${esc(cc)}</span>`;
    return `
        <div class="variant-card" tabindex="0" data-id="${esc(v.id)}" data-char-start="${esc(v.char_start)}" data-char-end="${esc(v.char_end)}" data-line-start="${esc(v.line_start ?? '')}" data-page-start="${esc(v.page_start ?? '')}">
            <div class="variant-card-title">${numPrefix}${esc(v.title) || t('{op} at {pos}', { op: esc(t(v.operation)), pos: esc(v.char_start) })}</div>
            <div class="variant-card-meta">${meta}</div>
            <div class="variant-card-footer">
                <div class="vote-mini">
                    <span class="vote-mini-for">▲ ${esc(v.votes_for)}</span>
                    <span class="vote-mini-against">▼ ${esc(v.votes_against)}</span>
                    <span class="vote-mini-abstain">◆ ${esc(v.votes_abstain)}</span>
                    ${commentBubble}
                </div>
                <div class="card-footer-right">
                    ${overlapIndicator}
                    <a class="goto-link" style="display:none" title="${t('Go to page')}"></a>
                </div>
            </div>
        </div>`;
}

function resolveSelectionOffset(node, nodeOffset) {
    if (node.nodeType !== Node.TEXT_NODE) {
        // Element-anchored selection (triple-click, keyboard): the offset is a child index,
        // so the point is the start of that child or the end of the one before it
        const after = node.childNodes[nodeOffset];
        const before = node.childNodes[nodeOffset - 1];
        const target = after || before || node;
        const holder = target.nodeType === Node.TEXT_NODE ? target.parentElement : target;
        const lt = holder.closest('.line-text') || holder.querySelector('.line-text') || (holder.closest('.doc-line') || holder).querySelector?.('.line-text');
        if (!lt) return null;
        const edge = after ? 'charStart' : 'charEnd';
        const v = parseInt(lt.dataset[edge]);
        return isNaN(v) ? null : v;
    }
    const lineTextEl = node.parentElement.closest('.line-text');
    if (lineTextEl) {
        const cs = parseInt(lineTextEl.dataset.charStart);
        if (isNaN(cs)) return null;
        let before = 0;
        const walker = document.createTreeWalker(lineTextEl, NodeFilter.SHOW_TEXT);
        for (let t = walker.nextNode(); t && t !== node; t = walker.nextNode()) before += t.length;
        return cs + before + nodeOffset;
    }
    const lineEl = node.parentElement.closest('.doc-line');
    const lt = lineEl && lineEl.querySelector('.line-text');
    if (!lt) return null;
    const cs = parseInt(lt.dataset.charStart);
    return isNaN(cs) ? null : cs;
}

function openProposeModal(doc, selection, onCreated) {
    const hasSelection = !!(selection && selection.char_start < selection.char_end);
    const selInfo = hasSelection
        ? t('Selected range: chars {a}–{b}', { a: selection.char_start, b: selection.char_end })
        : t('No text selected — select text in the document before proposing');

    const selPreview = hasSelection && selection.text
        ? `<details class="selected-text-collapsible" open>
               <summary>${t('Selected text')}</summary>
               <pre class="selected-text-preview">${esc(selection.text)}</pre>
           </details>`
        : '';

    openModal(`
        ${selPreview}
        <div class="form-group">
            <label for="op-type">${t('Operation')}</label>
            <select id="op-type">
                <option value="replace">${t('Replace')}</option>
                <option value="insert">${t('Insert')}</option>
                <option value="delete">${t('Delete (operation)')}</option>
            </select>
        </div>
        <div class="form-group" id="new-text-group">
            <label for="new-text">${t('New text')}</label>
            <textarea id="new-text" placeholder="${t('Replacement or inserted text')}"></textarea>
        </div>
        <div class="form-group">
            <label for="var-title">${t('Title')} <span class="text-muted">${t('(brief summary)')}</span></label>
            <input type="text" id="var-title" placeholder="${t('What does this change do?')}">
        </div>
        <div class="form-group">
            <label for="var-rationale">${t('Rationale')} <span class="text-muted">${t('(optional)')}</span></label>
            <textarea id="var-rationale" style="min-height:80px" placeholder="${t('Why is this change needed?')}"></textarea>
        </div>
        <div class="selection-info">${esc(selInfo)}</div>
        <p id="propose-err" class="error-msg" role="alert" style="display:none"></p>
        <div class="form-actions">
            <button id="propose-submit" class="btn btn-primary" ${hasSelection ? '' : 'disabled'}>${t('Submit proposal')}</button>
            <button class="btn btn-ghost modal-cancel">${t('Cancel')}</button>
        </div>
    `, t('Propose variant'));
    if (hasSelection) markSelectedLines(selection);

    document.getElementById('op-type').addEventListener('change', e => {
        document.getElementById('new-text-group').style.display = e.target.value === 'delete' ? 'none' : '';
    });

    document.getElementById('propose-submit').addEventListener('click', async () => {
        if (!hasSelection) return;
        const errEl = document.getElementById('propose-err');
        errEl.style.display = 'none';
        const operation = document.getElementById('op-type').value;
        const new_text = document.getElementById('new-text').value;
        const title = document.getElementById('var-title').value.trim();
        const rationale = document.getElementById('var-rationale').value.trim();

        const btn = document.getElementById('propose-submit');
        btn.disabled = true; btn.textContent = t('Submitting…');
        try {
            const data = await api('POST', `/documents/${doc.id}/variants`, {
                char_start: selection.char_start, char_end: selection.char_end,
                operation, new_text, title, rationale
            });
            closeModal();
            if (onCreated) await onCreated(data.variant);
            else location.hash = `#/variants/${data.variant.id}`;
        } catch (err) {
            errEl.textContent = err.message; errEl.style.display = '';
            if (err.status === 429 && err.data && err.data.retry_after) {
                startCooldown(btn, t('Submit proposal'), err.data.retry_after);
            } else {
                btn.disabled = false; btn.textContent = t('Submit proposal');
            }
        }
    });
}

/* ===== View: Variant detail ===== */
async function viewVariant(variantId) {
    variantId = parseInt(variantId);
    state.commentSort = 'chrono';
    state.commentAuthorId = null;
    const data = await api('GET', `/variants/${variantId}`);
    const v = data.variant;
    state.commentAuthorId = v.proposed_by;

    // Fetch doc, all doc variants, comments, votes in parallel
    const [docData, allVariantsData, commentData, voteData, relData] = await Promise.all([
        api('GET', `/documents/${v.document_id}`).catch(() => null),
        api('GET', `/documents/${v.document_id}/variants`).catch(() => ({ variants: [] })),
        api('GET', `/variants/${variantId}/comments`).catch(() => ({ comments: [] })),
        api('GET', `/variants/${variantId}/votes`).catch(() => ({ votes: [], tallies: {} })),
        api('GET', `/variants/${variantId}/relations`).catch(() => ({ relations: [] })),
    ]);

    const doc = docData && docData.document;
    state.canModerate = !!(state.user && doc && ['supervisor', 'editor', 'admin'].includes(doc.my_access_level));
    state.canComment = hasLevel(doc, 'commenter');
    if (!state.user && !doc) {
        setMain(`<div class="page-container"><div class="card"><h1>${esc(v.title||t('Proposal'))}</h1>${v.rationale?`<p style="border-left:3px solid var(--color-border);padding:.5rem .75rem;font-style:italic">${esc(v.rationale)}</p>`:''}<div class="diff-block">${renderDiff(v,null)}</div><p class="text-muted mt-2">${t('<a href="#/login">Log in</a> to view the full document and other proposals.')}</p></div></div>`);
        return;
    }
    const rawVariants = allVariantsData.variants || [];
    const proposalNum = v.proposal_num;

    // Prev/next walk the proposals in the order chosen on the document page; with "Not yet voted by me" they skip voted ones
    const prefs = proposalPrefs();
    const ordered = sortProposals(rawVariants, prefs.sort);
    const docOrdered = prefs.filter === 'unvoted' && votingOpen(doc) ? ordered.filter(vv => vv.id === variantId || isUnvoted(vv)) : ordered;
    const posIdx = docOrdered.findIndex(vv => vv.id === variantId);
    const prevV = posIdx > 0 ? docOrdered[posIdx - 1] : null;
    const nextV = posIdx < docOrdered.length - 1 ? docOrdered[posIdx + 1] : null;

    // Page + line for back-to-document jump
    const thisInList = rawVariants.find(vv => vv.id === variantId);
    const lineStart = thisInList ? thisInList.line_start : null;
    const jumpPage = thisInList && thisInList.page_start
        ? thisInList.page_start
        : Math.max(1, Math.ceil((v.char_start / Math.max((doc && doc.total_chars) || 1, 1)) * ((doc && doc.total_pages) || 1)));

    // Make sure every page the proposal touches is cached, then cut the original text out of it
    let originalText = null;
    if (doc) {
        state.docLines[v.document_id] = state.docLines[v.document_id] || {};
        const lastPage = thisInList && thisInList.page_end ? thisInList.page_end : jumpPage;
        for (let p = jumpPage; p <= Math.max(jumpPage, lastPage); p++) {
            if (state.docLines[v.document_id][p]) continue;
            try { state.docLines[v.document_id][p] = (await api('GET', `/documents/${v.document_id}/lines?page=${p}`)).lines; } catch {}
        }
        originalText = extractTextRange(Object.values(state.docLines[v.document_id]).flat(), v.char_start, v.char_end);
    }

    const affectedLines = Object.values(state.docLines[v.document_id] || {}).flat()
        .filter(l => l.char_offset_start < v.char_end && l.char_offset_end > v.char_start)
        .sort((a, b) => a.line_num - b.line_num);
    const contextLines = Math.max(0, parseInt((state.config && state.config.proposal_context_lines) ?? 3) || 0);

    const myVoteRecord = state.user ? voteData.votes.find(vt => vt.user_id === state.user.id) : null;
    const myVote = myVoteRecord != null ? myVoteRecord.vote_value : undefined;

    const wrap = el('div', { class: 'variant-layout' });

    const canFork = ['pending', 'conflict'].includes(v.status) &&
        (doc && doc.status === 'open' ? hasLevel(doc, 'proposer') : ['voting', 'final_voting'].includes(doc && doc.status) && hasLevel(doc, 'supervisor'));
    const variantOpen = !['withdrawn', 'rejected', 'not_applicable', 'merged'].includes(v.status);
    const canVote = votingOpen(doc) && variantOpen;
    const voteNote = !state.user ? t('Log in to vote') : canVote ? '' : (!variantOpen ? t('This proposal is no longer open for voting') : hasLevel(doc, 'voter') ? t('Voting on proposals is closed') : t('Voter access is required to vote'));
    const numOf = id => { const m = rawVariants.find(x => x.id === id); return m ? `#${m.proposal_num}` : ''; };
    const basedOn = (relData.relations || []).filter(r => r.relation_type === 'based_on' && r.from_variant_id === variantId);
    const forks = (relData.relations || []).filter(r => r.relation_type === 'based_on' && r.to_variant_id === variantId);
    const relationLine = [
        ...basedOn.map(r => t('based on {link}', { link: `<a href="#/variants/${esc(r.to_variant_id)}">${esc(numOf(r.to_variant_id))} ${esc(r.to_title || t('proposal'))}</a>` })),
        ...forks.map(r => t('forked as {link}', { link: `<a href="#/variants/${esc(r.from_variant_id)}">${esc(numOf(r.from_variant_id))} ${esc(r.from_title || t('proposal'))}</a>` })),
    ].join(' · ');

    const prevLabel = prevV ? `#${prevV.proposal_num} ${prevV.title || t(prevV.operation)}` : '';
    const nextLabel = nextV ? `#${nextV.proposal_num} ${nextV.title || t(nextV.operation)}` : '';

    wrap.innerHTML = `
        <div class="variant-nav-row">
            ${doc ? `<button id="back-to-doc-btn" class="btn btn-ghost btn-sm">${t('← Back to document')}</button>` : '<span></span>'}
            <div class="variant-nav-arrows">
                ${prevV ? `<button class="btn btn-ghost variant-nav-arrow" data-nav-id="${esc(prevV.id)}" title="${esc(prevLabel)}">← <span class="nav-arrow-label">${t('Prev')}</span></button>` : ''}
                ${nextV ? `<button class="btn btn-ghost variant-nav-arrow" data-nav-id="${esc(nextV.id)}" title="${esc(nextLabel)}"><span class="nav-arrow-label">${t('Next')}</span> →</button>` : ''}
            </div>
        </div>
        <div class="card">
            <div class="flex justify-between items-center mb-1">
                <h1 class="proposal-heading">${t('Proposal')} ${proposalNum ? `#${esc(proposalNum)}` : ''}</h1>
                <div class="flex gap-1 items-center">${statusBadge(v.status)}<button id="share-variant-btn" class="btn btn-ghost btn-sm">${t('Share')}</button>${canFork ? `<button id="fork-variant-btn" class="btn btn-ghost btn-sm">${t('Fork')}</button>` : ''}${state.canModerate ? (v.is_hidden ? `<button id="mod-unhide-btn" class="btn btn-ghost btn-sm">${t('Unhide')}</button>` : `<button id="mod-hide-btn" class="btn btn-ghost btn-sm">${t('Hide')}</button>`) : ''}</div>
            </div>
            ${v.is_hidden ? `<div class="alert alert-error">${t('Hidden by moderator — participants cannot see this proposal.')}</div>` : ''}
            ${v.title ? `<p style="font-size:1rem;font-weight:600;margin-bottom:0.5rem">${esc(v.title)}</p>` : ''}
            <p class="text-muted mb-2">
                ${esc(t(v.operation))} · ${v.operation === 'insert' ? t('char {n}', { n: esc(v.char_start) }) : t('chars {a}–{b}', { a: esc(v.char_start), b: esc(v.char_end) })} ·
                ${t('proposed by {name}', { name: `<strong${state.user ? '' : ` class="author-tip" title="${esc(t('Log in to see who proposed this'))}"`}>${esc(v.proposer_name)}</strong>` })} · ${timeAgo(v.created_at)}
            </p>
            ${relationLine ? `<p class="text-muted mb-2" id="variant-relations">${relationLine}</p>` : ''}
            ${v.rationale ? `<p style="border-left:3px solid var(--color-border);padding:.5rem .75rem;font-style:italic;margin-bottom:.5rem">${esc(v.rationale)}</p>` : ''}

            <div class="diff-block">
                ${renderDiff(v, originalText)}
            </div>

            ${affectedLines.length ? `
            <div class="line-preview-section">
                <div class="line-preview-header">
                    <div class="flex gap-1 items-center">
                        <button id="preview-orig-btn" class="btn btn-primary btn-sm">${t('Original')}</button>
                        <button id="preview-prop-btn" class="btn btn-ghost btn-sm">${t('Proposed')}</button>
                        <span class="text-muted" style="font-size:0.8125rem">${t('In context')}</span>
                    </div>
                    <div class="flex gap-1 items-center flex-wrap">
                        ${contextLines ? `<button id="preview-context-btn" class="btn btn-ghost btn-sm" title="${t('Show the lines around the change')}">${t('Show {n} lines around', { n: esc(String(contextLines)) })}</button>` : ''}
                        ${doc ? `<button id="preview-goto-btn" class="btn btn-ghost btn-sm">${t('Go to document ↗')}</button>` : ''}
                    </div>
                </div>
                <div id="line-preview-content" class="line-preview-block"></div>
            </div>` : ''}

            ${state.user && v.proposed_by === state.user.id && v.status === 'pending' && doc && hasLevel(doc, 'proposer') && ['draft', 'open'].includes(doc.status) ? `
                <div class="flex gap-1 mt-2">
                    ${v.final_yes == null ? `<button id="edit-variant-btn" class="btn btn-ghost btn-sm">${t('Edit')}</button>` : `<span class="text-muted" id="variant-locked-note">${t('Locked: a recorded tally was kept when voting was reopened')}</span>`}
                    <button id="withdraw-variant-btn" class="btn btn-danger btn-sm">${t('Withdraw')}</button>
                </div>` : ''}
        </div>

        <div class="card" id="vote-card">
            <div class="sidebar-header" style="margin:-1.25rem -1.25rem 1rem;padding:.875rem 1.25rem;background:var(--color-bg-secondary);border-bottom:1px solid var(--color-border);border-radius:12px 12px 0 0">
                ${t('Votes')}
            </div>
            ${renderVoteSection(v, myVote, canVote, voteNote)}
        </div>

        <div class="card">
            <div class="sidebar-header" style="margin:-1.25rem -1.25rem 1rem;padding:.875rem 1.25rem;background:var(--color-bg-secondary);border-bottom:1px solid var(--color-border);border-radius:12px 12px 0 0">
                ${t('Comments')}
            </div>
            <div class="comment-sort-bar" id="comment-sort-bar">
                <button id="csort-chrono" class="btn btn-sm btn-primary" data-sort="chrono">${t('Oldest')}</button>
                <button id="csort-recent" class="btn btn-sm btn-ghost" data-sort="recent">${t('Newest')}</button>
                <button id="csort-replied" class="btn btn-sm btn-ghost" data-sort="replied">${t('Most replied')}</button>
                <button id="csort-author" class="btn btn-sm btn-ghost" data-sort="author">${t("Author's")}</button>
            </div>
            <div id="comment-thread">
                ${renderCommentThread(commentData.comments || [], v.id, 'chrono', v.proposed_by)}
            </div>
            ${hasLevel(doc, 'commenter') ? `
                <div class="mt-2" id="comment-form">
                    <textarea id="comment-text" class="comment-form" aria-label="${t('Add a comment…')}" placeholder="${t('Add a comment…')}"></textarea>
                    <div class="flex gap-1 mt-1">
                        <button id="post-comment-btn" class="btn btn-primary btn-sm">${t('Post comment')}</button>
                    </div>
                    <p id="comment-err" class="error-msg" role="alert" style="display:none"></p>
                </div>` : `<p class="text-muted mt-2">${state.user ? t('Commenter access is required to post.') : t('Log in to comment.')}</p>`}
        </div>
    `;

    setMain(wrap);

    // Moderation hide/unhide (supervisor+)
    const modHideBtn = document.getElementById('mod-hide-btn');
    if (modHideBtn) modHideBtn.addEventListener('click', async () => {
        if (!confirm(t('Hide this proposal from all participants?'))) return;
        try { await api('POST', `/variants/${variantId}/hide`); runRoute(); } catch (err) { alert(err.message); }
    });
    const modUnhideBtn = document.getElementById('mod-unhide-btn');
    if (modUnhideBtn) modUnhideBtn.addEventListener('click', async () => {
        try { await api('POST', `/variants/${variantId}/unhide`); runRoute(); } catch (err) { alert(err.message); }
    });

    // Share button
    document.getElementById('share-variant-btn').addEventListener('click', () => {
        const shareUrl = location.origin + '/#/variants/' + variantId;
        const isProposer = state.user && v.proposed_by === state.user.id && doc && hasLevel(doc, 'proposer');
        openModal(`<div class="form-group"><label for="share-url">${t('Share link')}</label><div class="flex gap-1"><input id="share-url" value="${esc(shareUrl)}" readonly style="flex:1"><button id="share-copy-btn" class="btn btn-primary btn-sm">${t('Copy')}</button></div></div>${isProposer?`<label style="display:flex;align-items:center;gap:.5rem;margin-top:.75rem"><input type="checkbox" id="share-anon-cb"${v.allow_anonymous_share?' checked':''}> ${t('Allow anyone to view this proposal without logging in')}</label>`:''}`, t('Share proposal'));
        document.getElementById('share-copy-btn').onclick = () => { navigator.clipboard.writeText(shareUrl).catch(()=>{}); showToast(t('Link copied!'), null, 3); closeModal(); };
        if (isProposer) document.getElementById('share-anon-cb').addEventListener('change', async function() {
            try { await api('PATCH', `/variants/${variantId}/share`, { allow_anonymous_share: this.checked?1:0 }); v.allow_anonymous_share = this.checked?1:0; } catch (err) { this.checked = !this.checked; showToast(err.message, null, 5); }
        });
    });

    // Fork button (modal lives in selection.js, shared with the selection toolbar)
    if (canFork) document.getElementById('fork-variant-btn').addEventListener('click', () => openForkModal(v));

    // Comment sort buttons
    const sortBar = document.getElementById('comment-sort-bar');
    if (sortBar) {
        let cachedComments = commentData.comments || [];
        const refreshThread = (comments) => {
            cachedComments = comments;
            const thread = document.getElementById('comment-thread');
            if (thread) {
                thread.innerHTML = renderCommentThread(cachedComments, variantId, state.commentSort, state.commentAuthorId);
                wireCommentActions(variantId);
            }
            sortBar.querySelectorAll('button[data-sort]').forEach(b => {
                b.className = `btn btn-sm ${b.dataset.sort === state.commentSort ? 'btn-primary' : 'btn-ghost'}`;
            });
        };
        sortBar.addEventListener('click', e => {
            const btn = e.target.closest('button[data-sort]');
            if (!btn) return;
            state.commentSort = btn.dataset.sort;
            refreshThread(cachedComments);
        });
        sortBar._refreshCommentThread = refreshThread;
    }

    // Line context preview: Original / Proposed, with or without the surrounding lines (UC-33)
    const previewEl = document.getElementById('line-preview-content');
    if (previewEl) {
        const origBtn = document.getElementById('preview-orig-btn');
        const propBtn = document.getElementById('preview-prop-btn');
        const ctxBtn = document.getElementById('preview-context-btn');
        let mode = 'orig', withContext = false;
        function renderPreview() {
            const lines = withContext ? surroundingLines(v.document_id, affectedLines, contextLines) : affectedLines;
            const affected = new Set(affectedLines.map(l => l.line_num));
            previewEl.innerHTML = mode === 'orig' ? renderOriginalPreview(lines, v, withContext && affected) : renderProposedPreview(lines, v, withContext);
            origBtn.className = `btn btn-sm ${mode === 'orig' ? 'btn-primary' : 'btn-ghost'}`;
            propBtn.className = `btn btn-sm ${mode === 'orig' ? 'btn-ghost' : 'btn-primary'}`;
            if (ctxBtn) ctxBtn.textContent = withContext ? t('Only the changed lines') : t('Show {n} lines around', { n: contextLines });
        }
        renderPreview();
        origBtn.addEventListener('click', () => { mode = 'orig'; renderPreview(); });
        propBtn.addEventListener('click', () => { mode = 'prop'; renderPreview(); });
        if (ctxBtn) ctxBtn.addEventListener('click', async () => {
            withContext = !withContext;
            if (withContext && doc) {
                // The surrounding lines may sit on neighbouring pages (some of them empty): walk outwards until the window is cached
                const first = Math.max(1, affectedLines[0].line_num - contextLines);
                const last = Math.min(doc.total_lines || Infinity, affectedLines[affectedLines.length - 1].line_num + contextLines);
                const have = n => Object.values(state.docLines[v.document_id]).flat().some(l => l.line_num === n);
                const fetchPage = async p => {
                    if (state.docLines[v.document_id][p]) return;
                    try { state.docLines[v.document_id][p] = (await api('GET', `/documents/${v.document_id}/lines?page=${p}`)).lines; } catch { state.docLines[v.document_id][p] = []; }
                };
                ctxBtn.disabled = true;
                for (let p = affectedLines[0].page_num - 1; p >= 1 && !have(first); p--) await fetchPage(p);
                for (let p = affectedLines[affectedLines.length - 1].page_num + 1; p <= doc.total_pages && !have(last); p++) await fetchPage(p);
                ctxBtn.disabled = false;
            }
            renderPreview();
        });
        const gotoBtn = document.getElementById('preview-goto-btn');
        if (gotoBtn) gotoBtn.addEventListener('click', () => {
            state.pendingVariantJump = { docId: String(v.document_id), page: jumpPage, lineStart };
            location.hash = `#/documents/${v.document_id}`;
        });
    }

    // Back to document — navigate and scroll to this proposal
    const backBtn = document.getElementById('back-to-doc-btn');
    if (backBtn) backBtn.addEventListener('click', () => {
        state.pendingVariantJump = { docId: String(v.document_id), page: jumpPage, lineStart };
        location.hash = `#/documents/${v.document_id}`;
    });

    // Prev/next arrows
    wrap.querySelectorAll('.variant-nav-arrow').forEach(btn => {
        btn.addEventListener('click', () => { location.hash = `#/variants/${btn.dataset.navId}`; });
    });

    // Vote buttons — clicking the active vote again retracts it
    const voteCard = document.getElementById('vote-card');
    let currentVote = myVote;
    voteCard.addEventListener('click', async e => {
        const btn = e.target.closest('.vote-btn[data-value]');
        if (!btn || !state.user) return;
        const value = parseInt(btn.dataset.value);
        try {
            let tallies;
            if (currentVote === value) {
                await api('DELETE', `/variants/${variantId}/vote`);
                const d = await api('GET', `/variants/${variantId}/votes`);
                tallies = d.tallies;
                currentVote = undefined;
            } else {
                const result = await api('POST', `/variants/${variantId}/vote`, { vote_value: value });
                tallies = result.tallies;
                currentVote = value;
            }
            v.votes_for = tallies.votes_for;
            v.votes_against = tallies.votes_against;
            v.votes_abstain = tallies.votes_abstain;
            voteCard.innerHTML = `
                <div class="sidebar-header" style="margin:-1.25rem -1.25rem 1rem;padding:.875rem 1.25rem;background:var(--color-bg-secondary);border-bottom:1px solid var(--color-border);border-radius:12px 12px 0 0">${t('Votes')}</div>
                ${renderVoteSection(v, currentVote, canVote, voteNote)}`;
        } catch (err) { alert(err.message); }
    });

    // Comment form
    const postBtn = document.getElementById('post-comment-btn');
    if (postBtn) {
        postBtn.addEventListener('click', async () => {
            const text = document.getElementById('comment-text').value.trim();
            const errEl = document.getElementById('comment-err');
            errEl.style.display = 'none';
            if (!text) { errEl.textContent = t('Comment required'); errEl.style.display = ''; return; }
            postBtn.disabled = true;
            try {
                await api('POST', `/variants/${variantId}/comments`, { text });
                document.getElementById('comment-text').value = '';
                const cd = await api('GET', `/variants/${variantId}/comments`);
                const sb = document.getElementById('comment-sort-bar');
                if (sb && sb._refreshCommentThread) {
                    sb._refreshCommentThread(cd.comments || []);
                } else {
                    document.getElementById('comment-thread').innerHTML = renderCommentThread(cd.comments || [], variantId, state.commentSort, state.commentAuthorId);
                    wireCommentActions(variantId);
                }
                startCooldown(postBtn, t('Post comment'), 5);
            } catch (err) {
                errEl.textContent = err.message; errEl.style.display = '';
                if (err.status === 429 && err.data && err.data.retry_after) {
                    startCooldown(postBtn, t('Post comment'), err.data.retry_after);
                } else {
                    postBtn.disabled = false;
                }
            }
        });
    }

    wireCommentActions(variantId);

    // Edit variant
    const editBtn = document.getElementById('edit-variant-btn');
    if (editBtn) editBtn.addEventListener('click', () => openEditVariantModal(v));

    // Withdraw variant
    const withdrawBtn = document.getElementById('withdraw-variant-btn');
    if (withdrawBtn) withdrawBtn.addEventListener('click', async () => {
        if (!confirm(t('Withdraw this variant?'))) return;
        try {
            await api('DELETE', `/variants/${variantId}`);
            location.hash = `#/documents/${v.document_id}`;
        } catch (err) { alert(err.message); }
    });
}

// The cached lines from n before the first affected line to n after the last: only the unbroken run around
// the block, so a page that is not cached yet never leaves a gap in the text the previews rebuild
function surroundingLines(docId, affectedLines, n) {
    if (!affectedLines.length) return affectedLines;
    const byNum = new Map(Object.values(state.docLines[docId] || {}).flat().map(l => [l.line_num, l]));
    const out = [...affectedLines];
    for (let k = affectedLines[0].line_num - 1, i = 0; i < n && byNum.has(k); k--, i++) out.unshift(byNum.get(k));
    for (let k = affectedLines[affectedLines.length - 1].line_num + 1, i = 0; i < n && byNum.has(k); k++, i++) out.push(byNum.get(k));
    return out;
}

function renderOriginalPreview(lines, v, affectedNums) {
    return lines.map(line => {
        const ls = line.char_offset_start, le = line.char_offset_end;
        const t = line.original_text;
        const ctx = affectedNums && !affectedNums.has(line.line_num) ? ' preview-context' : '';
        let content;
        if (v.operation !== 'insert' && v.char_start < le && v.char_end > ls) {
            const s = Math.max(v.char_start, ls) - ls;
            const e = Math.min(v.char_end, le) - ls;
            content = esc(t.substring(0, s)) +
                `<mark class="preview-del">${esc(t.substring(s, e)) || '​'}</mark>` +
                esc(t.substring(e));
        } else {
            content = esc(t) || '&nbsp;';
        }
        return `<div class="preview-line${ctx}"><span class="preview-lnum">${line.line_num}</span><span class="preview-ltext">${content}</span></div>`;
    }).join('');
}

function renderProposedPreview(lines, v, markContext) {
    const blockStart = lines[0].char_offset_start;
    const originalBlock = lines.map(l => l.original_text).join('\n');
    const relStart = Math.max(0, v.char_start - blockStart);
    const relEnd = Math.min(originalBlock.length, v.char_end - blockStart);
    const newText = v.new_text || '';
    let proposed;
    if (v.operation === 'delete') {
        proposed = originalBlock.substring(0, relStart) + originalBlock.substring(relEnd);
    } else if (v.operation === 'insert') {
        proposed = originalBlock.substring(0, relStart) + newText + originalBlock.substring(relStart);
    } else {
        proposed = originalBlock.substring(0, relStart) + newText + originalBlock.substring(relEnd);
    }
    const hlStart = relStart;
    const hlEnd = v.operation === 'delete' ? relStart : relStart + newText.length;
    const startLineNum = lines[0].line_num;
    let charPos = 0;
    return proposed.split('\n').map((lineText, i) => {
        const ls = charPos, le = charPos + lineText.length;
        charPos += lineText.length + 1;
        let content;
        if (hlEnd > hlStart && hlStart < le && hlEnd > ls) {
            const s = Math.max(hlStart, ls) - ls;
            const e = Math.min(hlEnd, le) - ls;
            content = esc(lineText.substring(0, s)) +
                `<mark class="preview-ins">${esc(lineText.substring(s, e)) || '​'}</mark>` +
                esc(lineText.substring(e));
        } else {
            content = esc(lineText) || '&nbsp;';
        }
        const touches = hlEnd > hlStart ? (hlStart < le && hlEnd > ls) : (hlStart >= ls && hlStart <= le);
        const ctx = markContext && !touches ? ' preview-context' : '';
        return `<div class="preview-line${ctx}"><span class="preview-lnum">${startLineNum + i}</span><span class="preview-ltext">${content}</span></div>`;
    }).join('');
}

function extractTextRange(lines, charStart, charEnd) {
    const relevant = lines.filter(l => l.char_offset_start < charEnd && l.char_offset_end > charStart);
    if (!relevant.length) return null;
    let text = '';
    for (let i = 0; i < relevant.length; i++) {
        const l = relevant[i];
        const s = Math.max(charStart, l.char_offset_start) - l.char_offset_start;
        const e = Math.min(charEnd, l.char_offset_end) - l.char_offset_start;
        text += l.original_text.substring(s, e);
        if (i < relevant.length - 1) text += '\n';
    }
    return text;
}

function renderDiff(v, originalText) {
    if (v.operation === 'insert') {
        return `<div class="diff-ins">${esc(v.new_text)}</div>
                <div class="diff-context">${t('Inserted at character position {n}', { n: esc(v.char_start) })}</div>`;
    }
    if (v.operation === 'delete') {
        return `<div class="diff-del">${esc(originalText || t('[{n} chars at position {pos}]', { n: v.char_end - v.char_start, pos: v.char_start }))}</div>
                <div class="diff-context">${t('Text deleted ({n} characters)', { n: esc(v.char_end - v.char_start) })}</div>`;
    }
    // replace
    return `${originalText ? `<div class="diff-del">${esc(originalText)}</div>` : `<div class="diff-del">${esc(t('[{n} chars at position {pos}]', { n: v.char_end - v.char_start, pos: v.char_start }))}</div>`}
            ${v.new_text ? `<div class="diff-ins">${esc(v.new_text)}</div>` : ''}`;
}

function renderVoteSection(v, myVote, canVote = true, note = '') {
    const isFor = myVote === 1;
    const isAgainst = myVote === -1;
    const isAbstain = myVote === 0;
    const dis = canVote ? '' : ' disabled';
    return `
        <div class="vote-section" role="group" aria-label="${t('Your vote')}">
            <button class="vote-btn ${isFor ? 'active-for' : ''}" data-value="1" aria-pressed="${isFor}"${dis}><span aria-hidden="true">▲</span> ${t('For')} <strong>${esc(v.votes_for)}</strong></button>
            <button class="vote-btn ${isAgainst ? 'active-against' : ''}" data-value="-1" aria-pressed="${isAgainst}"${dis}><span aria-hidden="true">▼</span> ${t('Against')} <strong>${esc(v.votes_against)}</strong></button>
            <button class="vote-btn ${isAbstain ? 'active-abstain' : ''}" data-value="0" aria-pressed="${isAbstain}"${dis}><span aria-hidden="true">◆</span> ${t('Abstain')} <strong>${esc(v.votes_abstain)}</strong></button>
            ${note ? `<span class="text-muted">${esc(note)}</span>` : ''}
        </div>`;
}

function renderCommentThread(comments, variantId, sortMode = 'chrono', authorId = null) {
    if (!comments.length) return `<p class="text-muted">${t('No comments yet.')}</p>`;
    let top = [...comments];
    if (sortMode === 'author') {
        top = top.filter(c => c.user_id === authorId);
    } else if (sortMode === 'recent') {
        top.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    } else if (sortMode === 'replied') {
        top.sort((a, b) => (b.replies || []).length - (a.replies || []).length);
    }
    if (!top.length) return `<p class="text-muted">${t('No comments match this filter.')}</p>`;
    const editWindowMs = ((state.config && state.config.comment_edit_window_minutes) || 30) * 60000;
    const inWindow = t => !!t && (Date.now() - new Date(t).getTime()) < editWindowMs;

    function renderOne(c, isReply, parentEditedAt) {
        const cls = isReply ? 'reply' : 'comment';
        if (c.is_hidden) {
            return `<div class="${cls}" id="comment-${esc(c.id)}">
                <div class="comment-text text-muted"><em>${t('Comment hidden by moderator')}</em>${state.canModerate && c.author_name ? ` — ${esc(c.author_name)}: ${esc(c.text)}` : ''}</div>
                ${state.canModerate ? `<div class="comment-actions"><button class="btn btn-ghost btn-sm unhide-comment-btn" data-id="${esc(c.id)}">${t('Unhide')}</button></div>` : ''}
                ${!isReply && c.replies && c.replies.length ? `<div class="comment-replies">${c.replies.map(r => renderOne(r, true, c.edited_at)).join('')}</div>` : ''}
            </div>`;
        }
        const isMine = state.user && c.user_id === state.user.id;
        const canDelete = isMine;
        const canEdit = isMine && (inWindow(c.created_at) || (isReply && inWindow(parentEditedAt)));
        const canHide = state.canModerate && state.user && c.user_id !== state.user.id;
        const parentEditedLater = isReply && parentEditedAt && parentEditedAt > c.created_at;
        return `<div class="${cls}" id="comment-${esc(c.id)}">
            <div class="comment-header">
                <span class="comment-author"${state.user ? '' : ` title="${esc(t('Log in to see who wrote this'))}"`}>${esc(c.author_name)}</span>
                <span class="comment-time">${timeAgo(c.created_at)}${c.edited_at ? ` <span title="${esc(c.edited_at)}">· ${t('edited {when}', { when: timeAgo(c.edited_at) })}</span>` : ''}</span>
            </div>
            <div class="comment-text">${esc(c.text)}</div>
            ${parentEditedLater ? `<div class="comment-time" style="font-style:italic">${t('parent comment was edited')}</div>` : ''}
            ${state.user && ((!isReply && state.canComment) || canDelete || canEdit || canHide) ? `<div class="comment-actions">
                ${!isReply && state.canComment ? `<button class="btn btn-ghost btn-sm reply-btn" data-parent="${esc(c.id)}">${t('Reply')}</button>` : ''}
                ${canEdit ? `<button class="btn btn-ghost btn-sm edit-comment-btn" data-id="${esc(c.id)}">${t('Edit')}</button>` : ''}
                ${canDelete ? `<button class="btn btn-ghost btn-sm delete-comment-btn" data-id="${esc(c.id)}">${t('Delete')}</button>` : ''}
                ${canHide ? `<button class="btn btn-ghost btn-sm hide-comment-btn" data-id="${esc(c.id)}">${t('Hide')}</button>` : ''}
            </div>` : ''}
            ${!isReply && c.replies && c.replies.length ? `<div class="comment-replies">${c.replies.map(r => renderOne(r, true, c.edited_at)).join('')}</div>` : ''}
        </div>`;
    }
    return `<div class="comment-thread">` + top.map(c => renderOne(c, false)).join('') + `</div>`;
}

function wireCommentActions(variantId) {
    const thread = document.getElementById('comment-thread');
    if (!thread || thread.dataset.wired) return;
    thread.dataset.wired = '1';

    const applyRefresh = (comments) => {
        const sortBar = document.getElementById('comment-sort-bar');
        if (sortBar && sortBar._refreshCommentThread) {
            sortBar._refreshCommentThread(comments);
        } else {
            thread.innerHTML = renderCommentThread(comments, variantId, state.commentSort, state.commentAuthorId);
            wireCommentActions(variantId);
        }
    };

    thread.addEventListener('click', async e => {
        const replyBtn = e.target.closest('.reply-btn');
        if (replyBtn) {
            const parentId = replyBtn.dataset.parent;
            const existing = document.getElementById(`reply-form-${parentId}`);
            if (existing) { existing.remove(); return; }
            const form = el('div', { id: `reply-form-${parentId}`, style: 'margin-top:.5rem' });
            form.innerHTML = `
                <textarea class="comment-inline-text" aria-label="${t('Write a reply…')}" placeholder="${t('Write a reply…')}"></textarea>
                <div class="flex gap-1 mt-1">
                    <button class="btn btn-primary btn-sm post-reply-btn" data-parent="${esc(parentId)}">${t('Reply')}</button>
                    <button class="btn btn-ghost btn-sm cancel-reply-btn">${t('Cancel')}</button>
                </div>
                <p class="reply-err error-msg" style="display:none"></p>
            `;
            replyBtn.closest('.comment').append(form);
            form.querySelector('textarea').focus();
        }

        const cancelReply = e.target.closest('.cancel-reply-btn');
        if (cancelReply) {
            cancelReply.closest('[id^="reply-form-"]').remove();
        }

        const postReply = e.target.closest('.post-reply-btn');
        if (postReply) {
            const parentId = postReply.dataset.parent;
            const textarea = postReply.closest('[id^="reply-form-"]').querySelector('textarea');
            const errEl = postReply.closest('[id^="reply-form-"]').querySelector('.reply-err');
            const text = textarea.value.trim();
            if (!text) { errEl.textContent = t('Reply required'); errEl.style.display = ''; return; }
            postReply.disabled = true;
            try {
                await api('POST', `/variants/${variantId}/comments`, { text, parent_comment_id: parseInt(parentId) });
                const cd = await api('GET', `/variants/${variantId}/comments`);
                applyRefresh(cd.comments || []);
            } catch (err) { errEl.textContent = err.message; errEl.style.display = ''; postReply.disabled = false; }
        }

        const deleteBtn = e.target.closest('.delete-comment-btn');
        if (deleteBtn) {
            if (!confirm(t('Delete this comment?'))) return;
            try {
                await api('DELETE', `/comments/${deleteBtn.dataset.id}`);
                const cd = await api('GET', `/variants/${variantId}/comments`);
                applyRefresh(cd.comments || []);
            } catch (err) { alert(err.message); }
        }

        const editBtn = e.target.closest('.edit-comment-btn');
        if (editBtn) {
            const id = editBtn.dataset.id;
            const existing = document.getElementById(`edit-form-${id}`);
            if (existing) { existing.remove(); return; }
            const commentEl = document.getElementById(`comment-${id}`);
            const textEl = commentEl.querySelector('.comment-text');
            const form = el('div', { id: `edit-form-${id}`, style: 'margin-top:.5rem' });
            form.innerHTML = `
                <textarea class="comment-inline-text" aria-label="${t('Comment text')}"></textarea>
                <div class="flex gap-1 mt-1">
                    <button class="btn btn-primary btn-sm save-edit-comment-btn" data-id="${esc(id)}">${t('Save')}</button>
                    <button class="btn btn-ghost btn-sm cancel-edit-comment-btn" data-id="${esc(id)}">${t('Cancel')}</button>
                </div>
                <p class="edit-comment-err error-msg" style="display:none"></p>
            `;
            form.querySelector('textarea').value = textEl.textContent;
            textEl.after(form);
            form.querySelector('textarea').focus();
        }

        const cancelEdit = e.target.closest('.cancel-edit-comment-btn');
        if (cancelEdit) {
            document.getElementById(`edit-form-${cancelEdit.dataset.id}`).remove();
        }

        const saveEdit = e.target.closest('.save-edit-comment-btn');
        if (saveEdit) {
            const id = saveEdit.dataset.id;
            const form = document.getElementById(`edit-form-${id}`);
            const text = form.querySelector('textarea').value.trim();
            const errEl = form.querySelector('.edit-comment-err');
            if (!text) { errEl.textContent = t('Text required'); errEl.style.display = ''; return; }
            saveEdit.disabled = true;
            try {
                await api('PATCH', `/comments/${id}`, { text });
                const cd = await api('GET', `/variants/${variantId}/comments`);
                applyRefresh(cd.comments || []);
            } catch (err) { errEl.textContent = err.message; errEl.style.display = ''; saveEdit.disabled = false; }
        }

        const hideCBtn = e.target.closest('.hide-comment-btn');
        if (hideCBtn) {
            if (!confirm(t('Hide this comment for all participants?'))) return;
            try {
                await api('POST', `/comments/${hideCBtn.dataset.id}/hide`);
                const cd = await api('GET', `/variants/${variantId}/comments`);
                applyRefresh(cd.comments || []);
            } catch (err) { alert(err.message); }
        }

        const unhideCBtn = e.target.closest('.unhide-comment-btn');
        if (unhideCBtn) {
            try {
                await api('POST', `/comments/${unhideCBtn.dataset.id}/unhide`);
                const cd = await api('GET', `/variants/${variantId}/comments`);
                applyRefresh(cd.comments || []);
            } catch (err) { alert(err.message); }
        }
    }, { capture: false });
}

function openEditVariantModal(v) {
    openModal(`
        <div class="form-group"><label for="edit-title">${t('Title')}</label><input type="text" id="edit-title" value="${esc(v.title)}"></div>
        <div class="form-group"><label for="edit-rationale">${t('Rationale')}</label><textarea id="edit-rationale"></textarea></div>
        <div class="form-group"><label for="edit-newtext">${t('New text')}</label><textarea id="edit-newtext"></textarea></div>
        <p id="edit-err" class="error-msg" role="alert" style="display:none"></p>
        <div class="form-actions">
            <button id="save-edit-btn" class="btn btn-primary">${t('Save')}</button>
            <button class="btn btn-ghost modal-cancel">${t('Cancel')}</button>
        </div>
    `, t('Edit variant'));
    document.getElementById('edit-rationale').value = v.rationale || '';
    document.getElementById('edit-newtext').value = v.new_text || '';

    document.getElementById('save-edit-btn').addEventListener('click', async () => {
        const errEl = document.getElementById('edit-err');
        errEl.style.display = 'none';
        try {
            await api('PATCH', `/variants/${v.id}`, {
                title: document.getElementById('edit-title').value.trim(),
                rationale: document.getElementById('edit-rationale').value.trim(),
                new_text: document.getElementById('edit-newtext').value,
            });
            closeModal();
            location.reload();
        } catch (err) { errEl.textContent = err.message; errEl.style.display = ''; }
    });
}

/* ===== View: Activity ===== */
async function viewActivity() {
    if (!state.user) { location.hash = '#/login'; return; }
    await renderActivity(false);
}

async function renderActivity(mineOnly) {
    const url = mineOnly ? '/activity?mine=true' : '/activity';
    const data = await api('GET', url);
    const activity = data.activity || [];

    const wrap = el('div', { class: 'page-container' });
    const icons = { document_created: '📄', document_updated: '✏️', document_status_changed: '🔄', variant_proposed: '💡', variant_updated: '✏️', variant_withdrawn: '↩️', vote_cast: '🗳️', vote_changed: '🔁', vote_retracted: '↩️', comment_added: '💬', comment_updated: '✏️', user_invited: '👤', user_blocked: '🚫', user_unblocked: '✅', voting_scheduled: '⏱', voting_schedule_cancelled: '🚫', variant_threshold_changed: '⚖️', variant_hidden: '🙈', variant_unhidden: '👁️', comment_hidden: '🙈', comment_unhidden: '👁️', user_protected: '🛡️', user_unprotected: '🛡️', document_deleted: '🗑️', document_data_copied: '📋', user_access_changed: '🔑', user_access_removed: '🚪', variant_share_changed: '🔗', variant_relation_added: '🧷', comment_deleted: '🗑️' };

    wrap.innerHTML = `
        <div class="page-header">
            <h1 class="page-title">${t('Activity')}</h1>
            <div class="flex gap-1">
                <button id="act-all-btn" class="btn ${!mineOnly ? 'btn-primary' : 'btn-ghost'} btn-sm">${t('All')}</button>
                <button id="act-mine-btn" class="btn ${mineOnly ? 'btn-primary' : 'btn-ghost'} btn-sm">${t('Mine')}</button>
            </div>
        </div>
        ${activity.length === 0 ? `<div class="empty-state"><h3>${t('No activity yet')}</h3><p>${t('Start by creating or joining a document.')}</p></div>` :
            `<div class="activity-list">${activity.map(a => {
                let meta = {}; try { meta = JSON.parse(a.metadata || '{}'); } catch {}
                const extra = a.action === 'voting_scheduled' && meta.countdown_minutes != null
                    ? ` · <span class="text-muted">${t('{n} min countdown', { n: esc(meta.countdown_minutes) })}</span>`
                    : '';
                return `<div class="activity-item${a.action === 'voting_scheduled' ? ' activity-item-voting' : ''}">
                    <span class="activity-icon">${icons[a.action] || '•'}</span>
                    <div class="activity-body">
                        <strong>${esc(a.user_name || t('Unknown'))}</strong> ${esc(t(a.action.replace(/_/g, ' ')))}
                        ${a.document_title ? ` ${t('on {doc}', { doc: `<a href="#/documents/${esc(a.document_id)}">${esc(a.document_title)}</a>` })}` : ''}
                        ${a.variant_id ? ` · <a href="#/variants/${esc(a.variant_id)}">${t('view variant')}</a>` : ''}
                        ${extra}
                    </div>
                    <span class="activity-time">${timeAgo(a.created_at)}</span>
                </div>`;
            }).join('')}
            </div>`}
    `;
    state.activityUnread = 0;
    if (state.user) { const k = `act_seen_${state.user.id}`; localStorage.setItem(k, new Date().toISOString()); state.activitySeenTime = new Date().toISOString(); }
    updateHeader();
    setMain(wrap);

    document.getElementById('act-all-btn').addEventListener('click', () => renderActivity(false));
    document.getElementById('act-mine-btn').addEventListener('click', () => renderActivity(true));
}

/* ===== Init ===== */
document.getElementById('login-btn').addEventListener('click', () => { location.hash = '#/login'; });
document.getElementById('skip-link').addEventListener('click', e => { e.preventDefault(); document.getElementById('app-main').focus(); });
document.getElementById('logout-btn').addEventListener('click', async () => { await api('POST', '/auth/logout'); state.user = null; updateHeader(); location.hash = '#/login'; });
document.getElementById('suggest-btn').addEventListener('click', () => openSuggestModal());

// Called at boot and again after an in-tab login: loads config, the unread badge and starts polling
async function startSession() {
    if (!state.user) return;
    try { state.config = (await api('GET', '/auth/me')).config || {}; } catch {}
    state.activitySeenTime = localStorage.getItem(`act_seen_${state.user.id}`) || new Date().toISOString();
    try {
        const data = await api('GET', '/activity');
        state.lastActivityTime = (data.activity && data.activity[0]) ? data.activity[0].created_at : new Date().toISOString();
        state.activityUnread = (data.activity || []).filter(e => e.created_at > state.activitySeenTime && e.user_id !== state.user.id).length;
        updateHeader();
    } catch {}
    if (!state.pollTimer) state.pollTimer = setInterval(pollActivity, 30000);
}

/* ===== Theme (Phase D): the stored choice wins, else the system scheme; theme.js applied the stored one before first paint ===== */
const darkScheme = matchMedia('(prefers-color-scheme: dark)');
function currentTheme() {
    let stored = null;
    try { stored = localStorage.getItem('vt_theme'); } catch {}
    return stored || (darkScheme.matches ? 'dark' : 'light');
}
function applyTheme() {
    const dark = currentTheme() === 'dark';
    const btn = document.getElementById('theme-toggle');
    btn.setAttribute('aria-pressed', String(dark));
    btn.title = btn.ariaLabel = dark ? t('Switch to light mode') : t('Switch to dark mode');
}
/* ===== Interface language (Phase L): localStorage vt_lang, else the deployment default from config ===== */
function currentLang() {
    let stored = null;
    try { stored = localStorage.getItem('vt_lang'); } catch {}
    if (stored === 'no' || stored === 'en') return stored;
    return (state.config && state.config.default_lang) === 'no' ? 'no' : 'en';
}
function applyLang() {
    state.lang = currentLang();
    document.documentElement.lang = state.lang;
    document.querySelectorAll('[data-i18n]').forEach(node => { node.textContent = t(node.dataset.i18n); });
    const btn = document.getElementById('lang-toggle');
    const other = state.lang === 'no' ? 'en' : 'no';
    btn.textContent = other.toUpperCase();
    btn.lang = other;
    btn.title = btn.ariaLabel = other === 'no' ? t('Switch to Norwegian') : t('Switch to English');
}
function wireLangToggle() {
    document.getElementById('lang-toggle').addEventListener('click', () => {
        const next = state.lang === 'no' ? 'en' : 'no';
        try { localStorage.setItem('vt_lang', next); } catch {}
        applyLang();
        runRoute();
    });
}

function wireThemeToggle() {
    document.getElementById('theme-toggle').addEventListener('click', () => {
        const next = currentTheme() === 'dark' ? 'light' : 'dark';
        try { localStorage.setItem('vt_theme', next); } catch {}
        document.documentElement.dataset.theme = next;
        applyTheme();
    });
    darkScheme.addEventListener('change', applyTheme);
    applyTheme();
}

async function init() {
    wireThemeToggle();
    try {
        const data = await api('GET', '/auth/me');
        state.user = data.user;
        state.config = data.config || {};
    } catch {
        try { state.config = (await api('GET', '/auth/config')).config || {}; } catch {}
    }
    applyLang();
    wireLangToggle();
    const tutorialLinks = document.getElementById('tutorial-links');
    for (const v of state.config.tutorial_videos || []) tutorialLinks.append(el('a', { class: 'footer-link', href: v.url, target: '_blank', rel: 'noopener' }, `${v.label} ↗`));
    updateHeader();
    window.addEventListener('hashchange', () => runRoute());
    await runRoute();
    await startSession();
}

// Defer boot until DOMContentLoaded so auth.js/review.js are guaranteed to have
// executed before the first route runs — avoids a race on fast /auth/me.
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
