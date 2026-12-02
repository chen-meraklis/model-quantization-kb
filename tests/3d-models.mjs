import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULTS, MODELS, getModel } from '../3d/models/registry.js';
import { blueprintFor, prepareGraph, validateBlueprint } from '../3d/models/blueprints.js';
import { buildArchitecture } from '../3d/scene.js';

const MODEL_IDS = ['original', 'deepseek', 'deepseek-v4', 'qwen38', 'kimi-k3', 'glm5', 'gemma4', 'minimax-m25', 'step35'];
const BLUEPRINT_IDS = MODEL_IDS.filter(id => !['original', 'deepseek'].includes(id));
const MODEL_FIELDS = ['id', 'name', 'short', 'year', 'tagline', 'accent', 'facts', 'sources', 'summary', 'roles'];
const FACT_FIELDS = ['layers', 'encoder', 'decoder', 'hidden', 'heads', 'headDim', 'routedExperts', 'activeExperts', 'sharedExperts', 'expertHidden', 'window', 'topk', 'candidatePool', 'context', 'vocab', 'residualStreams'];
const ROLE_KEYS = ['attn', 'sparse', 'index', 'moe', 'residual', 'memory', 'vision', 'projector', 'head', 'draft'];
const PARTS = new Set(['attention', 'cross', 'ffn', 'residual', 'embedding', 'head', 'memory', 'hidden', 'vision', 'engram', 'speed', 'indexer', 'position', '']);
const REQUIRED_NODES = {
  'deepseek-v4': ['candidate_pool', 'local_window', 'hca_kv', 'csa_kv', 'mtp'],
  qwen38: ['candidate_pool', 'vision_encoder', 'vision_embedding', 'ngram', 'mtp'],
  'kimi-k3': ['latent_router', 'hidden_states', 'vision_encoder', 'vision_embedding', 'mtp'],
  glm5: ['candidate_pool', 'hidden_states', 'mtp'],
  gemma4: ['local_window', 'global_kv', 'vision_encoder', 'vision_embedding', 'mtp'],
  'minimax-m25': ['mtp'],
  step35: ['local_window', 'mtp'],
};

assert.deepEqual(MODELS.map(model => model.id), MODEL_IDS);
assert.equal(new Set(MODELS.map(model => model.id)).size, 9);
assert.deepEqual(DEFAULTS, ['qwen38', 'deepseek-v4']);
assert.equal(MODELS.find(model => model.id === 'original').facts.cacheBytes, 6 * 2 * 512 * 2);
assert.equal(getModel('qwen38'), MODELS.find(model => model.id === 'qwen38'));
assert.equal(getModel('missing'), MODELS[0]);

for (const model of MODELS) {
  for (const field of MODEL_FIELDS) assert.ok(Object.hasOwn(model, field), `${model.id}: missing ${field}`);
  for (const field of ['beats', 'beatsZh', 'source', 'spatial', 'modern']) assert.equal(Object.hasOwn(model, field), false, `${model.id}: forbidden field ${field}`);
  assert.ok(model.name && model.short && model.year && model.tagline && model.summary);
  assert.ok(Number.isInteger(model.accent) && model.accent >= 0 && model.accent <= 0xffffff);
  for (const field of FACT_FIELDS) {
    assert.ok(Number.isFinite(model.facts[field]) && model.facts[field] >= 0, `${model.id}: invalid fact ${field}`);
  }
  assert.equal(model.facts.layers, model.facts.encoder + model.facts.decoder, `${model.id}: layer totals disagree`);
  assert.ok(Array.isArray(model.sources) && model.sources.length > 0, `${model.id}: missing sources`);
  for (const source of model.sources) {
    assert.ok(source.title && source.note, `${model.id}: incomplete source`);
    assert.equal(new URL(source.url).protocol, 'https:', `${model.id}: source must use HTTPS`);
  }
  assert.deepEqual(Object.keys(model.roles), ROLE_KEYS, `${model.id}: role keys differ`);
  for (const [role, nodeId] of Object.entries(model.roles)) assert.ok(nodeId === null || (typeof nodeId === 'string' && nodeId), `${model.id}: invalid role ${role}`);
}

assert.equal(blueprintFor('original'), null);
assert.equal(blueprintFor('deepseek'), null);
assert.equal(blueprintFor('missing'), null);

for (const id of BLUEPRINT_IDS) {
  const blueprint = blueprintFor(id);
  assert.ok(blueprint, `${id}: missing blueprint`);
  assert.deepEqual(validateBlueprint(blueprint), [], `${id}: invalid blueprint`);
  assert.equal(new Set(blueprint.nodes.map(node => node.id)).size, blueprint.nodes.length, `${id}: duplicate nodes`);
  assert.equal(new Set(blueprint.edges.map(edge => edge.id)).size, blueprint.edges.length, `${id}: duplicate edges`);
  assert.equal(new Set(blueprint.frames.map(frame => frame.id)).size, blueprint.frames.length, `${id}: duplicate frames`);

  const nodeIds = new Set(blueprint.nodes.map(node => node.id));
  for (const required of ['text_embedding', 'residual_input', 'embedding', 'target_head', 'output', 'position', ...REQUIRED_NODES[id]]) {
    assert.ok(nodeIds.has(required), `${id}: missing node ${required}`);
  }
  for (const node of blueprint.nodes) {
    assert.ok(PARTS.has(node.part), `${id}: invalid part on ${node.id}`);
    assert.ok(Number.isFinite(node.x) && Number.isFinite(node.y) && Number.isFinite(node.w) && Number.isFinite(node.h), `${id}: non-finite geometry on ${node.id}`);
    assert.equal(typeof node.dense, 'boolean', `${id}: invalid dense flag on ${node.id}`);
  }
  for (const edge of blueprint.edges) {
    assert.ok(nodeIds.has(edge.source) && nodeIds.has(edge.target), `${id}: dangling edge ${edge.id}`);
    assert.ok(Array.isArray(edge.path) && edge.path.length >= 2, `${id}: short path on ${edge.id}`);
    assert.ok(edge.path.every(point => point.length >= 2 && point.every(Number.isFinite)), `${id}: non-finite path on ${edge.id}`);
    const source = blueprint.nodes.find(node => node.id === edge.source);
    const target = blueprint.nodes.find(node => node.id === edge.target);
    if (edge.role === 'flow' && Math.abs(source.x - target.x) < 1e-6) {
      const upward = target.y >= source.y;
      const sourceBoundary = source.y + (upward ? source.h / 2 : -source.h / 2);
      const targetBoundary = target.y + (upward ? -target.h / 2 : target.h / 2);
      assert.ok(Math.abs(edge.path[0][1] - sourceBoundary) < 1e-9, `${id}: ${edge.id} starts inside ${source.id}`);
      assert.ok(Math.abs(edge.path.at(-1)[1] - targetBoundary) < 1e-9, `${id}: ${edge.id} ends inside ${target.id}`);
    }
  }

  const [minX, maxX, minY, maxY] = blueprint.bounds;
  for (const node of blueprint.nodes) {
    assert.ok(node.x - node.w / 2 >= minX && node.x + node.w / 2 <= maxX && node.y - node.h / 2 >= minY && node.y + node.h / 2 <= maxY, `${id}: bounds miss ${node.id}`);
  }

  const prepared = prepareGraph(blueprint);
  const {root} = buildArchitecture(prepared);
  let meshCount = 0;
  root.traverse(object => {
    assert.ok([...object.position.toArray(), ...object.scale.toArray()].every(Number.isFinite), `${id}: invalid scene transform`);
    if (object.isMesh) meshCount += 1;
  });
  assert.ok(meshCount > 0, `${id}: empty scene`);
  assert.notEqual(prepared, blueprint, `${id}: prepareGraph must return a new graph`);
  assert.deepEqual(prepared.nodes, blueprint.nodes, `${id}: prepareGraph changed nodes`);
  assert.ok(blueprint.edges.every(edge => !Object.hasOwn(edge, 'spatial_path')), `${id}: prepareGraph mutated its input`);
  for (const [index, edge] of prepared.edges.entries()) {
    assert.equal(edge.spatial_path.length, blueprint.edges[index].path.length, `${id}: path length changed`);
    assert.ok(edge.spatial_path.every(point => point.length === 3 && point.every(Number.isFinite)), `${id}: invalid spatial path on ${edge.id}`);
  }
}

const invalid = blueprintFor('gemma4');
invalid.nodes.push({ ...invalid.nodes[0] });
invalid.bounds = [0, 0, 0, 0];
assert.ok(validateBlueprint(invalid).some(issue => issue.includes('duplicate node id')));
assert.ok(validateBlueprint(invalid).some(issue => issue.includes('bounds')));

const mitGraphs = JSON.parse(readFileSync(new URL('../3d/assets/spatial-data.json', import.meta.url), 'utf8'));
for (const model of MODELS) {
  const blueprint = ['original', 'deepseek'].includes(model.id) ? mitGraphs[model.id === 'original' ? 0 : 1] : blueprintFor(model.id);
  const nodeIds = new Set(blueprint.nodes.map(node => node.id));
  for (const [role, nodeId] of Object.entries(model.roles)) {
    if (nodeId !== null) assert.ok(nodeIds.has(nodeId), `${model.id}: role ${role} points to missing node ${nodeId}`);
  }
}

function readGlbJson(url) {
  const buffer = readFileSync(url);
  assert.equal(buffer.toString('utf8', 0, 4), 'glTF');
  assert.equal(buffer.readUInt32LE(4), 2);
  assert.equal(buffer.toString('utf8', 16, 20), 'JSON');
  const jsonLength = buffer.readUInt32LE(12);
  return JSON.parse(buffer.toString('utf8', 20, 20 + jsonLength));
}

for (const [index, id] of ['original', 'deepseek'].entries()) {
  const graphIds = mitGraphs[index].nodes.map(node => node.id).sort();
  const glb = readGlbJson(new URL(`../3d/assets/spatial-${id}.glb`, import.meta.url));
  const componentIds = [...new Set(glb.nodes.map(node => node.extras?.component_id).filter(Boolean))].sort();
  assert.deepEqual(componentIds, graphIds, `${id}: GLB component_id metadata differs from spatial-data.json`);
}

console.log('3D models: 9 records, 7 valid blueprints, roles and MIT assets consistent.');
