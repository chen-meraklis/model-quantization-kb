import { QUANT_LEGEND, SCHEMES, quantInfoFor } from './quant.js';
import { copy, zhLabel } from './i18n.js';

export const chapters = [];
export let duration = 0;
export let cues = [];

const ROLE_ORDER = ['attn', 'sparse', 'index', 'moe', 'residual', 'memory', 'vision', 'projector', 'head', 'draft'];
const ROLE_META = {
  attn: { label: '注意力', aliases: ['attn', 'attention', 'encoderAttention'], facts: ['heads', 'headDim', 'layers', 'encoder', 'decoder'] },
  sparse: { label: '稀疏与混合注意力', aliases: ['sparse', 'decoderAttention', 'hybridAttention'], facts: ['window', 'topk', 'candidatePool', 'fullLayers', 'reindexLayers'] },
  index: { label: '检索索引', aliases: ['index', 'indexer', 'retrieval'], facts: ['topk', 'candidatePool'] },
  moe: { label: '前馈与专家', aliases: ['moe', 'ffn', 'experts'], facts: ['routedExperts', 'activeExperts', 'sharedExperts', 'expertHidden'] },
  residual: { label: '残差路径', aliases: ['residual', 'norm', 'residuals'], facts: ['residualStreams'] },
  memory: { label: '记忆与缓存', aliases: ['memory', 'cache', 'kv'], facts: ['cacheBytes', 'window', 'memory'] },
  vision: { label: '视觉编码', aliases: ['vision', 'visionEncoder'], facts: ['visionLayers', 'vision'] },
  projector: { label: '视觉投影', aliases: ['projector', 'visionProjector'], facts: ['projector'] },
  head: { label: '输出头', aliases: ['head', 'output', 'softmax'], facts: ['vocab'] },
  draft: { label: '草稿与验证', aliases: ['draft', 'drafting', 'mtp'], facts: ['mtpLayers', 'draft'] },
};

const QUANT_ROLES = {
  w4a8: ['moe'],
  w8a8: ['index', 'vision', 'projector', 'head', 'draft', 'attn'],
  fp8: ['sparse', 'attn'],
  kv: ['memory', 'sparse'],
  bf16: ['residual'],
};

const FACT_LABELS = {
  heads: '注意力头',
  headDim: '头维度',
  layers: '层数',
  encoder: '编码器层',
  decoder: '解码器层',
  window: '窗口',
  topk: 'Top-k',
  candidatePool: '候选池',
  fullLayers: '完整层',
  reindexLayers: '重建索引层',
  routedExperts: '路由专家',
  activeExperts: '激活专家',
  sharedExperts: '共享专家',
  expertHidden: '专家隐藏维度',
  residualStreams: '残差流',
  cacheBytes: '缓存字节',
  memory: '记忆',
  visionLayers: '视觉层',
  vision: '视觉',
  projector: '投影器',
  vocab: '词表',
  mtpLayers: 'MTP 层',
  draft: '草稿',
};

let comparison = { left: null, right: null };
let quantActive = false;

function nodeId(value) {
  if (typeof value === 'string') return value || null;
  if (Array.isArray(value)) return nodeId(value[0]);
  if (value && typeof value === 'object') return nodeId(value.id ?? value.node ?? value.nodes?.[0]);
  return null;
}

function roleValue(model, role) {
  if (!role) return null;
  const roles = model?.roles;
  if (!roles || typeof roles !== 'object') return null;
  for (const key of ROLE_META[role]?.aliases || [role]) {
    if (Object.prototype.hasOwnProperty.call(roles, key)) return nodeId(roles[key]);
  }
  return null;
}

function firstRole(model, roles) {
  for (const role of roles) {
    const value = roleValue(model, role);
    if (value) return value;
  }
  return null;
}

function schemeTarget(model, key) {
  if (!key) return null;
  if (Array.isArray(model?.nodes)) {
    const matching = new Set(model.nodes.filter(candidate => candidate.part && quantInfoFor(candidate).key === key).map(candidate => candidate.id));
    for (const role of QUANT_ROLES[key] || []) {
      const target = roleValue(model, role);
      if (target && matching.has(target)) return target;
    }
    return matching.values().next().value ?? null;
  }
  return firstRole(model, QUANT_ROLES[key]);
}

function modelName(model, fallback) {
  return model?.short || model?.name || model?.id || fallback;
}

function cleanText(value) {
  if (value == null) return '';
  if (Array.isArray(value)) return value.map(cleanText).filter(Boolean).join('；');
  if (typeof value === 'object') return Object.values(value).map(cleanText).filter(Boolean).join('；');
  return String(value).trim();
}

// 拼接多段旁白：先去掉各段结尾的句号/分号，避免出现「。；」这类重复标点。
function joinZh(parts) {
  return parts.filter(Boolean).map(part => part.replace(/[。；;]+$/u, '')).join('；');
}

function formatFact(value) {
  if (Array.isArray(value)) return value.map(formatFact).filter(Boolean).join('、');
  if (value && typeof value === 'object') return Object.values(value).map(formatFact).filter(Boolean).join('、');
  if (typeof value === 'number' && Number.isFinite(value)) return value.toLocaleString('en-US');
  return cleanText(value);
}

function roleFact(model, role) {
  const facts = model?.facts;
  if (!facts || typeof facts !== 'object') return '';
  const parts = [];
  for (const key of ROLE_META[role]?.facts || []) {
    const value = facts[key];
    if (value == null || value === '' || (Array.isArray(value) && value.length === 0)) continue;
    const label = FACT_LABELS[key] || zhLabel(key);
    parts.push(`${label} ${formatFact(value)}`);
    if (parts.length === 3) break;
  }
  return parts.join(' · ');
}

function roleNote(model, role) {
  const notes = model?.notes;
  if (!notes) return '';
  if (typeof notes === 'object' && !Array.isArray(notes)) {
    for (const key of ROLE_META[role]?.aliases || [role]) {
      const value = notes[key];
      if (value) return cleanText(value);
    }
    return '';
  }
  const text = cleanText(notes);
  const label = ROLE_META[role]?.label || '';
  return label && text.includes(label) ? text : '';
}

function overviewNarration(model, fallback = '未提供架构说明') {
  if (!model) return fallback;
  const parts = [cleanText(model.tagline), cleanText(model.summary)].filter(Boolean);
  if (parts.length) return joinZh(parts);
  const facts = roleFact(model, 'attn') || roleFact(model, 'moe');
  if (facts) return facts;
  return cleanText(model.notes) || fallback;
}

function roleNarration(model, role, fallback = '未提供对应说明') {
  if (!model) return fallback;
  return roleNote(model, role) || roleFact(model, role) || cleanText(model.tagline) || cleanText(model.summary) || cleanText(model.notes) || fallback;
}

function isOriginal(model) {
  return /original|transformer|vaswani/i.test(`${model?.id || ''} ${model?.name || ''} ${model?.short || ''}`);
}

function isDeepSeekV41(model) {
  return model?.id === 'deepseek' || /deepseek[\s_-]*v?4[._-]?1|v4[._-]?1[\s_-]*flash/i.test(`${model?.id || ''} ${model?.name || ''} ${model?.short || ''}`);
}

function targetPair(left, right, leftRole, rightRole = leftRole) {
  const leftTarget = roleValue(left, leftRole);
  return right ? [leftTarget, roleValue(right, rightRole)] : [leftTarget];
}

function dedicatedChapters(left, right) {
  const leftName = modelName(left, '原版 Transformer');
  const rightName = modelName(right, 'DeepSeek V4.1');
  const overview = `${joinZh([
    `${leftName}：${overviewNarration(left, '6 个编码层与 6 个解码层')}`,
    `${rightName}：${overviewNarration(right, '20 个因果编码层与 20 个解码层')}`,
  ])}。沿数据流对照注意力、专家、记忆与输出。`;
  return [
    {
      id: 'workload', name: '任务', title: '架构总览', duration: 6, cues: [
        { at: 0, overview: true, targets: right ? [null, null] : [null], caption: overview },
        { at: 3, targets: targetPair(left, right, 'attn'), title: zhLabel('Encoder attention'), caption: '原版编码器使用双向注意力；V4.1 编码器采用因果注意力，让各层沿同一方向处理序列。' },
      ],
    },
    {
      id: 'attention', name: '注意力', title: '解码器注意力', duration: 10, cues: [
        { at: 0, targets: targetPair(left, right, 'sparse'), caption: '原版解码器使用稠密因果注意力；V4.1 把稀疏全局检索与局部注意力组合起来。' },
        { at: 4, targets: targetPair(left, right, 'sparse', 'index'), title: zhLabel('Global retrieval'), caption: 'V4.1 的索引器从历史中挑选至多 512 个全局条目；原版没有独立的检索索引。' },
        { at: 7, targets: targetPair(left, right, 'sparse'), title: zhLabel('Local attention'), caption: 'V4.1 使用 128 token 的局部窗口；原版关注此前所有目标位置。' },
      ],
    },
    {
      id: 'reuse', name: '复用', title: '注意力记忆', duration: 9, cues: [
        { at: 0, targets: targetPair(left, right, 'sparse'), title: zhLabel('Full layers'), caption: '原版每个解码层单独计算 K/V；V4.1 完整层建立新的全局 K/V 与检索索引。' },
        { at: 3, targets: targetPair(left, right, 'sparse', 'memory'), title: zhLabel('Reuse layers'), caption: 'V4.1 复用层共享全局 K/V 和检索索引；原版仍按层维护自己的 K/V。' },
        { at: 6, targets: targetPair(left, right, 'sparse', 'index'), title: zhLabel('Reindex layers'), caption: 'V4.1 重建索引层复用全局 K/V，只重新计算候选索引。' },
      ],
    },
    {
      id: 'experts', name: '专家', title: '前馈层', duration: 8, cues: [
        { at: 0, targets: targetPair(left, right, 'moe'), caption: '原版使用宽度 2,048 的稠密前馈层；V4.1 配置 384 个路由专家和 1 个共享专家。' },
        { at: 4, targets: targetPair(left, right, 'moe'), closer: true, title: zhLabel('Expert activation'), caption: '原版对每个 token 执行完整前馈计算；V4.1 每个 token 激活 6 个路由专家和 1 个共享专家。' },
      ],
    },
    {
      id: 'residuals', name: '残差路径', title: '残差连接', duration: 5, cues: [
        { at: 0, targets: targetPair(left, right, 'residual'), caption: '原版只有一条残差流，并使用 Add & Norm；V4.1 使用四条残差流和 Single-Pass mHC。' },
      ],
    },
    {
      id: 'engram', name: '可学习记忆', title: 'Engram 记忆', duration: 8, cues: [
        { at: 0, targets: targetPair(left, right, null, 'memory'), caption: 'V4.1 额外加入两个可学习查表模块，Engram 参数总量为 196B。' },
        { at: 4, targets: targetPair(left, right, null, 'memory'), title: zhLabel('Global KV cache'), caption: '全局 KV 缓存保存当前上下文；Engram 保存训练得到的参数，两者用途不同。' },
      ],
    },
    {
      id: 'vision', name: '视觉', title: '视觉编码器', duration: 7, cues: [
        { at: 0, targets: targetPair(left, right, null, 'vision'), caption: '原版只接收文本；V4.1 增加 32 层视觉编码器，把图像切分为 patch。' },
        { at: 3, targets: targetPair(left, right, null, 'projector'), title: zhLabel('Vision projector'), caption: 'V4.1 先做 3×3 空间合并，再用两层投影器把视觉特征送入语言模型。' },
      ],
    },
    {
      id: 'drafting', name: '草稿生成', title: '下一 token 输出', duration: 7, cues: [
        { at: 0, targets: targetPair(left, right, 'head'), caption: '两套架构都会输出下一个 token 的概率分布。' },
        { at: 3, targets: targetPair(left, right, 'head', 'draft'), title: zhLabel('DSpark drafting'), caption: '原版逐 token 串行解码；V4.1 可一次草拟五个位置，再由主干网络验证。' },
      ],
    },
  ];
}

function genericChapters(left, right) {
  const models = right ? [left, right] : [left].filter(Boolean);
  const roles = ROLE_ORDER.filter(role => models.some(model => roleValue(model, role)));
  const overview = models.length
    ? joinZh(models.map((model, index) => `${modelName(model, index ? '右侧模型' : '左侧模型')}：${overviewNarration(model)}`))
    : '选择模型后，将按语义角色生成架构对照。';
  const result = [{
    id: 'generic-overview', name: '总览', title: '角色对照', duration: 6,
    cues: [{ at: 0, overview: true, targets: models.map(() => null), caption: `${overview}。` }],
  }];
  for (const role of roles) {
    const meta = ROLE_META[role];
    const targets = models.map(model => roleValue(model, role));
    const caption = joinZh(models.map((model, index) => `${modelName(model, index ? '右侧模型' : '左侧模型')}：${roleNarration(model, role)}`));
    result.push({
      id: `generic-${role}`, name: meta.label, title: meta.label, duration: 5,
      cues: [{ at: 0, targets, caption: `${caption}。` }],
    });
  }
  return result;
}

function quantChapters() {
  const models = comparison.right ? [comparison.left, comparison.right] : [comparison.left].filter(Boolean);
  const targets = role => models.map(model => schemeTarget(model, role));
  const result = [{
    id: 'quant-overview', name: '总览', title: '量化方案', duration: 6,
    cues: [{
      at: 0, overview: true, targets: models.map(() => null),
      caption: `量化导览按组件区分权重、激活、注意力中间结果与 KV 缓存。${copy('quantDisclaimer')}，具体精度仍需核对权重配置。`,
    }],
  }];
  for (const [key, scheme] of Object.entries(SCHEMES)) {
    const legend = QUANT_LEGEND.find(item => item.ink === scheme.ink || item.label.includes(scheme.label))?.label || scheme.name;
    result.push({
      id: `quant-${key}`, name: scheme.label, title: legend, duration: 8,
      cues: [{
        at: 0, targets: targets(key),
        caption: `${legend}：${scheme.name}。${copy('quantDisclaimer')}；这里展示的是组件与方案的对应关系，不代表已验证的逐算子精度。`,
      }],
    });
  }
  return result;
}

function comparisonChapters() {
  if (!comparison.left && !comparison.right) return dedicatedChapters(null, null);
  if (comparison.right && isOriginal(comparison.left) && isDeepSeekV41(comparison.right)) {
    return dedicatedChapters(comparison.left, comparison.right);
  }
  return genericChapters(comparison.left, comparison.right);
}

function rebuild(nextChapters) {
  let offset = 0;
  const nextCues = [];
  for (const chapter of nextChapters) {
    chapter.start = offset;
    chapter.cues.forEach((cue, cueIndex) => {
      nextCues.push({ ...cue, time: chapter.start + cue.at, chapterIndex: nextChapters.indexOf(chapter), cueIndex });
    });
    offset += chapter.duration;
  }
  chapters.splice(0, chapters.length, ...nextChapters);
  cues.splice(0, cues.length, ...nextCues);
  duration = offset;
}

export function setComparison(left, right) {
  comparison = { left: left || null, right: right || null };
  if (!quantActive) rebuild(comparisonChapters());
  else rebuild(quantChapters());
  return chapters;
}

export function setQuantTour(on) {
  quantActive = Boolean(on);
  rebuild(quantActive ? quantChapters() : comparisonChapters());
  return chapters;
}

function clampedTime(value) {
  const requested = Number(value);
  if (Number.isNaN(requested)) return 0;
  return Math.max(0, Math.min(duration, requested));
}

export function storyPosition(seconds) {
  const time = clampedTime(seconds);
  let index = 0;
  for (let i = 0; i < chapters.length; i += 1) {
    if (time >= chapters[i].start) index = i;
    else break;
  }
  const chapter = chapters[index] || { start: 0, duration: 0, cues: [] };
  const local = Math.max(0, Math.min(chapter.duration, time - chapter.start));
  let cueIndex = 0;
  for (let i = 0; i < chapter.cues.length; i += 1) {
    if (local >= chapter.cues[i].at) cueIndex = i;
    else break;
  }
  return {
    time,
    index,
    chapter,
    local,
    cueIndex,
    cue: chapter.cues[cueIndex] || null,
    complete: duration === 0 || time >= duration,
  };
}

export class StoryClock {
  constructor() {
    this.time = 0;
    this.playing = false;
    this.last = null;
    this.visible = true;
  }

  tick(now = 0, visible = this.visible) {
    const stamp = Number.isFinite(now) ? now : 0;
    this.time = Math.max(0, Math.min(duration, this.time));
    if (this.playing && visible && this.last !== null) {
      this.time = Math.min(duration, this.time + Math.max(0, stamp - this.last) / 1000);
    }
    this.last = stamp;
    if (this.time >= duration) this.playing = false;
    return storyPosition(this.time);
  }

  play(now = 0) {
    if (this.time >= duration) this.time = 0;
    this.playing = true;
    this.last = Number.isFinite(now) ? now : 0;
    return storyPosition(this.time);
  }

  pause(now) {
    if (now !== undefined) this.tick(now, this.visible);
    this.playing = false;
    this.last = null;
    return storyPosition(this.time);
  }

  seek(time, now = 0) {
    this.time = clampedTime(time);
    this.last = Number.isFinite(now) ? now : 0;
    if (this.time >= duration) this.playing = false;
    return storyPosition(this.time);
  }

  end(now = 0) {
    this.seek(duration, now);
    this.playing = false;
    this.last = null;
    return storyPosition(this.time);
  }

  replay(now = 0) {
    this.time = 0;
    this.playing = true;
    this.last = Number.isFinite(now) ? now : 0;
    return storyPosition(this.time);
  }

  hide() {
    this.visible = false;
    this.last = null;
    return storyPosition(this.time);
  }

  show(now = 0) {
    this.visible = true;
    this.last = Number.isFinite(now) ? now : 0;
    return storyPosition(this.time);
  }

  setVisible(visible, now = 0) {
    return visible ? this.show(now) : this.hide();
  }

  resetVisibility() {
    this.last = null;
  }
}

rebuild(dedicatedChapters(null, null));
