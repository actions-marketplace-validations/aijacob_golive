// Runs the specialists side by side. A tool that cannot run is reported with the command that would enable it,
// and never lowers the score.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { TOOLS, scoreFromFindings } from './tools.js';

const WIN = process.platform === 'win32';
const NODE_MAJOR = Number(process.versions.node.split('.')[0]);
const MAX_OUTPUT = 40 * 1024 * 1024;
const active = new Set();

/** Which tools to run, honouring --with / --without / --only / --skip and tools already set up as plugins. */
export function selectTools({ with: include, without = [], only, skip = [], plugins = [] } = {}, tools = TOOLS) {
  const configured = new Set(plugins.map((p) => p?.name));
  return tools.filter((t) =>
    (!include || include.includes(t.name)) &&
    !without.includes(t.name) &&
    !configured.has(t.name) &&
    (!only || !only.length || only.includes(t.category)) &&
    !skip.includes(t.category));
}

export async function runSuite(target, { tools = TOOLS, mySite = false, onProgress, screenshots = false } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'golive-full-'));
  const stop = () => { for (const child of active) killTree(child); };
  const interrupted = () => { stop(); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(130); };
  process.once('SIGINT', interrupted);
  process.once('SIGTERM', interrupted);
  let done = 0;
  try {
    return await Promise.all(tools.map(async (tool) => {
      const outDir = path.join(tmp, tool.name);
      fs.mkdirSync(outDir);
      const run = await runTool(tool, { ...target, outDir }, { mySite });
      if (screenshots && run.shots) run.shots = run.shots.map(readShot).filter(Boolean);
      else delete run.shots;
      onProgress?.({ name: tool.name, done: ++done, total: tools.length, status: run.status });
      return run;
    }));
  } finally {
    process.removeListener('SIGINT', interrupted);
    process.removeListener('SIGTERM', interrupted);
    stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function runTool(tool, target, { mySite }) {
  const started = Date.now();
  const base = { tool, findings: [], score: null };
  const skipped = (reason, hint = '') => ({ ...base, status: 'skipped', reason, hint, ms: Date.now() - started });
  const failed = (reason) => ({ ...base, status: 'failed', reason, ms: Date.now() - started });

  const no = tool.applies?.(target);
  if (no) return skipped(no);
  if (tool.mySiteOnly && !mySite && !target.folder) return skipped(tool.mySiteOnly, 'add --my-site if you own this site or may test it');
  let cmd;
  try {
    cmd = await prepare(tool);
  } catch (err) {
    return failed(err.message);
  }
  if (cmd.missing) return skipped(cmd.missing, cmd.hint);

  const res = await exec(cmd.file, [...cmd.args, ...tool.args(target)], { timeout: (tool.timeout || 120) * 1000, cwd: target.outDir });
  if (res.timedOut) return failed(`took longer than ${tool.timeout || 120} seconds`);
  if (tool.missing && tool.missing[0].test(res.stderr)) return skipped('needs a browser', tool.missing[1]);
  if (/ModuleNotFoundError|playwright install|Executable doesn't exist/i.test(res.stderr) && tool.needsModule) return skipped('needs a browser', tool.needsModule.hint);
  try {
    const parsed = tool.parse(JSON.parse(res.stdout.slice(Math.max(0, res.stdout.search(/[[{]/)))), target);
    const ignore = target.local ? tool.localIgnore || [] : [];
    const findings = parsed.findings.filter((f) => !ignore.some((id) => f.id === id || f.id.startsWith(`${id}:`)));
    const score = Number.isFinite(parsed.score) ? Math.round(parsed.score) : scoreFromFindings(findings);
    return { ...base, status: 'ran', score, findings, note: parsed.note || '', shots: parsed.shots, ms: Date.now() - started };
  } catch {
    return failed(lastLine(res.stderr) || res.error || `exit code ${res.code}, no readable report`);
  }
}

const lastLine = (s = '') => (s.trim().split('\n').pop() || '').replace(/\x1b\[[0-9;]*m/g, '').trim().slice(0, 160);

// ---- Finding something to run each tool with ----

/** Returns { file, args } to spawn, or { missing, hint } when this machine cannot run the tool. */
export async function prepare(tool) {
  if (tool.command) return tool.command;
  if (tool.minNode && NODE_MAJOR < tool.minNode) return { missing: `needs Node ${tool.minNode} or newer`, hint: 'https://nodejs.org' };
  if (tool.runtime === 'npm') {
    const npx = npxCli();
    if (!npx) return { missing: 'needs npx', hint: 'install Node.js with npm' };
    return { file: npx.file, args: [...npx.args, '--yes', `${tool.pkg}@${tool.version}`] };
  }
  if (tool.runtime === 'pypi') {
    const spec = `${tool.pkg}==${tool.version}`;
    if (await works('uvx', ['--version'])) return { file: 'uvx', args: ['--from', spec, tool.bin] };
    if (await works('pipx', ['--version'])) return { file: 'pipx', args: ['run', '--spec', spec, tool.bin] };
    return { missing: 'needs uv or pipx', hint: 'https://docs.astral.sh/uv' };
  }
  const py = await python();
  if (!py) return { missing: 'needs Python 3.9 or newer', hint: 'https://www.python.org/downloads' };
  if (tool.needsModule && !(await works(py.file, [...py.args, '-c', `import ${tool.needsModule.name}`]))) {
    return { missing: 'needs a browser', hint: tool.needsModule.hint };
  }
  return { file: py.file, args: [...py.args, await verifiedFile(tool)] };
}

// Runs npm's own npx script with this Node. On Windows that avoids npx.cmd, which can only start through a
// shell, and a shell would read characters such as & in a URL as commands.
export function npxCli() {
  const dir = path.dirname(fs.realpathSync(process.execPath));
  const near = [path.join(dir, 'node_modules/npm/bin/npx-cli.js'), path.join(dir, '../lib/node_modules/npm/bin/npx-cli.js')];
  if (process.env.npm_execpath) near.push(path.join(path.dirname(process.env.npm_execpath), 'npx-cli.js'));
  for (const p of (process.env.PATH || process.env.Path || '').split(path.delimiter)) {
    if (!path.isAbsolute(p)) continue;
    if (WIN) near.push(path.join(p, 'node_modules/npm/bin/npx-cli.js'));
    else try { near.push(path.join(path.dirname(fs.realpathSync(path.join(p, 'npm'))), 'npx-cli.js')); } catch { /* npm is not in this folder */ }
  }
  const cli = near.find((f) => fs.existsSync(f));
  return cli ? { file: process.execPath, args: [cli] } : null;
}

let pythonMemo;
function python() {
  return (pythonMemo ??= (async () => {
    const test = ['-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)'];
    for (const [file, args] of WIN ? [['py', ['-3']], ['python', []], ['python3', []]] : [['python3', []], ['python', []]]) {
      if (await works(file, [...args, ...test])) return { file, args };
    }
    return null;
  })());
}

async function works(file, args) {
  const r = await exec(file, args, { timeout: 20000 });
  return r.code === 0;
}

export function cacheDir() {
  if (process.env.GOLIVE_CACHE) return path.resolve(process.env.GOLIVE_CACHE);
  if (WIN && process.env.LOCALAPPDATA) return path.join(process.env.LOCALAPPDATA, 'golive', 'Cache');
  return path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'golive');
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** Path to a tool's script, downloaded once. The checksum is verified on every run, cached or not. */
export async function verifiedFile(tool, { fetchImpl = fetch } = {}) {
  const dir = path.join(cacheDir(), `${tool.name}-${tool.version}-${tool.sha256.slice(0, 12)}`);
  const file = path.join(dir, path.basename(new URL(tool.file).pathname));
  try {
    if (sha256(fs.readFileSync(file)) === tool.sha256) return file;
  } catch { /* not downloaded yet */ }
  let body;
  try {
    const res = await fetchImpl(tool.file, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    body = Buffer.from(await res.arrayBuffer());
  } catch (err) {
    throw new Error(`could not download it (${err.cause?.code || err.message})`);
  }
  if (sha256(body) !== tool.sha256) throw new Error('the download does not match its checksum, so golive did not run it');
  fs.mkdirSync(dir, { recursive: true });
  const part = `${file}.${process.pid}.part`;
  fs.writeFileSync(part, body);
  fs.renameSync(part, file);
  return file;
}

// ---- Processes ----

const SECRET_NAME = /(TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY|_AUTH\b|WEBHOOK)/i;
const NPM_KEEP = /^npm_config_(registry|cache|userconfig|globalconfig|prefix|proxy|https_proxy|http_proxy|noproxy|cafile|strict_ssl)$/i;

/** The environment a specialist gets: no credentials, and no leftovers from the npx run golive itself is in. */
export function childEnv(env = process.env) {
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    if (SECRET_NAME.test(k)) continue;
    if (/^npm_/i.test(k) && !NPM_KEEP.test(k)) continue;
    if (k === 'GOLIVE_CHILD' || k === 'FORCE_COLOR') continue;
    out[k] = v;
  }
  out.NO_COLOR = '1';
  out.PYTHONIOENCODING = 'utf-8';
  out.PYTHONDONTWRITEBYTECODE = '1';
  out.npm_config_update_notifier = 'false';
  if (out.HTTPS_PROXY || out.https_proxy) out.NODE_USE_ENV_PROXY = '1';
  return out;
}

function exec(file, args, { timeout, cwd } = {}) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;
    let child;
    const finish = (r) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      active.delete(child);
      resolve({ stdout, stderr, timedOut, ...r });
    };
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeout);
    try {
      // No shell: arguments reach the tool exactly as given.
      child = spawn(file, args, { cwd, env: childEnv(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: !WIN });
    } catch (err) {
      finish({ code: null, error: err.message });
      return;
    }
    active.add(child);
    child.stdout.setEncoding('utf8').on('data', (d) => { if (stdout.length < MAX_OUTPUT) stdout += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { if (stderr.length < 200000) stderr += d; });
    child.on('error', (err) => finish({ code: null, error: err.message }));
    child.on('close', (code) => finish({ code }));
  });
}

// Browsers and package runners start children of their own, so stop the whole tree.
function killTree(child) {
  if (!child?.pid || child.exitCode !== null) return;
  try {
    if (WIN) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else process.kill(-child.pid, 'SIGKILL');
  } catch { /* already gone */ }
}

function readShot({ label, file }) {
  try {
    const buf = fs.readFileSync(file);
    if (buf.length > 3 * 1024 * 1024) return null;
    return { label, src: `data:image/png;base64,${buf.toString('base64')}` };
  } catch {
    return null;
  }
}
