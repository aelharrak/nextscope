'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const TOOL = 'nextscope';
const VERSION = '1.0.0';
const SCHEMA_VERSION = '1.0';

const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];
const SEVERITY_RANK = {};
SEVERITIES.forEach((name, index) => { SEVERITY_RANK[name] = index; });
const SEVERITY_PENALTY = { critical: 30, high: 15, medium: 7, low: 3, info: 0 };
const DOMAIN_WEIGHTS = {
  security: 0.25,
  performance: 0.2,
  architecture: 0.15,
  clean_code: 0.15,
  accessibility: 0.1,
  seo: 0.1,
  infrastructure: 0.05,
};
const DOMAIN_LABELS = {
  security: 'Security',
  performance: 'Performance',
  architecture: 'Architecture',
  clean_code: 'Clean code',
  accessibility: 'Accessibility',
  seo: 'SEO',
  infrastructure: 'Infrastructure',
};
const DOMAIN_PREFIX = {
  security: 'SEC',
  performance: 'PERF',
  architecture: 'ARCH',
  clean_code: 'CODE',
  accessibility: 'A11Y',
  seo: 'SEO',
  infrastructure: 'INFRA',
};

const SKIP_DIRS = new Set([
  '.git', '.hg', '.svn', '.next', '.nuxt', '.output', '.turbo', '.vercel', '.netlify',
  'node_modules', 'bower_components', 'dist', 'build', 'out', 'coverage', 'vendor',
  'tmp', 'temp', '.cache', 'playwright-report', 'test-results',
]);

const LOCKFILES = {
  'package-lock.json': 'npm',
  'pnpm-lock.yaml': 'pnpm',
  'yarn.lock': 'yarn',
  'bun.lock': 'bun',
  'bun.lockb': 'bun',
};

const TEXT_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.css', '.scss',
  '.sass', '.less', '.md', '.mdx', '.yml', '.yaml', '.toml', '.html', '.htm',
  '.txt', '.xml', '.env', '.conf', '.config', '.graphql', '.gql', '.prisma',
]);

const TEXT_NAMES = new Set([
  'Dockerfile', 'dockerfile', '.gitignore', '.dockerignore', '.npmrc', '.nvmrc',
  '.node-version', '.env', '.env.local', '.env.development', '.env.production',
  '.env.test', 'nginx.conf', 'Caddyfile', 'Procfile',
]);

const SKIP_TEXT_NAMES = new Set([
  'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb',
]);

const SECRET_PATTERNS = [
  ['private-key', String.raw`-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----`, 'critical'],
  ['aws-access-key', String.raw`\bAKIA[0-9A-Z]{16}\b`, 'critical'],
  ['github-token', String.raw`\bgh[pousr]_[A-Za-z0-9_]{20,}\b`, 'critical'],
  ['stripe-live-key', String.raw`\bsk_live_[0-9A-Za-z]{16,}\b`, 'critical'],
  ['slack-token', String.raw`\bxox[baprs]-[0-9A-Za-z-]{10,}\b`, 'critical'],
  ['google-api-key', String.raw`\bAIza[0-9A-Za-z_-]{30,}\b`, 'high'],
  ['openai-key', String.raw`\bsk-[A-Za-z0-9]{20,}\b`, 'high'],
  ['database-url', String.raw`\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis)://[^\s:@/]+:[^\s@/]+@`, 'high'],
  ['jwt-secret', String.raw`(?i)\bJWT_SECRET\b\s*[:=]\s*['\"][^'\"]{8,}['\"]`, 'high'],
  ['supabase-service-role', String.raw`(?i)SUPABASE_SERVICE_ROLE_KEY\s*[:=]\s*['\"]?[A-Za-z0-9._-]{20,}`, 'critical'],
];

const SECRET_PATTERNS_COMPILED = SECRET_PATTERNS.map(([name, pattern, severity]) => ({
  name,
  severity,
  re: new RegExp(pattern.replace(/^\(\?i\)/, ''), pattern.startsWith('(?i)') ? 'gi' : 'g'),
}));

const PUBLIC_SECRET_NAME = String.raw`(?:SECRET(?:_KEY)?|PASSWORD|PRIVATE(?:_KEY)?|SERVICE_ROLE(?:_KEY)?|ACCESS_KEY(?:_ID)?)`;
const SENSITIVE_ENV_NAME = String.raw`(?:SECRET(?:_KEY)?|PASSWORD|PRIVATE(?:_KEY)?|SERVICE_ROLE(?:_KEY)?|ACCESS_KEY(?:_ID)?|API_KEY)`;

const PUBLIC_SECRET_RE = new RegExp(
  String.raw`\bNEXT_PUBLIC_(?:[A-Z0-9]+_)*` + PUBLIC_SECRET_NAME + String.raw`\b`,
  'i'
);
const PUBLIC_SECRET_RE_GLOBAL = new RegExp(PUBLIC_SECRET_RE.source, 'gi');

const MUTATION_RE = new RegExp(
  String.raw`(?:\.(?:create|createMany|update|updateMany|delete|deleteMany|upsert|insert|remove|set|add|put|post|patch)\s*\()` +
  String.raw`|(?:\bprisma\.\w+\.(?:create|update|delete|upsert)\b)` +
  String.raw`|(?:\bsupabase\s*\.\s*from\([^)]*\)\s*\.\s*(?:insert|update|delete|upsert)\b)`,
  'i'
);

const AUTH_RE = new RegExp(
  String.raw`(?:\bauth\s*\(\s*\)|\bgetServerSession\b|\bcurrentUser\s*\(|\brequire(?:User|Auth|Session)\b` +
  String.raw`|\bclerk\b|\bsupabase\.auth\b|\bgetUser\s*\(|\bverifySession\b|\bassert(?:Auth|User)\b` +
  String.raw`|\bisAuthenticated\b|\bwithAuth\b|\bprotect\s*\()`,
  'i'
);

const HEAVY_DEPS = {
  moment: 'Replace with date-fns, dayjs, or the native Intl API, or import only the needed locale.',
  lodash: 'Import individual functions (lodash/foo) or use native array/object methods.',
  'chart.js': 'Load charts dynamically or use a lighter renderer for simple charts.',
  three: 'Load the 3D scene only on the route that needs it, with next/dynamic and ssr: false.',
  '@mui/icons-material': 'Import icons by path and enable optimizePackageImports.',
  antd: 'Enable optimizePackageImports and check the client boundary; consider a lighter design system.',
  'react-icons': 'Import from the specific icon package (react-icons/fi) rather than the barrel.',
  'aws-sdk': 'Use modular @aws-sdk/client-* packages and keep them server-side.',
  firebase: 'Keep Firebase client code behind a client boundary and dynamic import.',
  '@fortawesome/fontawesome-svg-core': 'Import only the icons used and verify tree-shaking.',
  jquery: 'Remove it; use native DOM APIs or React state.',
  bootstrap: 'Use only the CSS you need, or replace it with a smaller utility layer.',
};

const CHECK_HEADERS = [
  'content-security-policy',
  'strict-transport-security',
  'x-frame-options',
  'x-content-type-options',
  'referrer-policy',
  'permissions-policy',
];

function utc_now() {
  return new Date().toISOString().replace(/\.\d+Z$/, 'Z');
}

class ScanError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ScanError';
  }
}

function redact(value, keep = 4) {
  value = value.trim();
  if (value.length <= keep * 2) return '[redacted]';
  return `${value.slice(0, keep)}…${value.slice(-keep)}`;
}

function read_text(filePath, limit = 1000000) {
  return fs.readFileSync(filePath, 'utf8').slice(0, limit);
}

function line_number(text, offset) {
  let count = 0;
  const end = Math.min(Math.max(0, offset), text.length);
  for (let i = 0; i < end; i++) {
    if (text.charCodeAt(i) === 10) count += 1;
  }
  return count + 1;
}

function first_match_line(text, regex) {
  const match = regex.exec(text);
  return match ? line_number(text, match.index) : null;
}

function splitLines(text) {
  return text.split(/\r\n|\r|\n/);
}

function baseName(p) {
  const idx = p.lastIndexOf('/');
  return idx === -1 ? p : p.slice(idx + 1);
}

function suffixOf(p) {
  const name = baseName(p);
  const idx = name.lastIndexOf('.');
  return idx > 0 ? name.slice(idx) : '';
}

function startsWithAny(value, prefixes) {
  return prefixes.some((pre) => value.startsWith(pre));
}

function endsWithAny(value, suffixes) {
  return suffixes.some((suf) => value.endsWith(suf));
}

function hasKey(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function pad3(n) {
  return String(n).padStart(3, '0');
}

function titleCase(s) {
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

function pyRound(value, ndigits = 0) {
  if (!Number.isFinite(value)) return value;
  const factor = Math.pow(10, ndigits);
  const scaled = value * factor;
  const floor = Math.floor(scaled);
  const diff = scaled - floor;
  let result;
  if (diff > 0.5) result = floor + 1;
  else if (diff < 0.5) result = floor;
  else result = floor % 2 === 0 ? floor : floor + 1;
  return ndigits > 0 ? result / factor : result;
}

function fnmatchToRegExp(pattern) {
  let out = '';
  let i = 0;
  while (i < pattern.length) {
    const c = pattern[i];
    if (c === '*') {
      out += '.*';
      i += 1;
    } else if (c === '?') {
      out += '.';
      i += 1;
    } else if (c === '[') {
      let j = i + 1;
      if (pattern[j] === '!' || pattern[j] === '^') j += 1;
      if (pattern[j] === ']') j += 1;
      while (j < pattern.length && pattern[j] !== ']') j += 1;
      if (j >= pattern.length) {
        out += '\\[';
        i += 1;
      } else {
        let inner = pattern.slice(i + 1, j);
        if (inner.startsWith('!')) inner = '^' + inner.slice(1);
        out += '[' + inner + ']';
        i = j + 1;
      }
    } else {
      out += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
      i += 1;
    }
  }
  return new RegExp('^' + out + '$');
}

function which(command) {
  if (command.includes('/')) {
    try {
      fs.accessSync(command, fs.constants.X_OK);
      return command;
    } catch {
      return null;
    }
  }
  const dirs = (process.env.PATH || '').split(path.delimiter);
  const exts = process.platform === 'win32'
    ? (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';')
    : [''];
  for (const dir of dirs) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = path.join(dir, command + ext);
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {}
    }
  }
  return null;
}

function urlParse(value) {
  const match = /^([a-zA-Z][a-zA-Z0-9+.\-]*:)?(?:\/\/([^/?#]*))?([^?#]*)(\?[^#]*)?(#[^#]*)?$/.exec(value);
  if (!match) return { scheme: '', netloc: '', path: value, query: '', fragment: '' };
  return {
    scheme: match[1] ? match[1].slice(0, -1).toLowerCase() : '',
    netloc: match[2] || '',
    path: match[3] || '',
    query: match[4] || '',
    fragment: match[5] || '',
  };
}

function urlScheme(value) {
  return urlParse(value).scheme;
}

function urlJoin(base, relative) {
  try {
    return new URL(relative, base).href;
  } catch {
    return relative;
  }
}

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  copy: '\u00a9', reg: '\u00ae', trade: '\u2122', hellip: '\u2026',
  mdash: '\u2014', ndash: '\u2013', lsquo: '\u2018', rsquo: '\u2019',
  ldquo: '\u201c', rdquo: '\u201d', laquo: '\u00ab', raquo: '\u00bb',
  deg: '\u00b0', middot: '\u00b7', bull: '\u2022', dagger: '\u2020',
  sect: '\u00a7', para: '\u00b6', euro: '\u20ac', pound: '\u00a3', yen: '\u00a5', cent: '\u00a2',
};

function decodeEntities(text) {
  if (text.indexOf('&') === -1) return text;
  return text.replace(/&(#[xX][0-9a-fA-F]+;?|#[0-9]+;?|[a-zA-Z][a-zA-Z0-9]{0,31};?)/g, (whole, body) => {
    let resolved = null;
    if (body[0] === '#') {
      let code;
      if (body[1] === 'x' || body[1] === 'X') {
        code = parseInt(body.slice(2).replace(/;$/, ''), 16);
      } else {
        code = parseInt(body.slice(1).replace(/;$/, ''), 10);
      }
      if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)) {
        try {
          resolved = String.fromCodePoint(code);
        } catch {
          resolved = '\ufffd';
        }
      } else {
        resolved = '\ufffd';
      }
    } else {
      const name = body.endsWith(';') ? body.slice(0, -1) : body;
      if (hasKey(NAMED_ENTITIES, name)) resolved = NAMED_ENTITIES[name];
    }
    return resolved === null ? whole : resolved;
  });
}

// Stable identity across runs: `id` is a display counter, `rule_id` names the check,
// `fingerprint` identifies one occurrence (line numbers ignored so edits above it don't churn it).
function rule_id_of(domain, title) {
  const slug = String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  return `${DOMAIN_PREFIX[domain] || 'MISC'}-${slug || 'finding'}`;
}

function fingerprint_of(domain, title, location) {
  const loc = String(location || '').trim().replace(/:\d+(:\d+)?$/, '');
  return crypto.createHash('sha256')
    .update(`${domain}\u0000${String(title || '').trim().toLowerCase()}\u0000${loc}`)
    .digest('hex').slice(0, 16);
}

function stamp_finding(finding) {
  if (!finding.rule_id) finding.rule_id = rule_id_of(finding.domain, finding.title);
  if (!finding.fingerprint) finding.fingerprint = fingerprint_of(finding.domain, finding.title, finding.location);
  return finding;
}

// Compare two reports by fingerprint. Older reports without fingerprints are stamped first.
function compare_reports(baseline, current) {
  const before = new Map((baseline.findings || []).map((f) => [stamp_finding(Object.assign({}, f)).fingerprint, f]));
  const after = new Map((current.findings || []).map((f) => [stamp_finding(f).fingerprint, f]));
  const added = [...after.values()].filter((f) => !before.has(f.fingerprint));
  const existing = [...after.values()].filter((f) => before.has(f.fingerprint));
  const fixed = [...before.entries()].filter(([fp]) => !after.has(fp)).map(([fp, f]) => Object.assign({}, f, { fingerprint: fp }));
  const scoreOf = (r) => (r.summary && typeof r.summary.score === 'number' ? r.summary.score : 0);
  return { added, existing, fixed, score_before: scoreOf(baseline), score_after: scoreOf(current), score_delta: scoreOf(current) - scoreOf(baseline) };
}

// Marks each finding `baseline: new|existing` and records a summary.baseline block.
function apply_baseline(report, baseline, baselinePath = '') {
  const diff = compare_reports(baseline, report);
  const added = new Set(diff.added.map((f) => f.fingerprint));
  for (const finding of report.findings || []) finding.baseline = added.has(finding.fingerprint) ? 'new' : 'existing';
  report.summary.baseline = {
    source: baselinePath,
    new: diff.added.length,
    existing: diff.existing.length,
    fixed: diff.fixed.length,
    score_delta: diff.score_delta,
  };
  return report;
}

const SARIF_LEVEL = { critical: 'error', high: 'error', medium: 'warning', low: 'note', info: 'note' };
const SECURITY_SEVERITY = { critical: '9.5', high: '8.0', medium: '5.5', low: '3.0', info: '0.0' };

function render_sarif(report) {
  const rules = new Map();
  const ruleIndexes = new Map();
  const results = [];
  for (const raw of report.findings || []) {
    const f = stamp_finding(Object.assign({}, raw));
    if (!rules.has(f.rule_id)) {
      ruleIndexes.set(f.rule_id, rules.size);
      const props = { tags: [f.domain] };
      if (f.domain === 'security') props['security-severity'] = SECURITY_SEVERITY[f.severity] || '0.0';
      rules.set(f.rule_id, {
        id: f.rule_id,
        name: f.title,
        shortDescription: { text: f.title },
        fullDescription: { text: f.description || f.title },
        help: { text: f.recommendation || f.description || f.title },
        defaultConfiguration: { level: SARIF_LEVEL[f.severity] || 'note' },
        properties: props,
      });
    }
    const result = {
      ruleId: f.rule_id,
      ruleIndex: ruleIndexes.get(f.rule_id),
      level: SARIF_LEVEL[f.severity] || 'note',
      message: { text: [f.title, f.recommendation].filter(Boolean).join(' — ') },
      partialFingerprints: { 'nextscope/v1': f.fingerprint },
      properties: { severity: f.severity, confidence: f.confidence, id: f.id },
    };
    if (f.baseline === 'existing' || f.baseline === true) result.baselineState = 'unchanged';
    else if (f.baseline === 'new') result.baselineState = 'new';
    // shortcut: only single repo-relative paths become locations; globs, lists and URLs carry none, which some SARIF consumers drop.
    const match = /^([^\s:*,]+?)(?::(\d+))?$/.exec(f.location || '');
    if (match && !/^[a-z]+:\/\//i.test(f.location)) {
      const physical = { artifactLocation: { uri: match[1].split(path.sep).join('/') } };
      if (match[2]) physical.region = { startLine: Math.max(1, Number(match[2])) };
      result.locations = [{ physicalLocation: physical }];
    }
    results.push(result);
  }
  const summary = report.summary || {};
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: TOOL, version: report.version || VERSION, informationUri: 'https://github.com/aelharrak/nextscope', rules: [...rules.values()] } },
      invocations: [{ executionSuccessful: true, endTimeUtc: report.generated_at || new Date().toISOString() }],
      results,
      properties: {
        target: report.target || {},
        score: summary.score ?? null,
        grade: summary.grade || null,
        counts: summary.counts || {},
      },
    }],
  };
}

const LIMIT_CATS = [
  { id: 'network', label: 'Network / URL', keywords: ['url', 'black-box', 'fetch', 'root document', 'crawling', 'timing', 'content-type', 'html parsing', 'well-known', 'probe'] },
  { id: 'deps', label: 'Dependencies', keywords: ['dépendance', 'npm audit', 'cve', 'package-lock', 'registry', 'vulnérabilit', 'vulnerabilit'] },
  { id: 'perf', label: 'Performance / Lab', keywords: ['lighthouse', 'core web vitals', 'chrome', 'lab data', 'field data', 'timing'] },
  { id: 'infra', label: 'Infrastructure', keywords: ['docker', 'container', 'ci', 'github actions', 'workflow', 'source maps'] },
  { id: 'static', label: 'Static analysis', keywords: ['static', 'runtime', 'reachability', 'authenticated', 'build config', 'server actions', 'next.js non', 'router layout', 'max-files', 'not detected'] },
  { id: 'safety', label: 'Safety model', keywords: ['pas modifié', 'proposals', 'read-only', 'destructive', 'authorized'] },
  { id: 'general', label: 'General scope', keywords: [] },
];

function categorizeLimitations(limitations) {
  const grouped = LIMIT_CATS.map((c) => ({ label: c.label, items: [] }));
  for (const item of limitations || []) {
    const lower = item.toLowerCase();
    let placed = false;
    for (let i = 0; i < LIMIT_CATS.length - 1; i++) {
      if (LIMIT_CATS[i].keywords.some((kw) => lower.includes(kw))) {
        grouped[i].items.push(item);
        placed = true;
        break;
      }
    }
    if (!placed) grouped[LIMIT_CATS.length - 1].items.push(item);
  }
  return grouped;
}

class Audit {
  constructor(mode, target) {
    this.mode = mode;
    this.target = Object.assign({}, target);
    this.findings = [];
    this.checks = [];
    this.limitations = [];
    this.tool_versions = {};
    this._counters = new Map();
    this._dedupe = new Map();
  }

  add(domain, severity, title, description, options = {}) {
    const {
      evidence = '',
      location = '',
      impact = '',
      recommendation = '',
      effort = 'M',
      confidence = 'confirmed',
      source = null,
      prefix = null,
      fix_example = '',
    } = options;
    if (!hasKey(SEVERITY_RANK, severity)) throw new Error(`Unknown severity: ${severity}`);
    const src = source || this.mode;
    const key = `${domain}\u0000${title.trim().toLowerCase()}\u0000${location.trim()}`;
    if (this._dedupe.has(key)) {
      const existing = this._dedupe.get(key);
      if (SEVERITY_RANK[severity] < SEVERITY_RANK[existing.severity]) existing.severity = severity;
      if (confidence === 'confirmed' && existing.confidence !== 'confirmed') existing.confidence = confidence;
      if (evidence && !(existing.evidence || '').includes(evidence)) {
        existing.evidence = ((existing.evidence || '') + '\n' + evidence).trim();
      }
      return existing;
    }
    const pref = prefix || DOMAIN_PREFIX[domain] || 'MISC';
    this._counters.set(pref, (this._counters.get(pref) || 0) + 1);
    const loc = location.trim();
    const ev = evidence.trim() || (loc ? `Checked: ${loc}` : '');
    const finding = {
      id: `${pref}-${pad3(this._counters.get(pref))}`,
      domain,
      severity,
      title: title.trim(),
      description: description.trim(),
      evidence: ev,
      location: loc,
      impact: impact.trim(),
      recommendation: recommendation.trim(),
      effort,
      confidence,
      source: src,
    };
    if (fix_example) finding.fix_example = fix_example;
    stamp_finding(finding);
    this.findings.push(finding);
    this._dedupe.set(key, finding);
    return finding;
  }

  check(checkId, domain, status, detail) {
    this.checks.push({ id: checkId, domain, status, detail: detail.trim() });
  }

  limit(text) {
    text = text.trim();
    if (text && !this.limitations.includes(text)) this.limitations.push(text);
  }

  report() {
    const findings = [...this.findings].sort((a, b) => {
      const ra = hasKey(SEVERITY_RANK, a.severity) ? SEVERITY_RANK[a.severity] : 99;
      const rb = hasKey(SEVERITY_RANK, b.severity) ? SEVERITY_RANK[b.severity] : 99;
      if (ra !== rb) return ra - rb;
      if (a.domain !== b.domain) return a.domain < b.domain ? -1 : 1;
      if (a.id !== b.id) return a.id < b.id ? -1 : 1;
      return 0;
    });
    const counts = {};
    for (const name of SEVERITIES) counts[name] = 0;
    for (const finding of findings) {
      if (hasKey(counts, finding.severity)) counts[finding.severity] += 1;
    }

    const domains = {};
    for (const domain of Object.keys(DOMAIN_WEIGHTS)) {
      const weight = DOMAIN_WEIGHTS[domain];
      const domainFindings = findings.filter((item) => item.domain === domain);
      const domainChecks = this.checks.filter((item) => item.domain === domain);
      const assessed = domainFindings.length > 0 || domainChecks.length > 0;
      let penalty = 0;
      for (const item of domainFindings) penalty += SEVERITY_PENALTY[item.severity];
      const domainScore = assessed ? Math.max(0, 100 - penalty) : null;
      const domainCounts = {};
      for (const name of SEVERITIES) {
        let n = 0;
        for (const item of domainFindings) if (item.severity === name) n += 1;
        domainCounts[name] = n;
      }
      domains[domain] = {
        label: DOMAIN_LABELS[domain],
        weight,
        score: domainScore,
        assessed,
        checks: domainChecks.length,
        findings: domainFindings.length,
        counts: domainCounts,
      };
    }

    let assessedWeight = 0;
    let weighted = 0;
    for (const info of Object.values(domains)) {
      if (info.assessed) {
        assessedWeight += info.weight;
        weighted += info.score * info.weight;
      }
    }
    const overall = assessedWeight ? pyRound(weighted / assessedWeight) : 0;
    const grade = overall >= 90 ? 'A' : overall >= 80 ? 'B' : overall >= 70 ? 'C' : overall >= 60 ? 'D' : 'F';
    const topActions = findings
      .filter((item) => item.severity === 'critical' || item.severity === 'high')
      .slice(0, 10)
      .map((item) => ({
        id: item.id,
        severity: item.severity,
        title: item.title,
        location: item.location,
        recommendation: item.recommendation,
        effort: item.effort,
      }));

    return {
      tool: TOOL,
      version: VERSION,
      schema_version: SCHEMA_VERSION,
      generated_at: utc_now(),
      target: this.target,
      summary: {
        score: overall,
        grade,
        counts,
        domains,
        assessed_weight: pyRound(assessedWeight, 2),
        top_actions: topActions,
      },
      checks: this.checks,
      findings,
      limitations: this.limitations,
      tool_versions: this.tool_versions,
    };
  }
}

class RepoScanner {
  constructor(root, audit, { max_files = 12000, run_audit = false } = {}) {
    this.root = root;
    this.audit = audit;
    this.max_files = max_files;
    this.run_dependency_audit = run_audit;
    this.files = new Map();
    this.paths = [];
    this.pkg = {};
    this.deps = {};
    this.dev_deps = {};
    this.next_version = '';
    this.next_major = 0;
    this.router = 'unknown';
    this.package_manager = '';
    this.next_config_rel = '';
    this.next_config = '';
  }

  load() {
    let truncated = false;
    const walk = (dirAbs, relBase) => {
      let entries;
      try {
        entries = fs.readdirSync(dirAbs, { withFileTypes: true });
      } catch {
        return;
      }
      const dirs = [];
      const fileNames = [];
      for (const entry of entries) {
        const name = entry.name;
        let isDir = false;
        let isFile = false;
        if (entry.isDirectory()) {
          isDir = true;
        } else if (entry.isFile()) {
          isFile = true;
        } else if (entry.isSymbolicLink()) {
          let st;
          try {
            st = fs.statSync(path.join(dirAbs, name));
          } catch {
            continue;
          }
          if (st.isDirectory()) continue;
          if (st.isFile()) isFile = true;
          else continue;
        } else {
          continue;
        }
        if (isDir) {
          if (!SKIP_DIRS.has(name) && !name.startsWith('.next')) dirs.push(name);
        } else {
          fileNames.push(name);
        }
      }
      dirs.sort();
      fileNames.sort();
      for (const filename of fileNames) {
        const relative = relBase ? `${relBase}/${filename}` : filename;
        let size;
        try {
          size = fs.statSync(path.join(dirAbs, filename)).size;
        } catch {
          continue;
        }
        if (this.paths.length >= this.max_files) {
          truncated = true;
          break;
        }
        this.paths.push(relative);
        if (this._is_text(relative, size)) {
          try {
            this.files.set(relative, fs.readFileSync(path.join(dirAbs, filename), 'utf8').slice(0, 1000000));
          } catch {}
        }
      }
      if (truncated) return;
      for (const name of dirs) {
        walk(path.join(dirAbs, name), relBase ? `${relBase}/${name}` : name);
      }
    };
    walk(String(this.root), '');
    if (truncated) {
      this.audit.limit(`Repository walk stopped at ${this.max_files} files; increase --max-files for a complete scan.`);
    }

    if (!this.files.has('package.json')) {
      throw new ScanError(`No package.json found at ${this.root}. Point --repo at the Next.js application root.`);
    }
    try {
      this.pkg = JSON.parse(this.files.get('package.json'));
    } catch (exc) {
      throw new ScanError(`package.json is not valid JSON: ${exc.message}`);
    }
    this.deps = Object.assign({}, this.pkg.dependencies || {}, this.pkg.peerDependencies || {});
    this.dev_deps = this.pkg.devDependencies || {};
    const allDeps = Object.assign({}, this.deps, this.dev_deps);
    this.next_version = String(allDeps.next || '');
    this.next_major = _major(this.next_version);
    this.router = this._detect_router();
    this.package_manager = this._detect_package_manager();
    this._load_next_config();
  }

  _is_text(relative, size) {
    const name = baseName(relative);
    if (SKIP_TEXT_NAMES.has(name) || endsWithAny(relative, ['.min.js', '.min.css', '.map'])) return false;
    if (size > 1000000) return false;
    if (TEXT_NAMES.has(name) || name.startsWith('.env')) return true;
    return TEXT_EXTS.has(suffixOf(relative).toLowerCase());
  }

  _detect_router() {
    const app = ['app', 'src/app'].some((p) => this.paths.includes(p)) ||
      this.paths.some((p) => p.startsWith('app/') || p.startsWith('src/app/'));
    const pages = ['pages', 'src/pages'].some((p) => this.paths.includes(p)) ||
      this.paths.some((p) => p.startsWith('pages/') || p.startsWith('src/pages/'));
    if (app && pages) return 'app+pages';
    if (app) return 'app';
    if (pages) return 'pages';
    return 'unknown';
  }

  _detect_package_manager() {
    const found = [];
    for (const lockfile of Object.keys(LOCKFILES)) {
      if (this.paths.includes(lockfile)) found.push(LOCKFILES[lockfile]);
    }
    const declared = String(this.pkg.packageManager || '').split('@')[0];
    if (['npm', 'pnpm', 'yarn', 'bun'].includes(declared)) return declared;
    if (found.length) return found[0];
    return 'unknown';
  }

  _load_next_config() {
    for (const name of ['next.config.ts', 'next.config.mjs', 'next.config.js', 'next.config.cjs']) {
      if (this.files.has(name)) {
        this.next_config_rel = name;
        this.next_config = this.files.get(name);
        return;
      }
    }
  }

  grep(pattern, { flags = '', rels = null, skip = [] } = {}) {
    const rx = new RegExp(pattern, flags);
    const results = [];
    const skipSet = new Set(skip);
    const keys = rels !== null ? rels : [...this.files.keys()];
    for (const relative of keys) {
      if (skipSet.has(relative)) continue;
      const text = this.files.get(relative);
      if (text === undefined) continue;
      const lines = splitLines(text);
      for (let i = 0; i < lines.length; i++) {
        if (rx.test(lines[i])) results.push([relative, i + 1, lines[i].trim()]);
      }
    }
    return results;
  }

  matches(relativePattern) {
    const rx = fnmatchToRegExp(relativePattern);
    return this.paths.filter((p) => rx.test(p));
  }

  source_files() {
    return [...this.files.keys()].filter((p) =>
      ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'].includes(suffixOf(p).toLowerCase()) &&
      !startsWithAny(p, ['scripts/', 'prisma/', 'tests/', '__tests__/', 'e2e/']) &&
      !p.includes('.test.') && !p.includes('.spec.')
    );
  }

  add(domain, severity, title, description, options) {
    return this.audit.add(domain, severity, title, description, options);
  }

  check(checkId, domain, status, detail) {
    return this.audit.check(checkId, domain, status, detail);
  }

  run() {
    if (!this.paths.length) this.load();
    const allDeps = Object.assign({}, this.deps, this.dev_deps);
    Object.assign(this.audit.target, {
      mode: 'repo',
      repo: String(this.root),
      next_version: this.next_version || null,
      react_version: String(allDeps.react || '') || null,
      router: this.router,
      package_manager: this.package_manager,
      typescript: hasKey(allDeps, 'typescript'),
    });
    this.audit.tool_versions.node = _command_version(['node', '--version']);
    this.audit.tool_versions.npm = _command_version(['npm', '--version']);
    this.check('project.nextjs', 'architecture', this.next_version ? 'pass' : 'fail',
      `Next.js ${this.next_version || 'not found'} in package.json`);
    if (!this.next_version) {
      this.add(
        'architecture', 'critical', 'Next.js is not declared in package.json',
        'The repository does not declare a Next.js dependency. This is either not a Next.js app or the manifest is incomplete.',
        {
          location: 'package.json',
          impact: 'The audit rules and upgrade guidance may be wrong.',
          recommendation: 'Verify the target is the Next.js application root, or add the correct next dependency.',
          effort: 'S', confidence: 'confirmed',
        }
      );
      this.audit.limit('Next.js was not detected; framework-specific checks were limited.');
    }
    this._check_versions();
    this._check_router();
    this._check_next_config();
    this._check_secrets();
    this._check_security_headers();
    this._check_cookies();
    this._check_server_actions();
    this._check_route_handlers();
    this._check_injection_sinks();
    this._check_performance();
    this._check_architecture();
    this._check_clean_code();
    this._check_seo();
    this._check_accessibility();
    this._check_infrastructure();
    if (this.run_dependency_audit) {
      this._run_npm_audit();
    } else {
      this.check('deps.audit', 'security', 'skip', 'Dependency audit not requested; run with --audit.');
      this.audit.limit('Dependency vulnerabilities were not queried; run with --audit when network access is available.');
    }
    this.audit.limit('Static analysis cannot prove runtime reachability, production headers, or authenticated behavior.');
    this.audit.limit('No source files were modified; fixes are proposals only.');
  }

  _check_versions() {
    const allDeps = Object.assign({}, this.deps, this.dev_deps);
    const reactVersion = String(allDeps.react || '');
    const reactMajor = _major(reactVersion);
    if (this.next_major && this.next_major < 14) {
      this.add(
        'security', 'high', 'Next.js major version is out of security support',
        `next ${this.next_version} is an old major. Old majors stop receiving security fixes and may not support current React features.`,
        {
          evidence: `package.json declares next ${this.next_version}.`,
          location: 'package.json',
          impact: 'Known vulnerabilities may remain unpatched, and framework guidance may not apply.',
          recommendation: 'Plan an upgrade to a supported Next.js major; read the official upgrade guide and test incrementally.',
          effort: 'L', confidence: 'confirmed', prefix: 'DEPS',
        }
      );
      this.check('architecture.nextjs-version', 'architecture', 'fail', `Next.js ${this.next_version} is out of support`);
    } else if (this.next_major && this.next_major < 15) {
      this.add(
        'architecture', 'medium', 'Next.js version is behind the current major',
        `next ${this.next_version} is older than Next.js 15. Newer majors include security, caching, and async API changes.`,
        {
          evidence: `package.json declares next ${this.next_version}.`,
          location: 'package.json',
          impact: 'Missed security patches and slower access to current performance features.',
          recommendation: 'Review the Next.js 15/16 upgrade guides and schedule a tested upgrade.',
          effort: 'L', confidence: 'confirmed', prefix: 'DEPS',
        }
      );
      this.check('architecture.nextjs-version', 'architecture', 'warn', `Next.js ${this.next_version} is behind`);
    } else {
      this.check('architecture.nextjs-version', 'architecture', 'pass', `Next.js ${this.next_version || 'unknown'}`);
    }

    if (reactMajor && reactMajor < 18) {
      this.add(
        'security', 'high', 'React version is out of support',
        `react ${reactVersion} is older than React 18. Modern Next.js versions expect React 18/19.`,
        {
          evidence: `package.json declares react ${reactVersion}.`,
          location: 'package.json',
          impact: 'Unpatched React issues and incompatible framework features.',
          recommendation: 'Upgrade React and React DOM together, then run the application test suite.',
          effort: 'L', confidence: 'confirmed', prefix: 'DEPS',
        }
      );
    }
    if (!hasKey(allDeps, 'typescript')) {
      this.add(
        'clean_code', 'medium', 'TypeScript is not a project dependency',
        'The repository has no TypeScript dependency. If the project uses TypeScript, install it explicitly so builds and editor checks are reproducible.',
        {
          location: 'package.json',
          impact: 'Type checking may depend on a global install, and CI may not catch type errors.',
          recommendation: 'Add typescript and @types packages to devDependencies and a typecheck script.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
  }

  _check_router() {
    if (this.router === 'app+pages') {
      this.add(
        'architecture', 'medium', 'Both App Router and Pages Router are present',
        'The repository contains both app/ and pages/ trees. This is supported during migration but increases routing, data-fetching, and caching complexity.',
        {
          evidence: 'Both app/ and pages/ directories were detected.',
          location: 'app/, pages/',
          impact: 'Duplicate routes, inconsistent rendering, and unclear ownership during migration.',
          recommendation: 'Choose one router as the target, document the migration boundary, and avoid adding new features to the legacy tree.',
          effort: 'M', confidence: 'confirmed',
        }
      );
      this.check('architecture.router', 'architecture', 'warn', 'Both routers detected');
    } else if (this.router === 'app' || this.router === 'pages') {
      this.check('architecture.router', 'architecture', 'pass', `${this.router} router detected`);
    } else {
      this.check('architecture.router', 'architecture', 'skip', 'Router not detected');
      this.audit.limit('Router layout could not be detected; some App/Pages-specific checks were skipped.');
    }
  }

  _check_next_config() {
    const cfg = this.next_config;
    if (!cfg) {
      this.add(
        'architecture', 'low', 'No next.config file found',
        'No next.config.{js,mjs,ts,cjs} file was found at the application root.',
        {
          location: 'next.config.*',
          impact: 'Configuration such as headers, image policy, and output mode may be missing or managed elsewhere.',
          recommendation: 'Confirm configuration is not intentionally external; if it is local, commit it for reproducibility.',
          effort: 'S', confidence: 'needs-review',
        }
      );
      this.check('architecture.next-config', 'architecture', 'warn', 'No next.config file');
    } else {
      this.check('architecture.next-config', 'architecture', 'pass', `Found ${this.next_config_rel}`);
    }

    if (/ignoreBuildErrors\s*:\s*true/.test(cfg)) {
      this.add(
        'clean_code', 'high', 'TypeScript build errors are ignored',
        'next.config sets typescript.ignoreBuildErrors to true, so type errors do not fail production builds.',
        {
          evidence: _snippet(cfg, String.raw`ignoreBuildErrors\s*:\s*true`),
          location: this.next_config_rel,
          impact: 'Broken types can ship to production and hide real runtime defects.',
          recommendation: 'Remove ignoreBuildErrors and fix the type errors; keep type checking in CI.',
          effort: 'M', confidence: 'confirmed',
        }
      );
    }
    if (/ignoreDuringBuilds\s*:\s*true/.test(cfg)) {
      this.add(
        'clean_code', 'high', 'ESLint is ignored during builds',
        'next.config sets eslint.ignoreDuringBuilds to true, so lint errors do not fail production builds.',
        {
          evidence: _snippet(cfg, String.raw`ignoreDuringBuilds\s*:\s*true`),
          location: this.next_config_rel,
          impact: 'Accessibility, correctness, and framework mistakes can reach production.',
          recommendation: 'Remove ignoreDuringBuilds and run lint in CI; use targeted disables only when justified.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    if (/dangerouslyAllowSVG\s*:\s*true/.test(cfg) && !/contentSecurityPolicy/i.test(cfg)) {
      this.add(
        'security', 'high', 'SVG images are allowed without a content security policy',
        'next.config enables images.dangerouslyAllowSVG without a contentSecurityPolicy for the image optimizer.',
        {
          evidence: _snippet(cfg, String.raw`dangerouslyAllowSVG\s*:\s*true`),
          location: this.next_config_rel,
          impact: 'A malicious SVG served through the image optimizer can execute script in the site origin in some browsers.',
          recommendation: 'Add a restrictive images.contentSecurityPolicy and prefer raster images or trusted SVG sources.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    const remote = _block(cfg, 'remotePatterns');
    if (/hostname\s*:\s*['"]\*{1,2}['"]/.test(remote) || /domains\s*:\s*\[[^\]]*['"]\*['"]/s.test(cfg)) {
      this.add(
        'security', 'high', 'Image optimizer allows any remote hostname',
        'The Next.js image configuration contains a wildcard hostname (or a wildcard domain), so the optimizer can fetch arbitrary remote images.',
        {
          evidence: _snippet(cfg, String.raw`hostname\s*:\s*['\"]\*{1,2}['\"]|domains\s*:\s*\[[^\]]*['\"]\*['\"]`),
          location: this.next_config_rel,
          impact: 'SSRF-like behavior, cache poisoning, and bandwidth abuse through attacker-controlled image URLs.',
          recommendation: 'List explicit hostnames and paths; never use * in production image configuration.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    if (/poweredByHeader\s*:\s*false/.test(cfg)) {
      this.check('security.powered-by', 'security', 'pass', 'X-Powered-By is disabled in next.config');
    } else {
      this.add(
        'security', 'low', 'X-Powered-By header is not disabled',
        'next.config does not set poweredByHeader to false, so the default framework header may advertise Next.js.',
        {
          location: this.next_config_rel || 'next.config.*',
          impact: 'Small information leak that helps fingerprint the stack.',
          recommendation: 'Set poweredByHeader: false in next.config or remove the header at the edge.',
          effort: 'S', confidence: 'likely',
        }
      );
    }
    if (/productionBrowserSourceMaps\s*:\s*true/.test(cfg)) {
      this.add(
        'security', 'medium', 'Production browser source maps are enabled',
        'next.config enables productionBrowserSourceMaps, which can expose original source to anyone who can fetch the maps.',
        {
          evidence: _snippet(cfg, String.raw`productionBrowserSourceMaps\s*:\s*true`),
          location: this.next_config_rel,
          impact: 'Source code and internal logic disclosure; larger build artifacts.',
          recommendation: 'Disable production browser source maps unless you upload them privately to an error tracker.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    if (/reactStrictMode\s*:\s*false/.test(cfg)) {
      this.add(
        'clean_code', 'medium', 'React Strict Mode is disabled',
        'next.config sets reactStrictMode to false, hiding development warnings about unsafe lifecycles and side effects.',
        {
          location: this.next_config_rel,
          impact: 'Subtle React bugs and future upgrade problems are harder to find.',
          recommendation: 'Enable reactStrictMode and fix the warnings it reveals.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    if (/compress\s*:\s*false/.test(cfg)) {
      this.add(
        'performance', 'medium', 'Next.js compression is disabled',
        'next.config sets compress to false. If the edge or reverse proxy does not compress responses, HTML, JS, and CSS are sent uncompressed.',
        {
          location: this.next_config_rel,
          impact: 'Larger transfer sizes and slower page loads on mobile networks.',
          recommendation: 'Enable compression at the edge/proxy, or remove compress: false.',
          effort: 'S', confidence: 'likely',
        }
      );
    }
    if (/images\s*:\s*\{[^}]*unoptimized\s*:\s*true/s.test(cfg)) {
      this.add(
        'performance', 'medium', 'Next.js image optimization is disabled',
        'next.config sets images.unoptimized to true, so next/image serves the original files without resizing or modern formats.',
        {
          location: this.next_config_rel,
          impact: 'Oversized images, poor LCP, and wasted bandwidth.',
          recommendation: 'Remove unoptimized and configure a loader/CDN that supports resizing and AVIF/WebP.',
          effort: 'M', confidence: 'confirmed',
        }
      );
    }
    if (/output\s*:\s*['"]standalone['"]/.test(cfg)) {
      this.check('infra.standalone', 'infrastructure', 'pass', "output: 'standalone' is configured");
    }
    if (/output\s*:\s*['"]export['"]/.test(cfg)) {
      this.add(
        'architecture', 'medium', 'Static export mode is enabled',
        "next.config sets output to 'export'. Static export does not support Server Actions, dynamic route handlers, middleware, or the default image optimizer.",
        {
          location: this.next_config_rel,
          impact: 'Features may fail at build time or be silently unavailable.',
          recommendation: 'Confirm the application is fully static, or use a server-capable deployment target.',
          effort: 'M', confidence: 'needs-review',
        }
      );
    }
    if (/allowedOrigins\s*:\s*\[[^\]]*['"]\*['"]/s.test(cfg)) {
      this.add(
        'security', 'high', 'Server Action allowedOrigins contains a wildcard',
        'The Server Actions configuration allows any origin, weakening CSRF protection.',
        {
          location: this.next_config_rel,
          impact: "Cross-site requests may invoke Server Actions with the user's cookies.",
          recommendation: 'List the exact production origins; keep preview origins separate.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    const envBlock = _block(cfg, 'env');
    if (envBlock) {
      let risky = [...envBlock.matchAll(PUBLIC_SECRET_RE_GLOBAL)].map((m) => m[0]);
      if (!risky.length) {
        risky = [...envBlock.matchAll(/\b[A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PRIVATE_KEY|SERVICE_ROLE)[A-Z0-9_]*\b/gi)].map((m) => m[0]);
      }
      if (risky.length) {
        this.add(
          'security', 'high', 'next.config env block contains secret-like values',
          'The env block in next.config can be bundled into the client and is not a safe place for secrets.',
          {
            evidence: [...new Set(risky)].sort().slice(0, 5).join(', '),
            location: this.next_config_rel,
            impact: 'Secrets may be exposed in client JavaScript.',
            recommendation: 'Keep secrets server-only; use NEXT_PUBLIC_ only for non-sensitive values and validate them at startup.',
            effort: 'S', confidence: 'needs-review',
          }
        );
      }
    }
    if (/images\s*:\s*\{/.test(cfg) && !/formats\s*:/.test(cfg)) {
      this.add(
        'performance', 'low', 'Image formats are not configured',
        'next.config does not declare image formats. Modern formats such as AVIF and WebP can reduce image transfer significantly.',
        {
          location: this.next_config_rel,
          impact: 'Higher LCP and bandwidth on image-heavy pages.',
          recommendation: "Configure images.formats with ['image/avif', 'image/webp'] if the deployment supports them.",
          effort: 'S', confidence: 'likely',
        }
      );
    }
  }

  _check_secrets() {
    let foundAny = false;
    const envFiles = [...this.files.keys()].filter((p) => baseName(p).startsWith('.env'));
    for (const relative of envFiles) {
      const text = this.files.get(relative);
      const publicLines = new Set();
      for (const match of text.matchAll(PUBLIC_SECRET_RE_GLOBAL)) {
        const line = line_number(text, match.index);
        publicLines.add(line);
        foundAny = true;
        this.add(
          'security', 'critical', 'Secret-like value uses the NEXT_PUBLIC_ prefix',
          'A variable whose name looks secret is prefixed with NEXT_PUBLIC_, which exposes it to client JavaScript.',
          {
            evidence: `${relative}:${line} → ${match[0]}`,
            location: `${relative}:${line}`,
            impact: 'The value can be read by every visitor and must be treated as public.',
            recommendation: 'Rename it without NEXT_PUBLIC_, keep it server-only, and rotate the exposed value.',
            effort: 'S', confidence: 'confirmed',
          }
        );
      }
      for (const { name, re, severity } of SECRET_PATTERNS_COMPILED) {
        for (const match of text.matchAll(re)) {
          const line = line_number(text, match.index);
          if (publicLines.has(line)) continue;
          foundAny = true;
          const value = match[0];
          this.add(
            'security', severity, `Possible ${name} in environment file`,
            `The environment file contains a value matching a ${name} pattern. Values are redacted in this report.`,
            {
              evidence: `${relative}:${line} → ${redact(value)}`,
              location: `${relative}:${line}`,
              impact: 'If this file is committed or bundled, credentials can be used by an attacker.',
              recommendation: 'Rotate the credential, remove it from the repository and history, and load it from a secret manager at runtime.',
              effort: 'M', confidence: 'confirmed',
            }
          );
        }
      }
      if (!this._is_gitignored(relative)) {
        this.add(
          'security', 'high', 'Environment file is not covered by .gitignore',
          `${relative} exists but .gitignore does not appear to ignore it.`,
          {
            evidence: `File: ${relative}`,
            location: relative,
            impact: 'A developer may commit real credentials by accident.',
            recommendation: 'Add .env* to .gitignore, keep a sanitized .env.example, and rotate any value that was committed.',
            effort: 'S', confidence: 'likely',
          }
        );
      }
      if (this._is_git_tracked(relative)) {
        this.add(
          'security', 'critical', 'Environment file is tracked by Git',
          `${relative} is tracked by Git. Its contents should be treated as compromised if it contains real secrets.`,
          {
            evidence: `git ls-files reports ${relative}`,
            location: relative,
            impact: 'Secrets persist in repository history and every clone.',
            recommendation: 'Remove it from the index and history, rotate every secret, and add the pattern to .gitignore.',
            effort: 'M', confidence: 'confirmed',
          }
        );
      }
    }

    for (const [relative, text] of this.files) {
      if (envFiles.includes(relative) || endsWithAny(relative, ['.md', '.mdx', '.map'])) continue;
      for (const { name, re, severity } of SECRET_PATTERNS_COMPILED) {
        for (const match of text.matchAll(re)) {
          foundAny = true;
          const line = line_number(text, match.index);
          this.add(
            'security', severity, `Possible ${name} committed in source`,
            `Source or configuration contains a value matching a ${name} pattern. The value is redacted.`,
            {
              evidence: `${relative}:${line} → ${redact(match[0])}`,
              location: `${relative}:${line}`,
              impact: 'Anyone with repository or bundle access may be able to use the credential.',
              recommendation: 'Rotate it, move it to a server-side secret store, and add a secret-scanning pre-commit hook.',
              effort: 'M', confidence: 'confirmed',
            }
          );
        }
      }
      for (const match of text.matchAll(PUBLIC_SECRET_RE_GLOBAL)) {
        foundAny = true;
        const line = line_number(text, match.index);
        this.add(
          'security', 'critical', 'Secret-like value is exposed through NEXT_PUBLIC_',
          'A public environment variable name contains a secret-like segment.',
          {
            evidence: `${relative}:${line} → ${match[0]}`,
            location: `${relative}:${line}`,
            impact: 'The variable is available in the browser bundle.',
            recommendation: 'Keep the secret server-side, rename the public variable, and rotate the value.',
            effort: 'S', confidence: 'confirmed',
          }
        );
      }
    }

    if (!this.files.has('.gitignore')) {
      this.add(
        'security', 'medium', 'No .gitignore found',
        'The repository has no .gitignore, so local environment and build artifacts may be committed accidentally.',
        {
          location: '.gitignore',
          impact: 'Secrets and generated files can leak into version control.',
          recommendation: 'Add a .gitignore covering .env*, .next, node_modules, coverage, and local artifacts.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    } else if (!/^\s*\.env/m.test(this.files.get('.gitignore'))) {
      this.add(
        'security', 'medium', 'Environment files are not ignored',
        '.gitignore does not contain an .env pattern.',
        {
          location: '.gitignore',
          impact: 'Real credentials can be committed by accident.',
          recommendation: 'Add .env* and keep a sanitized .env.example.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    this.check('security.secrets', 'security', foundAny ? 'warn' : 'pass',
      foundAny ? 'Potential secrets found' : 'No obvious secret patterns found');
  }

  _is_gitignored(relative) {
    const gitignore = this.files.get('.gitignore') || '';
    const name = baseName(relative);
    if (gitignore.includes(name) || gitignore.includes('.env*') || gitignore.includes('.env')) return true;
    return false;
  }

  _is_git_tracked(relative) {
    const git = which('git');
    if (!git) return false;
    let result;
    try {
      result = spawnSync(git, ['-C', String(this.root), 'ls-files', '--error-unmatch', '--', relative], { timeout: 8000 });
    } catch {
      return false;
    }
    return result.status === 0;
  }

  _security_header_text() {
    const parts = [];
    for (const relative of this.files.keys()) {
      const name = baseName(relative);
      if (
        ['next.config.js', 'next.config.mjs', 'next.config.ts', 'next.config.cjs',
          'middleware.ts', 'middleware.js', 'proxy.ts', 'proxy.js',
          'vercel.json', 'netlify.toml', 'nginx.conf', 'Caddyfile'].includes(name) ||
        relative.startsWith('.github/workflows/')
      ) {
        parts.push(this.files.get(relative));
      }
    }
    return parts.join('\n');
  }

  _check_security_headers() {
    const text = this._security_header_text();
    const lower = text.toLowerCase();
    const hasConfig = /\bheaders\s*\(|content-security-policy|strict-transport-security/i.test(text);
    const present = {};
    for (const header of CHECK_HEADERS) present[header] = lower.includes(header);
    if (present['x-frame-options'] === false && lower.includes('frame-ancestors')) {
      present['x-frame-options'] = true;
    }
    const missing = CHECK_HEADERS.filter((header) => !present[header]);

    if (!hasConfig) {
      this.add(
        'security', 'medium', 'No security header configuration found in the repository',
        'No headers() configuration, middleware, proxy, edge config, or reverse-proxy security headers were found. The deployment platform may add some headers, but that is not visible in source.',
        {
          evidence: 'Missing: ' + missing.join(', '),
          location: 'next.config.*, middleware.*, proxy.*, vercel.json, netlify.toml, nginx.conf',
          impact: 'Clickjacking, MIME sniffing, referrer leakage, and script injection have less defense in depth.',
          recommendation: 'Add a central header policy at the edge or in next.config; start with CSP, HSTS, frame protection, nosniff, Referrer-Policy, and Permissions-Policy.',
          effort: 'M', confidence: 'likely',
        }
      );
      this.check('security.headers', 'security', 'fail', 'No security header configuration found');
    } else if (missing.length) {
      this.add(
        'security', 'medium', 'Security headers are incomplete',
        'Some recommended response headers are missing from the repository configuration.',
        {
          evidence: 'Missing: ' + missing.join(', '),
          location: 'security header configuration',
          impact: 'Reduced defense against clickjacking, MIME confusion, referrer leaks, and script injection.',
          recommendation: 'Add the missing headers at the edge or in next.config, then verify them on the deployed URL.',
          effort: 'S', confidence: 'likely',
        }
      );
      this.check('security.headers', 'security', 'warn', 'Missing: ' + missing.join(', '));
    } else {
      this.check('security.headers', 'security', 'pass', 'Core security headers configured');
    }

    const cspMatch = /content-security-policy\s*[:=]\s*['"]([^'"]+)/i.exec(text);
    if (cspMatch) {
      const csp = cspMatch[1];
      const wildcards = _csp_bare_wildcard_directives(csp);
      if (wildcards.length) {
        const scriptRisk = wildcards.some((item) => SCRIPT_CSP_DIRECTIVES.has(item));
        this.add(
          'security', scriptRisk ? 'high' : 'medium',
          'Content Security Policy allows any origin in ' + wildcards.join(', '),
          'A bare * in the source list lets that resource type load from any origin.' +
            (scriptRisk ? ' This affects script-capable directives.' : ' It weakens the policy but is limited to non-script resources.'),
          {
            evidence: csp.slice(0, 300),
            location: 'security header configuration',
            impact: scriptRisk
              ? 'Injected scripts can load attacker-controlled resources.'
              : 'Non-script resources can be loaded from any origin, weakening exfiltration and hotlink controls.',
            recommendation: 'Replace bare * sources with explicit origins; keep scoped wildcards such as *.example.com only where required.',
            effort: 'M', confidence: 'confirmed',
          }
        );
      } else if (csp.includes('unsafe-inline') && csp.includes('unsafe-eval')) {
        this.add(
          'security', 'medium', 'Content Security Policy allows unsafe-inline and unsafe-eval',
          'The CSP permits both inline script and dynamic evaluation, significantly reducing XSS protection.',
          {
            evidence: _snippet(text, String.raw`content-security-policy\s*[:=]\s*['\"][^'\"]+`),
            location: 'security header configuration',
            impact: 'An HTML injection can execute script despite the policy.',
            recommendation: 'Use nonces or hashes for scripts, remove unsafe-eval, and migrate inline handlers to modules.',
            effort: 'L', confidence: 'confirmed',
          }
        );
      }
    }
    const hsts = /strict-transport-security\s*[:=]\s*['"]([^'"]+)/i.exec(text);
    if (hsts) {
      const maxAge = /max-age\s*=\s*(\d+)/i.exec(hsts[1]);
      if (maxAge && parseInt(maxAge[1], 10) < 15552000) {
        this.add(
          'security', 'low', 'HSTS max-age is short',
          'The Strict-Transport-Security max-age is below six months.',
          {
            evidence: hsts[0].slice(0, 200),
            location: 'security header configuration',
            impact: 'Browsers forget the HTTPS-only policy sooner, increasing downgrade risk.',
            recommendation: 'Use max-age=31536000 with includeSubDomains after confirming all subdomains support HTTPS.',
            effort: 'S', confidence: 'confirmed',
          }
        );
      }
    }
  }

  _check_cookies() {
    const source = this.source_files();
    let found = false;
    for (const relative of source) {
      const text = this.files.get(relative);
      for (const match of text.matchAll(/(?:cookies\s*\(\s*\)|response\.cookies)\.set\s*\(/g)) {
        found = true;
        const line = line_number(text, match.index);
        const window = text.slice(match.index, match.index + 700);
        if (/httpOnly\s*:\s*false/.test(window) || !/httpOnly\s*:\s*true/.test(window)) {
          this.add(
            'security', 'medium', 'Cookie is set without httpOnly',
            'A cookie is set without an explicit httpOnly: true option, so client JavaScript may read it.',
            {
              evidence: `${relative}:${line} → ${splitLines(window)[0].slice(0, 160)}`,
              location: `${relative}:${line}`,
              impact: 'An XSS bug can exfiltrate the cookie even if it is a session cookie.',
              recommendation: 'Set httpOnly: true for session and authorization cookies; use a separate readable cookie only if truly needed.',
              effort: 'S', confidence: 'needs-review',
            }
          );
        }
        if (/secure\s*:\s*false/.test(window)) {
          this.add(
            'security', 'high', 'Cookie explicitly disables Secure',
            'A cookie is set with secure: false, allowing it to travel over plain HTTP.',
            {
              evidence: `${relative}:${line}`,
              location: `${relative}:${line}`,
              impact: 'Session theft on an insecure network or after a downgrade.',
              recommendation: 'Set secure: true in production and terminate TLS correctly.',
              effort: 'S', confidence: 'confirmed',
            }
          );
        }
        if (/sameSite\s*:\s*['"]none['"]/i.test(window) && !/secure\s*:\s*true/.test(window)) {
          this.add(
            'security', 'high', 'SameSite=None cookie is not marked Secure',
            'A cookie uses SameSite=None without Secure, which modern browsers reject and which weakens transport guarantees.',
            {
              evidence: `${relative}:${line}`,
              location: `${relative}:${line}`,
              impact: 'Authentication flows may break, or cookies may be sent in unsafe contexts.',
              recommendation: 'Use SameSite=Lax/Strict where possible; if None is required, also set Secure.',
              effort: 'S', confidence: 'confirmed',
            }
          );
        }
      }
      for (const match of text.matchAll(/document\.cookie\s*=/g)) {
        found = true;
        const line = line_number(text, match.index);
        this.add(
          'security', 'medium', 'Cookie is written from client JavaScript',
          'document.cookie is assigned in client code, so the cookie cannot be httpOnly.',
          {
            evidence: `${relative}:${line}`,
            location: `${relative}:${line}`,
            impact: 'Any XSS on the page can read or overwrite the cookie.',
            recommendation: 'Set sensitive cookies from a server action or route handler with httpOnly and secure options.',
            effort: 'M', confidence: 'confirmed',
          }
        );
      }
    }
    this.check('security.cookies', 'security', found ? 'warn' : 'pass',
      found ? 'Cookie options need review' : 'No server cookie writes found');
  }

  _check_server_actions() {
    const actions = [];
    for (const relative of this.source_files()) {
      const text = this.files.get(relative);
      if (/^\s*['"]use server['"]/.test(text)) actions.push(relative);
    }
    if (!actions.length) {
      this.check('security.server-actions', 'security', 'skip', 'No Server Action files detected');
      return;
    }
    let risky = 0;
    for (const relative of actions) {
      const text = this.files.get(relative);
      if (text.includes('nextscope:auth-ok') || text.includes('nextscope:public-action')) continue;
      const mutation = MUTATION_RE.exec(text);
      if (mutation && !AUTH_RE.test(text)) {
        risky += 1;
        const line = line_number(text, mutation.index);
        this.add(
          'security', 'high', 'Server Action mutates data without a visible authorization check',
          "This file declares 'use server' and contains a data mutation, but no common authorization call was found. The check is heuristic and must be validated against the full call path.",
          {
            evidence: `${relative}:${line} → ${mutation[0].slice(0, 120)}`,
            location: `${relative}:${line}`,
            impact: "If the action is reachable without a session check, an unauthenticated visitor may change another user's data.",
            recommendation: "Call the project's auth/authorization helper inside every mutating action, verify object ownership, and add a test for the unauthenticated case.",
            effort: 'M', confidence: 'needs-review',
          }
        );
      }
    }
    this.check('security.server-actions', 'security', risky ? 'warn' : 'pass',
      risky ? `${risky} mutating action(s) need authorization review` : 'No obvious unprotected mutations');
  }

  _check_route_handlers() {
    const handlers = this.source_files().filter((p) =>
      ['route.ts', 'route.js', 'route.tsx', 'route.jsx'].includes(baseName(p))
    );
    if (!handlers.length) {
      this.check('security.route-handlers', 'security', 'skip', 'No App Router route handlers detected');
      return;
    }
    let risky = 0;
    for (const relative of handlers) {
      const text = this.files.get(relative);
      const method = /export\s+(?:async\s+)?function\s+(POST|PUT|PATCH|DELETE)\b/.exec(text);
      if (!method) continue;
      if (text.includes('nextscope:auth-ok') || text.includes('nextscope:public-route')) continue;
      if (!AUTH_RE.test(text)) {
        risky += 1;
        this.add(
          'security', ['POST', 'PUT', 'PATCH'].includes(method[1]) ? 'high' : 'medium',
          `Route handler ${method[1]} has no visible authorization check`,
          'A mutating App Router route handler does not contain a common authorization call. Confirm whether the route is intentionally public.',
          {
            evidence: `${relative}:${line_number(text, method.index)} → export function ${method[1]}`,
            location: `${relative}:${line_number(text, method.index)}`,
            impact: 'A public mutation endpoint can be abused if the route is not protected upstream.',
            recommendation: 'Add an auth/authorization check in the handler, validate input, and return 401/403 consistently.',
            effort: 'M', confidence: 'needs-review',
          }
        );
      }
    }
    this.check('security.route-handlers', 'security', risky ? 'warn' : 'pass',
      risky ? `${risky} mutating route handler(s) need review` : 'No obvious unprotected mutations');
  }

  _check_injection_sinks() {
    const source = this.source_files();
    for (const relative of source) {
      const text = this.files.get(relative);
      for (const match of text.matchAll(/dangerouslySetInnerHTML/g)) {
        const line = line_number(text, match.index);
        const window = text.slice(Math.max(0, match.index - 300), match.index + 500);
        const sanitized = /DOMPurify|sanitize-html|sanitizeHtml|isomorphic-dompurify|escapeHtml/i.test(window);
        this.add(
          'security', sanitized ? 'low' : 'high',
          'HTML is injected with dangerouslySetInnerHTML' + (sanitized ? ' after sanitization' : ' without visible sanitization'),
          'React bypasses its escaping for dangerouslySetInnerHTML. The input must be trusted or sanitized before rendering.',
          {
            evidence: `${relative}:${line}`,
            location: `${relative}:${line}`,
            impact: 'Stored or reflected XSS if the HTML contains user-controlled content.',
            recommendation: 'Render structured data as JSX where possible; otherwise sanitize with a maintained allow-list sanitizer on the server.',
            effort: 'M', confidence: sanitized ? 'confirmed' : 'needs-review',
          }
        );
      }
      for (const match of text.matchAll(/\b(?:eval|new Function)\s*\(/g)) {
        this.add(
          'security', 'medium', 'Dynamic code evaluation is used',
          'eval() or new Function() executes strings as code.',
          {
            evidence: `${relative}:${line_number(text, match.index)} → ${match[0]}`,
            location: `${relative}:${line_number(text, match.index)}`,
            impact: 'Code injection if the evaluated string is influenced by users or remote data.',
            recommendation: 'Replace dynamic evaluation with a parser, lookup table, or static function dispatch.',
            effort: 'M', confidence: 'likely',
          }
        );
      }
      if (/from\s+['"]child_process['"]|require\(['"]child_process['"]\)/.test(text)) {
        this.add(
          'security', 'medium', 'child_process is used in the application',
          'The application imports child_process. This is legitimate in some build scripts but dangerous when arguments include request data.',
          {
            evidence: `Import in ${relative}`,
            location: relative,
            impact: 'Command injection or arbitrary process execution if inputs are not strictly validated.',
            recommendation: 'Keep child_process out of request paths; if required, use execFile with a fixed binary and an allow-listed argument array.',
            effort: 'M', confidence: 'needs-review',
          }
        );
      }
    }
    for (const [relative, line, textLine] of this.grep(String.raw`Access-Control-Allow-Origin\s*[:=].*\*`)) {
      this.add(
        'security', 'medium', 'CORS allows any origin',
        'An Access-Control-Allow-Origin header is set to *.',
        {
          evidence: `${relative}:${line} → ${textLine.slice(0, 160)}`,
          location: `${relative}:${line}`,
          impact: 'Any website can read responses that do not rely on credentials; combined with credentials it can be dangerous.',
          recommendation: 'Allow only explicit trusted origins and handle Vary: Origin.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    for (const [relative, line, textLine] of this.grep(String.raw`\bjwt\.decode\s*\(`)) {
      this.add(
        'security', 'high', 'JWT is decoded without verification',
        'jsonwebtoken.decode() reads a token without checking its signature.',
        {
          evidence: `${relative}:${line} → ${textLine.slice(0, 160)}`,
          location: `${relative}:${line}`,
          impact: 'Forged tokens may be trusted if the decoded payload drives authorization.',
          recommendation: 'Use jwt.verify() with an explicit algorithm and validate issuer/audience/expiry.',
          effort: 'S', confidence: 'needs-review',
        }
      );
    }
    for (const [relative, line, textLine] of this.grep(String.raw`Math\.random\s*\(\s*\)\s*\.toString\s*\(`)) {
      this.add(
        'security', 'medium', 'Math.random() is used to generate a token-like value',
        'Math.random() is not cryptographically secure.',
        {
          evidence: `${relative}:${line} → ${textLine.slice(0, 160)}`,
          location: `${relative}:${line}`,
          impact: 'Predictable identifiers or tokens.',
          recommendation: 'Use crypto.randomUUID() or crypto.randomBytes() on the server.',
          effort: 'S', confidence: 'needs-review',
        }
      );
    }
  }

  _check_performance() {
    const source = this.source_files();
    const clientFiles = source.filter((p) => /^\s*['"]use client['"]/m.test(this.files.get(p)));
    const componentFiles = source.filter((p) =>
      ['.tsx', '.jsx'].includes(suffixOf(p).toLowerCase()) &&
      (p.includes('/components/') || startsWithAny(p, ['app/', 'pages/', 'src/app/', 'src/pages/']))
    );
    if (componentFiles.length) {
      const ratio = clientFiles.length / Math.max(1, componentFiles.length);
      this.check('performance.client-boundaries', 'performance', ratio > 0.5 ? 'warn' : 'pass',
        `${clientFiles.length}/${componentFiles.length} component files are client components`);
      if (ratio > 0.5 && componentFiles.length >= 10) {
        this.add(
          'performance', 'medium', 'Most component files are client components',
          `${clientFiles.length} of ${componentFiles.length} component files start with 'use client'. This moves rendering and JavaScript to the browser and can erase Server Component benefits.`,
          {
            evidence: 'Client component ratio: ' + `${pyRound(ratio * 100, 0)}%`,
            location: 'app/, components/',
            impact: 'Larger client bundles, more hydration work, and slower interaction on low-end devices.',
            recommendation: "Keep data fetching and static structure in Server Components; push 'use client' down to the smallest interactive leaf.",
            effort: 'M', confidence: 'likely',
          }
        );
      }
    }
    const rootLayouts = source.filter((p) =>
      ['layout.tsx', 'layout.jsx', 'layout.js'].includes(baseName(p)) &&
      (p.includes('app/') || p.startsWith('app/'))
    );
    for (const relative of rootLayouts) {
      if (/^\s*['"]use client['"]/m.test(this.files.get(relative))) {
        this.add(
          'performance', 'high', 'Root layout is a client component',
          "A root layout with 'use client' forces the whole layout subtree into the client bundle and prevents server-only layout work.",
          {
            evidence: `${relative}:1`,
            location: relative,
            impact: 'Larger initial JavaScript, hydration cost, and loss of Server Component data access.',
            recommendation: "Remove 'use client' from the root layout and move interactive widgets into small client components.",
            effort: 'M', confidence: 'confirmed',
          }
        );
      }
    }

    const rawImages = this.grep(String.raw`<img\b`, { rels: source });
    if (rawImages.length) {
      const locations = rawImages.slice(0, 5).map(([p, n]) => `${p}:${n}`).join(', ');
      this.add(
        'performance', 'medium', 'Raw <img> elements bypass next/image optimization',
        `Found ${rawImages.length} raw <img> element(s). They skip automatic sizing, format negotiation, and lazy loading unless manually implemented.`,
        {
          evidence: locations,
          location: locations.split(',')[0].trim(),
          impact: 'Oversized images, layout shift, and poor LCP on image-heavy pages.',
          recommendation: 'Use next/image with explicit width/height or fill + sizes; keep raw img only for SVG icons or cases the optimizer cannot handle.',
          effort: 'M', confidence: 'confirmed',
        }
      );
      this.check('performance.images', 'performance', 'warn', `${rawImages.length} raw <img> element(s)`);
    } else {
      this.check('performance.images', 'performance', 'pass', 'No raw <img> elements found');
    }

    const sizeMisses = [];
    let priorityCount = 0;
    for (const relative of source) {
      const text = this.files.get(relative);
      for (const match of text.matchAll(/<Image\b[^>]*>/gs)) {
        const tag = match[0];
        if (/\bfill\b/.test(tag) && !/\bsizes\s*=/.test(tag)) {
          sizeMisses.push(`${relative}:${line_number(text, match.index)}`);
        }
        if (/\bpriority(?:\s*=\s*\{?true\}?)?/.test(tag)) {
          priorityCount += 1;
        }
      }
    }
    if (sizeMisses.length) {
      this.add(
        'performance', 'low', 'next/image fill is used without sizes',
        'Images using fill should declare sizes so the browser can choose an appropriate source.',
        {
          evidence: sizeMisses.slice(0, 5).join(', '),
          location: sizeMisses[0],
          impact: 'The browser may download a larger image than needed, hurting LCP and bandwidth.',
          recommendation: "Add a sizes value that matches the rendered layout, for example sizes='(max-width: 768px) 100vw, 50vw'.",
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    if (priorityCount > 3) {
      this.add(
        'performance', 'low', 'Many images are marked priority',
        `${priorityCount} next/image elements use priority, which can compete with the actual LCP resource and delay it.`,
        {
          evidence: `priority count: ${priorityCount}`,
          location: 'app/, components/',
          impact: 'More preloads and bandwidth contention on initial load.',
          recommendation: 'Reserve priority for the single likely LCP image above the fold.',
          effort: 'S', confidence: 'likely',
        }
      );
    }

    const googleFonts = this.grep(String.raw`(?:fonts\.googleapis\.com|@import\s+url\([^)]*fonts)`, { rels: source });
    if (googleFonts.length) {
      this.add(
        'performance', 'medium', 'External Google Fonts are loaded without next/font',
        'A Google Fonts link or CSS import was found. This adds a third-party connection and can delay text rendering.',
        {
          evidence: googleFonts.slice(0, 5).map(([p, n]) => `${p}:${n}`).join(', '),
          location: `${googleFonts[0][0]}:${googleFonts[0][1]}`,
          impact: 'Extra DNS/TLS work, render-blocking CSS, and layout shift if fallback metrics differ.',
          recommendation: 'Use next/font/google so fonts are self-hosted, preloaded, and sized automatically.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    if (!this.grep(String.raw`from\s+['\"]next/font`, { rels: source }).length) {
      this.add(
        'performance', 'info', 'No next/font usage detected',
        'The application does not appear to use next/font. If custom fonts are loaded elsewhere, verify preload and font-display.',
        {
          location: 'app/layout.*, pages/_app.*',
          impact: 'Potential font swap CLS and avoidable third-party requests.',
          recommendation: 'Use next/font for local or Google fonts and expose the font variable through the root layout.',
          effort: 'S', confidence: 'needs-review',
        }
      );
    }

    const allDeps = Object.assign({}, this.deps, this.dev_deps);
    const heavy = Object.keys(HEAVY_DEPS).filter((dep) => hasKey(allDeps, dep)).sort();
    if (heavy.length) {
      this.add(
        'performance', 'medium', 'Heavy dependencies are installed',
        'These packages are large or easy to import inefficiently. Confirm they are reachable from the client bundle and imported narrowly.',
        {
          evidence: heavy.join(', '),
          location: 'package.json',
          impact: 'Larger client bundles and slower hydration if imported into client components.',
          recommendation: 'Check the bundle analyzer, use per-path imports, enable optimizePackageImports, and dynamically load route-specific code.',
          effort: 'M', confidence: 'needs-review',
        }
      );
      if (!/optimizePackageImports/.test(this.next_config)) {
        this.add(
          'performance', 'low', 'optimizePackageImports is not configured',
          'next.config does not enable optimizePackageImports for the installed heavy packages.',
          {
            location: this.next_config_rel || 'next.config.*',
            impact: 'Barrel imports may pull more modules than needed into the client bundle.',
            recommendation: 'Add the specific packages to experimental.optimizePackageImports and verify the bundle size.',
            effort: 'S', confidence: 'likely',
          }
        );
      }
    }

    const forceDynamic = this.grep(String.raw`export\s+const\s+dynamic\s*=\s*['\"]force-dynamic['\"]`, { rels: source });
    if (forceDynamic.length) {
      this.add(
        'performance', 'medium', 'Routes are forced to render dynamically',
        `${forceDynamic.length} route file(s) set dynamic = 'force-dynamic', bypassing static rendering and caching.`,
        {
          evidence: forceDynamic.slice(0, 5).map(([p, n]) => `${p}:${n}`).join(', '),
          location: `${forceDynamic[0][0]}:${forceDynamic[0][1]}`,
          impact: 'Higher server cost and slower TTFB for content that could be cached.',
          recommendation: 'Remove force-dynamic where personalization is not required; use revalidate or tag-based invalidation.',
          effort: 'M', confidence: 'needs-review',
        }
      );
    }
    const noRevalidate = this.grep(String.raw`export\s+const\s+revalidate\s*=\s*0\b`, { rels: source });
    if (noRevalidate.length) {
      this.add(
        'performance', 'medium', 'revalidate is set to 0',
        'Route-level revalidate = 0 disables caching for the route.',
        {
          evidence: noRevalidate.slice(0, 5).map(([p, n]) => `${p}:${n}`).join(', '),
          location: `${noRevalidate[0][0]}:${noRevalidate[0][1]}`,
          impact: 'Every request goes to the origin; higher latency and cost.',
          recommendation: 'Use a positive revalidate interval or on-demand revalidation unless the content must be per-request.',
          effort: 'S', confidence: 'needs-review',
        }
      );
    }

    const dynamicRoutes = source.filter((p) =>
      /\[[^\]]+\]/.test(p) && ['page.tsx', 'page.jsx', 'page.js'].includes(baseName(p))
    );
    if (this.router.startsWith('app') && dynamicRoutes.length) {
      const missing = dynamicRoutes.filter((p) =>
        !this.files.get(p).includes('generateStaticParams') && !this.files.get(p).includes('dynamic')
      );
      if (missing.length) {
        this.add(
          'performance', 'info', 'Dynamic routes do not declare generateStaticParams',
          'Dynamic App Router pages without generateStaticParams may render on every request. This is correct for personalized routes but worth confirming.',
          {
            evidence: missing.slice(0, 5).join(', '),
            location: missing[0],
            impact: 'Potentially avoidable server rendering and cache misses.',
            recommendation: 'Add generateStaticParams for content routes that can be known at build time, or document why they must stay dynamic.',
            effort: 'M', confidence: 'needs-review',
          }
        );
      }
    }

    if (this.router.startsWith('app') &&
      !this.paths.some((p) => ['loading.tsx', 'loading.jsx', 'loading.js'].includes(baseName(p))) &&
      !this.grep(String.raw`<Suspense\b`, { rels: source }).length) {
      this.add(
        'performance', 'info', 'No loading.tsx or Suspense boundary detected',
        'App Router routes without a loading boundary show no immediate fallback while server work completes.',
        {
          location: 'app/',
          impact: 'Slower perceived navigation and worse INP on route transitions.',
          recommendation: 'Add loading.tsx or wrap slow server subtrees in Suspense with a meaningful skeleton.',
          effort: 'S', confidence: 'likely',
        }
      );
    }

    const beforeInteractive = this.grep(String.raw`strategy\s*=\s*['\"]beforeInteractive['\"]`, { rels: source });
    if (beforeInteractive.length) {
      this.add(
        'performance', 'medium', 'Third-party script uses beforeInteractive',
        'A next/script uses beforeInteractive, which can delay hydration and the main thread.',
        {
          evidence: beforeInteractive.slice(0, 5).map(([p, n]) => `${p}:${n}`).join(', '),
          location: `${beforeInteractive[0][0]}:${beforeInteractive[0][1]}`,
          impact: 'Slower LCP/INP and a more fragile initial load.',
          recommendation: 'Use afterInteractive or lazyOnload unless the script must run before hydration (for example, a consent manager).',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }

    const cssImports = this.grep(String.raw`@import\s+url\(`, { flags: 'i' });
    if (cssImports.length) {
      this.add(
        'performance', 'medium', 'CSS uses @import for external resources',
        '@import creates serial request chains and can block rendering.',
        {
          evidence: cssImports.slice(0, 5).map(([p, n]) => `${p}:${n}`).join(', '),
          location: `${cssImports[0][0]}:${cssImports[0][1]}`,
          impact: 'Slower first paint, especially on high-latency connections.',
          recommendation: "Load stylesheets with <link rel='stylesheet'> or bundle them; self-host fonts.",
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    this.check('performance.caching', 'performance',
      (forceDynamic.length || noRevalidate.length) ? 'warn' : 'pass',
      (forceDynamic.length || noRevalidate.length) ? 'Dynamic/no-store routes detected' : 'No obvious cache bypass');
  }

  _check_architecture() {
    const source = this.source_files();
    if (this.router.startsWith('app')) {
      const badRouter = this.grep(String.raw`from\s+['\"]next/router['\"]`, { rels: source });
      for (const [relative, line, textLine] of badRouter) {
        this.add(
          'architecture', 'high', 'next/router is imported in the App Router',
          'App Router code must use next/navigation hooks and APIs. next/router is a Pages Router API.',
          {
            evidence: `${relative}:${line} → ${textLine.slice(0, 160)}`,
            location: `${relative}:${line}`,
            impact: 'Runtime errors, stale routing state, or unsupported behavior.',
            recommendation: 'Replace useRouter/withRouter from next/router with next/navigation equivalents.',
            effort: 'M', confidence: 'confirmed',
          }
        );
      }
      const badProps = this.grep(String.raw`\b(?:getServerSideProps|getStaticProps|getStaticPaths)\b`, { rels: source });
      for (const [relative, line, textLine] of badProps) {
        this.add(
          'architecture', 'high', 'Pages Router data API is used in the App Router',
          'getServerSideProps/getStaticProps/getStaticPaths are not supported in App Router files.',
          {
            evidence: `${relative}:${line} → ${textLine.slice(0, 160)}`,
            location: `${relative}:${line}`,
            impact: 'Build failures or data that never loads.',
            recommendation: 'Fetch data in the Server Component, a route handler, or generateStaticParams as appropriate.',
            effort: 'M', confidence: 'confirmed',
          }
        );
      }
      const nextHead = this.grep(String.raw`from\s+['\"]next/head['\"]`, { rels: source });
      for (const [relative, line, textLine] of nextHead) {
        this.add(
          'architecture', 'medium', 'next/head is used in the App Router',
          'App Router metadata is declared with the metadata export or generateMetadata, not next/head.',
          {
            evidence: `${relative}:${line} → ${textLine.slice(0, 160)}`,
            location: `${relative}:${line}`,
            impact: 'Metadata may be duplicated, ignored, or inconsistent during streaming.',
            recommendation: 'Move tags into the metadata object or generateMetadata.',
            effort: 'S', confidence: 'confirmed',
          }
        );
      }
    }

    if (this.next_major >= 15) {
      for (const relative of source) {
        const text = this.files.get(relative);
        if (!(['page.', 'layout.', 'route.', 'generate'].some((pre) => baseName(relative).startsWith(pre)) || relative.includes('app/'))) {
          continue;
        }
        const syncParams = /\bparams\s*:\s*\{\s*[^}]*\}/.test(text) && !text.includes('Promise<');
        const syncSearch = /\bsearchParams\s*:\s*\{\s*[^}]*\}/.test(text) && !text.includes('Promise<');
        if (syncParams || syncSearch) {
          this.add(
            'architecture', 'high', 'Route params/searchParams use the pre-Next-15 synchronous type',
            'Next.js 15+ passes params and searchParams as Promises. Synchronous access is deprecated and can break in a future major.',
            {
              evidence: `${relative}`,
              location: relative,
              impact: 'Runtime warnings today and build/runtime failures after the next major upgrade.',
              recommendation: 'Type params/searchParams as Promise<...>, await them in the page/layout, and update callers.',
              effort: 'M', confidence: 'likely',
            }
          );
        }
        for (const match of text.matchAll(/(?:const|let|var)\s+\w+\s*=\s*(?:cookies|headers|draftMode)\s*\(\s*\)/g)) {
          this.add(
            'architecture', 'high', 'Synchronous cookies()/headers()/draftMode() call in Next.js 15+',
            'These APIs are async in Next.js 15+. Calling them without await is deprecated and will fail in a future major.',
            {
              evidence: `${relative}:${line_number(text, match.index)} → ${match[0]}`,
              location: `${relative}:${line_number(text, match.index)}`,
              impact: 'Runtime warnings and eventual build/runtime errors.',
              recommendation: 'Await the call: const cookieStore = await cookies().',
              effort: 'S', confidence: 'confirmed',
            }
          );
        }
      }
    }

    const edgeRuntime = this.grep(String.raw`export\s+const\s+runtime\s*=\s*['\"]edge['\"]`, { rels: source });
    const nodeOnly = /from\s+['"](?:fs|path|child_process|node:fs|node:path|node:child_process|bcrypt|jsonwebtoken|prisma)['"]/;
    for (const [relative, line] of edgeRuntime) {
      if (nodeOnly.test(this.files.get(relative))) {
        this.add(
          'architecture', 'high', 'Edge runtime imports a Node-only module',
          "A route declares runtime = 'edge' but imports a module that requires the Node.js runtime.",
          {
            evidence: `${relative}:${line}`,
            location: `${relative}:${line}`,
            impact: 'Build failure or unsupported behavior at the edge.',
            recommendation: 'Remove the edge runtime, choose a compatible library, or move the logic to a Node runtime route.',
            effort: 'M', confidence: 'confirmed',
          }
        );
      }
    }

    const middleware = this.paths.filter((p) => ['middleware.ts', 'middleware.js'].includes(baseName(p)));
    const proxy = this.paths.filter((p) => ['proxy.ts', 'proxy.js'].includes(baseName(p)));
    if (this.next_major >= 16 && middleware.length && !proxy.length) {
      this.add(
        'architecture', 'low', 'middleware.ts is used with Next.js 16+',
        'Next.js 16 renamed the middleware file convention to proxy.ts. middleware.ts may still work with a deprecation warning, but new code should use proxy.ts.',
        {
          evidence: middleware.join(', '),
          location: middleware[0],
          impact: 'Deprecation warnings and an eventual migration requirement.',
          recommendation: 'Rename middleware.ts to proxy.ts and update the exported function name according to the current Next.js docs.',
          effort: 'S', confidence: 'likely',
        }
      );
    }
    if (this.next_major >= 16 && proxy.length) {
      for (const relative of proxy) {
        const text = this.files.get(relative) || '';
        if (text && !/export\s+(?:async\s+)?function\s+proxy\b|export\s+const\s+proxy\b|export\s*\{[^}]*\bproxy\b/.test(text)) {
          this.add(
            'architecture', 'high', 'proxy.ts does not export a proxy function',
            'Next.js 16 expects proxy.ts to export a function named proxy. A different export name means the file is not used as request middleware.',
            {
              evidence: `${relative} has no ` + '`export function proxy` / `export const proxy`.',
              location: relative,
              impact: 'Redirects, header injection, and routing logic in the file never run.',
              recommendation: 'Export `proxy` (or upgrade the file from the old middleware convention) and verify the matcher.',
              effort: 'S', confidence: 'confirmed',
            }
          );
          break;
        }
      }
    }
    if (this.next_major && this.next_major < 16 && proxy.length) {
      this.add(
        'architecture', 'high', 'proxy.ts is used with a pre-Next-16 version',
        'proxy.ts is not recognized as the middleware convention before Next.js 16.',
        {
          evidence: proxy.join(', '),
          location: proxy[0],
          impact: 'The intended middleware does not run.',
          recommendation: 'Rename proxy.ts to middleware.ts or upgrade to Next.js 16+.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }

    if (/output\s*:\s*['"]export['"]/.test(this.next_config)) {
      const incompatible = this.paths.filter((p) =>
        startsWithAny(p, ['app/api/', 'src/app/api/', 'middleware.', 'proxy.'])
      );
      if (incompatible.length) {
        this.add(
          'architecture', 'high', 'Static export conflicts with server-only files',
          "output: 'export' cannot support route handlers or middleware.",
          {
            evidence: incompatible.slice(0, 5).join(', '),
            location: incompatible[0],
            impact: 'Build failure or silently missing functionality.',
            recommendation: 'Remove static export or delete/relocate the server-only features.',
            effort: 'M', confidence: 'confirmed',
          }
        );
      }
    }
    this.check('architecture.rendering', 'architecture', 'pass', 'Rendering boundaries reviewed');
  }

  _check_clean_code() {
    const allDeps = Object.assign({}, this.deps, this.dev_deps);
    const tsconfig = this.files.get('tsconfig.json') || '';
    if (tsconfig) {
      const strict = /['"]strict['"]\s*:\s*(true|false)/.exec(tsconfig);
      if (!strict || strict[1] === 'false') {
        this.add(
          'clean_code', 'medium', 'TypeScript strict mode is not enabled',
          'tsconfig.json does not enable strict mode, or explicitly disables it.',
          {
            evidence: _snippet(tsconfig, String.raw`['\"]strict['\"]\s*:\s*(?:true|false)`) || 'strict is absent',
            location: 'tsconfig.json',
            impact: 'Null/undefined errors and implicit any can reach production.',
            recommendation: 'Enable strict: true and fix errors incrementally; add noUncheckedIndexedAccess when ready.',
            effort: 'L', confidence: 'confirmed',
          }
        );
      }
      if (/['"]noImplicitAny['"]\s*:\s*false/.test(tsconfig)) {
        this.add(
          'clean_code', 'medium', 'noImplicitAny is disabled',
          'tsconfig.json explicitly allows implicit any.',
          {
            location: 'tsconfig.json',
            impact: 'Type checking is weakened across the project.',
            recommendation: 'Remove noImplicitAny: false and type the affected boundaries.',
            effort: 'M', confidence: 'confirmed',
          }
        );
      }
      this.check('clean-code.typescript', 'clean_code', 'pass', 'tsconfig.json found');
    } else if (hasKey(allDeps, 'typescript')) {
      this.add(
        'clean_code', 'high', 'TypeScript is installed but tsconfig.json is missing',
        'The project depends on TypeScript but has no tsconfig.json at the application root.',
        {
          location: 'tsconfig.json',
          impact: 'Type checking and path aliases may be inconsistent or absent.',
          recommendation: 'Add a strict tsconfig.json appropriate for the Next.js version and run tsc --noEmit in CI.',
          effort: 'S', confidence: 'confirmed',
        }
      );
      this.check('clean-code.typescript', 'clean_code', 'fail', 'tsconfig.json missing');
    } else {
      this.check('clean-code.typescript', 'clean_code', 'skip', 'TypeScript not used');
    }

    const eslintFiles = this.paths.filter((p) => baseName(p).startsWith('eslint.config.') || baseName(p).startsWith('.eslintrc'));
    if (eslintFiles.length) {
      this.check('clean-code.lint', 'clean_code', 'pass', `ESLint config: ${eslintFiles[0]}`);
    } else {
      this.add(
        'clean_code', 'medium', 'No ESLint configuration found',
        'The repository has no ESLint flat config or legacy .eslintrc file.',
        {
          location: 'eslint.config.*, .eslintrc.*',
          impact: 'Framework-specific mistakes and accessibility issues are easier to miss.',
          recommendation: 'Add eslint-config-next and run lint in CI; do not rely on editor-only warnings.',
          effort: 'S', confidence: 'confirmed',
        }
      );
      this.check('clean-code.lint', 'clean_code', 'fail', 'No ESLint config');
    }
    if (this.next_major >= 16 && /['"]lint['"]\s*:\s*['"][^'"]*next lint/.test(this.files.get('package.json') || '')) {
      this.add(
        'clean_code', 'low', 'next lint is used with Next.js 16+',
        'Next.js 16 removed the next lint command in favor of the ESLint CLI.',
        {
          location: 'package.json',
          impact: 'The lint script may fail after upgrading.',
          recommendation: 'Replace next lint with eslint . and configure eslint-config-next for the flat config.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }

    const scripts = this.pkg.scripts || {};
    if (!hasKey(scripts, 'typecheck') && !JSON.stringify(scripts).includes('tsc')) {
      this.add(
        'clean_code', 'low', 'No typecheck script',
        'package.json does not define a typecheck script and no script runs tsc.',
        {
          location: 'package.json',
          impact: 'CI may not catch type errors before deployment.',
          recommendation: 'Add "typecheck": "tsc --noEmit" and run it in CI.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    if (!hasKey(scripts, 'test')) {
      this.add(
        'clean_code', 'info', 'No test script',
        'package.json does not define a test script.',
        {
          location: 'package.json',
          impact: 'Regressions are more likely to reach production.',
          recommendation: 'Add at least a smoke test suite and a CI job for critical flows.',
          effort: 'M', confidence: 'confirmed',
        }
      );
    }

    const anyHits = this.grep(String.raw`:\s*any\b|\bas\s+any\b|<any>`, { rels: this.source_files() });
    if (anyHits.length) {
      const severity = anyHits.length > 20 ? 'medium' : 'low';
      this.add(
        'clean_code', severity, 'TypeScript any is used',
        `Found ${anyHits.length} explicit any usage(s). Any disables type checking at that boundary.`,
        {
          evidence: anyHits.slice(0, 8).map(([p, n]) => `${p}:${n}`).join(', '),
          location: `${anyHits[0][0]}:${anyHits[0][1]}`,
          impact: 'Runtime shape errors and weaker editor assistance.',
          recommendation: 'Replace any with unknown plus validation, or a precise domain type.',
          effort: 'M', confidence: 'confirmed',
        }
      );
    }
    const tsIgnore = this.grep('@ts-ignore', { rels: this.source_files() });
    if (tsIgnore.length) {
      this.add(
        'clean_code', 'medium', '@ts-ignore suppresses type errors',
        `Found ${tsIgnore.length} @ts-ignore comment(s). These hide errors instead of resolving them.`,
        {
          evidence: tsIgnore.slice(0, 8).map(([p, n]) => `${p}:${n}`).join(', '),
          location: `${tsIgnore[0][0]}:${tsIgnore[0][1]}`,
          impact: 'Type regressions accumulate silently.',
          recommendation: 'Replace with @ts-expect-error plus a reason, or fix the underlying type.',
          effort: 'M', confidence: 'confirmed',
        }
      );
    }
    const eslintDisables = this.grep('eslint-disable', { rels: this.source_files() });
    if (eslintDisables.length > 5) {
      this.add(
        'clean_code', 'low', 'ESLint disables are common',
        `Found ${eslintDisables.length} eslint-disable comment(s). Frequent suppressions can hide real defects.`,
        {
          evidence: eslintDisables.slice(0, 8).map(([p, n]) => `${p}:${n}`).join(', '),
          location: `${eslintDisables[0][0]}:${eslintDisables[0][1]}`,
          impact: 'Quality and accessibility rules become advisory.',
          recommendation: 'Narrow or remove suppressions; fix the rule violation or configure an intentional exception.',
          effort: 'M', confidence: 'likely',
        }
      );
    }
    const large = [];
    for (const relative of this.source_files()) {
      const lines = this.files.get(relative).split('\n').length;
      if (lines > 500) large.push([relative, lines]);
    }
    for (const [relative, lines] of large.slice(0, 5)) {
      this.add(
        'clean_code', 'low', 'Source file is very large',
        `${relative} has ${lines} lines. Large files usually mix concerns and are harder to review and test.`,
        {
          evidence: `${relative}: ${lines} lines`,
          location: relative,
          impact: 'Higher review cost and more merge conflicts.',
          recommendation: 'Extract cohesive hooks, helpers, or subcomponents; keep one reason to change per module.',
          effort: 'M', confidence: 'confirmed',
        }
      );
    }
    const consoleHits = this.grep(String.raw`\bconsole\.log\s*\(`, { rels: this.source_files() });
    if (consoleHits.length) {
      this.add(
        'clean_code', 'low', 'console.log is present in application code',
        `Found ${consoleHits.length} console.log call(s). Production logs may leak data or add noise.`,
        {
          evidence: consoleHits.slice(0, 8).map(([p, n]) => `${p}:${n}`).join(', '),
          location: `${consoleHits[0][0]}:${consoleHits[0][1]}`,
          impact: 'Data leakage in logs and noisy diagnostics.',
          recommendation: 'Remove debug logs or route structured logs through a server-side logger.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    const todoHits = this.grep(String.raw`\b(?:TODO|FIXME|HACK)\b`, { rels: this.source_files(), flags: 'i' });
    if (todoHits.length) {
      this.add(
        'clean_code', 'info', 'Unresolved TODO/FIXME markers',
        `Found ${todoHits.length} marker(s). They may represent known debt or abandoned work.`,
        {
          evidence: todoHits.slice(0, 8).map(([p, n]) => `${p}:${n}`).join(', '),
          location: `${todoHits[0][0]}:${todoHits[0][1]}`,
          impact: 'Unknown; review whether any marker represents a release blocker.',
          recommendation: 'Convert important markers into tracked issues; remove stale ones.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    const depBlob = JSON.stringify(allDeps).toLowerCase();
    const hasPrettierConfig = this.paths.some((p) => baseName(p).startsWith('.prettier') || baseName(p) === 'prettier.config.js');
    if (!depBlob.includes('prettier') && !hasPrettierConfig) {
      this.add(
        'clean_code', 'low', 'No formatting configuration found',
        'No Prettier configuration or dependency was found.',
        {
          location: '.prettierrc, prettier.config.*',
          impact: 'Inconsistent formatting creates noisy diffs and review friction.',
          recommendation: 'Adopt Prettier (or the formatter already used by the team) and run it in CI.',
          effort: 'S', confidence: 'likely',
        }
      );
    }
    this.check('clean-code.scripts', 'clean_code',
      hasKey(scripts, 'typecheck') ? 'pass' : 'warn',
      hasKey(scripts, 'typecheck') ? 'typecheck script present' : 'No typecheck script');
  }

  _check_seo() {
    const source = this.source_files();
    const appRoot = this.paths.some((p) => p.startsWith('src/app/')) ? 'src/app' : 'app';
    const layoutCandidates = this.paths.filter((p) =>
      [`${appRoot}/layout.tsx`, `${appRoot}/layout.jsx`, `${appRoot}/layout.js`].includes(p)
    );
    let hasMetadata = false;
    for (const relative of layoutCandidates) {
      const text = this.files.get(relative) || '';
      if (/export\s+(?:const\s+metadata|async\s+function\s+generateMetadata|function\s+generateMetadata)/.test(text)) {
        hasMetadata = true;
        if (text.includes('metadataBase')) {
          this.check('seo.metadata-base', 'seo', 'pass', 'metadataBase is configured');
        } else {
          this.add(
            'seo', 'medium', 'metadataBase is not configured',
            'The root metadata does not set metadataBase, so relative Open Graph and canonical URLs may resolve incorrectly.',
            {
              location: relative,
              impact: 'Broken social previews and canonical URLs in some environments.',
              recommendation: 'Set metadataBase to the production origin, ideally from a validated environment variable.',
              effort: 'S', confidence: 'confirmed',
            }
          );
        }
        if (!/\bdescription\s*:/.test(text)) {
          this.add(
            'seo', 'low', 'Root metadata has no description',
            'The root metadata export does not include a description.',
            {
              location: relative,
              impact: 'Search engines and social previews may generate a lower-quality snippet.',
              recommendation: 'Add a concise, page-specific description; override it with generateMetadata on important routes.',
              effort: 'S', confidence: 'confirmed',
            }
          );
        }
        if (!/\b(?:alternates|canonical)\s*:/.test(text)) {
          this.add(
            'seo', 'low', 'No canonical URL strategy in root metadata',
            'No alternates.canonical configuration was found in the root metadata.',
            {
              location: relative,
              impact: 'Duplicate URLs may compete in search results.',
              recommendation: 'Set alternates.canonical per page, especially for filtered or paginated routes.',
              effort: 'M', confidence: 'likely',
            }
          );
        }
        if (!/\b(?:openGraph|twitter)\s*:/.test(text)) {
          this.add(
            'seo', 'low', 'Open Graph/Twitter metadata is missing',
            'The root metadata does not define Open Graph or Twitter card fields.',
            {
              location: relative,
              impact: 'Plain or inconsistent link previews when shared.',
              recommendation: 'Add openGraph and twitter metadata with title, description, and a 1200x630 image.',
              effort: 'S', confidence: 'confirmed',
            }
          );
        }
      }
    }
    if (!hasMetadata) {
      this.add(
        'seo', 'high', 'No root metadata or generateMetadata export found',
        'App Router SEO requires metadata or generateMetadata in the root layout/page.',
        {
          location: `${appRoot}/layout.*`,
          impact: 'Search engines and social platforms receive weak or missing page metadata.',
          recommendation: 'Add a root metadata export with title, description, metadataBase, Open Graph, and robots defaults.',
          effort: 'M', confidence: 'confirmed',
        }
      );
    }
    this.check('seo.metadata', 'seo', hasMetadata ? 'pass' : 'fail',
      hasMetadata ? 'Root metadata found' : 'Root metadata missing');

    const joinedLayouts = layoutCandidates.map((p) => this.files.get(p) || '').join('\n');
    if (!/<html[^>]*\blang\s*=/i.test(joinedLayouts)) {
      this.add(
        'seo', 'medium', 'Root <html> has no lang attribute',
        'The root layout does not set a lang attribute on <html>.',
        {
          location: `${appRoot}/layout.*`,
          impact: 'Screen readers and search engines cannot reliably determine the page language.',
          recommendation: "Set lang to the primary locale, for example <html lang='en'>.",
          effort: 'S', confidence: 'confirmed',
        }
      );
    }

    const sitemapFiles = this.paths.filter((p) => ['sitemap.ts', 'sitemap.js', 'sitemap.xml'].includes(baseName(p)));
    if (sitemapFiles.length) {
      this.check('seo.sitemap', 'seo', 'pass', `Sitemap: ${sitemapFiles[0]}`);
    } else {
      this.add(
        'seo', 'medium', 'No sitemap found',
        'No App Router sitemap route or public sitemap.xml was found.',
        {
          location: 'app/sitemap.*, public/sitemap.xml',
          impact: 'Crawlers may discover important pages more slowly.',
          recommendation: 'Generate a sitemap from the canonical route list and reference it from robots.txt.',
          effort: 'S', confidence: 'confirmed',
        }
      );
      this.check('seo.sitemap', 'seo', 'fail', 'No sitemap');
    }
    const robotsFiles = this.paths.filter((p) => ['robots.ts', 'robots.js', 'robots.txt'].includes(baseName(p)));
    if (robotsFiles.length) {
      this.check('seo.robots', 'seo', 'pass', `Robots: ${robotsFiles[0]}`);
    } else {
      this.add(
        'seo', 'low', 'No robots.txt/robots route found',
        'No App Router robots route or public robots.txt was found.',
        {
          location: 'app/robots.*, public/robots.txt',
          impact: 'Crawl directives are implicit and sitemap discovery is weaker.',
          recommendation: 'Add a robots route with explicit allow/disallow rules and a sitemap URL.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }

    const dynamicPages = source.filter((p) =>
      /\[[^\]]+\]/.test(p) && ['page.tsx', 'page.jsx', 'page.js'].includes(baseName(p))
    );
    const missingMeta = dynamicPages.filter((p) => !/generateMetadata|export\s+const\s+metadata/.test(this.files.get(p)));
    if (missingMeta.length) {
      this.add(
        'seo', 'medium', 'Dynamic routes do not define per-page metadata',
        'Dynamic App Router pages without generateMetadata may inherit generic root metadata.',
        {
          evidence: missingMeta.slice(0, 5).join(', '),
          location: missingMeta[0],
          impact: 'Duplicate titles/descriptions and weaker search snippets for many URLs.',
          recommendation: 'Add generateMetadata that derives title, description, canonical, and Open Graph data from the route data.',
          effort: 'M', confidence: 'confirmed',
        }
      );
    }
    if (!this.paths.some((p) => ['not-found.tsx', 'not-found.jsx', 'not-found.js'].includes(baseName(p)))) {
      this.add(
        'seo', 'low', 'No not-found page found',
        'The App Router has no not-found.tsx boundary.',
        {
          location: `${appRoot}/not-found.*`,
          impact: 'Unknown URLs may show a generic or incorrect page.',
          recommendation: 'Add a useful 404 page with navigation back to primary content.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
  }

  _check_accessibility() {
    const source = this.source_files();
    let findings = 0;
    const imageMissingAlt = [];
    for (const relative of source) {
      const text = this.files.get(relative);
      for (const match of text.matchAll(/<img\b[^>]*>/gs)) {
        const tag = match[0];
        if (!/\balt\s*=/.test(tag)) {
          imageMissingAlt.push(`${relative}:${line_number(text, match.index)}`);
        }
      }
      for (const match of text.matchAll(/<(?:div|span)\b[^>]*\bonClick\s*=/g)) {
        const tag = match[0];
        if (!/\b(?:role|onKeyDown|onKeyUp|tabIndex)\s*=/.test(tag)) {
          findings += 1;
          this.add(
            'accessibility', 'medium', 'Clickable div/span has no keyboard semantics',
            'A non-interactive element has an onClick handler but no role, tabIndex, or key handler.',
            {
              evidence: `${relative}:${line_number(text, match.index)}`,
              location: `${relative}:${line_number(text, match.index)}`,
              impact: 'Keyboard and screen-reader users cannot activate the control.',
              recommendation: 'Use a <button> or <a>; if a div is unavoidable, add role, tabIndex=0, and Enter/Space handling.',
              effort: 'S', confidence: 'confirmed',
            }
          );
        }
      }
      for (const match of text.matchAll(/tabIndex\s*=\s*\{?['"]?([1-9]\d*)/g)) {
        findings += 1;
        this.add(
          'accessibility', 'medium', 'Positive tabIndex disrupts focus order',
          'A positive tabIndex value overrides the natural document focus order.',
          {
            evidence: `${relative}:${line_number(text, match.index)}`,
            location: `${relative}:${line_number(text, match.index)}`,
            impact: 'Keyboard navigation becomes unpredictable.',
            recommendation: 'Use tabIndex=0 only when needed and rely on DOM order for sequencing.',
            effort: 'S', confidence: 'confirmed',
          }
        );
      }
      for (const match of text.matchAll(/<button\b[^>]*>\s*<\/button>/g)) {
        findings += 1;
        this.add(
          'accessibility', 'medium', 'Empty button has no accessible name',
          'A button element has no text content or visible label.',
          {
            evidence: `${relative}:${line_number(text, match.index)}`,
            location: `${relative}:${line_number(text, match.index)}`,
            impact: "Screen readers announce only 'button'.",
            recommendation: 'Add visible text or an aria-label that describes the action.',
            effort: 'S', confidence: 'confirmed',
          }
        );
      }
      for (const match of text.matchAll(/<a\b(?![^>]*\bhref\s*=)[^>]*>/g)) {
        findings += 1;
        this.add(
          'accessibility', 'medium', 'Anchor has no href',
          'An <a> element without href is not a link and is not keyboard-focusable by default.',
          {
            evidence: `${relative}:${line_number(text, match.index)}`,
            location: `${relative}:${line_number(text, match.index)}`,
            impact: 'Broken navigation for keyboard and assistive-technology users.',
            recommendation: 'Add a valid href, or use a button if the control performs an action.',
            effort: 'S', confidence: 'confirmed',
          }
        );
      }
      for (const match of text.matchAll(/<input\b[^>]*>/gs)) {
        const tag = match[0];
        if (!/\b(?:id|aria-label|aria-labelledby)\s*=/.test(tag)) {
          if (!/<label\b[^>]*>/.test(text)) {
            findings += 1;
            this.add(
              'accessibility', 'medium', 'Input has no visible or programmatic label',
              'An input has no id, aria-label, aria-labelledby, or nearby label element.',
              {
                evidence: `${relative}:${line_number(text, match.index)}`,
                location: `${relative}:${line_number(text, match.index)}`,
                impact: 'Screen-reader users cannot tell what the field is for.',
                recommendation: 'Associate a <label htmlFor> with the input id, or add an accessible name.',
                effort: 'S', confidence: 'likely',
              }
            );
          }
        }
      }
      for (const match of text.matchAll(/aria-hidden\s*=\s*['"]true['"][^>]*>(?:\s*<(?:button|a|input))/g)) {
        findings += 1;
        this.add(
          'accessibility', 'medium', 'Focusable element is hidden from assistive technology',
          "aria-hidden='true' is applied to a container that appears to include a focusable element.",
          {
            evidence: `${relative}:${line_number(text, match.index)}`,
            location: `${relative}:${line_number(text, match.index)}`,
            impact: 'Keyboard users can focus an element that screen readers cannot announce.',
            recommendation: 'Remove aria-hidden from the focusable subtree or remove it from the tab order with inert/disabled.',
            effort: 'S', confidence: 'needs-review',
          }
        );
      }
    }
    if (imageMissingAlt.length) {
      findings += 1;
      this.add(
        'accessibility', 'high', 'Images are missing alt attributes',
        `Found ${imageMissingAlt.length} <img> element(s) without alt. Decorative images should use alt='' explicitly.`,
        {
          evidence: imageMissingAlt.slice(0, 8).join(', '),
          location: imageMissingAlt[0],
          impact: 'Screen readers announce nothing useful, and broken images lose their fallback text.',
          recommendation: "Add meaningful alt text for informative images and alt='' for purely decorative images.",
          effort: 'S', confidence: 'confirmed',
        }
      );
    }

    const layoutText = this.paths
      .filter((p) => baseName(p).startsWith('layout.'))
      .map((p) => this.files.get(p) || '')
      .join('\n');
    if (!/<html[^>]*\blang\s*=/i.test(layoutText)) {
      this.add(
        'accessibility', 'medium', 'Document language is missing',
        'The root layout does not declare a lang attribute on <html>.',
        {
          location: 'app/layout.*',
          impact: 'Screen readers may pronounce content with the wrong language rules.',
          recommendation: "Set lang to the page's primary language.",
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    const allFilesText = [...this.files.values()].join('\n');
    if (/user-scalable\s*=\s*['"]?no|maximum-scale\s*=\s*['"]?1(?:[^0-9]|$)/i.test(allFilesText)) {
      this.add(
        'accessibility', 'high', 'Viewport prevents zooming',
        'The viewport meta tag disables or limits user scaling.',
        {
          location: 'app/layout.* or metadata viewport',
          impact: 'Low-vision users cannot zoom text, a WCAG failure.',
          recommendation: 'Remove user-scalable=no and maximum-scale=1; allow at least 5x zoom.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    const cssPaths = this.paths.filter((p) => p.endsWith('.css') || p.endsWith('.scss'));
    const outline = this.grep(String.raw`outline\s*:\s*(?:none|0)\b`, { rels: cssPaths });
    if (outline.length && !this.grep(':focus-visible', { rels: cssPaths }).length) {
      this.add(
        'accessibility', 'medium', 'Focus outlines are removed without a replacement',
        'CSS removes outline without a :focus-visible replacement.',
        {
          evidence: outline.slice(0, 5).map(([p, n]) => `${p}:${n}`).join(', '),
          location: `${outline[0][0]}:${outline[0][1]}`,
          impact: 'Keyboard users cannot see where focus is.',
          recommendation: 'Provide a visible :focus-visible style; never remove focus indication without an accessible replacement.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    const blank = this.grep(String.raw`target\s*=\s*['\"]_blank['\"]`, { rels: source });
    for (const [relative, line, textLine] of blank) {
      if (!/rel\s*=\s*['"][^'"]*noopener/.test(textLine)) {
        this.add(
          'accessibility', 'low', 'target=_blank is missing rel=noopener',
          "A new-tab link does not declare rel='noopener noreferrer'.",
          {
            evidence: `${relative}:${line}`,
            location: `${relative}:${line}`,
            impact: 'The new page can access window.opener in some browsers and reverse-tabnabbing is possible.',
            recommendation: "Add rel='noopener noreferrer' to external new-tab links.",
            effort: 'S', confidence: 'confirmed',
          }
        );
      }
    }
    this.check('accessibility.semantics', 'accessibility', findings ? 'warn' : 'pass',
      findings ? `${findings} semantic issue group(s)` : 'No obvious semantic issues');
  }

  _check_infrastructure() {
    const dockerfiles = this.paths.filter((p) => baseName(p).startsWith('Dockerfile'));
    if (dockerfiles.length) {
      this.check('infra.docker', 'infrastructure', 'pass', `Dockerfile: ${dockerfiles[0]}`);
      for (const relative of dockerfiles) {
        const text = this.files.get(relative);
        if (!/^\s*USER\s+(?!root\b)\S+/m.test(text)) {
          this.add(
            'infrastructure', 'high', 'Container runs as root',
            'The Dockerfile does not switch to a non-root USER.',
            {
              evidence: `${relative}: no non-root USER instruction`,
              location: relative,
              impact: 'A process compromise has root privileges inside the container and can ease container escape or file tampering.',
              recommendation: 'Create a non-root user and switch to it before CMD; ensure file ownership is correct.',
              effort: 'S', confidence: 'confirmed',
            }
          );
        }
        if (/\bnpm\s+install\b/.test(text) && !/\bnpm\s+ci\b/.test(text)) {
          this.add(
            'infrastructure', 'medium', 'Dockerfile uses npm install instead of npm ci',
            'npm install can update the lockfile and produce non-reproducible builds.',
            {
              evidence: _snippet(text, String.raw`npm\s+install[^\n]*`),
              location: relative,
              impact: 'Different dependency trees between builds and production.',
              recommendation: 'Use npm ci (or the equivalent frozen-lockfile command for the chosen package manager).',
              effort: 'S', confidence: 'confirmed',
            }
          );
        }
        if (text.split('FROM ').length - 1 < 2) {
          this.add(
            'infrastructure', 'medium', 'Dockerfile is not multi-stage',
            'A single-stage build often ships build tools and dev dependencies to production.',
            {
              location: relative,
              impact: 'Larger image, larger attack surface, and slower cold starts.',
              recommendation: 'Use a builder stage and a minimal runtime stage; copy only the standalone output and static assets.',
              effort: 'M', confidence: 'confirmed',
            }
          );
        }
        if (!/NODE_ENV\s*=\s*production/.test(text)) {
          this.add(
            'infrastructure', 'medium', 'NODE_ENV=production is not set in the image',
            'The Dockerfile does not set NODE_ENV=production.',
            {
              location: relative,
              impact: 'Production dependency and framework optimizations may not activate.',
              recommendation: 'Set ENV NODE_ENV=production in the runtime stage.',
              effort: 'S', confidence: 'confirmed',
            }
          );
        }
        const buildSecret = new RegExp(
          String.raw`^\s*(?:ARG|ENV)\s+(?!NEXT_PUBLIC_)[A-Z0-9_]*` + SENSITIVE_ENV_NAME + String.raw`[A-Z0-9_]*`,
          'mi'
        ).exec(text);
        if (buildSecret) {
          this.add(
            'infrastructure', 'high', 'Dockerfile declares secret-like build arguments',
            'A build ARG or ENV name looks like a secret. Build arguments are visible in image history.',
            {
              evidence: buildSecret[0].trim().slice(0, 160),
              location: relative,
              impact: 'Credentials can be extracted from the image or CI logs.',
              recommendation: 'Use BuildKit secrets or runtime environment injection; never bake secrets into layers.',
              effort: 'M', confidence: 'confirmed',
            }
          );
        }
        if (!/HEALTHCHECK/.test(text)) {
          this.add(
            'infrastructure', 'low', 'Dockerfile has no HEALTHCHECK',
            'The image does not define a health check.',
            {
              location: relative,
              impact: 'Orchestrators cannot distinguish a running process from a healthy application.',
              recommendation: 'Add a lightweight HEALTHCHECK against a health endpoint.',
              effort: 'S', confidence: 'likely',
            }
          );
        }
        if (!this.next_config.includes("output: 'standalone'") && !this.next_config.includes('output: "standalone"')) {
          this.add(
            'infrastructure', 'info', 'Next.js standalone output is not enabled for Docker',
            "Docker is present but next.config does not enable output: 'standalone'.",
            {
              location: 'next.config.*',
              impact: 'The runtime image may include unnecessary node_modules and source.',
              recommendation: "Enable output: 'standalone' and copy .next/standalone plus .next/static and public into the runtime stage.",
              effort: 'S', confidence: 'likely',
            }
          );
        }
      }
    } else {
      this.check('infra.docker', 'infrastructure', 'skip', 'No Dockerfile detected');
      this.audit.limit('No Dockerfile was found; container-specific checks were skipped.');
    }

    if (!this.paths.some((p) => baseName(p) === '.dockerignore')) {
      if (dockerfiles.length) {
        this.add(
          'infrastructure', 'medium', 'No .dockerignore found',
          'The Docker build context is not filtered.',
          {
            location: '.dockerignore',
            impact: 'Secrets, node_modules, .next, and local files may be sent to the daemon or copied into the image.',
            recommendation: 'Add .dockerignore for .git, .env*, node_modules, .next, coverage, and local artifacts.',
            effort: 'S', confidence: 'confirmed',
          }
        );
      }
    }

    const workflows = this.paths.filter((p) => p.startsWith('.github/workflows/') && (p.endsWith('.yml') || p.endsWith('.yaml')));
    if (workflows.length) {
      this.check('infra.ci', 'infrastructure', 'pass', `${workflows.length} GitHub workflow(s)`);
      const workflowText = workflows.map((p) => this.files.get(p)).join('\n');
      if (/pull_request_target\s*:/.test(workflowText) && /actions\/checkout/.test(workflowText)) {
        this.add(
          'infrastructure', 'high', 'pull_request_target checks out untrusted code',
          'A pull_request_target workflow uses actions/checkout. If it checks out the PR head, a fork can execute code with repository secrets.',
          {
            evidence: 'pull_request_target + actions/checkout',
            location: '.github/workflows/',
            impact: 'Secret exfiltration or repository compromise from a malicious pull request.',
            recommendation: 'Use pull_request for untrusted code, or check out the base branch and never expose secrets to fork code.',
            effort: 'M', confidence: 'needs-review',
          }
        );
      }
      if (/echo\s+.*\$\{\{\s*secrets\./.test(workflowText)) {
        this.add(
          'infrastructure', 'critical', 'CI workflow echoes a secret',
          'A workflow prints a GitHub secret to logs.',
          {
            evidence: 'echo with ${{ secrets.* }}',
            location: '.github/workflows/',
            impact: 'Anyone with log access can read the credential.',
            recommendation: 'Remove the echo, mask derived values, and rotate any exposed secret.',
            effort: 'S', confidence: 'confirmed',
          }
        );
      }
      if (/permissions\s*:\s*write-all/.test(workflowText)) {
        this.add(
          'infrastructure', 'medium', 'CI workflow requests write-all permissions',
          'A workflow grants write-all GITHUB_TOKEN permissions.',
          {
            location: '.github/workflows/',
            impact: 'A compromised action can modify the repository or releases.',
            recommendation: 'Set least-privilege permissions per job (contents: read, packages: write only when needed).',
            effort: 'S', confidence: 'confirmed',
          }
        );
      }
      if (!/\b(?:npm\s+(?:run\s+)?(?:lint|test|typecheck)|pnpm\s+(?:lint|test|typecheck)|yarn\s+(?:lint|test|typecheck))/.test(workflowText)) {
        this.add(
          'infrastructure', 'low', 'CI does not visibly run lint/test/typecheck',
          'No common quality command was found in the GitHub workflows.',
          {
            location: '.github/workflows/',
            impact: 'Regressions can merge without automated checks.',
            recommendation: 'Add lint, typecheck, test, and build jobs required for merge.',
            effort: 'M', confidence: 'needs-review',
          }
        );
      }
    } else {
      this.check('infra.ci', 'infrastructure', 'skip', 'No GitHub Actions workflows detected');
      this.audit.limit('No GitHub Actions workflows were found; CI checks were skipped.');
    }

    const lockfiles = Object.keys(LOCKFILES).filter((name) => this.paths.includes(name));
    if (!lockfiles.length) {
      this.add(
        'infrastructure', 'high', 'No dependency lockfile found',
        'No package-lock.json, pnpm-lock.yaml, yarn.lock, or bun lockfile was found.',
        {
          location: 'package-lock.json / pnpm-lock.yaml / yarn.lock / bun.lock',
          impact: 'Dependency resolution is not reproducible, so a build can silently pull a different or compromised version.',
          recommendation: 'Commit the lockfile for the chosen package manager and use frozen/ci installs in CI and Docker.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    } else if (lockfiles.length > 1) {
      this.add(
        'infrastructure', 'medium', 'Multiple package manager lockfiles are present',
        'More than one lockfile was found, so different tools may resolve different dependency trees.',
        {
          evidence: lockfiles.join(', '),
          location: lockfiles.join(', '),
          impact: 'Non-reproducible builds and inconsistent security posture.',
          recommendation: 'Choose one package manager, remove the other lockfiles, and document it in packageManager.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    } else {
      this.check('infra.lockfile', 'infrastructure', 'pass', `Lockfile: ${lockfiles[0]}`);
    }

    if (!hasKey(this.pkg, 'packageManager')) {
      this.add(
        'infrastructure', 'low', 'packageManager field is missing',
        'package.json does not pin the package manager and version.',
        {
          location: 'package.json',
          impact: 'CI and local installs may use different package manager versions.',
          recommendation: 'Add a packageManager field such as npm@10.9.0 and enable Corepack where appropriate.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
  }

  _run_npm_audit() {
    if (!this.paths.includes('package-lock.json')) {
      this.check('deps.audit', 'security', 'skip', 'npm audit requires package-lock.json');
      this.audit.limit('Dependency audit skipped: no package-lock.json (npm audit was not run for pnpm/yarn/bun).');
      return;
    }
    const npm = which('npm');
    if (!npm) {
      this.check('deps.audit', 'security', 'skip', 'npm is not installed');
      this.audit.limit('Dependency audit skipped: npm is not available in PATH.');
      return;
    }
    let result;
    try {
      result = spawnSync(npm, ['audit', '--json', '--omit=dev'], { cwd: String(this.root), timeout: 120000 });
    } catch (exc) {
      const message = exc && exc.message ? exc.message : String(exc);
      this.check('deps.audit', 'security', 'skip', `npm audit failed: ${message}`);
      this.audit.limit(`Dependency audit did not complete: ${message}`);
      return;
    }
    if (result.error || result.status === null) {
      const message = result.error ? String(result.error.message || result.error) : 'npm audit timed out';
      this.check('deps.audit', 'security', 'skip', `npm audit failed: ${message}`);
      this.audit.limit(`Dependency audit did not complete: ${message}`);
      return;
    }
    let data;
    try {
      data = JSON.parse(result.stdout && result.stdout.length ? result.stdout.toString('utf8') : '{}');
    } catch {
      this.check('deps.audit', 'security', 'skip', 'npm audit returned non-JSON output');
      this.audit.limit('Dependency audit returned unparseable output (possibly an npm registry or network error).');
      return;
    }
    const vulnerabilities = data.vulnerabilities && typeof data.vulnerabilities === 'object' ? data.vulnerabilities : {};
    const vulnNames = Object.keys(vulnerabilities);
    if (!vulnNames.length) {
      this.check('deps.audit', 'security', 'pass', 'npm audit found no production vulnerabilities');
      return;
    }
    let count = 0;
    for (const name of vulnNames) {
      if (count >= 25) {
        this.audit.limit('Dependency findings were capped at 25; review the full npm audit output.');
        break;
      }
      count += 1;
      const info = vulnerabilities[name] || {};
      let severity = String(info.severity || 'medium').toLowerCase();
      severity = ({ moderate: 'medium', critical: 'critical', high: 'high', low: 'low', info: 'info' })[severity] || 'medium';
      const via = info.via || [];
      const titles = [];
      for (const item of via) {
        if (item && typeof item === 'object') titles.push(String(item.title || item.name || 'advisory'));
        else if (item) titles.push(String(item));
      }
      const fix = info.fixAvailable;
      const fixText = fix ? 'A fix is available.' : 'No automatic fix is available; upgrade or replace the dependency.';
      this.add(
        'security', severity, `Vulnerable dependency: ${name}`,
        'npm audit reports a production dependency vulnerability.',
        {
          evidence: titles.slice(0, 3).join('; ').slice(0, 500),
          location: 'package.json',
          impact: 'Depends on the advisory; may include data exposure, denial of service, or code execution.',
          recommendation: `Review the advisory and upgrade ${name} to a patched range. ${fixText}`,
          effort: 'M', confidence: 'confirmed', prefix: 'DEPS',
        }
      );
    }
    this.check('deps.audit', 'security', 'fail', `${vulnNames.length} vulnerable package(s)`);
  }
}

function _major(version) {
  const match = /(\d+)/.exec(String(version || ''));
  return match ? parseInt(match[1], 10) : 0;
}

function _snippet(text, pattern, limit = 240) {
  const match = new RegExp(pattern, 'is').exec(text);
  if (!match) return '';
  return match[0].replace(/\n/g, ' ').trim().slice(0, limit);
}

const SCRIPT_CSP_DIRECTIVES = new Set([
  'default-src', 'script-src', 'object-src', 'frame-src', 'child-src', 'worker-src',
]);

function _csp_bare_wildcard_directives(csp) {
  const directives = [];
  for (const part of csp.split(';')) {
    const tokens = part.trim().split(/\s+/).filter((t) => t !== '');
    if (!tokens.length) continue;
    if (tokens.slice(1).includes('*')) directives.push(tokens[0].toLowerCase());
  }
  return directives;
}

function _csp_bare_wildcard(csp) {
  return _csp_bare_wildcard_directives(csp).length > 0;
}

function _block(text, key) {
  const index = text.indexOf(key);
  if (index < 0) return '';
  const start = text.indexOf('{', index);
  if (start < 0) return '';
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let position = start; position < text.length; position++) {
    const char = text[position];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === "'" || char === '"' || char === '`') quote = char;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, position + 1);
    }
  }
  return text.slice(start);
}

function _command_version(command) {
  const executable = which(command[0]);
  if (!executable) return 'not found';
  let result;
  try {
    result = spawnSync(executable, command.slice(1), { timeout: 8000 });
  } catch {
    return 'unknown';
  }
  const output = String(result.stdout || result.stderr || '').trim();
  const lines = splitLines(output);
  if (!lines.length || !lines[0]) return 'unknown';
  return lines[0].slice(0, 80);
}

class PageParser {
  constructor() {
    this.html_attrs = {};
    this.title_parts = [];
    this.h1_parts = [];
    this.h1_count = 0;
    this.meta = [];
    this.links = [];
    this.scripts = [];
    this.images = [];
    this.anchors = [];
    this.buttons = [];
    this.inputs = [];
    this.labels = [];
    this.videos = [];
    this.tracks = [];
    this.iframes = [];
    this.script_inline_bytes = 0;
    this._in_title = false;
    this._in_h1 = false;
    this._in_script = false;
    this._script_raw = false;
  }

  handle_starttag(tag, attrs) {
    tag = tag.toLowerCase();
    const values = {};
    for (const [key, value] of attrs) values[key.toLowerCase()] = value || '';
    if (tag === 'html') this.html_attrs = values;
    else if (tag === 'title') this._in_title = true;
    else if (tag === 'h1') {
      this._in_h1 = true;
      this.h1_count += 1;
    } else if (tag === 'script') {
      this._in_script = true;
      this.scripts.push(values);
    } else if (tag === 'meta') this.meta.push(values);
    else if (tag === 'link') this.links.push(values);
    else if (tag === 'img') this.images.push(values);
    else if (tag === 'a') this.anchors.push(values);
    else if (tag === 'button') this.buttons.push(values);
    else if (tag === 'input') this.inputs.push(values);
    else if (tag === 'label') this.labels.push(values);
    else if (tag === 'video') this.videos.push(values);
    else if (tag === 'track') this.tracks.push(values);
    else if (tag === 'iframe') this.iframes.push(values);
  }

  handle_startendtag(tag, attrs) {
    this.handle_starttag(tag, attrs);
    const lower = tag.toLowerCase();
    if (lower === 'script' || lower === 'title' || lower === 'h1') this.handle_endtag(lower);
  }

  handle_endtag(tag) {
    tag = tag.toLowerCase();
    if (tag === 'title') this._in_title = false;
    else if (tag === 'h1') this._in_h1 = false;
    else if (tag === 'script') this._in_script = false;
  }

  handle_data(data) {
    if (this._in_title) this.title_parts.push(data);
    if (this._in_h1) this.h1_parts.push(data);
    if (this._in_script) this.script_inline_bytes += Buffer.byteLength(data, 'utf8');
  }

  feed(html) {
    const n = html.length;
    let i = 0;
    const closeScriptRe = /<\/\s*script/gi;
    while (i < n) {
      if (this._script_raw) {
        closeScriptRe.lastIndex = i;
        const m = closeScriptRe.exec(html);
        if (!m) {
          this.handle_data(html.slice(i));
          i = n;
          break;
        }
        if (m.index > i) this.handle_data(html.slice(i, m.index));
        i = m.index;
        this._script_raw = false;
        continue;
      }
      const lt = html.indexOf('<', i);
      if (lt === -1) {
        this.handle_data(html.slice(i));
        break;
      }
      if (lt > i) this.handle_data(html.slice(i, lt));
      i = lt;
      const c1 = html.charAt(i + 1);
      if (c1 === '!' && html.startsWith('<!--', i)) {
        const end = html.indexOf('-->', i + 4);
        i = end === -1 ? n : end + 3;
        continue;
      }
      if (c1 === '!' || c1 === '?') {
        const end = html.indexOf('>', i + 2);
        i = end === -1 ? n : end + 1;
        continue;
      }
      if (c1 === '/') {
        const gt = html.indexOf('>', i + 2);
        if (gt === -1) {
          i = n;
          break;
        }
        const rawName = /^[a-zA-Z][^\s/>]*/.exec(html.slice(i + 2, gt).trim());
        if (rawName) {
          const endName = rawName[0].toLowerCase();
          this.handle_endtag(endName);
          if (this._in_script && endName !== 'script') this._script_raw = true;
        }
        i = gt + 1;
        continue;
      }
      if (!/[a-zA-Z]/.test(c1)) {
        this.handle_data('<');
        i += 1;
        continue;
      }
      let j = i + 1;
      while (j < n && /[^\s/>]/.test(html.charAt(j))) j++;
      const tag = html.slice(i + 1, j).toLowerCase();
      const attrs = [];
      let selfClosing = false;
      let done = false;
      while (j < n && !done) {
        while (j < n) {
          const ch = html.charAt(j);
          if (/\s/.test(ch)) j++;
          else if (ch === '/' && html.charAt(j + 1) !== '>') j++;
          else break;
        }
        if (j >= n) break;
        const ch = html.charAt(j);
        if (ch === '>') {
          j += 1;
          done = true;
          break;
        }
        if (ch === '/' && html.charAt(j + 1) === '>') {
          selfClosing = true;
          j += 2;
          done = true;
          break;
        }
        let k = j;
        while (k < n && /[^\s/=>]/.test(html.charAt(k))) k++;
        if (k === j) {
          j += 1;
          continue;
        }
        const attrName = html.slice(j, k);
        j = k;
        let m2 = j;
        while (m2 < n && /\s/.test(html.charAt(m2))) m2++;
        if (m2 < n && html.charAt(m2) === '=') {
          m2 += 1;
          while (m2 < n && /\s/.test(html.charAt(m2))) m2++;
          let value;
          if (m2 < n && (html.charAt(m2) === '"' || html.charAt(m2) === "'")) {
            const quote = html.charAt(m2);
            const endQ = html.indexOf(quote, m2 + 1);
            if (endQ === -1) {
              value = html.slice(m2 + 1);
              j = n;
            } else {
              value = html.slice(m2 + 1, endQ);
              j = endQ + 1;
            }
          } else {
            let e = m2;
            while (e < n && !/[\s>]/.test(html.charAt(e))) e++;
            value = html.slice(m2, e);
            j = e;
          }
          attrs.push([attrName, decodeEntities(value)]);
        } else {
          attrs.push([attrName, null]);
        }
      }
      i = j;
      if (selfClosing) {
        this.handle_startendtag(tag, attrs);
      } else {
        this.handle_starttag(tag, attrs);
        if (tag === 'script') this._script_raw = true;
      }
    }
  }

  close() {}
}

async function fetch_url(url, { timeout = 20, max_bytes = 5000000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout * 1000);
  const started = performance.now();
  try {
    let status = 0;
    let headers = {};
    let setCookies = [];
    let body = Buffer.alloc(0);
    let finalUrl = url;
    let error = '';
    let response;
    try {
      response = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': 'NextjsNextscope/0.1 (+https://github.com/nextscope)',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Encoding': 'gzip, deflate',
        },
      });
    } catch (exc) {
      const elapsed = (performance.now() - started) / 1000;
      return {
        status: 0,
        final_url: url,
        headers: {},
        set_cookies: [],
        body: Buffer.alloc(0),
        elapsed,
        error: String((exc && exc.message) || exc),
        truncated: false,
        content_encoding: '',
      };
    }
    status = response.status;
    finalUrl = response.url || url;
    headers = {};
    for (const [key, value] of response.headers.entries()) headers[key.toLowerCase()] = value;
    if (typeof response.headers.getSetCookie === 'function') {
      setCookies = response.headers.getSetCookie();
    } else {
      const sc = headers['set-cookie'];
      setCookies = sc ? [sc] : [];
    }
    const raw = Buffer.from(await response.arrayBuffer());
    const truncated = raw.length > max_bytes;
    body = truncated ? raw.slice(0, max_bytes) : raw;
    if (status >= 400) error = `HTTP ${status}`;
    const elapsed = (performance.now() - started) / 1000;
    return {
      status,
      final_url: finalUrl,
      headers,
      set_cookies: setCookies,
      body,
      elapsed,
      error,
      truncated,
      content_encoding: (headers['content-encoding'] || '').toLowerCase(),
    };
  } finally {
    clearTimeout(timer);
  }
}

class UrlScanner {
  constructor(url, audit, { timeout = 20, probe = false, lighthouse = false, meta = true } = {}) {
    this.url = url;
    this.audit = audit;
    this.timeout = timeout;
    this.probe = probe;
    this.lighthouse = lighthouse;
    this.meta = meta;
    this.response = {};
    this.html = '';
    this.parser = new PageParser();
  }

  add(domain, severity, title, description, options) {
    return this.audit.add(domain, severity, title, description, options);
  }

  check(checkId, domain, status, detail) {
    return this.audit.check(checkId, domain, status, detail);
  }

  async run() {
    this.response = await fetch_url(this.url, { timeout: this.timeout });
    const status = this.response.status;
    const finalUrl = this.response.final_url;
    const headers = this.response.headers;
    Object.assign(this.audit.target, {
      mode: 'url',
      url: this.url,
      final_url: finalUrl,
      status,
    });
    if (this.response.error && !status) {
      this.add(
        'security', 'high', 'Target could not be reached',
        'The URL request failed before an HTTP response was received.',
        {
          evidence: String(this.response.error).slice(0, 300),
          location: this.url,
          impact: 'No runtime evidence could be collected.',
          recommendation: 'Verify DNS, TLS, firewall rules, and that the target allows a normal browser-like GET.',
          effort: 'S', confidence: 'confirmed',
        }
      );
      this.check('url.reachable', 'security', 'fail', 'Target unreachable');
      this.audit.limit('The URL could not be reached; only metadata about the failure is available.');
      return;
    }
    this.check('url.reachable', 'security', status < 400 ? 'pass' : 'fail', `HTTP ${status}`);
    if (status >= 400) {
      this.add(
        'seo', 'high', 'Root URL returns an error status',
        `The root document returned HTTP ${status}.`,
        {
          evidence: `GET ${finalUrl} → ${status}`,
          location: this.url,
          impact: 'Users and crawlers cannot load the site reliably.',
          recommendation: 'Fix the route or authentication gate so the public root returns a successful HTML response.',
          effort: 'M', confidence: 'confirmed',
        }
      );
    }
    if (status >= 500) {
      this.add(
        'infrastructure', 'critical', 'Server error on the root document',
        'The deployed site returned a 5xx response for the audited URL.',
        {
          evidence: `HTTP ${status}`,
          location: this.url,
          impact: 'Users see an error page and conversion is lost.',
          recommendation: 'Inspect server logs and the deployment health check immediately.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    if (urlScheme(finalUrl) === 'http') {
      this.add(
        'security', 'high', 'Site is served over plain HTTP',
        'The final URL uses http:// rather than https://.',
        {
          location: finalUrl,
          impact: 'Traffic can be intercepted or modified.',
          recommendation: 'Redirect all HTTP traffic to HTTPS and enable HSTS.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    const contentType = headers['content-type'] || '';
    if (!contentType.toLowerCase().includes('html') && status < 400) {
      this.audit.limit(`Response content-type is ${contentType || 'unknown'}, not HTML; document checks were limited.`);
    }
    this.html = this.response.body.toString('utf8');
    try {
      this.parser.feed(this.html);
    } catch (exc) {
      this.audit.limit(`HTML parsing stopped early: ${exc && exc.message ? exc.message : exc}`);
    }
    this._check_next_detection();
    this._check_headers();
    this._check_cookies();
    this._check_document();
    this._check_performance();
    this._check_accessibility();
    this._check_seo();
    if (this.meta) {
      await this._check_robots_and_sitemap();
    } else {
      this.check('url.meta', 'seo', 'skip', 'robots/sitemap checks disabled');
    }
    if (this.probe) {
      await this._check_common_exposures();
    } else {
      this.check('url.probe', 'security', 'skip', 'Safe exposure probes not requested');
      this.audit.limit('Well-known exposure probes were not run; use --probe only on an authorized target.');
    }
    if (this.lighthouse) {
      this._run_lighthouse();
    } else {
      this.check('url.lighthouse', 'performance', 'skip', 'Lighthouse not requested');
      this.audit.limit('Lighthouse was not run; Core Web Vitals field/lab data is missing. Use --lighthouse for lab metrics.');
    }
    this.audit.limit('A black-box URL scan cannot inspect source, Server Actions, authentication logic, or build configuration.');
    this.audit.limit('Only the root document and optional well-known files were requested; no crawling, fuzzing, or exploitation was performed.');
    this.audit.limit('Timing depends on the network path and is not a substitute for field Core Web Vitals data.');
  }

  _check_next_detection() {
    const headers = this.response.headers;
    const powered = headers['x-powered-by'] || '';
    const vercel = Object.keys(headers).some((key) => key.startsWith('x-vercel-'));
    const nextAssets = this.html.includes('/_next/') || this.html.includes('__NEXT_DATA__');
    const nextCache = ['x-nextjs-cache', 'x-nextjs-prerender'].some((key) => hasKey(headers, key));
    const detected = powered.toLowerCase().includes('next.js') || nextAssets || vercel || nextCache;
    this.audit.target.next_detected = detected;
    if (detected) {
      this.check('url.nextjs', 'architecture', 'pass', 'Next.js signals detected');
      if (vercel) this.audit.target.platform = 'vercel';
    } else {
      this.check('url.nextjs', 'architecture', 'warn', 'No Next.js signals detected');
      this.add(
        'architecture', 'info', 'Next.js was not confirmed from the URL',
        'No X-Powered-By, /_next/ asset, __NEXT_DATA__, or Next.js cache header was observed. The site may hide framework signals or use another framework.',
        {
          location: this.url,
          impact: 'Framework-specific conclusions are weaker.',
          recommendation: 'If this is a Next.js app, provide the repository for a source-level audit.',
          effort: 'S', confidence: 'needs-review',
        }
      );
    }
  }

  _check_headers() {
    const headers = this.response.headers;
    const csp = headers['content-security-policy'] || '';
    const cspReportOnly = headers['content-security-policy-report-only'] || '';
    const missing = [];
    if (!csp && !cspReportOnly) missing.push('Content-Security-Policy');
    if (urlScheme(this.response.final_url) === 'https' && !hasKey(headers, 'strict-transport-security')) {
      missing.push('Strict-Transport-Security');
    }
    if (!hasKey(headers, 'x-frame-options') && !csp.toLowerCase().includes('frame-ancestors')) {
      missing.push('X-Frame-Options / frame-ancestors');
    }
    if (!hasKey(headers, 'x-content-type-options')) missing.push('X-Content-Type-Options');
    if (!hasKey(headers, 'referrer-policy')) missing.push('Referrer-Policy');
    if (!hasKey(headers, 'permissions-policy')) missing.push('Permissions-Policy');
    if (missing.length) {
      this.add(
        'security', 'medium', 'Security headers are incomplete',
        'The deployed root response is missing recommended security headers.',
        {
          evidence: 'Missing: ' + missing.join(', '),
          location: this.response.final_url,
          impact: 'Reduced defense against clickjacking, MIME confusion, referrer leaks, and script injection.',
          recommendation: 'Add and verify headers at the edge, reverse proxy, or Next.js config; test the deployed response after rollout.',
          effort: 'S', confidence: 'confirmed',
        }
      );
      this.check('url.headers', 'security', 'warn', 'Missing: ' + missing.join(', '));
    } else {
      this.check('url.headers', 'security', 'pass', 'Core security headers present');
    }

    if (csp) {
      const lower = csp.toLowerCase();
      const wildcards = _csp_bare_wildcard_directives(csp);
      if (wildcards.length) {
        const scriptRisk = wildcards.some((item) => SCRIPT_CSP_DIRECTIVES.has(item));
        this.add(
          'security', scriptRisk ? 'high' : 'medium',
          'Content Security Policy allows any origin in ' + wildcards.join(', '),
          'The deployed CSP contains a bare * source for ' + wildcards.join(', ') + '.' +
            (scriptRisk ? ' This affects script-capable directives.' : ' It is limited to non-script resources.'),
          {
            evidence: csp.slice(0, 300),
            location: this.response.final_url,
            impact: scriptRisk
              ? 'Injected scripts can load attacker-controlled resources.'
              : 'Non-script resources can be loaded from any origin, weakening exfiltration and hotlink controls.',
            recommendation: 'Replace bare * sources with explicit origins and deploy policy changes in report-only mode first.',
            effort: 'M', confidence: 'confirmed',
          }
        );
      } else if (lower.includes('unsafe-inline') && lower.includes('unsafe-eval')) {
        this.add(
          'security', 'medium', 'Content Security Policy allows unsafe-inline and unsafe-eval',
          'The CSP permits inline script and dynamic evaluation, greatly reducing XSS protection.',
          {
            evidence: csp.slice(0, 300),
            location: this.response.final_url,
            impact: 'HTML injection can execute script despite the policy.',
            recommendation: 'Use nonces/hashes, remove unsafe-eval, and migrate inline handlers.',
            effort: 'L', confidence: 'confirmed',
          }
        );
      }
    } else if (cspReportOnly) {
      this.add(
        'security', 'low', 'CSP is report-only',
        'A Content-Security-Policy-Report-Only header is present but not enforced.',
        {
          evidence: cspReportOnly.slice(0, 300),
          location: this.response.final_url,
          impact: 'Violations are reported but malicious resources are not blocked.',
          recommendation: 'Review reports, fix violations, then enforce the policy.',
          effort: 'M', confidence: 'confirmed',
        }
      );
    }

    const hsts = headers['strict-transport-security'] || '';
    if (hsts) {
      const match = /max-age\s*=\s*(\d+)/i.exec(hsts);
      if (match && parseInt(match[1], 10) < 15552000) {
        this.add(
          'security', 'low', 'HSTS max-age is short',
          'The deployed HSTS max-age is below six months.',
          {
            evidence: hsts.slice(0, 200),
            location: this.response.final_url,
            impact: 'Browsers forget the HTTPS-only policy sooner.',
            recommendation: 'Raise max-age to at least 31536000 after confirming subdomain HTTPS support.',
            effort: 'S', confidence: 'confirmed',
          }
        );
      }
    }
    const powered = headers['x-powered-by'] || '';
    if (powered) {
      this.add(
        'security', 'low', 'X-Powered-By exposes framework information',
        'The response advertises the framework or server stack.',
        {
          evidence: `X-Powered-By: ${powered.slice(0, 120)}`,
          location: this.response.final_url,
          impact: 'Small information leak that aids fingerprinting.',
          recommendation: 'Disable poweredByHeader and remove framework headers at the edge.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    const server = headers.server || '';
    if (server && /\d/.test(server)) {
      this.add(
        'security', 'low', 'Server header exposes version details',
        'The Server header contains a version-like value.',
        {
          evidence: `Server: ${server.slice(0, 120)}`,
          location: this.response.final_url,
          impact: 'Aids fingerprinting of known server vulnerabilities.',
          recommendation: 'Use a generic Server header or remove it at the proxy.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    if (headers['access-control-allow-origin'] === '*') {
      const isHtml = (headers['content-type'] || '').toLowerCase().includes('text/html');
      this.add(
        'security', isHtml ? 'info' : 'medium',
        'CORS allows any origin' + (isHtml ? ' on a public HTML document' : ''),
        'The root response sends Access-Control-Allow-Origin: *.' +
          (isHtml
            ? ' For a public HTML document this is usually harmless, but it should be intentional.'
            : ''),
        {
          evidence: 'Access-Control-Allow-Origin: *',
          location: this.response.final_url,
          impact: isHtml
            ? 'No direct impact on a public HTML page; review whether the header is needed.'
            : 'Any site can read non-credentialed responses.',
          recommendation: 'Restrict CORS to explicit trusted origins and send it only on API responses that need it.',
          effort: 'S', confidence: isHtml ? 'likely' : 'confirmed',
        }
      );
    }
  }

  _check_cookies() {
    const cookies = this.response.set_cookies || [];
    const secureContext = urlScheme(this.response.final_url) === 'https';
    for (const raw of cookies.slice(0, 8)) {
      const name = raw.split('=', 1)[0].trim() || 'cookie';
      const lower = raw.toLowerCase();
      const sensitive = /session|auth|token|sid|jwt/i.test(name);
      if (secureContext && !lower.includes('secure')) {
        this.add(
          'security', sensitive ? 'high' : 'medium',
          `Cookie ${name} is missing Secure`,
          'A cookie is set over HTTPS without the Secure attribute.',
          {
            evidence: `Set-Cookie: ${name}=[redacted]; ...`,
            location: this.response.final_url,
            impact: 'The cookie can be sent over plain HTTP if the user is downgraded.',
            recommendation: 'Add Secure to all cookies in production.',
            effort: 'S', confidence: 'confirmed',
          }
        );
      }
      if (sensitive && !lower.includes('httponly')) {
        this.add(
          'security', 'high', 'Session-like cookie is missing HttpOnly',
          `Cookie ${name} looks session-related but is readable by JavaScript.`,
          {
            evidence: `Set-Cookie: ${name}=[redacted]; ...`,
            location: this.response.final_url,
            impact: 'XSS can exfiltrate the session.',
            recommendation: 'Set HttpOnly on session and authorization cookies.',
            effort: 'S', confidence: 'confirmed',
          }
        );
      }
      if (lower.includes('samesite=none') && !lower.includes('secure')) {
        this.add(
          'security', 'high', 'SameSite=None cookie is missing Secure',
          'A cookie uses SameSite=None without Secure, which modern browsers reject.',
          {
            evidence: `Set-Cookie: ${name}=[redacted]; ...`,
            location: this.response.final_url,
            impact: 'Authentication may break or cookies may be sent in unsafe contexts.',
            recommendation: 'Use SameSite=Lax/Strict, or add Secure when None is required.',
            effort: 'S', confidence: 'confirmed',
          }
        );
      }
    }
    this.check('url.cookies', 'security', cookies.length ? 'warn' : 'pass',
      `${cookies.length} Set-Cookie header(s) reviewed`);
  }

  _check_document() {
    const parser = this.parser;
    const html = this.html;
    const title = parser.title_parts.join(' ').trim();
    const descriptions = parser.meta
      .filter((item) => (item.name || '').toLowerCase() === 'description')
      .map((item) => item.content || '');
    const description = descriptions.length ? descriptions[0].trim() : '';
    if (!title) {
      this.add(
        'seo', 'high', 'Page title is missing',
        'The root document has no non-empty <title>.',
        {
          location: this.response.final_url,
          impact: 'Search results and browser tabs have no meaningful label.',
          recommendation: 'Set a unique, descriptive title through the App Router metadata API.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    } else if (!(15 <= title.length && title.length <= 65)) {
      this.add(
        'seo', 'low', 'Page title length is outside the usual range',
        `The title is ${title.length} characters.`,
        {
          evidence: title.slice(0, 160),
          location: this.response.final_url,
          impact: 'Titles may be truncated or too vague in search results.',
          recommendation: 'Aim for roughly 15–60 characters and put the primary topic first.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    if (!description) {
      this.add(
        'seo', 'medium', 'Meta description is missing',
        'The root document has no meta description.',
        {
          location: this.response.final_url,
          impact: 'Search engines may generate a less relevant snippet.',
          recommendation: 'Add a concise description through metadata/generateMetadata.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    } else if (!(50 <= description.length && description.length <= 160)) {
      this.add(
        'seo', 'low', 'Meta description length is outside the usual range',
        `The description is ${description.length} characters.`,
        {
          evidence: description.slice(0, 200),
          location: this.response.final_url,
          impact: 'Snippets may be truncated or too thin.',
          recommendation: 'Aim for roughly 50–160 characters with a clear value proposition.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    let canonical = '';
    for (const item of parser.links) {
      if ((item.rel || '').toLowerCase().includes('canonical')) {
        canonical = item.href || '';
        break;
      }
    }
    if (!canonical) {
      this.add(
        'seo', 'low', 'Canonical URL is missing',
        'No rel=canonical link was found on the root document.',
        {
          location: this.response.final_url,
          impact: 'Duplicate or parameterized URLs may compete in search results.',
          recommendation: 'Set alternates.canonical through metadata, especially for filtered/paginated routes.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    let viewport = '';
    for (const item of parser.meta) {
      if ((item.name || '').toLowerCase() === 'viewport') {
        viewport = item.content || '';
        break;
      }
    }
    if (!viewport) {
      this.add(
        'accessibility', 'medium', 'Viewport meta tag is missing',
        'The document does not declare a viewport.',
        {
          location: this.response.final_url,
          impact: 'Mobile browsers may render a desktop-width page and zoom out.',
          recommendation: 'Use the Next.js viewport export with width=device-width and initial-scale=1.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    } else if (/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(?:[^0-9]|$)/i.test(viewport)) {
      this.add(
        'accessibility', 'high', 'Viewport prevents zooming',
        'The viewport meta tag disables or limits user scaling.',
        {
          evidence: viewport.slice(0, 160),
          location: this.response.final_url,
          impact: 'Low-vision users cannot zoom text, a WCAG failure.',
          recommendation: 'Remove user-scalable=no and maximum-scale=1.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    const lang = parser.html_attrs.lang || '';
    if (!lang) {
      this.add(
        'accessibility', 'medium', 'Document language is missing',
        'The <html> element has no lang attribute.',
        {
          location: this.response.final_url,
          impact: 'Screen readers may use the wrong pronunciation rules.',
          recommendation: "Set lang to the page's primary language.",
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    if (parser.h1_count === 0) {
      this.add(
        'seo', 'medium', 'Page has no H1',
        'No <h1> element was found on the root document.',
        {
          location: this.response.final_url,
          impact: 'The primary topic is less clear to users and search engines.',
          recommendation: 'Add one descriptive H1 that matches the page intent.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    } else if (parser.h1_count > 1) {
      this.add(
        'seo', 'low', 'Page has multiple H1 elements',
        `Found ${parser.h1_count} H1 elements.`,
        {
          location: this.response.final_url,
          impact: 'The document outline is less clear.',
          recommendation: 'Use one H1 for the page topic and H2/H3 for sections.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }

    const missingAlt = parser.images.filter((item) => !hasKey(item, 'alt'));
    if (missingAlt.length) {
      this.add(
        'accessibility', 'high', 'Images are missing alt attributes',
        `Found ${missingAlt.length} image(s) without alt. Decorative images should use alt='' explicitly.`,
        {
          evidence: missingAlt.slice(0, 5).map((item) => (item.src || '[inline]').slice(0, 80)).join(', '),
          location: this.response.final_url,
          impact: 'Screen readers cannot describe informative images, and broken images lose fallback text.',
          recommendation: "Add meaningful alt text or alt='' for decorative images.",
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    const missingDims = parser.images.filter((item) =>
      !hasKey(item, 'width') && !hasKey(item, 'height') && !hasKey(item, 'fill')
    );
    if (missingDims.length) {
      this.add(
        'performance', 'low', 'Images do not declare dimensions',
        `Found ${missingDims.length} image(s) without width/height attributes, which can cause layout shift.`,
        {
          evidence: missingDims.slice(0, 5).map((item) => (item.src || '[inline]').slice(0, 80)).join(', '),
          location: this.response.final_url,
          impact: 'Cumulative Layout Shift when images load.',
          recommendation: 'Set width/height or use next/image with fill + a sized container.',
          effort: 'S', confidence: 'likely',
        }
      );
    }
    const optimized = parser.images.filter((item) => (item.src || '').includes('/_next/image')).length;
    const raw = parser.images.length - optimized;
    if (parser.images.length) {
      this.check('url.images', 'performance', optimized ? 'pass' : 'warn',
        `${optimized} optimized / ${parser.images.length} total image(s)`);
      if (raw > 0 && optimized === 0) {
        this.add(
          'performance', 'medium', 'Images are not served through next/image',
          `${raw} image(s) were found and none use the /_next/image optimizer.`,
          {
            evidence: `${raw} raw image(s)`,
            location: this.response.final_url,
            impact: 'Oversized images and poor LCP on image-heavy pages.',
            recommendation: 'Use next/image or an equivalent responsive image CDN with AVIF/WebP.',
            effort: 'M', confidence: 'confirmed',
          }
        );
      }
    }

    const httpResources = [...html.matchAll(/(?:src|href)=['"](http:\/\/[^'"]+)/gi)].map((m) => m[1]);
    if (httpResources.length) {
      this.add(
        'security', 'high', 'Page loads resources over plain HTTP',
        'The HTML references http:// subresources, which are blocked or insecure on an HTTPS page.',
        {
          evidence: httpResources.slice(0, 5).map((item) => item.slice(0, 120)).join(', '),
          location: this.response.final_url,
          impact: 'Mixed-content blocking, broken assets, or traffic interception.',
          recommendation: 'Serve every subresource over HTTPS and update hardcoded URLs.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }

    const emptyButtons = [...html.matchAll(/<button\b[^>]*>\s*<\/button>/gi)].map((m) => m[0]);
    if (emptyButtons.length) {
      this.add(
        'accessibility', 'medium', 'Empty buttons have no accessible name',
        `Found ${emptyButtons.length} button(s) with no text content.`,
        {
          location: this.response.final_url,
          impact: "Screen readers announce only 'button'.",
          recommendation: 'Add visible text or an aria-label that describes the action.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    const anchorsWithoutHref = parser.anchors.filter((item) => !hasKey(item, 'href'));
    if (anchorsWithoutHref.length) {
      this.add(
        'accessibility', 'medium', 'Anchors have no href',
        `Found ${anchorsWithoutHref.length} <a> element(s) without href.`,
        {
          location: this.response.final_url,
          impact: 'The elements are not keyboard-focusable links.',
          recommendation: 'Add a valid href, or use a button for actions.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    const unlabeledInputs = parser.inputs.filter((item) =>
      !hasKey(item, 'id') && !hasKey(item, 'aria-label') && !hasKey(item, 'aria-labelledby') &&
      !['hidden', 'submit', 'button', 'reset', 'image'].includes((item.type || 'text').toLowerCase())
    );
    if (unlabeledInputs.length && !parser.labels.length) {
      this.add(
        'accessibility', 'medium', 'Inputs have no label',
        `Found ${unlabeledInputs.length} input(s) without an id, aria-label, aria-labelledby, or label element.`,
        {
          location: this.response.final_url,
          impact: 'Assistive technology cannot tell what the fields are for.',
          recommendation: 'Associate a <label htmlFor> with each input id, or add an accessible name.',
          effort: 'S', confidence: 'likely',
        }
      );
    }
    const positiveTabindex = [...html.matchAll(/tabindex\s*=\s*['"]?([1-9]\d*)/gi)].map((m) => m[1]);
    if (positiveTabindex.length) {
      this.add(
        'accessibility', 'medium', 'Positive tabIndex disrupts focus order',
        'The document uses positive tabIndex values.',
        {
          location: this.response.final_url,
          impact: 'Keyboard navigation becomes unpredictable.',
          recommendation: 'Use tabindex=0 only where necessary and rely on DOM order.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    const newTab = [...html.matchAll(/<a\b[^>]*target=['"]_blank['"][^>]*>/gi)].map((m) => m[0]);
    for (const tag of newTab) {
      if (!tag.toLowerCase().includes('noopener')) {
        this.add(
          'accessibility', 'low', 'target=_blank is missing rel=noopener',
          "A new-tab link does not declare rel='noopener noreferrer'.",
          {
            location: this.response.final_url,
            impact: 'Reverse-tabnabbing is possible in some browsers.',
            recommendation: "Add rel='noopener noreferrer' to external new-tab links.",
            effort: 'S', confidence: 'confirmed',
          }
        );
        break;
      }
    }
    if (parser.iframes.length && parser.iframes.some((item) => !hasKey(item, 'title'))) {
      this.add(
        'accessibility', 'low', 'Iframe is missing a title',
        'An iframe has no title attribute, so its purpose is unclear to screen readers.',
        {
          location: this.response.final_url,
          impact: 'Assistive technology cannot describe the embedded content.',
          recommendation: 'Add a concise title that describes the iframe content.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    if (parser.videos.length && !parser.tracks.length) {
      this.add(
        'accessibility', 'low', 'Video has no captions track',
        "A video element was found without a <track kind='captions'>.",
        {
          location: this.response.final_url,
          impact: 'Deaf and hard-of-hearing users may not have access to the audio content.',
          recommendation: 'Add captions and a transcript for meaningful video.',
          effort: 'M', confidence: 'likely',
        }
      );
    }

    const og = new Set(parser.meta.map((item) => (item.property || '').toLowerCase()));
    if (![...og].some((key) => key.startsWith('og:'))) {
      this.add(
        'seo', 'low', 'Open Graph metadata is missing',
        'No og:* meta tags were found.',
        {
          location: this.response.final_url,
          impact: 'Link previews may be plain or inconsistent.',
          recommendation: 'Add openGraph metadata with title, description, and a 1200x630 image.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    let robotsMeta = '';
    for (const item of parser.meta) {
      if ((item.name || '').toLowerCase() === 'robots') {
        robotsMeta = item.content || '';
        break;
      }
    }
    if (robotsMeta.toLowerCase().includes('noindex')) {
      this.add(
        'seo', 'high', 'Page is marked noindex',
        'A robots meta tag prevents this page from being indexed.',
        {
          evidence: `robots: ${robotsMeta.slice(0, 160)}`,
          location: this.response.final_url,
          impact: 'The page will not appear in search results.',
          recommendation: 'Remove noindex from public production pages; keep it only on staging or private routes.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
  }

  _check_performance() {
    const parser = this.parser;
    const headers = this.response.headers;
    const html = this.html;
    const size = this.response.body.length;
    const elapsed = this.response.elapsed;
    if (elapsed > 6) {
      this.add(
        'performance', 'high', 'Root document took more than six seconds',
        `The complete HTML response took ${elapsed.toFixed(2)}s in this environment.`,
        {
          evidence: `GET ${this.response.final_url} → ${elapsed.toFixed(2)}s`,
          location: this.response.final_url,
          impact: 'Slow first paint and poor LCP for users with similar latency.',
          recommendation: 'Measure TTFB at the edge, enable caching/ISR, and remove slow origin work from the critical path.',
          effort: 'M', confidence: 'needs-review',
        }
      );
    } else if (elapsed > 3) {
      this.add(
        'performance', 'medium', 'Root document took more than three seconds',
        `The complete HTML response took ${elapsed.toFixed(2)}s in this environment.`,
        {
          evidence: `GET ${this.response.final_url} → ${elapsed.toFixed(2)}s`,
          location: this.response.final_url,
          impact: 'Slower LCP and a worse mobile experience.',
          recommendation: 'Check origin latency, caching, and blocking data fetches; use streaming and Suspense.',
          effort: 'M', confidence: 'needs-review',
        }
      );
    }
    this.check('url.response-time', 'performance', elapsed > 3 ? 'warn' : 'pass',
      `HTML response: ${elapsed.toFixed(2)}s`);

    const cache = headers['cache-control'] || '';
    if (!cache) {
      this.add(
        'performance', 'low', 'Root document has no Cache-Control header',
        'The response does not declare an explicit cache policy.',
        {
          location: this.response.final_url,
          impact: 'CDNs and browsers may cache unpredictably.',
          recommendation: 'Set an explicit policy appropriate for the route; use ISR/revalidate for content pages.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    } else if (cache.toLowerCase().includes('no-store')) {
      this.add(
        'performance', 'info', 'Root document is explicitly uncached',
        'Cache-Control includes no-store. Confirm this is required for personalization.',
        {
          evidence: cache.slice(0, 200),
          location: this.response.final_url,
          impact: 'Every visit reaches the origin; higher latency and cost.',
          recommendation: 'Cache public content and isolate personalized fragments; use no-store only for sensitive responses.',
          effort: 'M', confidence: 'needs-review',
        }
      );
    }
    if (size > 2000 && !this.response.content_encoding) {
      this.add(
        'performance', 'medium', 'HTML response is not compressed',
        `The HTML response is ${size.toLocaleString('en-US')} bytes and no Content-Encoding was observed.`,
        {
          location: this.response.final_url,
          impact: 'Larger transfer sizes, especially on mobile networks.',
          recommendation: 'Enable Brotli or gzip at the edge/reverse proxy.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    if (size > 300000) {
      this.add(
        'performance', 'high', 'HTML document is very large',
        `The HTML payload is ${size.toLocaleString('en-US')} bytes.`,
        {
          evidence: `HTML bytes: ${size.toLocaleString('en-US')}`,
          location: this.response.final_url,
          impact: 'Slow parsing, more bandwidth, and a larger streaming payload.',
          recommendation: 'Reduce serialized server data, split content, and avoid embedding large JSON in the document.',
          effort: 'M', confidence: 'confirmed',
        }
      );
    } else if (size > 150000) {
      this.add(
        'performance', 'medium', 'HTML document is large',
        `The HTML payload is ${size.toLocaleString('en-US')} bytes.`,
        {
          evidence: `HTML bytes: ${size.toLocaleString('en-US')}`,
          location: this.response.final_url,
          impact: 'Slower transfer and parse time on low-end devices.',
          recommendation: 'Inspect the RSC/Next.js payload and reduce data serialized to the client.',
          effort: 'M', confidence: 'likely',
        }
      );
    }
    const nextData = /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>(.*?)<\/script>/is.exec(html);
    if (nextData && nextData[1].length > 100000) {
      this.add(
        'performance', 'medium', 'Serialized Next.js page data is large',
        `__NEXT_DATA__ is ${nextData[1].length.toLocaleString('en-US')} bytes.`,
        {
          location: this.response.final_url,
          impact: 'More HTML to download and parse, and more client memory.',
          recommendation: 'Reduce props sent to the page and move data fetching into Server Components where possible.',
          effort: 'M', confidence: 'confirmed',
        }
      );
    }
    const externalScripts = parser.scripts.filter((item) =>
      startsWithAny(item.src || '', ['http://', 'https://', '//'])
    );
    const hosts = {};
    for (const script of externalScripts) {
      const host = urlParse(script.src || '').netloc;
      hosts[host] = (hosts[host] || 0) + 1;
    }
    if (Object.keys(hosts).length >= 5) {
      this.add(
        'performance', 'medium', 'Many third-party script origins',
        `The page loads scripts from ${Object.keys(hosts).length} external origins.`,
        {
          evidence: Object.keys(hosts).sort().slice(0, 8).join(', '),
          location: this.response.final_url,
          impact: 'More DNS/TLS work, main-thread contention, and privacy/compliance risk.',
          recommendation: 'Remove unused tags, consolidate vendors, and load non-critical scripts after interaction.',
          effort: 'M', confidence: 'confirmed',
        }
      );
    }
    if (parser.scripts.length > 25) {
      this.add(
        'performance', 'low', 'High number of script tags',
        `The document contains ${parser.scripts.length} script tags.`,
        {
          evidence: `Script tags: ${parser.scripts.length}`,
          location: this.response.final_url,
          impact: 'More requests and main-thread work during startup.',
          recommendation: 'Inspect the bundle graph, remove duplicate loaders, and defer non-critical scripts.',
          effort: 'M', confidence: 'likely',
        }
      );
    }
    if (parser.script_inline_bytes > 120000) {
      this.add(
        'performance', 'low', 'Large inline script payload',
        `Inline script data is about ${parser.script_inline_bytes.toLocaleString('en-US')} bytes.`,
        {
          evidence: `Inline script bytes: ${parser.script_inline_bytes.toLocaleString('en-US')}`,
          location: this.response.final_url,
          impact: 'More HTML to parse and less effective CSP.',
          recommendation: 'Externalize large scripts and reduce serialized state; use nonces for necessary inline bootstrapping.',
          effort: 'M', confidence: 'confirmed',
        }
      );
    }
    const stylesheets = parser.links.filter((item) => (item.rel || '').toLowerCase().includes('stylesheet'));
    if (stylesheets.length > 5) {
      this.add(
        'performance', 'low', 'Many stylesheets are loaded',
        `The document links ${stylesheets.length} stylesheets.`,
        {
          location: this.response.final_url,
          impact: 'More render-blocking requests and CSS duplication.',
          recommendation: 'Consolidate CSS and verify that component CSS is not shipping globally.',
          effort: 'S', confidence: 'likely',
        }
      );
    }
    if (parser.images.length > 30) {
      this.add(
        'performance', 'low', 'Many images are loaded',
        `The document contains ${parser.images.length} images.`,
        {
          location: this.response.final_url,
          impact: 'More bandwidth and decode work, especially on mobile.',
          recommendation: 'Lazy-load below-the-fold images and verify responsive sizes.',
          effort: 'M', confidence: 'confirmed',
        }
      );
    }
    const cacheSignal = headers['x-vercel-cache'] || headers['x-nextjs-cache'] || headers['cf-cache-status'];
    if (cacheSignal) {
      this.check('url.cache', 'performance', 'pass', `Cache signal: ${cacheSignal}`);
    } else {
      this.check('url.cache', 'performance', 'skip', 'No edge cache signal observed');
    }
  }

  _check_accessibility() {
    const layoutHtml = this.html;
    if (layoutHtml.toLowerCase().includes('<body') &&
      !/skip\s*(?:to|link)|href=["']#(?:main|content)/i.test(layoutHtml)) {
      this.add(
        'accessibility', 'info', 'No skip link was found',
        'The page does not appear to offer a skip-to-content link.',
        {
          location: this.response.final_url,
          impact: 'Keyboard users must tab through repeated navigation on every page.',
          recommendation: 'Add a visible-on-focus skip link to the main content.',
          effort: 'S', confidence: 'likely',
        }
      );
    }
    this.check('url.accessibility', 'accessibility', 'pass', 'Document-level accessibility checks completed');
  }

  _check_seo() {
    const headers = this.response.headers;
    if (hasKey(headers, 'x-robots-tag') && (headers['x-robots-tag'] || '').toLowerCase().includes('noindex')) {
      this.add(
        'seo', 'high', 'X-Robots-Tag prevents indexing',
        'The response sends an X-Robots-Tag noindex directive.',
        {
          evidence: (headers['x-robots-tag'] || '').slice(0, 200),
          location: this.response.final_url,
          impact: 'The page will not appear in search results.',
          recommendation: 'Remove noindex from public production responses.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
    this.check('url.seo', 'seo', 'pass', 'Document SEO checks completed');
  }

  async _check_robots_and_sitemap() {
    const base = this.response.final_url;
    const robotsUrl = urlJoin(base, '/robots.txt');
    const robots = await fetch_url(robotsUrl, { timeout: this.timeout, max_bytes: 200000 });
    let sitemapUrl = urlJoin(base, '/sitemap.xml');
    if (robots.status === 200) {
      const body = robots.body.toString('utf8');
      if (/^\s*Disallow:\s*\/\s*$/m.test(body)) {
        this.add(
          'seo', 'high', 'robots.txt disallows the entire site',
          'The robots.txt file contains Disallow: /, which blocks crawling.',
          {
            evidence: 'User-agent: * / Disallow: /',
            location: robotsUrl,
            impact: 'Search engines may not index public content.',
            recommendation: 'Allow public routes, block only private paths, and reference the sitemap.',
            effort: 'S', confidence: 'confirmed',
          }
        );
      }
      const sitemapMatch = /^\s*Sitemap:\s*(\S+)/im.exec(body);
      if (sitemapMatch) {
        sitemapUrl = urlJoin(base, sitemapMatch[1]);
      } else {
        this.add(
          'seo', 'low', 'robots.txt does not reference a sitemap',
          'No Sitemap: directive was found in robots.txt.',
          {
            location: robotsUrl,
            impact: 'Crawlers may discover the sitemap more slowly.',
            recommendation: 'Add Sitemap: https://your-domain/sitemap.xml.',
            effort: 'S', confidence: 'confirmed',
          }
        );
      }
      this.check('url.robots', 'seo', 'pass', 'robots.txt found');
    } else {
      this.add(
        'seo', 'low', 'robots.txt is missing or unreachable',
        `GET /robots.txt returned ${robots.status || 'a network error'}.`,
        {
          evidence: `HTTP status: ${robots.status || 'network error'}`,
          location: robotsUrl,
          impact: 'Crawl directives and sitemap discovery are missing.',
          recommendation: 'Add a robots route or static robots.txt.',
          effort: 'S', confidence: 'confirmed',
        }
      );
      this.check('url.robots', 'seo', 'warn', `robots.txt status ${robots.status}`);
    }

    const sitemap = await fetch_url(sitemapUrl, { timeout: this.timeout, max_bytes: 500000 });
    const body = sitemap.body.toString('utf8');
    if (sitemap.status === 200 && (body.includes('<urlset') || body.includes('<sitemapindex'))) {
      this.check('url.sitemap', 'seo', 'pass', 'sitemap.xml found');
    } else {
      this.add(
        'seo', 'medium', 'Sitemap is missing or invalid',
        `GET ${sitemapUrl} returned ${sitemap.status || 'a network error'} and did not contain a sitemap document.`,
        {
          location: sitemapUrl,
          impact: 'Important pages may be discovered more slowly.',
          recommendation: 'Generate a valid sitemap and reference it from robots.txt.',
          effort: 'S', confidence: 'confirmed',
        }
      );
      this.check('url.sitemap', 'seo', 'warn', `sitemap status ${sitemap.status}`);
    }

    const securityTxt = await fetch_url(urlJoin(base, '/.well-known/security.txt'), { timeout: this.timeout, max_bytes: 50000 });
    if (securityTxt.status !== 200) {
      this.add(
        'security', 'info', 'security.txt is missing',
        'No /.well-known/security.txt was found.',
        {
          location: urlJoin(base, '/.well-known/security.txt'),
          impact: 'Researchers have no published vulnerability disclosure contact.',
          recommendation: 'Publish a security.txt with Contact, Expires, and Policy fields.',
          effort: 'S', confidence: 'confirmed',
        }
      );
    }
  }

  async _check_common_exposures() {
    const base = this.response.final_url;
    const probes = [
      ['/.env', /^[A-Z0-9_]+=.+/m],
      ['/.git/config', /\[core\]/],
      ['/package.json', /"dependencies"\s*:/],
    ];
    for (const [probePath, signature] of probes) {
      const target = urlJoin(base, probePath);
      const result = await fetch_url(target, { timeout: this.timeout, max_bytes: 200000 });
      if (result.status === 200 && signature.test(result.body.toString('utf8'))) {
        const severity = ['/.env', '/.git/config'].includes(probePath) ? 'critical' : 'medium';
        this.add(
          'security', severity, `Sensitive path is publicly accessible: ${probePath}`,
          'A well-known sensitive file returned a successful response with matching content.',
          {
            evidence: `GET ${target} → HTTP 200; signature matched`,
            location: target,
            impact: 'Credentials, repository metadata, or dependency details may be disclosed.',
            recommendation: 'Block the path at the edge, remove the file from the deployment, and rotate exposed secrets.',
            effort: 'S', confidence: 'confirmed',
          }
        );
      } else if (result.status === 401 || result.status === 403) {
        this.check(`url.probe${probePath}`, 'security', 'pass', `${probePath} blocked`);
      }
    }
    this.check('url.probe', 'security', 'pass', 'Authorized exposure probes completed');
  }

  _run_lighthouse() {
    const lighthouse = which('lighthouse');
    const npx = which('npx');
    if (!lighthouse && !npx) {
      this.check('url.lighthouse', 'performance', 'skip', 'Lighthouse/npx not available');
      this.audit.limit('Lighthouse was requested but neither lighthouse nor npx is available.');
      return;
    }
    const output = path.posix.join('/tmp', `nextscope-lighthouse-${process.pid}.json`);
    const command = [
      lighthouse || npx,
      ...(lighthouse ? [] : ['--yes', 'lighthouse']),
      this.response.final_url,
      '--output=json',
      `--output-path=${output}`,
      '--chrome-flags=--headless --no-sandbox --disable-gpu',
      '--quiet',
    ];
    let data;
    try {
      const result = spawnSync(command[0], command.slice(1), { timeout: 240000 });
      if ((result.status !== 0 && result.status !== null) || !fs.existsSync(output)) {
        this.check('url.lighthouse', 'performance', 'skip', 'Lighthouse run failed');
        this.audit.limit('Lighthouse did not complete successfully; check Chrome availability locally.');
        return;
      }
      data = JSON.parse(fs.readFileSync(output, 'utf8'));
    } catch (exc) {
      const message = exc && exc.message ? exc.message : String(exc);
      this.check('url.lighthouse', 'performance', 'skip', `Lighthouse failed: ${message}`);
      this.audit.limit(`Lighthouse did not complete: ${message}`);
      return;
    } finally {
      try {
        fs.unlinkSync(output);
      } catch {}
    }
    const categories = data.categories || {};
    for (const [key, label, mediumThreshold] of [
      ['performance', 'Performance', 0.75],
      ['accessibility', 'Accessibility', 0.9],
      ['best-practices', 'Best practices', 0.9],
      ['seo', 'SEO', 0.9],
    ]) {
      const category = categories[key] || {};
      let score = category.score;
      if (score === undefined || score === null) continue;
      score = Number(score);
      let severity;
      if (score < 0.5) severity = 'high';
      else if (score < mediumThreshold) severity = 'medium';
      else if (score < 0.9) severity = 'low';
      else continue;
      const domain = ({
        performance: 'performance',
        accessibility: 'accessibility',
        'best-practices': 'security',
        seo: 'seo',
      })[key];
      this.add(
        domain, severity, `Lighthouse ${label} score is low`,
        `Lighthouse reported ${label} ${pyRound(score * 100)}/100.`,
        {
          evidence: `Lighthouse ${label}: ${pyRound(score * 100)}/100`,
          location: this.response.final_url,
          impact: 'This category contains measurable user-facing or security issues.',
          recommendation: `Review the Lighthouse ${label} audits and fix the highest-impact items first.`,
          effort: 'M', confidence: 'confirmed',
        }
      );
    }
    const audits = data.audits || {};
    const metrics = [
      ['largest-contentful-paint', 'LCP', 'performance', [2500, 4000], 'ms'],
      ['cumulative-layout-shift', 'CLS', 'performance', [0.1, 0.25], ''],
      ['total-blocking-time', 'TBT', 'performance', [200, 600], 'ms'],
      ['server-response-time', 'TTFB', 'performance', [800, 1800], 'ms'],
    ];
    for (const [auditId, label, domain, thresholds, unit] of metrics) {
      const audit = audits[auditId] || {};
      let value = audit.numericValue;
      if (value === undefined || value === null) continue;
      value = Number(value);
      let severity;
      if (value > thresholds[1]) severity = 'high';
      else if (value > thresholds[0]) severity = 'medium';
      else continue;
      this.add(
        domain, severity, `Lighthouse ${label} is above the recommended threshold`,
        `Lighthouse measured ${label} at ${value.toFixed(0)}${unit}.`,
        {
          evidence: `${label}: ${value.toFixed(0)}${unit}`,
          location: this.response.final_url,
          impact: 'Directly affects perceived performance and Core Web Vitals.',
          recommendation: `Use the Lighthouse ${label} audit details to identify the responsible resource or request.`,
          effort: 'M', confidence: 'confirmed',
        }
      );
    }
    this.check('url.lighthouse', 'performance', 'pass', 'Lighthouse completed');
    this.audit.limit('Lighthouse lab data depends on the audit device and network; use field data for production decisions.');
  }
}

function merge_reports(paths) {
  const reports = [];
  for (const filePath of paths) {
    try {
      reports.push(JSON.parse(fs.readFileSync(filePath, 'utf8')));
    } catch (exc) {
      throw new ScanError(`Cannot read report ${filePath}: ${exc && exc.message ? exc.message : exc}`);
    }
  }
  if (!reports.length) throw new ScanError('No reports to merge.');

  const findingsByKey = new Map();
  const checks = [];
  const limitations = [];
  const toolVersions = {};
  const target = { mode: 'both' };
  let repoPath = '';
  let url = '';
  for (const report of reports) {
    const reportTarget = report.target || {};
    if (reportTarget.repo) repoPath = reportTarget.repo;
    if (reportTarget.url) url = reportTarget.url;
    for (const finding of report.findings || []) {
      const key = `${finding.domain || ''}\u0000${(finding.title || '').trim().toLowerCase()}\u0000${(finding.location || '').trim()}`;
      if (findingsByKey.has(key)) {
        const existing = findingsByKey.get(key);
        const newRank = hasKey(SEVERITY_RANK, finding.severity) ? SEVERITY_RANK[finding.severity] : 99;
        const oldRank = hasKey(SEVERITY_RANK, existing.severity) ? SEVERITY_RANK[existing.severity] : 99;
        if (newRank < oldRank) existing.severity = finding.severity;
        existing.source = 'both';
        if (finding.evidence && !(existing.evidence || '').includes(finding.evidence)) {
          existing.evidence = ((existing.evidence || '') + '\n' + finding.evidence).trim();
        }
        if (finding.confidence === 'confirmed') existing.confidence = 'confirmed';
      } else {
        findingsByKey.set(key, stamp_finding(Object.assign({}, finding)));
      }
    }
    for (const checkItem of report.checks || []) checks.push(checkItem);
    for (const limitation of report.limitations || []) {
      if (!limitations.includes(limitation)) limitations.push(limitation);
    }
    Object.assign(toolVersions, report.tool_versions || {});
  }

  if (repoPath) target.repo = repoPath;
  if (url) target.url = url;
  if (!repoPath && !url) target.sources = paths.map(String);

  const merged = new Audit('both', target);
  merged.findings = [...findingsByKey.values()];
  const counters = new Map();
  for (const finding of merged.findings) {
    const prefix = String(finding.id || 'MISC-000').split('-')[0] || DOMAIN_PREFIX[finding.domain || ''] || 'MISC';
    counters.set(prefix, (counters.get(prefix) || 0) + 1);
    finding.id = `${prefix}-${pad3(counters.get(prefix))}`;
  }
  merged.checks = checks;
  merged.limitations = limitations;
  merged.tool_versions = toolVersions;
  const report = merged.report();
  report.merged_from = paths.map(String);
  return report;
}

function withSuffix(filePath, suffix) {
  const base = path.posix.basename(filePath);
  const idx = base.lastIndexOf('.');
  const stem = idx > 0 ? base.slice(0, idx) : base;
  return path.posix.join(path.posix.dirname(filePath), stem + suffix);
}

function write_outputs(report, out_base, formats, html_template) {
  const fmts = formats instanceof Set ? formats : new Set(formats);
  fs.mkdirSync(path.dirname(String(out_base)), { recursive: true });
  const written = [];
  if (fmts.has('json')) {
    const p = withSuffix(String(out_base), '.json');
    fs.writeFileSync(p, JSON.stringify(report, null, 2) + '\n', 'utf8');
    written.push(p);
  }
  if (fmts.has('md')) {
    const p = withSuffix(String(out_base), '.md');
    fs.writeFileSync(p, render_markdown(report), 'utf8');
    written.push(p);
  }
  if (fmts.has('html')) {
    const p = withSuffix(String(out_base), '.html');
    fs.writeFileSync(p, render_html(report, html_template), 'utf8');
    written.push(p);
  }
  if (fmts.has('sarif')) {
    const p = withSuffix(String(out_base), '.sarif');
    fs.writeFileSync(p, JSON.stringify(render_sarif(report), null, 2) + '\n', 'utf8');
    written.push(p);
  }
  return written;
}

function render_markdown(report) {
  const summary = report.summary || {};
  const target = report.target || {};
  const counts = summary.counts || {};
  const domains = summary.domains || {};
  const lines = [
    '# Nextscope Audit Report',
    '',
    `**Target:** \`${target.repo || target.url || 'unknown'}\`  `,
    `**Mode:** ${target.mode || 'unknown'}  `,
    `**Generated:** ${report.generated_at || ''}  `,
    `**Tool:** ${report.tool || TOOL} ${report.version || VERSION}`,
    '',
    '## Executive summary',
    '',
    `**Overall score:** ${summary.score !== undefined ? summary.score : 0}/100 (grade ${summary.grade || 'F'})`,
    '',
    '| Severity | Count |',
    '| --- | ---: |',
  ];
  for (const severity of SEVERITIES) {
    lines.push(`| ${titleCase(severity)} | ${counts[severity] !== undefined ? counts[severity] : 0} |`);
  }
  if (summary.baseline) {
    const b = summary.baseline;
    lines.push('', `**Against baseline:** ${b.new} new, ${b.fixed} fixed, ${b.existing} unchanged (score ${b.score_delta >= 0 ? '+' : ''}${b.score_delta}).`);
  }
  lines.push(
    '',
    '### Domain scores',
    '',
    '| Domain | Score | Assessed | Findings |',
    '| --- | ---: | :---: | ---: |'
  );
  for (const [key, info] of Object.entries(domains)) {
    const score = info.score === null || info.score === undefined ? '—' : `${info.score}/100`;
    lines.push(`| ${info.label || key} | ${score} | ${info.assessed ? 'yes' : 'no'} | ${info.findings !== undefined ? info.findings : 0} |`);
  }
  const topActions = summary.top_actions || [];
  if (topActions.length) {
    lines.push('', '## Priority actions', '');
    topActions.forEach((action, index) => {
      lines.push(`${index + 1}. **[${action.id}] ${action.title}** — ${action.recommendation || ''}`);
    });
  }
  lines.push('', '## Findings', '');
  if (!(report.findings || []).length) {
    lines.push('No findings were recorded. Verify coverage and limitations before treating this as a clean audit.');
  }
  for (const finding of report.findings || []) {
    lines.push(
      `### [${finding.id}] ${finding.title}`,
      '',
      `- **Severity:** ${finding.severity}`,
      `- **Domain:** ${finding.domain}`,
      `- **Confidence:** ${finding.confidence || 'confirmed'}`,
      `- **Location:** \`${finding.location || '—'}\``,
      `- **Effort:** ${finding.effort || 'M'}`,
      '',
      finding.description || '',
      ''
    );
    if (finding.evidence) {
      lines.push('**Evidence**', '', '```text', finding.evidence.slice(0, 1200), '```', '');
    }
    if (finding.impact) {
      lines.push(`**Impact:** ${finding.impact}`, '');
    }
    if (finding.recommendation) {
      lines.push(`**Recommendation:** ${finding.recommendation}`, '');
    }
    if (finding.fix_example) {
      lines.push('**Fix example**', '', '```', finding.fix_example.slice(0, 2000), '```', '');
    }
  }
  lines.push('', '## Coverage and limitations', '');
  const grouped = categorizeLimitations(report.limitations);
  const hasAny = grouped.some((g) => g.items.length);
  if (!hasAny) {
    lines.push('- No limitations were recorded.');
  } else {
    for (const g of grouped) {
      if (!g.items.length) continue;
      lines.push('', `### ${g.label}`, '');
      for (const item of g.items) {
        lines.push(`- ${item}`);
      }
    }
  }
  lines.push(
    '',
    '## Reproduce',
    '',
    'The JSON report in the same directory is the source of truth. Re-run the scanner after fixes and compare scores.',
    '',
    '---',
    '',
    'Generated by Nextscope. Findings are proposals; no source files were modified.',
    ''
  );
  return lines.join('\n');
}

function render_html(report, template) {
  const data = JSON.stringify(report).replace(/<\//g, '<\\/');
  const target = report.target || {};
  const title = `Nextscope — ${target.repo || target.url || 'Audit'}`;
  return template
    .replace('__TITLE__', () => _html_escape(title))
    .replace('__REPORT_DATA__', () => data);
}

function _html_escape(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

module.exports = {
  TOOL,
  VERSION,
  SCHEMA_VERSION,
  SEVERITIES,
  SEVERITY_RANK,
  SEVERITY_PENALTY,
  DOMAIN_WEIGHTS,
  DOMAIN_LABELS,
  DOMAIN_PREFIX,
  SKIP_DIRS,
  LOCKFILES,
  TEXT_EXTS,
  TEXT_NAMES,
  SKIP_TEXT_NAMES,
  SECRET_PATTERNS,
  SECRET_PATTERNS_COMPILED,
  PUBLIC_SECRET_NAME,
  SENSITIVE_ENV_NAME,
  PUBLIC_SECRET_RE,
  MUTATION_RE,
  AUTH_RE,
  HEAVY_DEPS,
  CHECK_HEADERS,
  SCRIPT_CSP_DIRECTIVES,
  ScanError,
  Audit,
  RepoScanner,
  UrlScanner,
  PageParser,
  utc_now,
  redact,
  read_text,
  line_number,
  first_match_line,
  splitLines,
  baseName,
  suffixOf,
  which,
  urlParse,
  urlJoin,
  fetch_url,
  merge_reports,
  compare_reports,
  apply_baseline,
  rule_id_of,
  fingerprint_of,
  stamp_finding,
  render_sarif,
  write_outputs,
  render_markdown,
  render_html,
  _major,
  _snippet,
  _block,
  _command_version,
  _csp_bare_wildcard,
  _csp_bare_wildcard_directives,
};
