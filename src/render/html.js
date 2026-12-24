// golive report: one self-contained HTML file. No network requests, no trackers; opens anywhere, prints cleanly.
import crypto from 'node:crypto';
import { esc, embeddedFonts, markSvg } from './brand.js';
import { verdictText } from './terminal.js';
import { ui, direction, severityLabel } from '../i18n/index.js';

const tone = (score) => (score >= 85 ? 'go' : score >= 65 ? 'mid' : 'stop');
const VERDICT_TONE = { GO: 'go', CAUTION: 'mid', 'NO-GO': 'stop' };

// `code` in fixes becomes real code, always left to right.
// Addresses, paths and dotfiles are isolated too, or ".env" and "https://" come out backwards inside Arabic text.
const isolate = (html) => html.replace(/https?:\/\/(?:[^\s<،]*[^\s<،.])?|(?<![\w&;/])\/?\.?[a-z][\w-]*(?:[./][\w-]+)+|(?<![\w&;/])\/?\.[a-z][\w-]*/gi, '<bdi dir="ltr">$&</bdi>');
const rich = (s = '') => esc(s).split(/(`[^`]+`)/).map((part) => (/^`[^`]+`$/.test(part) ? `<code dir="ltr">${part.slice(1, -1)}</code>` : isolate(part))).join('');
const safeHref = (u = '') => (/^https?:\/\//i.test(u) ? esc(u) : '#');

const SCRIPT = `
const list = document.querySelector('.fixes');
document.querySelector('.filters')?.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  for (const x of b.parentNode.children) x.setAttribute('aria-pressed', x === b);
  for (const li of list.children) li.hidden = b.dataset.cat !== '' && li.dataset.cat !== b.dataset.cat;
});
list?.addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-copy]');
  if (!b) return;
  const text = b.closest('.body').querySelector('[data-fix]').textContent;
  try { await navigator.clipboard.writeText(text); } catch {
    const t = document.createElement('textarea');
    t.value = text; document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
  }
  const before = b.textContent;
  b.textContent = b.dataset.done;
  setTimeout(() => { b.textContent = before; }, 1500);
});
addEventListener('beforeprint', () => { for (const d of document.querySelectorAll('.fixes details')) d.open = true; });
`;

const CSS = `
:root{color-scheme:dark light;--bg:#0E1110;--panel:#161A18;--line:#2A302D;--text:#F4F2EC;--soft:#A3AAA5;--go:#C6F135;--mid:#FFB020;--stop:#FF6A58;--on:#0E1110}
@media (prefers-color-scheme:light){:root{--bg:#F7F5EF;--panel:#FFFFFF;--line:#DCD9CF;--text:#0E1110;--soft:#5A625D;--go:#4A6B00;--mid:#8A5600;--stop:#C22E1B;--on:#FFFFFF}}
@media print{:root{--bg:#FFFFFF;--panel:#FFFFFF;--line:#CCCCCC;--text:#000000;--soft:#444444;--go:#3F5C00;--mid:#7A4B00;--stop:#A82413;--on:#FFFFFF}}
*{box-sizing:border-box;margin:0}
body{background:var(--bg);color:var(--text);font:400 16px/1.55 'Space Grotesk','Segoe UI',Tahoma,'Noto Sans Arabic','Noto Sans Devanagari','Nirmala UI',system-ui,'PingFang SC','Hiragino Sans','Yu Gothic UI','Microsoft YaHei','Malgun Gothic',sans-serif;padding:0 20px 64px}
main,header,footer{max-width:960px;margin-inline:auto}
header{display:flex;align-items:center;gap:12px;padding-block:24px;color:var(--soft)}
header b{color:var(--text);font-size:19px;font-weight:700}
header span{margin-inline-start:auto;font-size:14px}
h1{font-size:clamp(26px,5vw,40px);line-height:1.15;font-weight:700;overflow-wrap:anywhere}
h2{font-size:22px;line-height:1.3;font-weight:700;margin-block:56px 6px}
.sub{color:var(--soft);font-size:15px}
.hero{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:48px;align-items:end;border-block:1px solid var(--line);padding-block:36px}
.num{font-size:clamp(96px,19vw,168px);line-height:.95;font-weight:700;letter-spacing:-.05em;margin-block:20px 14px;direction:ltr;text-align:start}
[dir=rtl] .num{text-align:right}
.num small{font-size:.2em;letter-spacing:0;color:var(--soft);font-weight:400}
.go{color:var(--go)}.mid{color:var(--mid)}.stop{color:var(--stop)}
.pill{display:inline-block;border-radius:99px;padding:3px 14px;font-weight:700;color:var(--on)}
.pill.go{background:var(--go)}.pill.mid{background:var(--mid)}.pill.stop{background:var(--stop)}
.verdict{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center}
.cats{list-style:none;padding:0;display:grid;gap:13px}
.cats li{display:grid;grid-template-columns:1fr auto;gap:5px 12px;font-size:15px}
.cats b{font-variant-numeric:tabular-nums}
.track{grid-column:1/-1;height:6px;border-radius:3px;background:var(--line);overflow:hidden}
.track i{display:block;height:100%;border-radius:3px;background:currentColor}
.shots{display:flex;gap:20px;align-items:flex-start;margin-block-start:18px}
.shots figure{min-width:0}
.shots img{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:10px;background:#fff}
.shots figcaption{color:var(--soft);font-size:14px;padding-block-start:6px}
.scroll{overflow-x:auto;margin-block-start:14px}
table{border-collapse:collapse;width:100%;font-size:15px}
td{border-block-start:1px solid var(--line);padding:11px 14px 11px 0;vertical-align:top}
[dir=rtl] td{padding:11px 0 11px 14px}
td:first-child{font-weight:700;white-space:nowrap}
td.n{font-variant-numeric:tabular-nums;font-weight:700}
td.r{color:var(--soft)}
a{color:inherit;text-underline-offset:3px}
.filters{display:flex;flex-wrap:wrap;gap:8px;margin-block:18px}
button{font:inherit;font-size:14px;color:var(--text);background:transparent;border:1px solid var(--line);border-radius:99px;padding:6px 14px;min-height:36px;cursor:pointer}
button:hover{border-color:var(--soft)}
button[aria-pressed=true]{background:var(--text);color:var(--bg);border-color:var(--text)}
:focus-visible{outline:2px solid var(--go);outline-offset:2px}
.fixes{list-style:none;padding:0;border-block-end:1px solid var(--line)}
.fixes>li{border-block-start:1px solid var(--line)}
summary{display:grid;grid-template-columns:34px minmax(0,1fr) auto;gap:4px 10px;align-items:baseline;padding-block:15px;cursor:pointer;list-style:none}
summary::-webkit-details-marker{display:none}
summary .i{color:var(--soft);font-variant-numeric:tabular-nums}
summary strong{font-weight:700;font-size:17px;line-height:1.35}
summary .tag{font-size:14px;color:var(--soft);white-space:nowrap}
summary .tag b{font-weight:700}
.body{padding:0 0 22px;margin-inline-start:44px;display:grid;gap:12px;max-width:68ch}
.body h3{font-size:14px;font-weight:700;color:var(--soft)}
.body p{overflow-wrap:anywhere}
.who{color:var(--soft);font-size:14px}
code{font:400 .88em 'JetBrains Mono',Consolas,monospace;background:var(--panel);border:1px solid var(--line);border-radius:5px;padding:1px 5px;overflow-wrap:anywhere;unicode-bidi:isolate}
.body button{justify-self:start}
.passed{columns:2 260px;column-gap:40px;list-style:none;padding:0;margin-block-start:14px;font-size:15px;color:var(--soft)}
.passed li{break-inside:avoid;padding-block:4px}
.done summary{display:block}
footer{border-block-start:1px solid var(--line);margin-block-start:56px;padding-block-start:18px;color:var(--soft);font-size:14px;display:grid;gap:6px}
@media (max-width:720px){.hero{grid-template-columns:1fr;gap:32px;padding-block:28px}summary{grid-template-columns:26px minmax(0,1fr)}summary .tag{grid-column:2}.body{margin-inline-start:0}.shots{gap:12px}}
@media print{body{padding:0}.filters,.body button{display:none}.fixes>li,figure{break-inside:avoid}}
`;

function fmtDate(iso, lang) {
  // Latin digits in every language, so scores and dates read the same way.
  return new Date(iso).toLocaleDateString(`${lang === 'en' ? 'en-GB' : lang}-u-nu-latn-ca-gregory`, { day: 'numeric', month: 'long', year: 'numeric' });
}

export function renderHtml(report) {
  const lang = report.lang || 'en';
  const t = ui(lang);
  const repoOf = Object.fromEntries((report.suite || []).map((s) => [s.name, s.repo]));
  const toolLink = (name) => (repoOf[name] ? `<a href="${safeHref(repoOf[name])}">${esc(name)}</a>` : esc(name));
  const vt = VERDICT_TONE[report.verdict];
  const own = report.results.filter((r) => !r.tool && !r.plugin && r.status !== 'skip').length;
  const label = Object.fromEntries(report.categories.map((c) => [c.key, c.label]));

  const cats = report.categories.map((c) =>
    `<li><span>${esc(c.label)}</span><b class="${tone(c.score)}">${c.score}</b><span class="track ${tone(c.score)}"><i style="width:${c.score}%"></i></span></li>`).join('');

  const shots = (report.screenshots || []).length
    ? `<h2>${t('looks')}</h2><div class="shots">${report.screenshots.map((s) => {
      const [name, size = ''] = String(s.label).split(' ');
      const [w, h] = size.split('x').map(Number);
      const grow = w && h ? (w / h).toFixed(3) : 1;
      return `<figure style="flex:${grow} 1 0"><img src="${esc(s.src)}" alt="${esc(`${report.target}, ${s.label}`)}"${w && h ? ` width="${w}" height="${h}"` : ''}><figcaption dir="ltr">${esc(name)} ${esc(size)}</figcaption></figure>`;
    }).join('')}</div>`
    : '';

  const crew = report.suite
    ? `<h2>${t('checkedBy')}</h2>${report.merged ? `<p class="sub">${t('merged', { n: report.merged })}</p>` : ''}<div class="scroll"><table><tbody>
<tr><td><a href="https://github.com/aijacob/golive">golive</a></td><td>${t('core')}</td><td class="n"></td><td class="r">${t('checks', { n: own })}</td></tr>
${report.suite.map((s) => `<tr><td>${toolLink(s.name)}</td><td>${esc(s.label)}</td>${s.status === 'ran'
    ? `<td class="n ${tone(s.score)}">${s.score}</td><td class="r">${t('findings', { n: s.findings })}</td>`
    : `<td class="n"></td><td class="r">${s.status === 'failed' ? t('didNotFinish') : t('notRun')}: <bdi>${esc(s.reason)}</bdi></td>`}</tr>`).join('\n')}
</tbody></table></div>`
    : '';

  const present = [...new Set(report.priorities.map((p) => p.category))].filter((k) => label[k]);
  const filters = present.length > 1
    ? `<div class="filters" role="group" aria-label="${t('showing')}"><button data-cat="" aria-pressed="true">${t('all')}</button>${present.map((k) => `<button data-cat="${esc(k)}" aria-pressed="false">${esc(label[k])}</button>`).join('')}</div>`
    : '';

  const fixes = report.priorities.map((p, i) => {
    const also = (p.confirmedBy || []).map(toolLink).join(', ');
    const who = [p.tool ? t('foundBy', { tool: toolLink(p.tool) }) : '', also ? t('alsoFoundBy', { tools: also }) : ''].filter(Boolean).join(', ');
    return `<li data-cat="${esc(p.category)}"><details${i < 3 ? ' open' : ''}><summary><span class="i">${i + 1}</span><strong><bdi>${isolate(esc(p.title))}</bdi></strong><span class="tag"><b class="${p.status === 'fail' ? 'stop' : 'mid'}">${esc(severityLabel(lang, p.severity))}</b> · ${esc(p.stakeLabel)}</span></summary>
<div class="body">${p.detail ? `<div><h3>${t('found')}</h3><p><bdi>${rich(p.detail)}</bdi></p></div>` : ''}${p.risk ? `<div><h3>${t('why')}</h3><p><bdi>${rich(p.risk)}</bdi></p></div>` : ''}${p.fix ? `<div><h3>${t('fix')}</h3><p data-fix><bdi>${rich(p.fix)}</bdi></p></div><button type="button" data-copy data-done="${t('copied')}">${t('copyFix')}</button>` : ''}${who ? `<p class="who">${who}</p>` : ''}</div></details></li>`;
  }).join('\n');

  const passed = report.results.filter((r) => r.status === 'pass');
  const notes = (report.notes || []).map((n) => `<p class="sub">${t('note')} <bdi>${esc(n)}</bdi></p>`).join('');
  const hash = crypto.createHash('sha256').update(SCRIPT).digest('base64');

  return `<!doctype html>
<html lang="${lang}" dir="${direction(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'sha256-${hash}'">
<meta name="robots" content="noindex">
<title>${esc(report.target)}: ${report.score}/100, ${report.verdict}</title>
<style>${embeddedFonts()}${CSS}</style>
</head>
<body>
<header><svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">${markSvg(0, 0, 30)}</svg><b>golive</b><span>${t('scanned', { date: fmtDate(report.scannedAt, lang) })}</span></header>
<main>
<section class="hero">
<div><h1 dir="ltr" style="text-align:${direction(lang) === 'rtl' ? 'right' : 'left'}">${esc(report.target)}</h1>${report.title ? `<p class="sub"><bdi>${esc(report.title)}</bdi></p>` : ''}
<p class="num ${vt}">${report.score}<small>/100</small></p>
<div class="verdict"><span class="pill ${vt}" dir="ltr">${report.verdict}</span><span>${t('grade')} <b dir="ltr">${report.grade}</b></span><span class="sub">${esc(verdictText(report))}</span></div>${notes}</div>
<ul class="cats">${cats}</ul>
</section>
${shots}
${report.priorities.length ? `<h2>${t('fixFirst')}</h2><p class="sub">${t('nFailed', { n: report.counts.fail })} · ${t('nWarnings', { n: report.counts.warn })} · ${t('nPassed', { n: report.counts.pass })} · ${t('ranked')}</p>${filters}<ol class="fixes">${fixes}</ol>` : `<h2>${t('nothing')}</h2>`}
${crew}
${passed.length ? `<h2>${t('passed')}</h2><ul class="passed">${passed.map((r) => `<li><bdi>${isolate(esc(r.title))}</bdi></li>`).join('')}</ul>` : ''}
</main>
<footer>${t('specialistEnglish') ? `<p>${t('specialistEnglish')}</p>` : ''}<p dir="ltr">golive ${esc(report.version)} · <a href="https://github.com/aijacob/golive">github.com/aijacob/golive</a></p></footer>
<script>${SCRIPT}</script>
</body>
</html>
`;
}
