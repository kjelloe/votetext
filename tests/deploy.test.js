'use strict';

// Contracts between scripts/deploy.sh and the two cloud-init templates: every
// sudo command the script runs must be allowed by the hardened sudoers, the
// embedded first-deploy.sh must parse, and placeholders must be documented.
// The end-to-end run of the script is `npm run test:deploy` (not part of npm test).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const deploy = read('scripts/deploy.sh');
const hardened = read('cloud-init-hardened-example.yaml');
const simple = read('cloud-init-example.yaml');

function bashOk(script) {
    const r = spawnSync('bash', ['-n'], { input: script, encoding: 'utf8' });
    return r.status === 0 ? null : r.stderr;
}

// Pull a `content: |` block out of a write_files entry by path
function fileBlock(yaml, filePath) {
    const start = yaml.indexOf(`- path: ${filePath}`);
    assert.ok(start >= 0, `${filePath} not in template`);
    const body = yaml.slice(yaml.indexOf('content: |', start) + 'content: |'.length);
    const lines = [];
    for (const line of body.split('\n').slice(1)) {
        if (line.trim() !== '' && !/^\s{6}/.test(line)) break;
        lines.push(line.replace(/^\s{6}/, ''));
    }
    return lines.join('\n');
}

test('deploy.sh and the wrapper parse', () => {
    assert.equal(bashOk(deploy), null);
    assert.equal(bashOk(read('tests/deploy/run-local.sh')), null);
});

test('every sudo command in deploy.sh is allowed by the hardened sudoers', () => {
    const sudoers = fileBlock(hardened, '/etc/sudoers.d/votetext');
    const allowed = [];
    for (const m of sudoers.matchAll(/Cmnd_Alias \w+ = (.+)/g)) allowed.push(...m[1].split(',').map(s => s.trim()));
    assert.ok(allowed.length >= 8, 'sudoers aliases parsed');
    assert.match(sudoers, /<DEPLOY_USER> ALL=\(votetext\) NOPASSWD: ALL/, 'deploy user may act as the service user');
    assert.ok(!/certbot \*/.test(sudoers), 'certbot takes --pre-hook/--deploy-hook: the rule must spell out the one command');
    assert.ok(allowed.some(r => /^\/usr\/bin\/certbot --nginx -d <YOUR_DOMAIN> .*--redirect .*-m <YOUR_EMAIL>$/.test(r)), 'the exact certbot command first-deploy.sh runs');
    assert.ok(allowed.every(r => !r.includes('journalctl') || r.includes('--no-pager')), 'journalctl without --no-pager opens less, whose ! runs a shell as root');
    assert.match(sudoers, /^Defaults!VOTETEXT_SVC noexec$/m);

    const uses = [...deploy.matchAll(/\bsudo(?: -n)? ((?:systemctl|journalctl|ufw|nginx|certbot|-l)\b[^|;&\n]*)/g)]
        .map(m => m[1].replace(/\s*\d?>.*$/, '').replace(/"?\$SERVICE"?/g, 'votetext').replace(/"$/, '').trim().replace(/\s+/g, ' '));
    assert.ok(uses.length >= 5, `found sudo uses: ${uses.length}`);
    const binaries = { systemctl: '/usr/bin/systemctl', journalctl: '/usr/bin/journalctl', nginx: '/usr/sbin/nginx', ufw: '/usr/sbin/ufw', certbot: '/usr/bin/certbot' };
    for (const use of uses) {
        if (use.startsWith('-l')) continue; // listing own privileges needs no rule
        const [cmd, ...args] = use.split(' ');
        const full = `${binaries[cmd] || cmd} ${args.join(' ')}`.trim();
        const ok = allowed.some(rule => {
            if (rule.endsWith(' *')) return full.startsWith(rule.slice(0, -2));
            return full === rule || full.startsWith(rule + ' ') && rule.includes('journalctl');
        });
        assert.ok(ok, `"sudo ${use}" is not covered by the hardened sudoers (${full})`);
    }
});

for (const [name, yaml] of [['cloud-init-example.yaml', simple], ['cloud-init-hardened-example.yaml', hardened]]) {
    test(`${name}: first-deploy.sh parses once placeholders are filled; placeholders are documented in the header`, () => {
        const placeholders = [...new Set(yaml.match(/<[A-Z_]+>/g))];
        const header = yaml.slice(0, yaml.indexOf('users:'));
        for (const p of placeholders) {
            if (p === '<STORAGE_BOX_USER>') continue; // documented next to the commented-out cron line
            assert.ok(header.includes(p), `${p} is used but not explained in the header of ${name}`);
        }
        const script = fileBlock(yaml, '/home/<DEPLOY_USER>/first-deploy.sh').replace(/<[A-Z_]+>/g, 'x');
        assert.equal(bashOk(script), null);
        assert.ok(!/npm install|init-db/.test(script), 'first-deploy.sh must leave installing and the database to scripts/deploy.sh');
    });
}

test('hardened unit runs as the service user, writes only data/ and cannot reach the offsite key', () => {
    const unit = fileBlock(hardened, '/etc/systemd/system/votetext.service');
    assert.match(unit, /^User=votetext$/m);
    assert.match(unit, /^ProtectSystem=strict$/m);
    assert.match(unit, /^ReadWritePaths=\/opt\/votetext\/data$/m, 'backups are written by cron and deploy.sh outside the unit');
    assert.match(unit, /^InaccessiblePaths=-\/opt\/votetext\/\.ssh$/m);
    assert.match(fileBlock(hardened, '/etc/cron.d/votetext-backup'), /votetext sqlite3 .*\/opt\/votetext\/backups\//, 'the backup cron still writes backups/ as the service user');
    assert.match(unit, /^NoNewPrivileges=true$/m);
    assert.ok(!/MemoryDenyWriteExecute/.test(unit), 'Node needs writable+executable memory for its JIT');
});

test('deploy.env.example lists every DEPLOY_* variable the script reads, and deploy.env is ignored', () => {
    const used = new Set(deploy.match(/DEPLOY_[A-Z_]+/g));
    const example = read('deploy.env.example');
    for (const v of used) assert.ok(example.includes(v + '='), `${v} missing from deploy.env.example`);
    assert.match(read('.gitignore'), /^deploy\.env$/m);
});

test('deploy.sh ships public/video/*.mp4 from the working tree after the git archive, and git ignores the videos', () => {
    const archive = deploy.indexOf('git archive');
    const upload = deploy.indexOf('tar -cz "${VIDEOS[@]}"');
    assert.ok(archive > 0 && upload > archive, 'the video upload follows the archive upload (the stage must exist first)');
    assert.match(deploy, /public\/video\/\*\.mp4/, 'the plan collects public/video/*.mp4');
    assert.match(deploy, /\[ -f "\$f" \] && \[ ! -L "\$f" \] && VIDEOS\+=/, 'symlinks in public/video/ are not shipped');
    assert.match(read('.gitignore'), /^public\/video\/\*\.mp4$/m);
    assert.ok(fs.existsSync(path.join(ROOT, 'public', 'video', 'README.md')), 'the folder itself is tracked through its README');
});

test('the --check audit warns about a data directory other accounts can read, and the simple template redirects to HTTPS', () => {
    const audit = deploy.match(/case "\$perm" in ([^)]+)\) ok "data dir mode/);
    assert.ok(audit, 'the audit checks the data dir mode');
    const accepted = audit[1].split('|');
    assert.deepEqual(accepted, ['700', '750', '770', '2750', '2770']);
    assert.ok(!accepted.includes('755'), 'a world-readable data dir exposes the SQLite file (sessions, codes, emails)');
    const script = fileBlock(simple, '/home/<DEPLOY_USER>/first-deploy.sh');
    assert.match(script, /certbot --nginx[\s\S]*?--redirect[\s\S]*?-m <YOUR_EMAIL>/, 'the simple template must redirect HTTP to HTTPS like the hardened one');
});

test('backup-pull.sh, lockdown.sh and studio.sh parse, read deploy.env like deploy.sh, and only ever sudo as the service user', () => {
    for (const name of ['scripts/backup-pull.sh', 'scripts/lockdown.sh', 'scripts/studio.sh']) {
        const script = read(name);
        assert.equal(bashOk(script), null, `${name} parses`);
        assert.ok(script.includes('done < "$ROOT/deploy.env"'), `${name} reads deploy.env`);
        const sudos = [...script.matchAll(/\bsudo\b[^"'\n]*/g)].map(m => m[0].trim());
        assert.ok(sudos.length >= 1, `${name} has the service-user form`);
        for (const s of sudos) assert.match(s, /^sudo -n -u votetext$/, `${name}: "${s}" must be sudo -n -u votetext (covered by the hardened sudoers)`);
        assert.ok(!/\bsudo\b(?! -n -u votetext)/.test(script), `${name}: no other sudo form`);
        const help = script.match(/-h\|--help\) sed -n '(\d+),(\d+)p'/);
        assert.ok(help, `${name} answers --help from its header comment`);
        const lines = script.split('\n');
        for (let n = parseInt(help[1]); n <= parseInt(help[2]); n++) assert.ok(lines[n - 1].startsWith('#'), `${name}: --help line ${n} is part of the header`);
        assert.ok(!lines[parseInt(help[2])].startsWith('#'), `${name}: --help range ends at the header's last line`);
    }
    const pkg = JSON.parse(read('package.json'));
    assert.equal(pkg.scripts['backup:pull'], 'bash scripts/backup-pull.sh');
    assert.equal(pkg.scripts.lockdown, 'bash scripts/lockdown.sh');
    assert.equal(pkg.scripts.studio, 'bash scripts/studio.sh');
    assert.equal(pkg.scripts['studio:beats'], 'node scripts/studio-beats.js');
    assert.ok(read('public/maintenance.html').includes('{{note}}'), 'maintenance page has the message placeholder');
});
