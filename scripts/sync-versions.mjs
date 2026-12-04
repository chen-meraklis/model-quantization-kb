// 资源版本号单点真相：把 scripts/asset-versions.json 里的版本号同步到所有引用处。
//   node scripts/sync-versions.mjs              改写（幂等）
//   node scripts/sync-versions.mjs --check      只校验，有差异则非零退出
//   node scripts/sync-versions.mjs --bump a.js  把指定资源的版本号 +1 并同步
// 扫描范围：根目录 *.html 的 href/src、assets/ 下 js 的 import、assets/ 下 md 的 href/src。
// 只改真实引用，不动注释里的路径（否则 `node assets/bitcodes.js` 这类说明会被改坏）。
// 3d/ 与 审计报告/ 有各自的版本号体系，不纳入。
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tablePath = path.join(root, 'scripts/asset-versions.json');
const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const bumpIndex = args.indexOf('--bump');
const bumpTargets = bumpIndex >= 0 ? args.slice(bumpIndex + 1).filter(arg => !arg.startsWith('--')) : [];

const versions = JSON.parse(readFileSync(tablePath, 'utf8'));

if (bumpTargets.length) {
  if (checkOnly) {
    console.error('--check 与 --bump 不能同时使用');
    process.exit(1);
  }
  const unknown = bumpTargets.filter(target => versions[target] === undefined);
  if (unknown.length) {
    console.error(`--bump 收到未登记的资源：${unknown.join('、')}`);
    process.exit(1);
  }
  for (const target of bumpTargets) versions[target] += 1;
  writeFileSync(tablePath, `${JSON.stringify(versions, null, 2)}\n`);
  console.log(`已升版本：${bumpTargets.map(target => `${target} → ${versions[target]}`).join('、')}`);
}

function scanTargets() {
  const html = readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.html'))
    .map(entry => entry.name)
    .sort();
  const assets = [];
  (function walk(dir) {
    for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const relative = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name === 'vendor') continue;
        walk(relative);
      } else if (/\.(?:js|mjs|md)$/.test(entry.name)) {
        assets.push(relative);
      }
    }
  })('assets');
  return [...html, ...assets.sort()];
}

function resolveRef(file, ref) {
  const candidates = [path.posix.normalize(ref)];
  if (file.startsWith('assets/')) candidates.push(path.posix.normalize(path.posix.join(path.posix.dirname(file), ref)));
  return candidates.find(candidate => versions[candidate] !== undefined) || null;
}

const PATH = '((?:assets/|\\.{1,2}/)[A-Za-z0-9_./-]+\\.(?:js|mjs|css|svg))';
const PATTERNS = [
  // <link href="…"> / <script src="…">（含 markdown 与 <pre> 里的示例）
  { re: new RegExp(`(\\b(?:href|src)=)(["'])${PATH}(\\?v=(\\d+))?\\2`, 'g'), head: 1, quote: 2, ref: 3, query: 4, current: 5 },
  // import … from './x.js' / import './x.js' / import('./x.js')
  { re: new RegExp(`(\\bfrom\\s+|\\bimport\\s*\\(?\\s*)(["'])${PATH}(\\?v=(\\d+))?\\2`, 'g'), head: 1, quote: 2, ref: 3, query: 4, current: 5 },
  // 脚本里按需加载用的地址常量，如 site.js 的 LAZY_DATA
  { re: new RegExp(`(["'])${PATH}(\\?v=(\\d+))?\\1`, 'g'), head: 0, quote: 1, ref: 2, query: 3, current: 4 }
];

const problems = [];
const changes = [];
const seen = new Set();

for (const file of scanTargets()) {
  const absolute = path.join(root, file);
  const source = readFileSync(absolute, 'utf8');
  let next = source;
  for (const { re, head, quote, ref: refIndex, query: queryIndex, current: currentIndex } of PATTERNS) {
    next = next.replace(re, (match, ...groups) => {
      const ref = groups[refIndex - 1];
      const query = groups[queryIndex - 1];
      const current = groups[currentIndex - 1];
      const key = resolveRef(file, ref);
      if (!key) {
        const plain = path.posix.normalize(ref.startsWith('.') ? path.posix.join(path.posix.dirname(file), ref) : ref);
        if (plain.startsWith('assets/') && existsSync(path.join(root, plain)) && !versions[plain]) {
          problems.push(`${file}：引用了未登记的资源 ${plain}`);
        }
        return match;
      }
      seen.add(key);
      const wanted = versions[key];
      if (query && Number(current) === wanted) return match;
      changes.push(`${file}：${ref}${query ? `?v=${current}` : ''} → ${ref}?v=${wanted}`);
      const headText = head ? groups[head - 1] : '';
      return `${headText}${groups[quote - 1]}${ref}?v=${wanted}${groups[quote - 1]}`;
    });
  }
  if (next !== source) {
    if (checkOnly) problems.push(`${file}：版本号与 scripts/asset-versions.json 不一致`);
    else writeFileSync(absolute, next);
  }
}

for (const key of Object.keys(versions)) {
  if (!seen.has(key)) problems.push(`scripts/asset-versions.json：${key} 没有任何引用`);
}

if (checkOnly) {
  if (problems.length) {
    console.error('资源版本号校验未通过：');
    for (const change of changes) console.error(`  ${change}`);
    for (const problem of problems) console.error(`  ${problem}`);
    process.exit(1);
  }
  console.log(`资源版本号一致（${seen.size} 个资源）。`);
} else {
  for (const change of changes) console.log(change);
  if (problems.length) {
    console.error('发现问题：');
    for (const problem of problems) console.error(`  ${problem}`);
    process.exit(1);
  }
  console.log(changes.length ? `已同步 ${changes.length} 处引用。` : '无需改动。');
}
