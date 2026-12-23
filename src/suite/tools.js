// The specialists golive full can call in. Each one is an open-source tool by the same author that covers one
// area in depth. Every version is pinned here, so a scan never runs code this release was not tested with.
//
// runtime: npm   an exact version from the npm registry, run through npx
//          pypi  an exact version from PyPI, run through uvx or pipx
//          file  one Python file at a fixed commit, checked against its SHA-256 before every run
//
// Several of these names belong to other people on npm (pagelift, dhad, mailproof), so `pkg` is always the
// author's own package. Never shorten it to the tool name.

const SEV = { critical: 'critical', high: 'high', error: 'high', medium: 'medium', warning: 'medium', low: 'low', info: 'info' };
const clean = (s = '') => String(s).replace(/\s+/g, ' ').trim();
const sentence = (s = '') => { const t = clean(s); return t ? t[0].toUpperCase() + t.slice(1) : t; };

function finding(id, severity, title, detail, fix, extra = {}) {
  return { id, severity: SEV[severity] || 'medium', title: clean(title), detail: clean(detail), fix: clean(fix), ...extra };
}

// For tools that report findings but no score.
const COST = { critical: 40, high: 15, medium: 5, low: 1, info: 0 };
export function scoreFromFindings(findings) {
  return Math.max(0, 100 - findings.reduce((n, f) => n + (COST[f.severity] || 0), 0));
}

// One entry per rule: "12 images without SRI" is one problem to fix, not twelve.
export function groupFindings(list) {
  const by = new Map();
  for (const f of list) {
    const seen = by.get(f.id);
    if (!seen) by.set(f.id, { ...f, details: f.detail ? [f.detail] : [] });
    else if (f.detail && !seen.details.includes(f.detail)) seen.details.push(f.detail);
  }
  return [...by.values()].map(({ details, ...f }) => ({
    ...f,
    detail: details.slice(0, 2).join('; ') + (details.length > 2 ? `; and ${details.length - 2} more` : ''),
  }));
}

const HOIST_TITLES = {
  'missing-og-image-dimensions': 'Share image size not declared',
  'missing-og-url': 'og:url is missing',
  'image-large-file': 'Share image too heavy for WhatsApp',
  'image-huge-file': 'Share image is over 5 MB',
  'image-small': 'Share image is small',
  'image-too-small': 'Share image is too small to show',
  'image-format': 'Share image format not supported everywhere',
  'image-dimensions-mismatch': 'Share image size does not match its tags',
  'image-svg': 'Share image is an SVG',
  'crawler-blocked': 'A platform cannot read your link preview',
  'crawler-challenged': 'Firewall challenges a link preview crawler',
  'crawler-error': 'A link preview crawler could not connect',
  'bot-html-differs': 'Platforms see different previews',
  'title-is-site-name': 'Share title is only the site name',
};

// doesitclick reports sentences. Give each kind of sentence an id, so repeats group and duplicates merge.
const CLICK_RULES = [
  [/^page is blank/i, 'blank-page', 'high', 'Page is blank in a real browser', 'Open the browser console on the live page and fix the first error.'],
  [/^first screen is one flat colou?r/i, 'flat-screen', 'medium', 'First screen is one flat colour', 'Check that the hero image, video or canvas loads.'],
  [/^script error/i, 'script-error', 'high', 'JavaScript error on load', 'Fix the script that throws. Anything after it may not run.'],
  [/^console error/i, 'console-error', 'medium', 'Errors in the browser console', 'Open the console on this page and fix each error.'],
  [/^(HTTP \d+|request failed)/i, 'failed-request', 'high', 'Files the page needs do not load', 'Fix or remove each missing file.'],
  [/^broken image/i, 'broken-image', 'high', 'Broken image', 'Upload the image or correct its address.'],
  [/^broken link/i, 'broken-link', 'high', 'Broken link', 'Fix the address, or redirect it to a page that exists.'],
  [/^scrolls sideways/i, 'sideways-scroll', 'high', 'Page scrolls sideways on a phone', 'Let the wide element shrink: max-width: 100%, or wrap it.'],
  [/^content is cut off/i, 'cut-off', 'medium', 'Content is cut off at the screen edge', 'Let the element shrink or wrap on small screens.'],
  [/^no <meta name="viewport"/i, 'viewport', 'high', 'Mobile viewport missing', 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.'],
  [/^image has no alt text/i, 'image-alt', 'low', 'Images without alt text', 'Describe each image in its alt attribute.'],
  [/^form field has no label/i, 'field-label', 'medium', 'Form field has no label', 'Add a <label> tied to the field.'],
  [/^button or link has no readable name/i, 'control-name', 'medium', 'Button or link with no readable name', 'Add text, or an aria-label for icon buttons.'],
  [/^covered, may not be clickable/i, 'covered', 'medium', 'Something covers a button or link', 'Move the overlay, or lower its z-index.'],
  [/^tap target under/i, 'tap-target', 'low', 'Tap targets are too small', 'Make buttons and links at least 24px, ideally 44px.'],
  [/^link goes to a section/i, 'missing-anchor', 'medium', 'Link goes to a section that does not exist', 'Add the matching id, or correct the link.'],
  [/^id used more than once/i, 'duplicate-id', 'low', 'The same id is used twice', 'Give each element its own id.'],
];
// Limits of the machine running the scan, not problems with the page.
const CLICK_NOISE = /^(could not reach from here|still loading after|only the first|page is \d+px tall|page is very long|image had not finished|check stopped early|a script could not be reached|console warning)/i;

export const TOOLS = [
  {
    name: 'pagelift',
    label: 'Landing page conversion',
    category: 'conversion',
    stake: 'revenue',
    samePage: true,
    repo: 'https://github.com/aijacob/pagelift',
    runtime: 'npm',
    pkg: '@aijacob/pagelift',
    version: '1.1.1',
    minNode: 18,
    // http and off-site canonicals are normal before deploy.
    args: (t) => [t.url, '--format', 'json', ...(t.local ? ['--ignore', 'PL-T04,PL-T05,PL-X08'] : [])],
    parse: (d) => ({
      score: d.score,
      findings: d.findings.map((f) => finding(f.id, f.severity, f.title, f.detail, f.fix)),
    }),
  },
  {
    name: 'citable',
    label: 'Visibility in AI answers',
    category: 'discover',
    stake: 'reach',
    repo: 'https://github.com/aijacob/citable',
    runtime: 'file',
    version: '1.0.2',
    file: 'https://raw.githubusercontent.com/aijacob/citable/6cab3feaf50cc9b121fa07bf8df4cde99c0fd5e3/skills/citable/scripts/citable.py',
    sha256: '9d2177a376e4b5d83eae78b824c9228ac38baf8df5e61d1e38adce652348f33d',
    args: (t) => ['audit', t.folder || t.url, '--format', 'json', '--max-pages', '10'],
    localIgnore: ['ACC012'],
    parse: (d) => ({
      score: d.summary.score,
      note: d.pages_scanned ? `${d.pages_scanned} page${d.pages_scanned === 1 ? '' : 's'}` : '',
      findings: d.findings.map((f) => finding(f.id, f.severity, f.title, f.detail, String(f.fix || '').replace(/\s*See references\/\S+\.md\.?/, ''))),
    }),
  },
  {
    name: 'hoistline',
    label: 'Link previews on 8 platforms',
    category: 'social',
    stake: 'reach',
    samePage: true,
    repo: 'https://github.com/aijacob/hoistline',
    runtime: 'npm',
    pkg: 'hoistline',
    version: '0.1.0',
    minNode: 20,
    args: (t) => [t.url, '--json', '--quiet', '--fail-on', 'none'],
    // Before deploy the share image and canonical point at a domain that is not live yet. golive checks those itself.
    localIgnore: ['image-unreachable', 'image-blocked', 'image-not-image', 'image-unmeasured', 'image-not-https', 'canonical-mismatch', 'url-mismatch', 'insecure-url-tag', 'mixed-www'],
    parse: (d) => ({
      findings: groupFindings(d.pages.flatMap((p) => p.findings || []).map((f) => finding(f.rule, f.severity, HOIST_TITLES[f.rule] || sentence(f.rule.replace(/-/g, ' ')), f.message, f.fix || ''))),
    }),
  },
  {
    name: 'dhad',
    label: 'Arabic and right-to-left',
    category: 'rtl',
    stake: 'reach',
    samePage: true,
    repo: 'https://github.com/aijacob/dhad',
    runtime: 'npm',
    pkg: 'dhad-cli',
    version: '1.0.0',
    minNode: 20,
    applies: (t) => (t.rtl ? null : 'no Arabic or right-to-left text on this page'),
    args: (t) => [t.url, '--format', 'json', ...(t.local ? ['--no-alternates'] : [])],
    parse: (d) => ({
      score: d.score,
      findings: d.findings.map((f) => finding(f.id, f.severity, f.title, f.detail, f.fix)),
    }),
  },
  {
    name: 'doesitclick',
    label: 'Opens it in a real browser',
    category: 'reliability',
    stake: 'revenue',
    repo: 'https://github.com/aijacob/doesitclick',
    runtime: 'file',
    version: '1.1.0',
    file: 'https://raw.githubusercontent.com/aijacob/doesitclick/d031ea3dcb5f94e19522fbea7432e7aa968e3440/skills/doesitclick/scripts/doesitclick.py',
    sha256: '41a2629c6424203714aa26d98fa5ae30116fc80e09285c5e460592031f065784',
    needsModule: { name: 'playwright', hint: 'pip install playwright && playwright install chromium' },
    args: (t) => [t.url, '--json', '--no-full-page', '--out', t.outDir],
    parse: (d) => {
      const found = [];
      for (const page of d.results || []) {
        for (const [list, isProblem] of [[page.problems, true], [page.warnings, false]]) {
          for (const text of list || []) {
            if (CLICK_NOISE.test(text)) continue;
            const rule = CLICK_RULES.find(([re]) => re.test(text));
            const [, id, severity, title, fix] = rule || [null, 'other', isProblem ? 'medium' : 'low', sentence(text).slice(0, 70), ''];
            found.push(finding(id, severity, title, text.replace(/^[^:]{0,60}:\s+(?=\S)/, (m) => (/^HTTP \d+/.test(m) ? m : '')), fix));
          }
        }
      }
      const shots = (d.results || []).flatMap((p) => (p.screenshots || []).slice(0, 1).map((file) => ({ label: p.viewport, file })));
      return { findings: groupFindings(found), shots, note: 'desktop and mobile' };
    },
  },
  {
    name: 'signalflag',
    label: 'Pixels, consent and UTMs, live',
    category: 'tracking',
    stake: 'ads',
    repo: 'https://github.com/aijacob/signalflag',
    runtime: 'npm',
    pkg: 'signalflag',
    version: '0.1.0',
    minNode: 20,
    timeout: 180,
    // It opens the page with test UTMs and click ids, which reach the site's real analytics.
    mySiteOnly: 'sends test visits to the site\'s analytics',
    args: (t) => [t.url, '--json', '-', '--quiet', '--fail-on', 'none'],
    missing: [/Chromium is not installed/i, 'npx playwright install chromium'],
    parse: (d) => ({
      findings: groupFindings(d.findings.map((f) => finding(f.ruleId, f.severity, SIGNAL[f.ruleId]?.[0] || sentence(f.ruleId.split('/').pop().replace(/-/g, ' ')), f.message, f.fix || SIGNAL[f.ruleId]?.[1] || ''))),
    }),
  },
  {
    name: 'crowsnest',
    label: 'Security hygiene, with evidence',
    category: 'security',
    stake: 'security',
    samePage: true,
    repo: 'https://github.com/aijacob/crowsnest',
    runtime: 'pypi',
    pkg: 'crowsnest-scanner',
    bin: 'crowsnest',
    version: '0.4.0',
    applies: (t) => (t.folder ? 'needs the live URL (a build folder has no server to check)' : null),
    // crowsnest asks its user to confirm they may test the site. golive only passes that on when told so.
    mySiteOnly: 'probes the server, so it needs your permission',
    args: (t) => ['scan', '--url', t.url, '--scope-host', t.host, '--i-am-authorized', '--formats', 'json', ...(t.local ? ['--allow-private'] : [])],
    localIgnore: ['security-headers:missing-hsts-header', 'https-redirect', 'tls-config'],
    parse: (d) => ({
      findings: groupFindings(d.findings.map((f) => finding(
        ['security-headers', 'tls-config'].includes(f.check_id) ? `${f.check_id}:${f.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : f.check_id,
        f.severity, f.title, f.evidence, f.remediation,
      ))),
    }),
  },
];

const SIGNAL = {
  'presence/library-no-hits': ['A tracking script loads but records nothing', 'Check the tag id, then confirm a hit in the platform\'s own test tool.'],
  'duplicate/pageview': ['Page views counted more than once', 'Remove one of the two installs (often the theme and Google Tag Manager both load it).'],
  'duplicate/init': ['The same tag is installed twice', 'Keep one install of this tag and remove the other.'],
  'duplicate/multiple-ids': ['Two ids for the same platform', 'Confirm both ids are meant to be there, and remove the old one.'],
  'consent/no-cmp': ['Tracking runs with no consent banner', 'Add a consent banner that controls these tags.'],
  'consent/ads-before-consent': ['Ad pixel fires before consent', 'Load ad pixels only after the visitor accepts.'],
  'consent/analytics-before-consent': ['Analytics fires before consent', 'Load analytics only after the visitor accepts, or run it in Consent Mode.'],
  'consent/mode-missing': ['Google tags without Consent Mode', 'Set Consent Mode defaults before any Google tag loads.'],
  'consent/mode-default-granted': ['Consent Mode starts as granted', 'Set the Consent Mode default to denied.'],
  'consent/reject-ignored': ['Tags still fire after the visitor rejects', 'Connect the banner\'s reject button to your tag manager.'],
  'consent/accept-no-tags': ['Nothing fires after the visitor accepts', 'Connect the banner\'s accept button to your tag manager.'],
  'consent/button-missing': ['Banner has no clear accept or reject button', 'Give the banner both buttons, on its first layer.'],
  'attribution/params-stripped': ['A redirect drops campaign parameters', 'Make the redirect keep the query string.'],
  'attribution/internal-utm': ['Internal links carry UTM tags', 'Remove UTM tags from links between your own pages.'],
  'attribution/fbc-missing': ['Meta click id is not stored', 'Let the pixel set its _fbc cookie on landing.'],
  'attribution/gclid-not-stored': ['Google click id is not stored', 'Add the Google Ads tag or Conversion Linker to the landing page.'],
  'quality/pii-in-url': ['Personal data in a web address', 'Send form data with POST, never in the address.'],
  'quality/pii-in-event': ['Personal data sent to a tracking tool', 'Hash or remove it before the event is sent.'],
};

export const toolNames = TOOLS.map((t) => t.name);
