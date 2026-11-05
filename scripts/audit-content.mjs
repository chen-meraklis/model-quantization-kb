import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');
const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', windowsHide: true }).split('\0').filter(Boolean);
const pages = tracked.filter(file => file.endsWith('.html'));
const context = { window: {} };
vm.createContext(context);
vm.runInContext(readFileSync(path.join(root, 'assets/data.js'), 'utf8'), context);
const entries = context.window.RAW;
const steps = context.window.STEPS;
const strip = html => html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '').replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const documents = new Map(pages.map(file => {
  const html = readFileSync(path.join(root, file), 'utf8');
  const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1]);
  return [file, { html, ids: new Set(ids), duplicateIds: ids.filter((id, index) => ids.indexOf(id) !== index) }];
}));
const errors = [];
const prose = new Map();
const inventory = [];
for (const [file, document] of documents) {
  if (file === 'algorithms.html') entries.forEach(entry => document.ids.add('algo-' + entry.id));
  if (file === 'pipeline.html') steps.forEach(step => document.ids.add(step.id));
  for (const id of document.duplicateIds) errors.push(`${file}: duplicate id ${id}`);
  const main = document.html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] || document.html;
  const paragraphs = [...main.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map(match => strip(match[1])).filter(Boolean);
  for (const paragraph of paragraphs.filter(value => value.length >= 70)) {
    const files = prose.get(paragraph) || new Set();
    files.add(file);
    prose.set(paragraph, files);
  }
  inventory.push({ file, title: strip(document.html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || ''), sections: [...main.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].map(match => strip(match[1])), proseCharacters: strip(main).length, longParagraphs: paragraphs.filter(value => value.length > 220).length });
}
function checkLink(file, reference) {
  if (!reference || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(reference)) return;
  const [pathname, fragment] = reference.split('#');
  let decoded;
  try { decoded = decodeURIComponent(pathname.split('?')[0]); } catch { errors.push(`${file}: invalid URL ${reference}`); return; }
  let target = decoded ? path.posix.normalize(path.posix.join(path.posix.dirname(file), decoded)) : file;
  if (target.endsWith('/')) target += 'index.html';
  if (!existsSync(path.join(root, target))) { errors.push(`${file}: missing file ${reference}`); return; }
  if (fragment && documents.has(target)) {
    let anchor;
    try { anchor = decodeURIComponent(fragment); } catch { errors.push(`${file}: invalid anchor ${reference}`); return; }
    if (!documents.get(target).ids.has(anchor)) errors.push(`${file}: missing anchor ${reference}`);
  }
}
for (const [file, document] of documents) {
  for (const match of document.html.matchAll(/\b(?:href|src)=["']([^"']+)["']/g)) checkLink(file, match[1]);
}
const entryIds = new Set(entries.map(entry => entry.id));
if (entryIds.size !== entries.length) errors.push('assets/data.js: duplicate entry IDs');
for (const entry of entries) {
  for (const step of entry.steps || []) if (!steps.some(item => item.id === step)) errors.push(`${entry.id}: missing step ${step}`);
  for (const related of entry.related || []) if (!entryIds.has(related)) errors.push(`${entry.id}: missing related entry ${related}`);
  for (const field of Object.values(entry).filter(value => typeof value === 'string')) {
    for (const match of field.matchAll(/\bhref=["']([^"']+)["']/g)) checkLink('algorithms.html', match[1]);
  }
}
for (const step of steps) {
  for (const [, reference] of step.read || []) checkLink('pipeline.html', reference);
}
const duplicates = [...prose].filter(([, files]) => files.size > 1).map(([text, files]) => ({ text, files: [...files] }));
const report = { pages: inventory.length, entries: entries.length, steps: steps.length, terms: context.window.TERMS?.length || 0, inventory, exactRepeatedParagraphs: duplicates, errors: [...new Set(errors)].sort() };
if (process.argv.includes('--json')) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`${report.pages} pages · ${report.entries} entries · ${report.steps} steps · ${report.terms} terms`);
  inventory.forEach(page => console.log(`${page.file}: ${page.proseCharacters} prose chars, ${page.sections.length} sections, ${page.longParagraphs} paragraphs >220 chars`));
  console.log(`${duplicates.length} repeated prose paragraphs (>=70 chars); ${report.errors.length} link/data errors`);
  report.errors.forEach(error => console.error(error));
}
if (report.errors.length) process.exitCode = 1;
