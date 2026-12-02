import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const asar = require('@electron/asar');
const root = resolve(import.meta.dirname, '..');
const findings = [];
const checkedArchives = [];
const checkedHtml = [];
let checkedFiles = 0;

function forbiddenPath(path) {
  const normalized = path.replaceAll('\\', '/');
  const name = basename(normalized).toLowerCase();
  return /(?:^|\/)(?:personal|exports|logs)(?:\/|$)/i.test(normalized)
    || name === '.env' || (name.startsWith('.env.') && name !== '.env.example')
    || /\.(?:sqlite(?:3)?|db)(?:[-.].*)?$/i.test(name)
    || /\.(?:secret|log)$/i.test(name)
    || /(?:^|[-_.])(?:credentials|client-secret|private-key)(?:[-_.]|$)/i.test(name)
    || /^(?:config\.env|finance\.sqlite\.tmp)$/i.test(name);
}

function inspectBytes(label, bytes) {
  checkedFiles += 1;
  // Only a real SQLite file header is disallowed. The embedded SQLite engine necessarily
  // contains the format marker as a string constant away from the start of its code.
  if (bytes.subarray(0, 16).equals(Buffer.from('SQLite format 3\0'))) findings.push(`${label}: SQLite database content`);
  if (bytes.includes(Buffer.from('DESPESAS_AUDIT_PRIVATE_SENTINEL'))) findings.push(`${label}: private synthetic audit sentinel`);
  if (/\.(?:html|js|cjs|mjs|json|env|txt)$/i.test(label)) {
    const text = bytes.toString('utf8');
    if (/pluggy_sk_[A-Za-z0-9_-]{40,}/.test(text)) findings.push(`${label}: potential Pluggy client secret`);
    if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(text)) findings.push(`${label}: private key material`);
  }
}

function inspectHtml(label, bytes) {
  const text = bytes.toString('utf8');
  checkedHtml.push(label);
  if (!/<html[\s>]/i.test(text) || !/<script[\s>]/i.test(text)) findings.push(`${label}: missing standalone application document`);
  if (/<script\b[^>]*\bsrc\s*=\s*["'](?:https?:)?\/\//i.test(text)
    || /<link\b[^>]*\bhref\s*=\s*["'](?:https?:)?\/\//i.test(text)
    || /@import\s+(?:url\()?\s*["']?https?:\/\//i.test(text)
    || /url\(\s*["']?(?:https?:)?\/\//i.test(text)) findings.push(`${label}: external script, stylesheet or font dependency`);
  if (/\b(?:localStorage|indexedDB)\b/.test(text)) findings.push(`${label}: persistent browser storage reference`);
  if (/api\.pluggy\.ai/.test(text)) findings.push(`${label}: personal banking client present in public demo`);
  if (!/data:font\//.test(text)) findings.push(`${label}: local font was not embedded`);
  if (!/Restaurante da Pra|Mercado do Bairro/.test(text)) findings.push(`${label}: fictional demo bank adapter missing`);
}

function inspectAsar(path) {
  const label = relative(root, path);
  checkedArchives.push(label);
  // Traverse the actual header tree. listPackage also returns empty directories,
  // which statFile cannot consistently resolve in archives produced by the packager.
  const visit = (files, parent = '') => {
    for (const [entry, info] of Object.entries(files)) {
      const name = parent ? `${parent}/${entry}` : entry;
      if (info.files) { visit(info.files, name); continue; }
      if (info.link) { findings.push(`${label}!/${name}: unexpected packaged symbolic link`); continue; }
      if (forbiddenPath(name)) findings.push(`${label}!/${name}: private file path`);
      const bytes = asar.extractFile(path, join(...name.split('/')));
      inspectBytes(`${label}!/${name}`, bytes);
      if (/^dist\/(?:index|Despesas)\.html$/.test(name)) inspectHtml(`${label}!/${name}`, bytes);
    }
  };
  visit(asar.getRawHeader(path).header.files);
}

function inspectDirectory(path, isRelease) {
  if (!existsSync(path)) return;
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const absolute = join(path, entry.name);
    const label = relative(root, absolute);
    if (entry.isSymbolicLink()) { findings.push(`${label}: unexpected distribution symbolic link`); continue; }
    if (entry.isDirectory()) { inspectDirectory(absolute, isRelease); continue; }
    if (!entry.isFile()) continue;
    if (forbiddenPath(label)) findings.push(`${label}: private file path`);
    if (entry.name === 'app.asar') { inspectAsar(absolute); continue; }
    if (/\.(?:exe|AppImage|zip|7z|blockmap|pak|dll|bin|dat)$/i.test(entry.name)) continue;
    // A portable executable is checked through the unpacked app.asar generated with it.
    // Files up to 30 MiB are inspected; Chromium's own third-party notices are legitimate.
    if (statSync(absolute).size > 30 * 1024 * 1024) continue;
    const bytes = readFileSync(absolute);
    inspectBytes(label, bytes);
    if (/^(?:index|Despesas)\.html$/.test(entry.name)) inspectHtml(label, bytes);
  }
}

inspectDirectory(join(root, 'dist'), false);
inspectDirectory(join(root, 'release'), true);
if (process.argv[2] === '--archive' && process.argv[3]) inspectAsar(resolve(process.argv[3]));
if (!checkedHtml.some(path => path === join('dist', 'Despesas.html'))) findings.push('dist/Despesas.html: standalone demo not built');
if (existsSync(join(root, 'release')) && !checkedArchives.length) findings.push('release: no app.asar found to inspect the packaged source');
const report = { checkedFiles, checkedHtml, checkedArchives, findings, status: findings.length ? 'failed' : 'passed' };
console.log(JSON.stringify(report, null, 2));
if (existsSync(join(root, 'release'))) writeFileSync(join(root, 'release', 'artifact-audit.json'), `${JSON.stringify(report, null, 2)}\n`);
if (findings.length) process.exitCode = 1;
