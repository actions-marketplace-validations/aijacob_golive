// golive full: the specialists, how their findings merge, the HTML report and the languages.
// Tools are stood in for by small scripts, so these tests need no network, Python or browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { scan, hasRtl } from '../src/scan.js';
import { serveFolder } from '../src/serve.js';
import { Doc } from '../src/html.js';
import { TOOLS, groupFindings, scoreFromFindings } from '../src/suite/tools.js';
import { mergeFindings, SAME_AS } from '../src/suite/merge.js';
import { runSuite, selectTools, verifiedFile, childEnv, npxCli } from '../src/suite/run.js';
import { scoreResults } from '../src/score.js';
import { allChecks } from '../src/checks/index.js';
import { createDns } from '../src/checks/email.js';
import { renderHtml } from '../src/render/html.js';
import { renderReport, wrap } from '../src/render/terminal.js';
import { renderMarkdown } from '../src/render/markdown.js';
import { diff, saveBaseline, loadBaseline, baselinePath } from '../src/commands/watch.js';
import { LANGUAGES, isFull, localize, loadLang, resolveLang } from '../src/i18n/index.js';
import en from '../src/i18n/en.js';
import { visibleLength } from '../src/ansi.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const DEMO = path.join(here, '..', 'examples', 'demo-site');
const GOOD = path.join(here, '..', 'examples', 'good-site');
const BIN = path.join(here, '..', 'bin', 'golive.js');

// A stand-in specialist that prints whatever JSON it is given.
const fake = (name, category, findings, extra = {}) => ({
  name, label: name, category, stake: 'reach', repo: `https://github.com/aijacob/${name}`, version: '1.0.0',
  command: { file: process.execPath, args: ['-e', `console.log(${JSON.stringify(JSON.stringify({ findings }))})`] },
  args: () => [],
  parse: (d) => ({ findings: d.findings }),
  ...extra,
});
const f = (id, severity = 'medium', title = id) => ({ id, severity, title, detail: `about ${id}`, fix: `fix ${id}` });

test('every specialist is pinned to one exact version of the author\'s own package', () => {
  for (const t of TOOLS) {
    assert.match(t.version, /^\d+\.\d+\.\d+$/, t.name);
    assert.match(t.repo, /^https:\/\/github\.com\/aijacob\//);
    if (t.runtime === 'file') {
      assert.match(t.file, /^https:\/\/raw\.githubusercontent\.com\/aijacob\/[\w-]+\/[0-9a-f]{40}\//, `${t.name} is pinned to a commit`);
      assert.match(t.sha256, /^[0-9a-f]{64}$/);
    } else assert.ok(t.pkg);
  }
  // On npm these plain names belong to unrelated projects.
  const pkgs = TOOLS.map((t) => t.pkg);
  for (const name of ['pagelift', 'dhad', 'mailproof', 'preflight']) assert.ok(!pkgs.includes(name), name);
});

test('the merge map only points at real golive checks or shared keys', () => {
  const ids = new Set(allChecks.map((c) => c.id));
  const shared = {};
  for (const map of Object.values(SAME_AS)) for (const key of new Set(Object.values(map))) if (!ids.has(key)) shared[key] = (shared[key] || 0) + 1;
  // A shared key used by a single tool would be a typo of a check id. failed-request groups two rules of one tool.
  assert.deepEqual(Object.entries(shared).filter(([k, n]) => n < 2 && k !== 'failed-request'), []);
});

test('the same problem from several tools becomes one finding with witnesses', () => {
  const own = [
    { id: 'viewport', category: 'discover', status: 'fail', severity: 'high', title: 'Mobile viewport' },
    { id: 'meta-description', category: 'discover', status: 'pass', severity: 'medium', title: 'Meta description' },
    { id: 'canonical', category: 'discover', status: 'pass', severity: 'low', title: 'Canonical URL' },
  ];
  const tool = (name) => TOOLS.find((t) => t.name === name);
  const { results, merged } = mergeFindings(own, [
    { tool: tool('pagelift'), findings: [f('PL-S01', 'high'), f('PL-X02', 'low'), f('PL-H02'), f('PL-C01', 'high')] },
    { tool: tool('citable'), findings: [f('ACC011', 'low'), f('STR001'), { ...f('X'), severity: 'info' }] },
  ]);
  const by = Object.fromEntries(results.map((r) => [r.id, r]));
  assert.deepEqual(by.viewport.confirmedBy, ['pagelift']);
  assert.ok(!by['pagelift:PL-S01'], 'not listed twice');
  assert.ok(!by['pagelift:PL-X02'], 'golive passed the same page, so the report does not contradict itself');
  assert.ok(by['citable:ACC011'], 'citable read more pages, so its finding stands');
  assert.deepEqual(by['pagelift:PL-H02'].confirmedBy, ['citable'], 'specialists merge with each other too');
  assert.equal(by['pagelift:PL-C01'].status, 'fail');
  assert.equal(by['pagelift:PL-H02'].status, 'warn');
  assert.equal(merged, 2);
  const louder = mergeFindings([], [{ tool: tool('pagelift'), findings: [f('PL-X07', 'low', 'mild')] }, { tool: tool('dhad'), findings: [f('DH-D01', 'high', 'Arabic page renders left to right')] }]).results;
  assert.deepEqual([louder.length, louder[0].status, louder[0].severity, louder[0].title], [1, 'fail', 'high', 'Arabic page renders left to right']);
  assert.equal(own[0].confirmedBy, undefined, 'the input is not changed');
});

test('scores: a category is the average of golive and its specialists; a tool that did not run changes nothing', () => {
  const results = [
    { id: 'a', category: 'discover', status: 'pass', severity: 'high' },
    { id: 'citable:x', category: 'discover', status: 'fail', severity: 'high', tool: 'citable' },
  ];
  const cat = (r) => r.categories.find((c) => c.key === 'discover').score;
  assert.equal(cat(scoreResults(results)), 100, 'findings are not counted a second time');
  assert.equal(cat(scoreResults(results, { specialists: [{ category: 'discover', score: 60 }] })), 80);
  assert.equal(scoreFromFindings([f('a', 'high'), f('b', 'medium')]), 80);
  assert.equal(scoreFromFindings(Array.from({ length: 30 }, (_, i) => f(String(i), 'high'))), 0);
});

test('repeats of one rule are grouped', () => {
  const [g, ...rest] = groupFindings([1, 2, 3, 4].map((n) => ({ ...f('sri'), detail: `script ${n}` })));
  assert.equal(rest.length, 0);
  assert.equal(g.detail, 'script 1; script 2; and 2 more');
});

test('a full scan merges, survives broken tools and says what did not run', async () => {
  const report = await scan(DEMO, {
    full: true,
    suiteTools: [
      fake('pagelift', 'conversion', [f('PL-S01', 'high'), f('PL-C01', 'high', 'No call to action found')]),
      fake('crashes', 'security', [], { command: { file: process.execPath, args: ['-e', 'console.error("boom: no such thing"); process.exit(3)'] } }),
      fake('missing', 'security', [], { command: { missing: 'needs a browser', hint: 'install one' } }),
      fake('slow', 'security', [], { timeout: 0.5, command: { file: process.execPath, args: ['-e', 'setTimeout(() => {}, 60000)'] } }),
      fake('unneeded', 'rtl', [], { applies: () => 'no Arabic on this page' }),
    ],
  });
  const s = Object.fromEntries(report.suite.map((x) => [x.name, x]));
  assert.equal(s.pagelift.status, 'ran');
  assert.deepEqual([s.crashes.status, s.crashes.reason], ['failed', 'boom: no such thing']);
  assert.deepEqual([s.missing.status, s.missing.hint], ['skipped', 'install one']);
  assert.equal(s.slow.status, 'failed');
  assert.match(s.slow.reason, /longer than/);
  assert.equal(s.unneeded.reason, 'no Arabic on this page');
  assert.equal(report.merged, 1);
  assert.ok(report.priorities.some((p) => p.id === 'pagelift:PL-C01' && p.tool === 'pagelift'));
  assert.ok(report.categories.some((c) => c.key === 'conversion'));
  assert.ok(!report.categories.some((c) => c.key === 'rtl'));

  const text = renderReport(report);
  assert.match(text, /Checked by/);
  assert.match(text, /1 duplicate finding merged/);
  assert.match(renderReport(report, { all: true }), /also found by pagelift/);
  assert.match(renderMarkdown(report, { top: 99 }), /found by pagelift/);
});

test('a quick scan never starts a specialist', async () => {
  const report = await scan(GOOD, { suiteTools: [fake('never', 'security', [f('x')])] });
  assert.equal(report.suite, undefined);
  assert.equal(report.full, false);
});

test('tools that probe a site or reach its analytics need --my-site on a live address', async () => {
  const guarded = [fake('guarded', 'security', [], { mySiteOnly: 'probes the server' })];
  const live = { url: 'https://example.com/', host: 'example.com', folder: null, local: false };
  const [no] = await runSuite(live, { tools: guarded });
  assert.equal(no.status, 'skipped');
  assert.match(no.hint, /--my-site/);
  assert.equal((await runSuite(live, { tools: guarded, mySite: true }))[0].status, 'ran');
  assert.deepEqual(TOOLS.filter((t) => t.mySiteOnly).map((t) => t.name), ['signalflag', 'crowsnest']);
  // Only crowsnest passes on a statement of permission, and only from behind that gate.
  for (const t of TOOLS) assert.equal(t.args({ ...live, outDir: '/tmp' }).includes('--i-am-authorized'), t.name === 'crowsnest');
});

test('a config file cannot claim the site is yours', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'golive-cfg-'));
  fs.writeFileSync(path.join(dir, 'golive.config.json'), JSON.stringify({ mySite: true, 'my-site': true, full: true, with: ['crowsnest', 'signalflag'] }));
  const server = await serveFolder(GOOD);
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [BIN, server.url, '--json'], { cwd: dir });
    const { suite } = JSON.parse(stdout);
    assert.deepEqual(suite.map((s) => [s.name, s.status]), [['signalflag', 'skipped'], ['crowsnest', 'skipped']]);
    for (const s of suite) assert.match(s.hint, /--my-site/);
  } finally {
    await server.close();
  }
});

test('specialists get no credentials from the environment', () => {
  const env = childEnv({ PATH: '/bin', HOME: '/h', GITHUB_TOKEN: 'x', AWS_SECRET_ACCESS_KEY: 'x', OPENAI_API_KEY: 'x', DB_PASSWORD: 'x', NPM_CONFIG__AUTH: 'x', SLACK_WEBHOOK_URL: 'x', npm_command: 'exec', npm_config_registry: 'https://r', npm_config_call: 'x' });
  assert.deepEqual(Object.keys(env).sort(), ['HOME', 'NO_COLOR', 'PATH', 'PYTHONDONTWRITEBYTECODE', 'PYTHONIOENCODING', 'npm_config_registry', 'npm_config_update_notifier']);
});

test('arguments reach a tool untouched, with no shell in between', async () => {
  const url = 'https://example.com/?a=1&b=$(whoami)`id`;echo "x"|%PATH%';
  const echo = fake('echo', 'security', [], {
    command: { file: process.execPath, args: ['-e', 'console.log(JSON.stringify({ findings: [{ id: "a", severity: "low", title: process.argv[1] }] }))'] },
    args: (t) => [t.url],
  });
  const [r] = await runSuite({ url }, { tools: [echo] });
  assert.equal(r.findings[0].title, url);
});

test('a downloaded script runs only when its checksum matches, cached or not', async () => {
  const before = process.env.GOLIVE_CACHE;
  process.env.GOLIVE_CACHE = fs.mkdtempSync(path.join(os.tmpdir(), 'golive-cache-'));
  try {
    const good = Buffer.from('print("ok")');
    const tool = { name: 't', version: '1.0.0', file: 'https://example.com/x/t.py', sha256: crypto.createHash('sha256').update(good).digest('hex') };
    let calls = 0;
    const serve = (body) => async () => { calls += 1; return { ok: true, arrayBuffer: async () => body }; };
    await assert.rejects(verifiedFile(tool, { fetchImpl: serve(Buffer.from('evil')) }), /checksum/);
    const file = await verifiedFile(tool, { fetchImpl: serve(good) });
    await verifiedFile(tool, { fetchImpl: serve(good) });
    assert.equal(calls, 2, 'the second run used the cache');
    fs.writeFileSync(file, 'tampered');
    await verifiedFile(tool, { fetchImpl: serve(good) });
    assert.equal(fs.readFileSync(file, 'utf8'), 'print("ok")', 'a changed cache file is replaced');
    await assert.rejects(verifiedFile({ ...tool, version: '2.0.0' }, { fetchImpl: async () => { throw new Error('offline'); } }), /could not download/);
  } finally {
    if (before === undefined) delete process.env.GOLIVE_CACHE; else process.env.GOLIVE_CACHE = before;
  }
});

test('npx is found next to Node, so Windows never needs a shell', () => {
  const npx = npxCli();
  assert.ok(npx);
  assert.equal(npx.file, process.execPath);
  assert.match(npx.args[0], /npx-cli\.js$/);
});

test('--with, --without, --only, --skip and plugins choose the tools', () => {
  const names = (o) => selectTools(o).map((t) => t.name);
  assert.equal(names({}).length, TOOLS.length);
  assert.deepEqual(names({ with: ['citable', 'dhad'] }), ['citable', 'dhad']);
  assert.ok(!names({ without: ['citable'] }).includes('citable'));
  assert.deepEqual(names({ only: ['conversion'] }), ['pagelift']);
  assert.ok(!names({ skip: ['security'] }).includes('crowsnest'));
  assert.ok(!names({ plugins: [{ name: 'citable', run: 'x' }] }).includes('citable'), 'not run twice');
});

test('dhad is only called for pages with right-to-left content', () => {
  const doc = (html) => new Doc(html, 'https://example.com/');
  assert.equal(hasRtl(doc('<html lang="en"><body>Hello there</body></html>')), false);
  assert.equal(hasRtl(doc('<html lang="ar" dir="rtl"><body>x</body></html>')), true);
  assert.equal(hasRtl(doc('<html><head><link rel="alternate" hreflang="ar" href="/ar"></head><body>Hello</body></html>')), true);
  assert.equal(hasRtl(doc('<html><body>مرحبا بكم في موقعنا الجديد لخدمات التسويق</body></html>')), true);
});

test('watch sees specialist problems appear and disappear, but not a tool that did not run', () => {
  const rep = (results, status = 'ran') => ({ target: 't', score: 80, results, suite: [{ name: 'citable', status }] });
  const issue = { id: 'citable:x', title: 'X', status: 'warn', severity: 'medium', tool: 'citable' };
  assert.equal(diff(rep([]), rep([issue])).regressions.length, 1);
  assert.equal(diff(rep([issue]), rep([])).fixed.length, 1);
  assert.equal(diff(rep([issue]), rep([], 'skipped')).fixed.length, 0);
  assert.notEqual(baselinePath('acme.com'), baselinePath('acme.com', { full: true }));
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'golive-w-')), 'b.json');
  saveBaseline(file, rep([issue]));
  assert.equal(diff(loadBaseline(file), rep([issue])).regressions.length, 0);
});

test('email checks read SPF and DMARC the way mail servers do', async () => {
  const run = async (id, records, { mx = [{ exchange: 'mx.acme.com' }], host = 'www.acme.com' } = {}) => {
    const check = allChecks.find((c) => c.id === id);
    const r = Object.fromEntries(['pass', 'warn', 'fail', 'skip'].map((s) => [s, (detail) => ({ status: s, detail })]));
    return check.run({ isLocal: false, finalUrl: new URL(`https://${host}/`), dns: () => ({ mx: async () => mx, txt: async (n) => { if (records instanceof Error) throw records; return records[n] || []; } }) }, r);
  };
  assert.equal((await run('email-spf', { 'acme.com': ['v=spf1 include:_spf.google.com ~all'] })).status, 'pass');
  assert.equal((await run('email-spf', {})).status, 'fail');
  assert.match((await run('email-spf', { 'acme.com': ['v=spf1 -all', 'v=spf1 ~all'] })).detail, /only one is allowed/);
  assert.match((await run('email-spf', { 'acme.com': ['v=spf1 +all'] })).detail, /anyone/);
  assert.equal((await run('email-dmarc', { '_dmarc.acme.com': ['v=DMARC1; p=quarantine'] })).status, 'pass');
  assert.equal((await run('email-dmarc', { '_dmarc.acme.com': ['v=DMARC1; p=reject'] }, { host: 'app.acme.com' })).status, 'pass', 'inherited');
  assert.equal((await run('email-dmarc', {})).status, 'fail');
  assert.equal((await run('email-spf', {}, { mx: [] })).status, 'skip', 'no mail on this domain');
  assert.equal((await run('email-spf', {}, { mx: [{ exchange: '' }] })).status, 'skip', 'null MX');
  assert.equal((await run('email-spf', Object.assign(new Error('x'), { code: 'ETIMEOUT' }))).status, 'skip', 'a failed lookup is not a missing record');
});

test('a network that hides mail records is not mistaken for a domain without mail', async () => {
  const absent = async () => { throw Object.assign(new Error('x'), { code: 'ENODATA' }); };
  const filtered = createDns({ resolver: { resolveMx: absent, resolveTxt: absent, resolveNs: absent } });
  await assert.rejects(filtered.mx('acme.com'), /hides mail records/);
  const normal = createDns({ resolver: { resolveMx: absent, resolveTxt: absent, resolveNs: async () => ['a.gtld-servers.net'] } });
  assert.deepEqual(await normal.mx('acme.com'), []);
});

test('every language has every interface text, and full ones have every check with its code intact', async () => {
  assert.equal(LANGUAGES.length, 30);
  assert.equal(new Set(LANGUAGES).size, 30);
  const vars = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
  for (const code of LANGUAGES.slice(1)) {
    const p = await loadLang(code);
    assert.deepEqual(Object.keys(p.ui).sort(), Object.keys(en.ui).sort(), code);
    for (const k of ['alsoFoundBy', 'foundBy', 'scanned', 'more', 'toFix', 'profile']) {
      if (typeof en.ui[k] === 'string') assert.equal(vars(p.ui[k]), vars(en.ui[k]), `${code} ${k}`);
    }
    assert.equal(Object.keys(p.categories).length, 9, code);
    assert.equal(Object.keys(p.tools).length, TOOLS.length, code);
    for (const id of Object.keys(p.checks)) assert.ok(allChecks.some((c) => c.id === id), `${code}: unknown check ${id}`);
    if (!isFull(code)) continue;
    for (const c of allChecks) {
      const t = p.checks[c.id];
      assert.ok(Array.isArray(t) && t.length === 3 && t.every(Boolean), `${code} ${c.id}`);
      for (const snippet of c.fix.match(/`[^`]+`/g) || []) assert.ok(t[2].includes(snippet), `${code} ${c.id} lost ${snippet}`);
    }
  }
});

test('language codes are forgiving, and unknown ones are a clear mistake', async () => {
  assert.equal(resolveLang('ar-AE'), 'ar');
  assert.equal(resolveLang('ZH_cn'), 'zh');
  assert.equal(resolveLang('iw'), 'he');
  assert.equal(resolveLang('xx'), null);
  assert.equal(resolveLang('constructor'), null);
  await assert.rejects(loadLang('../../etc'), { code: 'USAGE' });
});

test('translated reports keep ids and scores, and the HTML is right to left where it should be', async () => {
  const report = await scan(DEMO, { full: true, suiteTools: [fake('pagelift', 'conversion', [f('PL-S01', 'high'), f('PL-C01', 'high', 'No call to action found')])] });
  for (const code of LANGUAGES) {
    const r = await localize(report, code);
    assert.equal(r.score, report.score);
    assert.deepEqual(r.priorities.map((p) => p.id), report.priorities.map((p) => p.id));
    const html = renderHtml(r);
    assert.match(html, new RegExp(`<html lang="${code}" dir="${['ar', 'fa', 'he', 'ur'].includes(code) ? 'rtl' : 'ltr'}">`));
    assert.ok(!/undefined|\[object|\{\w+\} |NaN/.test(html.slice(html.indexOf('<body>'), html.lastIndexOf('<script>'))), code);
    assert.ok(renderReport(r).length > 500);
    assert.ok(renderMarkdown(r).startsWith('<!-- golive-report -->'));
  }
});

test('the HTML report escapes the site it describes and loads nothing', async () => {
  const report = await scan(GOOD);
  const evil = '"><img src=x onerror=alert(1)><script>alert(2)</script>';
  const html = renderHtml({
    ...report, title: evil, target: evil, notes: [evil], screenshots: [{ label: evil, src: evil }],
    priorities: [{ id: 'x', category: 'security', title: evil, detail: evil, risk: evil, fix: evil + ' `' + evil + '`', status: 'fail', severity: 'high', stakeLabel: evil, tool: 'z', confirmedBy: [evil] }],
    suite: [{ name: 'z', label: evil, repo: 'javascript:alert(1)', status: 'failed', reason: evil }],
  });
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('<script>alert'));
  assert.ok(!html.includes('javascript:'));
  assert.match(html, /default-src 'none'/);
  assert.ok(!/<(link|script|img|iframe)[^>]+(src|href)="https?:/i.test(html));
  const hash = /script-src '(sha256-[^']+)'/.exec(html)[1];
  const script = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'));
  assert.equal(`sha256-${crypto.createHash('sha256').update(script).digest('base64')}`, hash, 'the page\'s own script is allowed to run');
});

test('text without spaces wraps, and widths count wide and combining characters', () => {
  for (const line of wrap('上线当天的截图会被传播而且不是因为好事'.repeat(5), 40)) assert.ok(visibleLength(line) <= 40);
  assert.equal(visibleLength('日本語'), 6);
  assert.equal(visibleLength('हिन्दी'), 5, 'six code points, one of them a combining mark');
  assert.deepEqual(wrap('plain words stay whole', 11), ['plain words', 'stay whole']);
});

test('command line: report, langs, tools and helpful mistakes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'golive-rep-'));
  const golive = (...args) => {
    const env = { ...process.env, NO_COLOR: '1' };
    delete env.FORCE_COLOR;
    const r = spawnSync(process.execPath, [BIN, ...args], { cwd: dir, encoding: 'utf8', env, timeout: 60000 });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  assert.equal(golive('report', GOOD, '--lang', 'ar').code, 0);
  assert.match(fs.readFileSync(path.join(dir, 'golive-report.html'), 'utf8'), /dir="rtl"/);
  assert.match(golive('langs').out, /30 languages/);
  assert.match(golive(GOOD, '--lang', 'es').out, /Listo para lanzar/);
  for (const bad of [['--lang', 'klingon'], ['--with', 'nope'], ['--only', 'conversion']]) assert.equal(golive(GOOD, ...bad).code, 64, bad.join(' '));
});
