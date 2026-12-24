/* ===== View: Login ===== */
async function viewLogin() {
    if (state.user) { location.hash = '#/documents'; return; }

    const form = el('div', { class: 'login-container' });
    form.innerHTML = `
        <div class="login-card">
            <h1>VoteText</h1>
            <p class="subtitle">${esc(state.loginReason === 'propose' ? t('To propose changes, log in or create a profile: enter your email to get a login code') : t('Enter your email to get a login code'))}</p>
            ${state.config && state.config.tutorial_videos && state.config.tutorial_videos.length ? `<p class="login-tutorial">${esc(t('New here?'))} ${state.config.tutorial_videos.map(v => `<a href="${esc(v.url)}" target="_blank" rel="noopener">${esc(v.label)} ↗</a>`).join(' · ')}</p>` : ''}
            <div id="step-email">
                <div class="form-group">
                    <label for="email-input">${esc(t('Email address'))}</label>
                    <input type="email" id="email-input" placeholder="you@example.com" autocomplete="email">
                </div>
                <p id="email-err" class="error-msg" role="alert" style="display:none"></p>
                <button id="send-btn" class="btn btn-primary" style="width:100%">${esc(t('Send code'))}</button>
            </div>
            <div id="step-otp" style="display:none">
                <p class="text-muted mb-2">${t('Code sent to {email}', { email: '<strong id="otp-email"></strong>' })}</p>
                <div class="form-group">
                    <label for="otp-input">${esc(t('6-digit code'))}</label>
                    <input type="text" id="otp-input" placeholder="123456" maxlength="6" autocomplete="one-time-code" inputmode="numeric"
                        style="font-family:var(--font-mono);font-size:1.75rem;letter-spacing:.3em;text-align:center">
                </div>
                <p id="otp-err" class="error-msg" role="alert" style="display:none"></p>
                <button id="verify-btn" class="btn btn-primary" style="width:100%">${esc(t('Verify'))}</button>
                <button id="back-btn" class="btn btn-ghost mt-1" style="width:100%">${esc(t('Use different email'))}</button>
            </div>
        </div>
    `;
    setMain(form);

    const emailInput = document.getElementById('email-input');
    const sendBtn = document.getElementById('send-btn');
    const emailErr = document.getElementById('email-err');
    const otpInput = document.getElementById('otp-input');
    const verifyBtn = document.getElementById('verify-btn');
    const otpErr = document.getElementById('otp-err');

    emailInput.focus();
    emailInput.addEventListener('keydown', e => { if (e.key === 'Enter') sendBtn.click(); });

    sendBtn.addEventListener('click', async () => {
        emailErr.style.display = 'none';
        const email = emailInput.value.trim();
        if (!email || !email.includes('@')) { emailErr.textContent = t('Valid email required'); emailErr.style.display = ''; return; }
        sendBtn.disabled = true; sendBtn.textContent = t('Sending…');
        try {
            await api('POST', '/auth/request-otp', { email, lang: state.lang });
            document.getElementById('step-email').style.display = 'none';
            document.getElementById('step-otp').style.display = '';
            document.getElementById('otp-email').textContent = email;
            otpInput.focus();
        } catch (err) {
            emailErr.textContent = err.message; emailErr.style.display = '';
            sendBtn.disabled = false; sendBtn.textContent = t('Send code');
        }
    });

    otpInput.addEventListener('input', () => {
        if (otpInput.value.replace(/\D/g, '').length === 6) verifyBtn.click();
    });
    otpInput.addEventListener('keydown', e => { if (e.key === 'Enter') verifyBtn.click(); });

    verifyBtn.addEventListener('click', async () => {
        otpErr.style.display = 'none';
        const code = otpInput.value.replace(/\D/g, '');
        if (!code) { otpErr.textContent = t('Code required'); otpErr.style.display = ''; return; }
        verifyBtn.disabled = true; verifyBtn.textContent = t('Verifying…');
        try {
            const data = await api('POST', '/auth/verify-otp', { email: document.getElementById('otp-email').textContent, code });
            state.user = data.user;
            updateHeader();
            startSession();
            // New accounts get the email prefix as their name — treat that as "not chosen yet"
            const unset = !state.user.display_name || state.user.display_name === state.user.email.split('@')[0];
            location.hash = state.afterLogin || '#/documents';
            state.afterLogin = null; state.loginReason = null;
            if (unset) showProfileModal(() => {});
        } catch (err) {
            otpErr.textContent = err.message; otpErr.style.display = '';
            verifyBtn.disabled = false; verifyBtn.textContent = t('Verify');
        }
    });

    document.getElementById('back-btn').addEventListener('click', () => {
        document.getElementById('step-otp').style.display = 'none';
        document.getElementById('step-email').style.display = '';
        sendBtn.disabled = false; sendBtn.textContent = t('Send code');
        otpInput.value = ''; otpErr.style.display = 'none';
        verifyBtn.disabled = false; verifyBtn.textContent = t('Verify');
        emailInput.focus();
    });
}

/* ===== View: Profile ===== */
async function viewProfile() {
    if (!state.user) { location.hash = '#/login'; return; }

    const wrap = el('div', { class: 'profile-container' });
    wrap.innerHTML = `
        <h1 class="page-title mb-2">${esc(t('Profile'))}</h1>
        <div class="card">
            <div class="form-group"><label>${esc(t('Email'))}</label><input type="text" value="${esc(state.user.email)}" disabled></div>
            <div class="form-group"><label for="profile-name">${esc(t('Display name'))}</label><input type="text" id="profile-name" value="${esc(state.user.display_name || '')}"></div>
            <div class="form-group"><label for="profile-org">${esc(t('Organization'))}</label><input type="text" id="profile-org" value="${esc(state.user.organization || '')}"></div>
            <div class="form-group">
                <label><input type="checkbox" id="profile-nonsearchable" ${state.user.is_non_searchable ? 'checked' : ''}> ${esc(t('Non-searchable profile — hide me from user search results'))}</label>
            </div>
            <p id="profile-err" class="error-msg" role="alert" style="display:none"></p>
            <p id="profile-ok" class="text-success" style="display:none">${esc(t('Saved!'))}</p>
            <div class="form-actions">
                <button id="save-profile-btn" class="btn btn-primary">${esc(t('Save profile'))}</button>
            </div>
        </div>
    `;
    setMain(wrap);

    document.getElementById('save-profile-btn').addEventListener('click', async () => {
        const errEl = document.getElementById('profile-err');
        const okEl = document.getElementById('profile-ok');
        errEl.style.display = 'none'; okEl.style.display = 'none';
        try {
            const d = await api('PATCH', '/auth/profile', { display_name: document.getElementById('profile-name').value.trim(), organization: document.getElementById('profile-org').value.trim(), is_non_searchable: document.getElementById('profile-nonsearchable').checked ? 1 : 0 });
            state.user = d.user; updateHeader(); okEl.style.display = '';
        } catch (err) { errEl.textContent = err.message; errEl.style.display = ''; }
    });
}

/* ===== Profile completion modal ===== */
function showProfileModal(onDone) {
    openModal(`<div class="form-group"><label>${esc(t('Email'))}</label><input type="text" value="${esc(state.user.email)}" disabled></div>
        <div class="form-group"><label for="pm-name">${esc(t('Display name'))}</label><input type="text" id="pm-name" value="${esc(state.user.display_name||'')}"></div>
        <div class="form-group"><label for="pm-org">${esc(t('Organization'))} <span class="text-muted">${esc(t('(optional)'))}</span></label><input type="text" id="pm-org" value="${esc(state.user.organization||'')}"></div>
        <div class="flex gap-1 mt-2"><button id="pm-skip" class="btn btn-ghost btn-sm">${esc(t('Skip for now'))}</button><button id="pm-save" class="btn btn-primary btn-sm">${esc(t('Save and continue'))}</button></div>`,
        t('Complete your profile'));
    document.getElementById('pm-skip').onclick = () => { closeModal(); onDone(); };
    document.getElementById('pm-save').onclick = async () => {
        try { const d = await api('PATCH', '/auth/profile', { display_name: document.getElementById('pm-name').value.trim(), organization: document.getElementById('pm-org').value.trim() }); state.user = d.user; updateHeader(); } catch {}
        closeModal(); onDone();
    };
}

// Floating "Suggest improvements?" form (UC-32): any signed-in user, any page
function openSuggestModal() {
    openModal(`
        <p class="text-muted" style="font-size:.85rem">${esc(t('Tell us what would make VoteText better. The site administrators read every suggestion.'))}</p>
        <div class="form-group"><label for="suggest-title">${esc(t('Title'))}</label><input type="text" id="suggest-title" maxlength="200" placeholder="${esc(t('One line'))}"></div>
        <div class="form-group"><label for="suggest-text">${esc(t('Suggestion'))}</label><textarea id="suggest-text" maxlength="5000" style="min-height:140px" placeholder="${esc(t('What should change, and why'))}"></textarea></div>
        <p id="suggest-err" class="error-msg" role="alert" style="display:none"></p>
        <div class="form-actions">
            <button id="suggest-send" class="btn btn-primary">${esc(t('Send'))}</button>
            <button class="btn btn-ghost modal-cancel">${esc(t('Cancel'))}</button>
        </div>
    `, t('Suggest improvements'));
    document.getElementById('suggest-send').addEventListener('click', async () => {
        const errEl = document.getElementById('suggest-err');
        const title = document.getElementById('suggest-title').value.trim();
        const text = document.getElementById('suggest-text').value.trim();
        errEl.style.display = 'none';
        if (!title || !text) { errEl.textContent = t('Both a title and a suggestion are needed.'); errEl.style.display = ''; return; }
        const btn = document.getElementById('suggest-send');
        btn.disabled = true;
        try {
            await api('POST', '/suggestions', { title, text, page: location.hash });
            closeModal();
            showToast(t('Thank you — your suggestion was sent.'), null, 8);
        } catch (err) { errEl.textContent = err.message; errEl.style.display = ''; btn.disabled = false; }
    });
}
