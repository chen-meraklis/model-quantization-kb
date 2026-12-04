import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { MODELS } from '../3d/models/registry.js';
import { BUILTIN_MODELS } from '../assets/runtime/model.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skipDirs = new Set(['.git', 'node_modules', '.screenshots', '.trae', '.trae-html-share-packages', 'msmodelslim_src']);
function listFiles(dir, prefix = '') {
  return readdirSync(dir, { withFileTypes: true })
    .filter(entry => !skipDirs.has(entry.name))
    .flatMap(entry => {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      return entry.isDirectory() ? listFiles(path.join(dir, entry.name), relative) : [relative];
    })
    .sort();
}
let tracked;
try {
  tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', windowsHide: true }).split('\0').filter(file => file && existsSync(path.join(root, file)));
} catch {
  tracked = listFiles(root);
}
const pages = tracked.filter(file => file.endsWith('.html'));
const context = { window: {} };
vm.createContext(context);
vm.runInContext(readFileSync(path.join(root, 'assets/data.js'), 'utf8'), context);
vm.runInContext(readFileSync(path.join(root, 'assets/glossary-data.js'), 'utf8'), context);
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
const denseFields = [];
const externalSources = new Set();
const sourceSnapshots = new Set();
const snapshotTrees = new Map();
const pageLinks = new Map(pages.map(file => [file, new Set()]));
function sectionInventory(main) {
  const headings = [...main.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)];
  return headings.map((heading, index) => {
    const body = main.slice(heading.index, headings[index + 1]?.index || main.length);
    const prefix = main.slice(0, heading.index);
    const section = [...prefix.matchAll(/<section\b([^>]*)>/gi)].at(-1)?.[1] || '';
    const anchor = section.match(/\bid=["']([^"']+)["']/)?.[1] || '';
    return {
      heading: strip(heading[1]) || '动态面板', anchor,
      summary: strip(body.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1] || '').slice(0, 140),
      characters: strip(body).length,
      tables: (body.match(/<table\b/gi) || []).length,
      figures: (body.match(/<(?:svg|figure|canvas)\b/gi) || []).length,
      paragraphsOver220: [...body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].filter(match => strip(match[1]).length > 220).length
    };
  });
}
function registerProse(text, location) {
  if (text.length < 70) return;
  const locations = prose.get(text) || new Set();
  locations.add(location);
  prose.set(text, locations);
}
for (const [file, document] of documents) {
  if (file === 'algorithms.html' || file === 'modes.html') entries.forEach(entry => document.ids.add('algo-' + entry.id));
  if (file === 'pipeline.html') steps.forEach(step => document.ids.add(step.id));
  for (const id of document.duplicateIds) errors.push(`${file}: duplicate id ${id}`);
  const main = document.html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] || document.html;
  const paragraphs = [...main.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map(match => strip(match[1])).filter(Boolean);
  if (!file.startsWith('审计报告/')) {
    for (const match of main.matchAll(/<(p|li|td)\b[^>]*>([\s\S]*?)<\/\1>/gi)) registerProse(strip(match[2]), file);
    for (const match of main.matchAll(/<svg\b[^>]*>([\s\S]*?)<\/svg>/gi)) registerProse(strip(match[1]), file + ':svg');
  }
  inventory.push({ file, title: strip(document.html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || ''), sections: sectionInventory(main), proseCharacters: strip(main).length, longParagraphs: paragraphs.filter(value => value.length > 220).length });
}
function checkLink(file, reference) {
  if (!reference || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(reference)) return;
  const [pathname, fragment] = reference.split('#');
  let decoded;
  try { decoded = decodeURIComponent(pathname.split('?')[0]); } catch { errors.push(`${file}: invalid URL ${reference}`); return; }
  let target = decoded ? path.posix.normalize(decoded.startsWith('/') ? decoded.slice(1) : path.posix.join(path.posix.dirname(file), decoded)) : file;
  if (target === '.' || target.endsWith('/')) target = (target === '.' ? '' : target) + 'index.html';
  if (existsSync(path.join(root, target)) && !path.posix.extname(target)) target += '/index.html';
  if (!existsSync(path.join(root, target))) { errors.push(`${file}: missing file ${reference}`); return; }
  if (fragment && documents.has(target)) {
    let anchor;
    try { anchor = decodeURIComponent(fragment); } catch { errors.push(`${file}: invalid anchor ${reference}`); return; }
    if (!documents.get(target).ids.has(anchor)) errors.push(`${file}: missing anchor ${reference}`);
  }
  if (documents.has(target)) pageLinks.get(file)?.add(target);
}
for (const [file, document] of documents) {
  for (const match of document.html.matchAll(/\b(?:href|src)=["']([^"']+)["']/g)) {
    checkLink(file, match[1]);
    if (/^https:\/\//.test(match[1])) checkSource(file, match[1]);
  }
}

/* 页面样板约束：17 个真实页面（带 data-page）的 head / footer 结构与版本号引用必须一致。
   样板本身保持手写，这里只防漂移；版本号数值由 scripts/sync-versions.mjs --check 负责。 */
const assetVersions = JSON.parse(readFileSync(path.join(root, 'scripts/asset-versions.json'), 'utf8'));
const HEAD_BOILERPLATE = [
  '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1">',
  '<link rel="icon" href="assets/favicon.svg',
  '<meta property="og:type" content="website">',
  '<script src="assets/theme-boot.js?v=',
  '<link rel="stylesheet" href="assets/site.css?v='
];
const FOOTER_NOTES = new Set([
  '内容整理自公开技术资料与开源实现；量化示例与部署约束以昇腾 / msmodelslim 为主要参考，其他生态以对应版本文档为准。',
  '内容整理自公开技术资料与开源实现；具体行为以对应版本文档为准。',
  '数据引自公开技术资料与公开最佳实践；复现时请沿用原文配置。',
  '条目整理自公开技术资料与开源实现；具体行为以对应版本文档为准。'
]);
const attr = (html, pattern) => html.match(pattern)?.[1] ?? '';
for (const [file, document] of documents) {
  if (file.includes('/') || !document.html.includes('data-page="')) continue;
  const head = document.html.match(/<head>([\s\S]*?)<\/head>/i)?.[1] || '';
  for (const line of HEAD_BOILERPLATE) if (!head.includes(line)) errors.push(`${file}: head 缺少固定样板 ${line}`);
  const title = attr(head, /<title>([\s\S]*?)<\/title>/i);
  const description = attr(head, /<meta name="description" content="([^"]*)"/i);
  if (attr(head, /<meta property="og:title" content="([^"]*)"/i) !== title) errors.push(`${file}: og:title 与 title 不一致`);
  if (attr(head, /<meta property="og:description" content="([^"]*)"/i) !== description) errors.push(`${file}: og:description 与 description 不一致`);
  const foot = document.html.match(/<footer class="site-foot">([\s\S]*?)<\/footer>/i)?.[1] || '';
  if (!/<div class="wrap">/.test(foot)) errors.push(`${file}: footer 缺少 div.wrap（mountPageNav 依赖）`);
  const firstCol = foot.match(/<div class="fcol">([\s\S]*?)<\/div>/i)?.[1] || '';
  const note = strip(firstCol.replace(/<b>[\s\S]*?<\/b>/i, ''));
  if (!FOOTER_NOTES.has(note)) errors.push(`${file}: footer 首列文案不在白名单内 → ${note}`);
  for (const match of document.html.matchAll(/\b(?:href|src)=["'](assets\/[^"']+?)\?v=\d+["']/g)) {
    if (!assetVersions[match[1]]) errors.push(`${file}: ${match[1]} 未登记在 scripts/asset-versions.json`);
  }
}
const entryIds = new Set(entries.map(entry => entry.id));
if (entryIds.size !== entries.length) errors.push('assets/data.js: duplicate entry IDs');
for (const entry of entries) {
  if (!context.window.AXES.some(axis => axis.name === entry.axis && axis.kinds.some(kind => kind.name === entry.cat))) errors.push(`${entry.id}: invalid axis/category`);
  if (!entry.read?.length || !entry.sources?.length) errors.push(`${entry.id}: missing topic/source links`);
  for (const topic of entry.topics || []) if (!context.window.CONTENT_TOPICS[topic]) errors.push(`${entry.id}: unknown topic ${topic}`);
  for (const [, reference] of entry.read || []) checkLink('algorithms.html', reference);
  for (const [, reference] of entry.sources || []) checkSource('algorithms.html', reference);
  for (const step of entry.steps || []) if (!steps.some(item => item.id === step)) errors.push(`${entry.id}: missing step ${step}`);
  for (const related of entry.related || []) if (!entryIds.has(related)) errors.push(`${entry.id}: missing related entry ${related}`);
  for (const [name, field] of Object.entries(entry).filter(([, value]) => typeof value === 'string')) {
    for (const match of field.matchAll(/\bhref=["']([^"']+)["']/g)) checkLink('algorithms.html', match[1]);
    if (!['src', 'cfg'].includes(name)) registerProse(field, `algorithms.html#algo-${entry.id}:${name}`);
    if (field.length > 220) denseFields.push({ entry: entry.id, field: name, characters: field.length });
  }
}
for (const step of steps) {
  for (const [, reference] of step.read || []) checkLink('pipeline.html', reference);
  for (const [, reference] of step.docs || []) checkSource('pipeline.html', context.window.sourceReference(reference)?.[1]);
  for (const field of ['brief', 'objective', 'ops', 'outputs', 'risks']) {
    for (const text of [step[field]].flat().filter(Boolean)) registerProse(text, `pipeline.html#${step.id}:${field}`);
  }
}
function checkSource(file, reference) {
  if (!reference) { errors.push(`${file}: unresolved source`); return; }
  if (!/^https:\/\//.test(reference)) { checkLink(file, reference); return; }
  try { new URL(reference); } catch { errors.push(`${file}: invalid source URL ${reference}`); return; }
  externalSources.add(reference);
  if (reference.startsWith(context.window.MODEL_SLIM_SOURCE)) {
    const sourcePath = reference.slice(context.window.MODEL_SLIM_SOURCE.length);
    sourceSnapshots.add(sourcePath);
    if (existsSync(path.join(root, 'msmodelslim_src/.git'))) {
      const revision = context.window.MODEL_SLIM_SOURCE.split('/').filter(Boolean).at(-1);
      if (!snapshotTrees.has(revision)) snapshotTrees.set(revision, new Set(execFileSync('git', ['ls-tree', '-r', '--name-only', revision], {cwd: path.join(root, 'msmodelslim_src'), encoding:'utf8', windowsHide:true}).trim().split('\n')));
      const tree = snapshotTrees.get(revision);
      if (!tree.has(sourcePath) && ![...tree].some(filePath => filePath.startsWith(sourcePath.replace(/\/$/, '') + '/'))) errors.push(`${file}: source missing at pinned revision ${sourcePath}`);
    }
  }
}
const siteScript = readFileSync(path.join(root, 'assets/site.js'), 'utf8');
const navigation = vm.runInNewContext(siteScript.match(/var PAGES = (\[[\s\S]*?\n {2}\]);/)[1]);
const groups = vm.runInNewContext(siteScript.match(/var GROUPS = (\[[\s\S]*?\n {2}\]);/)[1]);
if (new Set(navigation.map(page => page.k)).size !== navigation.length) errors.push('navigation: duplicate page keys');
for (const page of navigation) {
  checkLink('index.html', page.href);
  const document = documents.get(page.href);
  if (!document?.html.includes(`data-page="${page.k}"`)) errors.push(`${page.href}: navigation key does not match page`);
  if (page.group && !groups.some(group => group.id === page.group)) errors.push(`${page.href}: missing navigation group`);
  if (page.group) checkLink('index.html', `index.html#category-${page.group}`);
  if (page.group && !documents.get('index.html').html.includes(`href="${page.href}"`)) errors.push(`${page.href}: missing homepage entry`);
}
for (const [topic, [, reference]] of Object.entries(context.window.CONTENT_TOPICS)) {
  checkLink('algorithms.html', reference);
  if (!entries.some(entry => entry.topics.includes(topic))) errors.push(`unused topic ${topic}`);
}
for (const id of Object.keys(context.window.ENTRY_TOPICS)) if (!entryIds.has(id)) errors.push(`topic override without entry ${id}`);
const glossaryNames = [...documents.get('algorithms.html').html.matchAll(/class=["']term["'][^>]*>\s*<b>([\s\S]*?)<\/b>/g)].map(match => strip(match[1]));
if (glossaryNames.join('|') !== context.window.TERMS.map(term => term.name).join('|')) errors.push('glossary: term names/order differ from data');
const dynamicModels = [...MODELS.map(model => ({surface: '3d', ...model})), ...BUILTIN_MODELS.map(model => ({surface: 'runtime', ...model}))];
for (const model of dynamicModels) for (const source of model.sources || []) checkSource(model.surface === '3d' ? '3d/index.html' : 'runtime.html', source.url);
for (const file of tracked.filter(file => file.endsWith('.js'))) {
  for (const match of readFileSync(path.join(root, file), 'utf8').matchAll(/\b(?:from\s*|import\s*)["'](\.[^"']+)["']/g)) checkLink(file, match[1]);
}
const reached = new Set(['index.html']);
for (const file of reached) for (const target of pageLinks.get(file) || []) reached.add(target);
for (const page of navigation) if (!reached.has(page.href)) errors.push(`${page.href}: unreachable from homepage`);
const duplicates = [...prose].filter(([, files]) => files.size > 1).map(([text, files]) => ({ text, files: [...files] }));
const report = { pages: inventory.length, entries: entries.length, steps: steps.length, terms: context.window.TERMS?.length || 0, navigationGroups: groups, inventory, dynamicModels: dynamicModels.map(model => ({surface:model.surface, id:model.id, name:model.name, sources:model.sources?.length || 0})), topicLinks: entries.reduce((count, entry) => count + entry.read.length, 0), externalSourceLinks: externalSources.size, pinnedModelSlimPaths: sourceSnapshots.size, sourceSnapshotAvailable: existsSync(path.join(root, 'msmodelslim_src/.git')), denseFields, exactRepeatedParagraphs: duplicates, errors: [...new Set(errors)].sort() };
if (process.argv.includes('--json')) console.log(JSON.stringify(report, null, 2));
else if (process.argv.includes('--markdown')) {
  console.log('# 逐节内容清单\n\n由 `node scripts/audit-content.mjs --markdown` 生成。摘要是该节入口文字，主题归属及去重决策见 [内容审计](content-audit.md)。字符数包括表格正文，不含 SVG、脚本和样式；图形数量包括 SVG / figure / canvas，不能直接等同于信息量。\n');
  for (const page of inventory) {
    console.log(`## ${page.file}\n\n${page.title}\n\n| 节 / 入口 | 内容摘要 | 正文字数 | 表格 / 图形 |\n| --- | --- | ---: | --- |`);
    if (!page.sections.length) console.log(`| 动态工具 | ${page.file === 'runtime.html' ? '模型总览、重复层目录、算子展开、生成与验证、量化与来源详情；完整说明见 runtime-explorer.md' : '路由回退'} | ${page.proseCharacters} | 动态渲染 |`);
    for (const section of page.sections) console.log(`| ${section.heading}${section.anchor ? ' · ' + section.anchor : ''} | ${(section.summary || '交互 / 结构化内容').replaceAll('|', ' / ')} | ${section.characters} | ${section.tables} / ${section.figures} |`);
    console.log('');
  }
  console.log(`动态内容另覆盖 ${entries.length} 条实现与证据、${steps.length} 个流程、${report.terms} 个术语、${dynamicModels.length} 个结构工具条目（含教学模板）；${report.topicLinks} 个主题引用，${report.pinnedModelSlimPaths} 个固定版本来源路径。`);
}
else {
  console.log(`${report.pages} pages · ${report.entries} entries · ${report.steps} steps · ${report.terms} terms`);
  inventory.forEach(page => console.log(`${page.file}: ${page.proseCharacters} prose chars, ${page.sections.length} sections, ${page.longParagraphs} paragraphs >220 chars`));
  console.log(`${duplicates.length} repeated prose paragraphs (>=70 chars); ${report.errors.length} link/data errors`);
  console.log(`${report.topicLinks} topic links · ${report.pinnedModelSlimPaths} pinned source paths · ${dynamicModels.length} model records · ${denseFields.length} entry fields >220 chars`);
  if (!report.sourceSnapshotAvailable) console.log('Source snapshot unavailable: pinned source paths were not checked locally.');
  report.errors.forEach(error => console.error(error));
}
if (report.errors.length) process.exitCode = 1;
