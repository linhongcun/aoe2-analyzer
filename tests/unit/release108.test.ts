// 发版脚本 scripts/release.mjs 端到端行为用例：临时 bare origin + 假 gh + 本地 JS 渲染页脚服务
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = resolve('scripts/release.mjs');
let SITE = '';
let repo = '', origin = '', bin = '', ghLog = '';
let site: { mode: 'match' | 'stale' | 'wrong-version'; version: string } = { mode: 'match', version: 'v0.6.0' };
let server: Server;

const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
const originMain = () => git(origin, 'rev-parse', 'main');
const short = (s: string) => s.slice(0, 7);
const chk = (name: string, status: string, conclusion: string | null) => ({ name, status, conclusion });
const CHK_OK = chk('check', 'completed', 'success');
const DEP_OK = chk('deploy', 'completed', 'success');

beforeAll(async () => {
  server = createServer((_req, res) => {
    const head = repo ? short(originMain()) : '0000000';
    const build = site.mode === 'stale' ? '1111111' : head;
    const ver = site.mode === 'wrong-version' ? 'v0.5.0' : site.version;
    const enc = Buffer.from(JSON.stringify({ v: ver, b: build })).toString('base64');
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(`<!doctype html><html><body><footer id="f"></footer><script>
const d = JSON.parse(atob('${enc}'));
document.getElementById('f').innerHTML = '<span data-t="footer-meta"><span data-t="footer-app-version">' + d.v + '</span> · <span data-t="footer-build">构建 ' + d.b + '</span></span>';
</script></body></html>`);
  });
  await new Promise<void>((ok, bad) => { server.once('error', bad); server.listen(0, '127.0.0.1', () => ok()); });
  SITE = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
}, 30_000);
afterAll(() => new Promise<void>((r) => (server ? server.close(() => r()) : r())));

const CHANGELOG = `# 更新日志

## [Unreleased]

## [0.6.0] - 2026-10-20

### 更新说明

- KENT-MARKER-060：时间线补齐文明加成。

## [0.5.0] - 2026-10-12

- KENT-MARKER-050：旧版本，不应进入 v0.6.0 Release。
`;

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'kent108-'));
  [origin, repo, bin, ghLog] = [join(root, 'origin.git'), join(root, 'work'), join(root, 'bin'), join(root, 'gh.log')];
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  execFileSync('git', ['clone', '-q', origin, repo]);
  git(repo, 'config', 'user.email', 'kent@test');
  git(repo, 'config', 'user.name', 'kent');
  git(repo, 'checkout', '-q', '-b', 'main');
  writeFileSync(join(repo, 'CHANGELOG.md'), CHANGELOG.replace(/## \[0\.6\.0\][\s\S]*?(?=## \[0\.5\.0\])/, ''));
  writeFileSync(join(repo, 'package.json'), JSON.stringify({ name: 'tmp', version: '0.5.0' }));
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'base');
  git(repo, 'push', '-q', 'origin', 'main');
  git(repo, 'checkout', '-q', '-b', 'release/v0.6.0');
  writeFileSync(join(repo, 'CHANGELOG.md'), CHANGELOG);
  writeFileSync(join(repo, 'package.json'), JSON.stringify({ name: 'tmp', version: '0.6.0' }));
  git(repo, 'commit', '-qam', 'release 0.6.0');
  git(repo, 'push', '-q', 'origin', 'release/v0.6.0');
  git(repo, 'checkout', '-q', 'main');
  execFileSync('mkdir', ['-p', bin]);
  writeFileSync(
    join(bin, 'gh'),
    `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
let notes = '';
const nf = a.indexOf('--notes-file'); if (nf >= 0) notes = fs.readFileSync(a[nf + 1], 'utf8');
const n = a.indexOf('--notes'); if (n >= 0) notes = a[n + 1];
fs.appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify({ args: a, notes }) + '\\n');
const ci = process.env.FAKE_CI || 'success';
const s = a.join(' ');
if (s.includes('check-runs') && process.env.FAKE_CHECKS) {
  const check_runs = JSON.parse(process.env.FAKE_CHECKS);
  process.stdout.write(JSON.stringify({ total_count: check_runs.length, check_runs }));
} else if (/check-runs|run list|run view|\\bstatus\\b|checks/.test(s)) {
  const conclusion = ci, state = ci === 'success' ? 'success' : 'failure';
  process.stdout.write(JSON.stringify({ state, total_count: 1, check_runs: [{ name: 'check', status: 'completed', conclusion }], statuses: [{ state }], workflow_runs: [{ status: 'completed', conclusion }] }));
  if (/run list/.test(s)) process.stdout.write('');
}
if (/release (view)/.test(s)) process.exit(1);
`,
  );
  chmodSync(join(bin, 'gh'), 0o755);
  writeFileSync(ghLog, '');
}

type RunResult = { status: number | null; stdout: string; stderr: string };
const run = (args: string[], env: Record<string, string> = {}): Promise<RunResult> =>
  new Promise((resolveRun) => {
    const c = spawn('node', [SCRIPT, ...args], {
      cwd: repo,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_GH_LOG: ghLog, FAKE_CI: 'success', ...env },
    });
    let stdout = '', stderr = '';
    c.stdout.on('data', (d) => (stdout += d));
    c.stderr.on('data', (d) => (stderr += d));
    const t = setTimeout(() => c.kill('SIGKILL'), 90_000);
    c.on('close', (status) => { clearTimeout(t); resolveRun({ status, stdout, stderr }); });
  });
const ghCalls = () => readFileSync(ghLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { args: string[]; notes: string });
const releaseCreates = () => ghCalls().filter((c) => c.args[0] === 'release' && c.args[1] === 'create');
const snapshot = () => ({
  origin: git(origin, 'for-each-ref', '--format=%(refname) %(objectname)'),
  local: git(repo, 'for-each-ref', '--format=%(refname) %(objectname)'),
  releases: releaseCreates().length,
});
const noStateFile = () => expect(git(repo, 'status', '--porcelain', '--ignored'), '工作区不得留下状态文件或其它改动').toBe('');
const out = (r: RunResult) => `${r.stdout}\n${r.stderr}`;
const opts = () => ['--site-url', SITE, '--footer-timeout', '3'];
const mergeRelease = () => {
  git(repo, 'fetch', '-q', 'origin');
  git(repo, 'merge', '-q', '--no-ff', '-m', 'Merge release/v0.6.0', 'origin/release/v0.6.0');
  git(repo, 'push', '-q', 'origin', 'main');
  return originMain();
};
const commitOnMain = (msg: string) => {
  writeFileSync(join(repo, 'later.txt'), msg);
  git(repo, 'add', 'later.txt');
  git(repo, 'commit', '-qm', msg);
  git(repo, 'push', '-q', 'origin', 'main');
  return originMain();
};

beforeEach(() => { site = { mode: 'match', version: 'v0.6.0' }; setup(); });

describe('测试夹具自检', { timeout: 60_000 }, () => {
  it('临时仓库、假 gh、本地站点都可用', async () => {
    expect(git(origin, 'rev-parse', 'release/v0.6.0')).toMatch(/^[0-9a-f]{40}$/);
    const html = await (await fetch(SITE)).text();
    expect(html, '源码里不能直接出现构建号').not.toContain(short(originMain()));
    expect(html).not.toContain('v0.6.0');
    const { chromium } = await import('@playwright/test');
    const b = await chromium.launch();
    const p = await b.newPage();
    await p.goto(SITE);
    expect(await p.locator('[data-t="footer-build"]').textContent()).toBe(`构建 ${short(originMain())}`);
    await b.close();
    execFileSync(join(bin, 'gh'), ['api', 'repos/x/y/commits/abc/check-runs'], { env: { ...process.env, FAKE_GH_LOG: ghLog } });
    expect(ghCalls()).toHaveLength(1);
  });
});

describe('发版脚本主流程与门禁', { timeout: 120_000 }, () => {
  it('scripts/release.mjs 存在', () => expect(existsSync(SCRIPT)).toBe(true));

  it('第 2 条：版本号不是三段 vX.Y.Z 时报错退出、什么都不改', async () => {
    const before = snapshot();
    for (const v of ['v0.6', '0.6.0', 'v0.6.0.1', 'v0.6.x']) {
      const r = await run([v, ...opts()]);
      expect(r.status, v).not.toBe(0);
      expect(out(r), v).toMatch(/vX\.Y\.Z|版本号/);
    }
    expect(snapshot()).toEqual(before);
    noStateFile();
  });

  it('第 1 条：--dry-run 走完所有步骤只打印，分支/tag/Release 与跑之前完全一致', async () => {
    const before = snapshot();
    const r = await run(['v0.6.0', '--dry-run', ...opts()]);
    expect(r.status, out(r)).toBe(0);
    for (const step of [/merge/i, /页脚|footer/i, /tag/i, /release/i]) expect(out(r)).toMatch(step);
    expect(out(r)).toContain('已指向 release 合入 main 的提交则跳过');
    expect(out(r)).not.toContain('main 头部');
    expect(snapshot()).toEqual(before);
    expect(git(origin, 'tag', '-l')).toBe('');
    noStateFile();
  });

  it('第 3 条：release 头部 CI 不是绿的时，报错退出，什么都不改', async () => {
    const before = snapshot();
    const r = await run(['v0.6.0', ...opts()], { FAKE_CI: 'failure' });
    expect(r.status).not.toBe(0);
    expect(out(r)).toMatch(/CI/);
    expect(snapshot()).toEqual(before);
    noStateFile();
  });

  it.each([
    ['没有 check', []],
    ['只有进行中的 release', [chk('release', 'in_progress', null)]],
    ['只有失败的 release', [chk('release', 'completed', 'failure')]],
    ['只有成功的 release', [chk('release', 'completed', 'success')]],
    ['只有成功的无关检查', [chk('lint', 'completed', 'success')]],
    ['只有成功的 deploy', [DEP_OK]],
    ['check 被跳过', [chk('check', 'completed', 'skipped')]],
    ['check 为 neutral', [chk('check', 'completed', 'neutral')]],
  ] as const)('%s 不能代替实际成功的 test，也不能产生发版副作用', async (label, checks) => {
    const before = snapshot();
    const r = await run(['v0.6.0', ...opts()], { FAKE_CHECKS: JSON.stringify(checks) });
    expect(r.status, `${label}\n${out(r)}`).not.toBe(0);
    expect(out(r)).toMatch(/CI/);
    expect(snapshot()).toEqual(before);
    expect(ghCalls().some((c) => c.args[0] === 'release')).toBe(false);
    noStateFile();
  });

  it('真正成功的 test 加上运行中的 release 仍算 CI 绿，release 头不必有 deploy', async () => {
    const before = snapshot();
    const r = await run(['v0.6.0', '--dry-run', ...opts()], { FAKE_CHECKS: JSON.stringify([CHK_OK, chk('release', 'in_progress', null)]) });
    expect(r.status, out(r)).toBe(0);
    expect(out(r)).toContain('CI 绿');
    expect(snapshot()).toEqual(before);
    noStateFile();
  });

  it.each([
    ['进行中', 'in_progress', null],
    ['失败', 'completed', 'failure'],
  ] as const)('绿的 test/deploy 加上%s的 release check 仍算 CI 绿', async (label, status, conclusion) => {
    const r = await run(['v0.6.0', '--dry-run', ...opts()], { FAKE_CHECKS: JSON.stringify([CHK_OK, DEP_OK, chk('release', status, conclusion)]) });
    expect(r.status, `${label}\n${out(r)}`).toBe(0);
    expect(out(r)).toContain('CI 绿');
    expect(out(r)).not.toContain(`release=${conclusion ?? status}`);
  });

  it.each([
    ['check 进行中', [chk('check', 'in_progress', null), DEP_OK, chk('release', 'in_progress', null)], 'check=in_progress'],
    ['check 失败', [chk('check', 'completed', 'failure'), DEP_OK, chk('release', 'completed', 'failure')], 'check=failure'],
    ['deploy 进行中', [CHK_OK, chk('deploy', 'in_progress', null), chk('release', 'completed', 'failure')], 'deploy=in_progress'],
    ['名字不是 release', [CHK_OK, DEP_OK, chk('pre-release', 'in_progress', null)], 'pre-release=in_progress'],
  ] as const)('%s 时 CI 门禁仍失败', async (label, runs, why) => {
    const before = snapshot();
    const r = await run(['v0.6.0', ...opts()], { FAKE_CHECKS: JSON.stringify(runs) });
    expect(r.status, `${label}\n${out(r)}`).not.toBe(0);
    expect(out(r)).toContain(why);
    expect(out(r)).toContain('不是绿的');
    expect(snapshot()).toEqual(before);
    noStateFile();
  });

  it('第 3 条：tag 已存在且指向别的提交（不是合并后 main 头）时，报错退出，什么都不改', async () => {
    git(repo, 'tag', '-a', 'v0.6.0', '-m', 'pre-existing', 'main');
    git(repo, 'push', '-q', 'origin', 'v0.6.0');
    const before = snapshot();
    const [tagAt, mainAt] = [git(origin, 'rev-parse', 'v0.6.0^{commit}'), originMain()];
    const r = await run(['v0.6.0', ...opts()]);
    expect(r.status).not.toBe(0);
    expect(out(r)).toContain(`v0.6.0 指向 ${tagAt.slice(0, 7)}，main 已经到 ${mainAt.slice(0, 7)}`);
    expect(snapshot()).toEqual(before);
    noStateFile();
  });

  it.each([
    ['构建号不一致', 'stale', null],
    ['版本号不一致', 'wrong-version', /v0\.5\.0/],
  ] as const)('第 4 条：线上页脚%s时超时报错，不打 tag、不建 Release', async (_label, mode, extraRe) => {
    site.mode = mode;
    const r = await run(['v0.6.0', ...opts()]);
    expect(r.status).not.toBe(0);
    expect(out(r)).toMatch(/页脚|footer/i);
    if (extraRe) expect(out(r)).toMatch(extraRe);
    expect(git(origin, 'tag', '-l')).toBe('');
    expect(releaseCreates()).toHaveLength(0);
    if (mode === 'stale') noStateFile();
  });

  it('第 5 条：页脚失败后重跑，跳过已完成的合并，不产生第二个合并提交', async () => {
    site.mode = 'stale';
    expect((await run(['v0.6.0', ...opts()])).status).not.toBe(0);
    const mergedHead = originMain();
    expect(spawnSync('git', ['merge-base', '--is-ancestor', 'release/v0.6.0', 'main'], { cwd: origin }).status, '第一次失败前已把 release 合入 main').toBe(0);
    site.mode = 'match';
    const r2 = await run(['v0.6.0', ...opts()]);
    expect(r2.status, out(r2)).toBe(0);
    expect(originMain(), '重跑不得再合并一次').toBe(mergedHead);
    expect(out(r2)).toMatch(/跳过|skip/i);
    noStateFile();
  });

  it('--site-url 缺省时用线上地址 https://linhongcun.github.io/aoe2-analyzer/（dry-run 打印出来）', async () => {
    const r = await run(['v0.6.0', '--dry-run', '--footer-timeout', '3']);
    expect(r.status, out(r)).toBe(0);
    expect(out(r)).toContain('https://linhongcun.github.io/aoe2-analyzer/');
  });

  it('tag 已存在且指向合并后 main 头时，跳过打 tag，继续起草 Release', async () => {
    const head = mergeRelease();
    git(repo, 'tag', '-a', 'v0.6.0', '-m', 'v0.6.0', 'main');
    git(repo, 'push', '-q', 'origin', 'v0.6.0');
    const tagObj = git(origin, 'rev-parse', 'v0.6.0');
    const r = await run(['v0.6.0', ...opts()]);
    expect(r.status, out(r)).toBe(0);
    expect(out(r)).toMatch(/跳过|skip/i);
    expect([originMain(), git(origin, 'rev-parse', 'v0.6.0')]).toEqual([head, tagObj]);
    expect(releaseCreates()).toHaveLength(1);
    expect(releaseCreates()[0]!.args).toContain('--draft');
    noStateFile();
  });

  it('本地已有指向合并后 main 头的 tag、远端没有时，跳过创建并补推到远端', async () => {
    const head = mergeRelease();
    git(repo, 'tag', '-a', 'v0.6.0', '-m', 'v0.6.0', 'main');
    expect(git(origin, 'tag', '-l')).toBe('');
    const r = await run(['v0.6.0', ...opts()]);
    expect(r.status, out(r)).toBe(0);
    expect(out(r)).toMatch(/跳过|已推送已有本地/);
    expect(git(origin, 'rev-parse', 'v0.6.0^{commit}')).toBe(head);
    expect(releaseCreates()).toHaveLength(1);
    noStateFile();
  });

  it('本地与远端同名 tag 指向不同提交时，友好报错、无堆栈、退出 1', async () => {
    const head = mergeRelease();
    git(repo, 'tag', '-a', 'v0.6.0', '-m', 'v0.6.0', 'main');
    git(repo, 'push', '-q', 'origin', 'v0.6.0');
    const other = git(repo, 'rev-parse', 'origin/release/v0.6.0');
    expect(other).not.toBe(head);
    git(repo, 'tag', '-d', 'v0.6.0');
    git(repo, 'tag', '-a', 'v0.6.0', '-m', 'wrong', other);
    const r = await run(['v0.6.0', ...opts()]);
    expect(r.status, out(r)).toBe(1);
    expect(out(r)).toContain(`v0.6.0 指向 ${other.slice(0, 7)}，main 已经到 ${head.slice(0, 7)}`);
    expect(out(r), '不得泄露 git/node 堆栈').not.toMatch(/would clobber|Command failed|at Object\.|node:internal|Error:\s*Command/);
    noStateFile();
  });

  it('真实模式全流程：merge commit 合入、annotated tag 指向 main 头、Release 为 draft 且正文取自 CHANGELOG [0.6.0] 小节', async () => {
    const r = await run(['v0.6.0', ...opts()]);
    expect(r.status, out(r)).toBe(0);
    const head = originMain();
    expect(git(origin, 'rev-list', '--parents', '-n', '1', head).split(' ')).toHaveLength(3);
    expect([git(origin, 'cat-file', '-t', 'v0.6.0'), git(origin, 'rev-parse', 'v0.6.0^{commit}')]).toEqual(['tag', head]);
    const rc = releaseCreates();
    expect(rc).toHaveLength(1);
    expect(rc[0]!.args).toEqual(expect.arrayContaining(['v0.6.0', '--draft']));
    expect(rc[0]!.notes).toContain('KENT-MARKER-060');
    expect(rc[0]!.notes).not.toContain('KENT-MARKER-050');
    noStateFile();
  });
});

describe('发版脚本重跑与残留 tag 防护', { timeout: 120_000 }, () => {
  it('B1 合入后 main 又有新提交：重跑不再合并，tag 打在 release 合入 main 的那个提交上', async () => {
    const mergeCommit = mergeRelease();
    const later = commitOnMain('hotfix after release');
    const r = await run(['v0.6.0', ...opts()]);
    expect(r.status, out(r)).toBe(0);
    expect(out(r)).toMatch(/跳过合并/);
    expect([originMain(), git(origin, 'rev-parse', 'v0.6.0^{commit}')]).toEqual([later, mergeCommit]);
    expect(releaseCreates()).toHaveLength(1);
    noStateFile();
  });

  it('B2 远端 tag 已指向合入提交、main 之后有新提交：重跑跳过 tag，不报错', async () => {
    const mergeCommit = mergeRelease();
    git(repo, 'tag', '-a', 'v0.6.0', '-m', 'v0.6.0', mergeCommit);
    git(repo, 'push', '-q', 'origin', 'v0.6.0');
    commitOnMain('later');
    const tagObj = git(origin, 'rev-parse', 'v0.6.0');
    const r = await run(['v0.6.0', ...opts()]);
    expect(r.status, out(r)).toBe(0);
    expect(git(origin, 'rev-parse', 'v0.6.0')).toBe(tagObj);
    noStateFile();
  });

  it('B3 未合入但本地残留同名 tag：前置检查就报错退出 1，提示 git tag -d，什么都不改', async () => {
    git(repo, 'tag', '-a', 'v0.6.0', '-m', 'leftover', 'main');
    const at = git(repo, 'rev-parse', 'v0.6.0^{commit}');
    const before = snapshot();
    const r = await run(['v0.6.0', ...opts()]);
    expect(r.status, out(r)).toBe(1);
    expect(out(r)).toContain('本地残留 tag');
    expect(out(r)).toContain(at.slice(0, 7));
    expect(out(r)).toContain('git tag -d v0.6.0');
    expect(out(r)).not.toMatch(/node:internal|at Object\./);
    expect(snapshot()).toEqual(before);
  });

  it('B4 已合入、main 有新提交，本地残留 tag 指向新 main 头：提前报错，指出合入提交', async () => {
    const mergeCommit = mergeRelease();
    const later = commitOnMain('later');
    git(repo, 'tag', '-a', 'v0.6.0', '-m', 'leftover', later);
    const before = snapshot();
    const r = await run(['v0.6.0', ...opts()]);
    expect(r.status, out(r)).toBe(1);
    expect(out(r)).toContain(`release 合入 main 的提交是 ${mergeCommit.slice(0, 7)}`);
    expect(out(r)).toContain('git tag -d v0.6.0');
    expect(snapshot()).toEqual(before);
  });
});
