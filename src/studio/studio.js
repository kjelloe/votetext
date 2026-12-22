'use strict';

// The voice studio page: one narrated beat at a time, recorded through an AudioWorklet, trimmed and encoded as
// 16-bit mono WAV at 48 kHz in the browser, played back through Web Audio and uploaded with PUT to the token
// path this page is served from. Beats come from beats.json (scripts/studio-beats.js), recorded takes from
// takes.json (routes/studio.js). No framework, no inline script (the site CSP).

(() => {
    const RATE = 48000;
    const PAD_SECONDS = 0.5;
    const SILENCE = 0.0056;
    const WORDS_PER_SECOND = 2.3;

    const L = {
        no: {
            title: 'Innspillingsstudio', scenario: 'Scenario', language: 'Språk', beat: 'Replikk {n} av {m}', chapter: 'Kapittel {n}',
            target: 'Mål ca. {s} s', record: 'Spill inn', stop: 'Stopp', play: 'Spill av', stopPlay: 'Stopp avspilling',
            save: 'Lagre og gå videre', retake: 'Ta på nytt', prev: 'Forrige', next: 'Neste', progress: '{n} av {m} innspilt',
            saved: 'Lagret på serveren', saving: 'Lagrer …', saveFailed: 'Lagring feilet: {e}', length: 'Lengde {s} s',
            good: 'god lengde', fast: 'litt raskt lest', slow: 'litt sakte lest', clipping: 'for sterkt signal – senk nivået',
            quiet: 'svakt signal – gå nærmere mikrofonen', micError: 'Fikk ikke tilgang til mikrofonen: {e}', download: 'Last ned filen',
            help: 'Les teksten som den står, i rolig demotempo. Engelske knappenavn forblir engelske. Lytt gjennom før du lagrer.',
            shortcuts: 'Taster: R spill inn/stopp · P spill av · S lagre · ← → bytt replikk',
            existing: 'Et opptak finnes på serveren – spill av, eller ta et nytt.', howto: 'Dette kapittelet er også den korte veiledningen.',
            mic: 'Mikrofon åpen', loadError: 'Kunne ikke laste replikkene', done: 'Alle replikker er innspilt.', aria: 'Kapitler', silent: 'Ingen lyd tatt opp – sjekk mikrofonen',
        },
        en: {
            title: 'Recording studio', scenario: 'Scenario', language: 'Language', beat: 'Beat {n} of {m}', chapter: 'Chapter {n}',
            target: 'Target about {s} s', record: 'Record', stop: 'Stop', play: 'Play', stopPlay: 'Stop playback',
            save: 'Save and next', retake: 'Retake', prev: 'Previous', next: 'Next', progress: '{n} of {m} recorded',
            saved: 'Saved on the server', saving: 'Saving …', saveFailed: 'Saving failed: {e}', length: 'Length {s} s',
            good: 'good length', fast: 'read a little fast', slow: 'read a little slow', clipping: 'too loud – lower the level',
            quiet: 'quiet – move closer to the microphone', micError: 'Could not open the microphone: {e}', download: 'Download the file',
            help: 'Read the text as written, at a calm demo pace. English button names stay English. Listen before you save.',
            shortcuts: 'Keys: R record/stop · P play · S save · ← → change beat',
            existing: 'A take exists on the server – play it, or record a new one.', howto: 'This chapter is also the short guide.',
            mic: 'Microphone open', loadError: 'Could not load the beats', done: 'Every beat is recorded.', aria: 'Chapters', silent: 'No sound recorded – check the microphone',
        },
    };

    const qs = new URLSearchParams(location.search);
    const lang = qs.get('lang') === 'en' ? 'en' : 'no';
    let scenario = qs.get('scenario') || 'oslo';
    const T = (k, vars = {}) => (L[lang][k] || L.en[k] || k).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? '');
    const $ = s => document.querySelector(s);
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmt = s => (Math.round(s * 10) / 10).toFixed(1);

    let data, chapters, flat = [], takes = {}, pos = 0;
    let ctx, stream, source, worklet, analyser, chunks = [], recording = false, playing = null, meterTimer = null;
    let take = null;
    let saving = false, starting = false, downloadUrl = null;

    function switchTo(sc, lg) {
        const p = new URLSearchParams({ scenario: sc, lang: lg });
        location.search = '?' + p.toString();
    }

    async function load() {
        document.documentElement.lang = lang;
        document.title = `VoteText – ${T('title')}`;
        $('#title').textContent = T('title');
        $('#l-scenario').textContent = T('scenario');
        $('#l-lang').textContent = T('language');
        $('#help').textContent = T('help');
        $('#shortcuts').textContent = T('shortcuts');
        $('#chapters').setAttribute('aria-label', T('aria'));
        try {
            data = await (await fetch('beats.json', { cache: 'no-store' })).json();
        } catch {
            $('#card').innerHTML = `<p class="status"><span class="err">${esc(T('loadError'))}</span></p>`;
            return;
        }
        if (!data.scenarios[scenario]) scenario = Object.keys(data.scenarios)[0];
        const sel = $('#scenario');
        sel.innerHTML = Object.keys(data.scenarios).map(s => `<option value="${esc(s)}"${s === scenario ? ' selected' : ''}>${esc(s)}</option>`).join('');
        sel.onchange = () => switchTo(sel.value, lang);
        $('#lang').value = lang;
        $('#lang').onchange = () => switchTo(scenario, $('#lang').value);
        chapters = data.scenarios[scenario].langs[lang];
        flat = chapters.flatMap(ch => ch.beats.map(b => ({ ...b, chapter: ch.number, title: ch.title })));
        await refreshTakes();
        pos = Math.max(0, flat.findIndex(b => !takes[b.file]));
        render();
        document.addEventListener('keydown', onKey);
    }

    async function refreshTakes() {
        try {
            const r = await fetch(`takes.json?scenario=${encodeURIComponent(scenario)}&lang=${lang}`, { cache: 'no-store' });
            takes = (await r.json()).takes || {};
        } catch { takes = {}; }
    }

    function render() {
        renderChapters();
        renderCard();
        const n = flat.filter(b => takes[b.file]).length;
        $('#progress').textContent = T('progress', { n, m: flat.length });
    }

    function renderChapters() {
        const cur = flat[pos];
        $('#chapters').innerHTML = `<ol>${chapters.map(ch => {
            const done = ch.beats.filter(b => takes[b.file]).length;
            const isCur = cur && cur.chapter === ch.number;
            return `<li class="${isCur ? 'current' : ''}"><button type="button" data-chapter="${ch.number}"><span>${ch.number}. ${esc(ch.title)}</span><span class="count${done === ch.beats.length && ch.beats.length ? ' done' : ''}">${done}/${ch.beats.length}</span></button>${isCur ? `<div class="beats">${ch.beats.map(b => `<button type="button" data-file="${esc(b.file)}" class="${takes[b.file] ? 'rec' : ''}${cur.file === b.file ? ' cur' : ''}" title="${esc(b.file)}">${b.index}</button>`).join('')}</div>` : ''}</li>`;
        }).join('')}</ol>`;
        $('#chapters').querySelectorAll('button[data-chapter]').forEach(btn => btn.onclick = () => goTo(flat.findIndex(b => b.chapter === parseInt(btn.dataset.chapter))));
        $('#chapters').querySelectorAll('button[data-file]').forEach(btn => btn.onclick = () => goTo(flat.findIndex(b => b.file === btn.dataset.file)));
    }

    function renderCard() {
        const b = flat[pos];
        if (!b) { $('#card').innerHTML = `<p class="help">${esc(T('done'))}</p>`; return; }
        const target = b.words / WORDS_PER_SECOND;
        const existing = takes[b.file];
        $('#card').innerHTML = `
            <div class="where"><span>${esc(T('chapter', { n: b.chapter }))} · ${esc(b.title)}</span><span>${esc(T('beat', { n: b.index, m: chapters.find(c => c.number === b.chapter).beats.length }))} · <code>${esc(b.file)}</code></span></div>
            <p class="text">${esc(b.text)}</p>
            <p class="cue">[${esc(b.cue)}]${data.howto.includes(b.chapter) ? ` · ${esc(T('howto'))}` : ''}</p>
            <div class="meter"><div id="meter"></div></div>
            <canvas class="wave" id="wave" width="900" height="90"></canvas>
            <div class="controls">
                <button type="button" class="btn record" id="rec">${esc(T('record'))}</button>
                <button type="button" class="btn" id="play" ${take || existing ? '' : 'disabled'}>${esc(T('play'))}</button>
                <button type="button" class="btn primary" id="save" ${take ? '' : 'disabled'}>${esc(T('save'))}</button>
                <button type="button" class="btn" id="retake" ${take ? '' : 'disabled'}>${esc(T('retake'))}</button>
                <a class="download" id="download" hidden download="${esc(b.file)}">${esc(T('download'))}</a>
            </div>
            <p class="status" id="status"></p>
            <div class="nav">
                <button type="button" class="btn" id="prev" ${pos === 0 ? 'disabled' : ''}>← ${esc(T('prev'))}</button>
                <span class="help">${esc(T('target', { s: Math.round(target) }))}</span>
                <button type="button" class="btn" id="next" ${pos >= flat.length - 1 ? 'disabled' : ''}>${esc(T('next'))} →</button>
            </div>`;
        $('#rec').onclick = toggleRecord;
        $('#play').onclick = togglePlay;
        $('#save').onclick = save;
        $('#retake').onclick = () => { take = null; renderCard(); };
        $('#prev').onclick = () => goTo(pos - 1);
        $('#next').onclick = () => goTo(pos + 1);
        if (take) showTake(b, target);
        else if (existing) setStatus([[T('existing'), ''], [T('length', { s: fmt(existing.duration) }), '']]);
        if (stream) setStatus(null, T('mic'));
    }

    function setStatus(items, extra) {
        const el = $('#status');
        if (!el) return;
        if (items) el.innerHTML = items.map(([text, cls]) => `<span class="${cls}">${esc(text)}</span>`).join('');
        if (extra) el.insertAdjacentHTML('beforeend', `<span>${esc(extra)}</span>`);
    }

    function goTo(i) {
        if (recording || i < 0 || i >= flat.length) return;
        stopPlay();
        take = null;
        pos = i;
        render();
    }

    async function audioContext() {
        if (ctx) return ctx;
        const AC = window.AudioContext || window.webkitAudioContext;
        try { ctx = new AC({ sampleRate: RATE }); } catch { ctx = new AC(); }
        return ctx;
    }

    async function recorderNodes() {
        if (worklet) return;
        await ctx.audioWorklet.addModule('recorder-worklet.js');
        try {
            source = ctx.createMediaStreamSource(stream);
        } catch (e) {
            if (e.name !== 'NotSupportedError') throw e;
            await ctx.close();
            ctx = new (window.AudioContext || window.webkitAudioContext)();
            await ctx.audioWorklet.addModule('recorder-worklet.js');
            source = ctx.createMediaStreamSource(stream);
        }
        worklet = new AudioWorkletNode(ctx, 'recorder', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1 });
        worklet.port.onmessage = e => { if (recording) chunks.push(e.data); };
        analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
    }

    async function toggleRecord() {
        if (recording) return stopRecord();
        if (starting || saving) return;
        starting = true;
        try {
            await audioContext();
            if (ctx.state === 'suspended') await ctx.resume();
            if (!stream) stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
            await recorderNodes();
        } catch (e) {
            setStatus([[T('micError', { e: e.message || e.name }), 'err']]);
            return;
        } finally { starting = false; }
        stopPlay();
        take = null;
        chunks = [];
        recording = true;
        source.connect(worklet);
        source.connect(analyser);
        const btn = $('#rec');
        btn.textContent = T('stop');
        btn.classList.add('on');
        ['play', 'save', 'retake', 'prev', 'next'].forEach(id => { $('#' + id).disabled = true; });
        setStatus([], T('mic'));
        meterLoop();
    }

    function meterLoop() {
        const buf = new Float32Array(analyser.fftSize);
        const tick = () => {
            if (!recording) { const m = $('#meter'); if (m) m.style.width = '0'; return; }
            analyser.getFloatTimeDomainData(buf);
            let peak = 0;
            for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
            const el = $('#meter');
            if (el) { el.style.width = `${Math.min(100, Math.round(peak * 100))}%`; el.classList.toggle('hot', peak > 0.95); }
            meterTimer = requestAnimationFrame(tick);
        };
        meterTimer = requestAnimationFrame(tick);
    }

    function stopRecord() {
        recording = false;
        cancelAnimationFrame(meterTimer);
        source.disconnect();
        take = processTake(concat(chunks), ctx.sampleRate);
        chunks = [];
        renderCard();
    }

    window.addEventListener('pagehide', () => { if (stream) stream.getTracks().forEach(t => t.stop()); });

    function concat(parts) {
        const len = parts.reduce((s, p) => s + p.length, 0);
        const out = new Float32Array(len);
        let o = 0;
        for (const p of parts) { out.set(p, o); o += p.length; }
        return out;
    }

    function resample(samples, from, to) {
        if (from === to) return samples;
        const ratio = from / to;
        const out = new Float32Array(Math.floor(samples.length / ratio));
        for (let i = 0; i < out.length; i++) {
            const x = i * ratio, i0 = Math.floor(x), i1 = Math.min(i0 + 1, samples.length - 1);
            out[i] = samples[i0] + (samples[i1] - samples[i0]) * (x - i0);
        }
        return out;
    }

    function processTake(raw, rate) {
        const s = resample(raw, rate, RATE);
        let first = 0, last = s.length - 1, peak = 0;
        for (let i = 0; i < s.length; i++) peak = Math.max(peak, Math.abs(s[i]));
        while (first < s.length && Math.abs(s[first]) < SILENCE) first++;
        while (last > first && Math.abs(s[last]) < SILENCE) last--;
        const pad = Math.round(PAD_SECONDS * RATE);
        const start = Math.max(0, first - pad), end = Math.min(s.length, last + 1 + pad);
        const lead = pad - (first - start), tail = pad - (end - (last + 1));
        const out = new Float32Array(lead + (end - start) + tail);
        out.set(s.subarray(start, end), lead);
        return { samples: out, duration: out.length / RATE, peak, wav: encodeWav(out, RATE) };
    }

    function encodeWav(samples, rate) {
        const buf = new ArrayBuffer(44 + samples.length * 2);
        const v = new DataView(buf);
        const str = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
        str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE');
        str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
        v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
        str(36, 'data'); v.setUint32(40, samples.length * 2, true);
        for (let i = 0, o = 44; i < samples.length; i++, o += 2) v.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), true);
        return buf;
    }

    function showTake(b, target) {
        drawWave(take.samples);
        const ratio = take.duration / target;
        const items = [[T('length', { s: fmt(take.duration) }), '']];
        if (ratio < 0.8) items.push([T('fast'), 'warn']);
        else if (ratio > 1.25) items.push([T('slow'), 'warn']);
        else items.push([T('good'), 'ok']);
        if (take.peak < SILENCE) { items.length = 0; items.push([T('silent'), 'err']); $('#save').disabled = true; }
        else if (take.peak > 0.99) items.push([T('clipping'), 'warn']);
        else if (take.peak < 0.1) items.push([T('quiet'), 'warn']);
        setStatus(items);
        const a = $('#download');
        if (downloadUrl) URL.revokeObjectURL(downloadUrl);
        downloadUrl = URL.createObjectURL(new Blob([take.wav], { type: 'audio/wav' }));
        a.href = downloadUrl;
        a.hidden = false;
    }

    function drawWave(samples) {
        const c = $('#wave');
        if (!c) return;
        const g = c.getContext('2d');
        g.clearRect(0, 0, c.width, c.height);
        g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2a5bd7';
        const per = Math.max(1, Math.floor(samples.length / c.width));
        const mid = c.height / 2;
        for (let x = 0; x < c.width; x++) {
            let lo = 0, hi = 0;
            for (let i = x * per; i < (x + 1) * per && i < samples.length; i++) { lo = Math.min(lo, samples[i]); hi = Math.max(hi, samples[i]); }
            g.fillRect(x, mid - hi * mid, 1, Math.max(1, (hi - lo) * mid));
        }
    }

    async function togglePlay() {
        if (playing) return stopPlay();
        const b = flat[pos];
        let buffer;
        try {
            await audioContext();
            if (ctx.state === 'suspended') await ctx.resume();
            if (take) {
                buffer = resampledBuffer(take.samples);
            } else {
                const r = await fetch(`takes/${encodeURIComponent(scenario)}/${lang}/${encodeURIComponent(b.file)}`, { cache: 'no-store' });
                if (!r.ok) return;
                buffer = await ctx.decodeAudioData(await r.arrayBuffer());
            }
        } catch { return; }
        if (flat[pos] !== b || recording) return;
        if (!take) drawWave(buffer.getChannelData(0));
        const node = ctx.createBufferSource();
        node.buffer = buffer;
        node.connect(ctx.destination);
        node.onended = () => { if (playing === node) { playing = null; const p = $('#play'); if (p) p.textContent = T('play'); } };
        node.start();
        playing = node;
        $('#play').textContent = T('stopPlay');
    }

    function resampledBuffer(samples) {
        const out = ctx.sampleRate === RATE ? samples : resample(samples, RATE, ctx.sampleRate);
        const buffer = ctx.createBuffer(1, out.length, ctx.sampleRate);
        buffer.copyToChannel(out, 0);
        return buffer;
    }

    function stopPlay() {
        if (!playing) return;
        try { playing.stop(); } catch { /* already ended */ }
        playing = null;
        const p = $('#play');
        if (p) p.textContent = T('play');
    }

    async function save() {
        if (!take || saving || recording || take.peak < SILENCE) return;
        const b = flat[pos];
        saving = true;
        $('#save').disabled = true;
        setStatus([[T('saving'), '']]);
        try {
            const r = await fetch(`takes/${encodeURIComponent(scenario)}/${lang}/${encodeURIComponent(b.file)}`, { method: 'PUT', headers: { 'Content-Type': 'audio/wav' }, body: take.wav });
            const res = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(res.error || r.status);
            takes[b.file] = { duration: res.duration };
            take = null;
            const nextMissing = flat.findIndex((x, i) => i > pos && !takes[x.file]);
            pos = nextMissing >= 0 ? nextMissing : Math.min(pos + 1, flat.length - 1);
            render();
            setStatus([[T('saved'), 'ok']], stream ? T('mic') : '');
        } catch (e) {
            setStatus([[T('saveFailed', { e: e.message }), 'err']]);
            $('#save').disabled = false;
        } finally { saving = false; }
    }

    function onKey(e) {
        if (e.target.tagName === 'SELECT' || e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.key === 'r' || e.key === 'R') { e.preventDefault(); toggleRecord(); }
        else if ((e.key === 'p' || e.key === 'P') && !recording) { e.preventDefault(); togglePlay(); }
        else if ((e.key === 's' || e.key === 'S') && take && !recording) { e.preventDefault(); save(); }
        else if (e.key === 'ArrowLeft') goTo(pos - 1);
        else if (e.key === 'ArrowRight') goTo(pos + 1);
    }

    load();
})();
