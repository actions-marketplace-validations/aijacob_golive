// Programmatic API: npm i github:aijacob/golive, then import { scan } from 'golive-cli'
export { scan, normalizeUrl, parseRobots } from './scan.js';
export { VERSION } from './version.js';
export { scoreResults, grade } from './score.js';
export { renderMarkdown } from './render/markdown.js';
export { launchCard, versusCard, badge, shieldsEndpoint } from './render/card.js';
export { buildKit } from './commands/kit.js';
export { fixPlan } from './commands/fix.js';
export { diff as diffReports } from './commands/watch.js';
export { allChecks, coreChecks } from './checks/index.js';
export { defineCheck, CATEGORIES } from './model.js';
export { renderHtml } from './render/html.js';
export { localize, LANGUAGES } from './i18n/index.js';
export { TOOLS as specialists } from './suite/tools.js';
