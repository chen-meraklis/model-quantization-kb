import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  chapters,
  cues,
  duration,
  setComparison,
  setQuantTour,
  storyPosition,
  StoryClock,
} from '../3d/story.mjs';
import { buildCameraPaths, sampleCameraPath } from '../3d/camera-path.mjs';
import { copy, zhLabel } from '../3d/i18n.js';
import { QUANT_LEGEND, SCHEMES, quantInfoFor } from '../3d/quant.js';
import { MODELS } from '../3d/models/registry.js';
import { blueprintFor } from '../3d/models/blueprints.js';

const original = {
  id: 'original',
  name: 'Original Transformer',
  short: 'Transformer',
  tagline: '6 encoder + 6 decoder',
  summary: '2017 dense encoder-decoder base',
  notes: ['Sequence-to-sequence decoding.'],
  facts: { layers: 12, encoder: 6, decoder: 6, heads: 8, routedExperts: 0, residualStreams: 1 },
  roles: {
    attn: 'old_attn', sparse: 'old_sparse', index: null, moe: 'old_moe', residual: 'old_residual',
    memory: null, vision: null, projector: null, head: 'old_head', draft: 'old_head',
  },
};

const deepseek = {
  id: 'deepseek',
  name: 'DeepSeek V4.1 Flash',
  short: 'DeepSeek V4.1',
  tagline: '20 encoder + 20 decoder',
  summary: 'Sparse attention with Engram and DSpark',
  notes: ['Authored V4.1 tour.'],
  facts: {
    layers: 40, encoder: 20, decoder: 20, heads: 64, topk: 512, window: 128,
    routedExperts: 384, activeExperts: 6, sharedExperts: 1, residualStreams: 4,
  },
  roles: {
    attn: 'new_attn', sparse: 'new_sparse', index: 'new_index', moe: 'new_moe', residual: 'new_residual',
    memory: 'new_memory', vision: 'new_vision', projector: 'new_projector', head: 'new_head', draft: 'new_draft',
  },
};

const alpha = {
  id: 'alpha',
  name: 'Alpha Architecture',
  short: 'Alpha',
  tagline: 'alpha-tagline',
  summary: 'alpha-summary',
  notes: { attn: 'alpha attention note' },
  facts: { heads: 16, routedExperts: 32, activeExperts: 4, residualStreams: 2 },
  roles: {
    attn: 'alpha_attn', sparse: 'alpha_sparse', index: 'alpha_index', moe: 'alpha_moe', residual: 'alpha_residual',
    memory: 'alpha_memory', vision: 'alpha_vision', projector: 'alpha_projector', head: 'alpha_head', draft: 'alpha_draft',
  },
};

const beta = {
  id: 'beta',
  name: 'Beta Architecture',
  short: 'Beta',
  tagline: 'beta-tagline',
  summary: 'beta-summary',
  notes: ['beta note'],
  facts: { heads: 24, topk: 256, routedExperts: 64, activeExperts: 8, residualStreams: 1 },
  roles: {
    attn: 'beta_attn', sparse: null, index: 'beta_index', moe: 'beta_moe', residual: 'beta_residual',
    memory: null, vision: null, projector: null, head: 'beta_head', draft: 'beta_draft',
  },
};

function graphFor(model, offset = 0) {
  const ids = [...new Set(Object.values(model.roles).filter(Boolean))];
  const nodes = ids.map((id, index) => ({
    id,
    x: offset + (index % 4) * 4,
    y: Math.floor(index / 4) * 3,
    z: (index % 2) * 0.8,
    w: 2,
    h: 1.2,
    d: 0.8,
  }));
  return {
    bounds: [offset - 2, offset + 12, -2, 8],
    nodes,
  };
}

const originalGraph = graphFor(original);
const deepseekGraph = graphFor(deepseek, 20);
const alphaGraph = graphFor(alpha);
const betaGraph = graphFor(beta, 20);

function assertNoBeats(value) {
  if (!value || typeof value !== 'object') return;
  assert.equal(Object.hasOwn(value, 'beats'), false);
  assert.equal(Object.hasOwn(value, 'beatsZh'), false);
  for (const child of Object.values(value)) assertNoBeats(child);
}

function assertTimeline(graphs) {
  assert.ok(chapters.length > 0);
  assert.ok(duration > 0);
  assert.equal(cues.length, chapters.reduce((sum, chapter) => sum + chapter.cues.length, 0));
  assertNoBeats(chapters);
  assertNoBeats(cues);
  let start = 0;
  for (const chapter of chapters) {
    assert.equal(chapter.start, start);
    assert.ok(chapter.duration > 0);
    assert.ok(chapter.cues.length > 0);
    for (const cue of chapter.cues) {
      assert.ok(cue.at >= 0 && cue.at < chapter.duration);
      assert.equal(typeof cue.caption, 'string');
      assert.ok(cue.caption.length > 0);
      assert.ok(Array.isArray(cue.targets));
      assert.equal(cue.targets.length, graphs.length);
      cue.targets.forEach((target, side) => {
        if (target !== null) assert.ok(graphs[side].nodes.some(node => node.id === target), `${target} missing from graph ${side}`);
      });
    }
    start += chapter.duration;
  }
  assert.equal(duration, start);
  assert.equal(storyPosition(-10).time, 0);
  assert.equal(storyPosition(duration / 2).time, duration / 2);
  assert.equal(storyPosition(duration + 10).time, duration);
  assert.equal(storyPosition(duration + 10).complete, true);
}

assert.equal(zhLabel('Encoder attention'), '编码器注意力');
assert.equal(zhLabel('Decoder attention'), '解码器注意力');
assert.equal(zhLabel('Global KV cache'), '全局 KV 缓存');
assert.equal(copy('quantTour'), '量化导览');

setComparison(original, deepseek);
assertTimeline([originalGraph, deepseekGraph]);
assert.equal(duration, 60);
assert.equal(chapters[0].id, 'workload');
assert.equal(chapters.length, 8);
assert.equal(cues.length, 17);
assert.deepEqual(cues.find(cue => cue.title === '全局检索').targets, ['old_sparse', 'new_index']);
assert.match(cues[0].caption, /6 encoder \+ 6 decoder/);
assert.match(cues[0].caption, /20 encoder \+ 20 decoder/);
const dedicatedDuration = duration;

setComparison(alpha, beta);
assertTimeline([alphaGraph, betaGraph]);
assert.equal(chapters[0].id, 'generic-overview');
assert.ok(chapters.some(chapter => chapter.id === 'generic-index'));
assert.match(cues[0].caption, /alpha-tagline/);
assert.match(cues[0].caption, /beta-tagline/);
assert.ok(chapters.find(chapter => chapter.id === 'generic-attn').cues[0].caption.includes('alpha attention note'));
const genericSnapshot = JSON.stringify({ chapters, cues, duration });

setQuantTour(true);
assertTimeline([alphaGraph, betaGraph]);
assert.equal(chapters[0].id, 'quant-overview');
assert.equal(duration, 46);
for (const [key, scheme] of Object.entries(SCHEMES)) {
  const chapter = chapters.find(value => value.id === `quant-${key}`);
  assert.ok(chapter, `missing quant chapter ${key}`);
  assert.ok(chapter.cues[0].caption.includes(scheme.name));
}
for (const item of QUANT_LEGEND) assert.ok(chapters.some(chapter => chapter.cues[0].caption.includes(item.label)));
setQuantTour(false);
assert.equal(JSON.stringify({ chapters, cues, duration }), genericSnapshot);

setComparison({ id: 'plain', roles: { attn: 'plain_attn' } }, { id: 'empty', roles: {} });
assertTimeline([{ nodes: [{ id: 'plain_attn', x: 0, y: 0, z: 0 }] }, { nodes: [] }]);
assert.deepEqual(chapters.find(chapter => chapter.id === 'generic-attn').cues[0].targets, ['plain_attn', null]);

setComparison(original, deepseek);
assert.equal(duration, dedicatedDuration);
const clock = new StoryClock();
assert.equal(clock.playing, false);
clock.play(1000);
assert.equal(clock.tick(2500).time, 1.5);
assert.equal(clock.pause(3000).time, 2);
assert.equal(clock.playing, false);
assert.equal(clock.tick(9000).time, 2);
assert.equal(clock.seek(12.5, 10000).time, 12.5);
assert.equal(clock.seek(-5, 10000).time, 0);
assert.equal(clock.seek(999, 10000).complete, true);
assert.equal(clock.playing, false);
assert.equal(clock.replay(11000).time, 0);
assert.equal(clock.playing, true);
assert.equal(clock.tick(12000).time, 1);
clock.hide();
assert.equal(clock.tick(50000).time, 1);
clock.show(51000);
assert.equal(clock.tick(52000).time, 2);
assert.equal(clock.end(53000).complete, true);
assert.equal(clock.playing, false);
assert.equal(clock.play(54000).time, 0);
assert.equal(clock.playing, true);

function positionAt(path, time) {
  const pose = sampleCameraPath(path, time);
  return pose.target.map((value, axis) => value + pose.offset[axis]);
}

function assertVectorClose(actual, expected, tolerance = 1e-6) {
  actual.forEach((value, axis) => assert.ok(Math.abs(value - expected[axis]) <= tolerance, `${value} != ${expected[axis]}`));
}

function assertPath(path) {
  assert.ok(path.length >= 2);
  for (let index = 0; index < path.length; index += 1) {
    const point = path[index];
    for (const key of ['time', 'node', 'target', 'offset']) assert.ok(Object.hasOwn(point, key), `point ${index} missing ${key}`);
    assert.ok(Number.isFinite(point.time));
    assert.ok(point.target.every(Number.isFinite));
    assert.ok(point.offset.every(Number.isFinite));
    if (index) assert.ok(point.time > path[index - 1].time);
    for (const time of [point.time, point.time - 1e-4, point.time + 1e-4]) {
      const pose = sampleCameraPath(path, time);
      assert.ok(pose.target.every(Number.isFinite));
      assert.ok(pose.offset.every(Number.isFinite));
      assert.ok(pose.progress >= 0 && pose.progress <= 1);
      assert.equal(pose.from, path[pose.index]?.node ?? null);
      assert.equal(pose.to, path[pose.index + 1]?.node ?? null);
    }
  }
  for (let index = 1; index < path.length - 1; index += 1) {
    const time = path[index].time;
    const epsilon = Math.min(1e-5, (time - path[index - 1].time) / 1000, (path[index + 1].time - time) / 1000);
    const before = positionAt(path, time - epsilon);
    const at = positionAt(path, time);
    const after = positionAt(path, time + epsilon);
    assertVectorClose(at, path[index].target.map((value, axis) => value + path[index].offset[axis]), 1e-6);
    assertVectorClose(before, at, Math.max(1e-5, Math.hypot(...at) * 1e-5));
    assertVectorClose(after, at, Math.max(1e-5, Math.hypot(...at) * 1e-5));
    for (let axis = 0; axis < 3; axis += 1) {
      const leftVelocity = (at[axis] - before[axis]) / epsilon;
      const rightVelocity = (after[axis] - at[axis]) / epsilon;
      const tolerance = 2e-3 + Math.max(Math.abs(leftVelocity), Math.abs(rightVelocity)) * 2e-3;
      assert.ok(Math.abs(leftVelocity - rightVelocity) <= tolerance, `velocity discontinuity at ${time}, axis ${axis}: ${leftVelocity} vs ${rightVelocity}`);
    }
  }
}

const viewports = [[1280, 800], [772, 772], [390, 844], [320, 740]];
const modes = [
  { name: 'dedicated', activate: () => setComparison(original, deepseek), graphs: [originalGraph, deepseekGraph] },
  { name: 'generic', activate: () => setComparison(alpha, beta), graphs: [alphaGraph, betaGraph] },
  { name: 'quant', activate: () => { setComparison(alpha, beta); setQuantTour(true); }, graphs: [alphaGraph, betaGraph] },
  { name: 'single', activate: () => { setQuantTour(false); setComparison(alpha); }, graphs: [alphaGraph] },
];

for (const mode of modes) {
  mode.activate();
  for (const [width, height] of viewports) {
    const paths = buildCameraPaths(mode.graphs, width, height);
    assert.equal(paths.length, mode.graphs.length, `${mode.name} path count`);
    paths.forEach(path => assertPath(path));
  }
}

setComparison(original, deepseek);
const wide = buildCameraPaths([originalGraph, deepseekGraph], 1280, 800);
const narrow = buildCameraPaths([originalGraph, deepseekGraph], 320, 740);
assert.ok(Math.hypot(...narrow[0][0].offset) > Math.hypot(...wide[0][0].offset));
const singleWide = buildCameraPaths([originalGraph], 390, 844);
const dualNarrow = buildCameraPaths([originalGraph, deepseekGraph], 390, 844);
assert.ok(Math.hypot(...dualNarrow[0][0].offset) > Math.hypot(...singleWide[0][0].offset));
setQuantTour(false);

function realModel(id) {
  const model = MODELS.find(candidate => candidate.id === id);
  return { ...model, nodes: blueprintFor(id).nodes };
}

const realGraphs = [realModel('qwen38'), realModel('deepseek-v4')];
setComparison(...realGraphs);
setQuantTour(true);
for (const chapter of chapters) {
  if (!chapter.id.startsWith('quant-') || chapter.id === 'quant-overview') continue;
  const key = chapter.id.slice('quant-'.length);
  for (const [side, target] of chapter.cues[0].targets.entries()) {
    if (target === null) continue;
    const node = realGraphs[side].nodes.find(candidate => candidate.id === target);
    assert.ok(node, `${chapter.id}: missing target ${target}`);
    assert.equal(quantInfoFor(node).key, key, `${chapter.id}: ${target} is ${quantInfoFor(node).key}`);
  }
}
const deepseekNodes = realGraphs[1].nodes;
assert.equal(quantInfoFor(deepseekNodes.find(node => node.id === 'encoder_csa')).key, 'fp8');
assert.equal(quantInfoFor(deepseekNodes.find(node => node.id === 'csa_kv')).key, 'kv');
setQuantTour(false);

const mitGraphs = JSON.parse(readFileSync(new URL('../3d/assets/spatial-data.json', import.meta.url), 'utf8'));
const mitModels = ['original', 'deepseek'].map((id, index) => ({
  ...MODELS.find(candidate => candidate.id === id),
  nodes: mitGraphs[index].nodes,
}));
setComparison(...mitModels);
setQuantTour(true);
assert.equal(chapters.find(chapter => chapter.id === 'quant-kv').cues[0].targets[1], 'kv_label');
assert.notEqual(quantInfoFor(mitGraphs[1].nodes.find(node => node.id === 'hidden_states')).key, 'kv');
assert.equal(quantInfoFor(mitGraphs[0].nodes.find(node => node.id === 'encoder_ffn')).key, 'w8a8');
assert.equal(quantInfoFor(mitGraphs[1].nodes.find(node => node.id === 'encoder_moe_full')).key, 'w4a8');
setQuantTour(false);

console.log(`3d story tests passed: 3 timelines, clock, and ${viewports.length} viewports`);
