const PARTS = new Set([
  'attention', 'cross', 'ffn', 'residual', 'embedding', 'head', 'memory',
  'hidden', 'vision', 'engram', 'speed', 'indexer', 'position', '',
]);

const MAIN_X = -2.0;
const MAIN_W = 3.4;
const AUX_X = 3.25;
const AUX_W = 2.5;

function node(id, label, x, y, w, h, part, options = {}) {
  return {
    id,
    label,
    x,
    y,
    w,
    h,
    part,
    branch: options.branch ?? '',
    layer: options.layer ?? 0,
    kind: options.kind ?? 'box',
    dense: options.dense ?? false,
  };
}

function byId(nodes, id) {
  return nodes.find(item => item.id === id);
}

function edge(id, source, target, role, nodes, options = {}) {
  const from = byId(nodes, source);
  const to = byId(nodes, target);
  let path;
  if (options.path) {
    path = options.path;
  } else if (Math.abs(from.x - to.x) < 1e-6) {
    const upward = to.y >= from.y;
    path = upward
      ? [[from.x, from.y + from.h / 2], [to.x, to.y - to.h / 2]]
      : [[from.x, from.y - from.h / 2], [to.x, to.y + to.h / 2]];
  } else {
    const leftToRight = from.x < to.x;
    const start = [from.x + (leftToRight ? from.w / 2 : -from.w / 2), from.y];
    const end = [to.x + (leftToRight ? -to.w / 2 : to.w / 2), to.y];
    const middleX = (start[0] + end[0]) / 2 + (options.lane ?? 0);
    path = [start, [middleX, start[1]], [middleX, end[1]], end];
  }
  return { id, source, target, role, path };
}

function feedback(id, source, target, nodes, lane = 0.75) {
  const from = byId(nodes, source);
  const to = byId(nodes, target);
  const x = Math.max(from.x + from.w / 2, to.x + to.w / 2) + lane;
  return edge(id, source, target, 'residual', nodes, {
    path: [
      [from.x + from.w / 2, from.y],
      [x, from.y],
      [x, to.y],
      [to.x + to.w / 2, to.y],
    ],
  });
}

function frame(id, label, nodeIds, nodes, options = {}) {
  const members = nodeIds.map(id => byId(nodes, id));
  const padding = options.padding ?? 0.22;
  const minX = Math.min(...members.map(item => item.x - item.w / 2)) - padding;
  const maxX = Math.max(...members.map(item => item.x + item.w / 2)) + padding;
  const minY = Math.min(...members.map(item => item.y - item.h / 2)) - padding;
  const maxY = Math.max(...members.map(item => item.y + item.h / 2)) + padding;
  return {
    id,
    label,
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
    w: maxX - minX,
    h: maxY - minY,
    tx: options.tx ?? minX - 0.55,
    ty: options.ty ?? (minY + maxY) / 2,
    branch: options.branch ?? '',
    layer: options.layer ?? Math.min(...members.map(item => item.layer)),
    dashed: options.dashed ?? false,
  };
}

function graph(id, nodes, edges, frames) {
  const shapes = [...nodes, ...frames];
  const minX = Math.min(...shapes.map(item => item.x - item.w / 2)) - 0.8;
  const maxX = Math.max(...shapes.map(item => item.x + item.w / 2)) + 0.8;
  const minY = Math.min(...shapes.map(item => item.y - item.h / 2)) - 0.8;
  const maxY = Math.max(...shapes.map(item => item.y + item.h / 2)) + 0.8;
  return {
    id,
    side: 1,
    root: `diagram_${id.replaceAll('-', '_')}`,
    nodes,
    edges,
    frames,
    bounds: [minX, maxX, minY, maxY],
  };
}

function inputNodes(residualLabel) {
  return [
    node('text_embedding', 'Text embedding', MAIN_X, 0.3, MAIN_W, 0.75, 'embedding'),
    node('residual_input', '', MAIN_X, 1.05, MAIN_W, 0.32, '', { kind: 'text' }),
    node('embedding', residualLabel, MAIN_X, 1.8, MAIN_W, 0.58, 'residual'),
  ];
}

function inputEdges(nodes, firstAttention) {
  return [
    edge('text_in', 'text_embedding', 'residual_input', 'flow', nodes),
    edge('residual_in', 'residual_input', 'embedding', 'flow', nodes),
    edge('attention_in', 'embedding', firstAttention, 'residual', nodes),
  ];
}

function outputNodes(headY, outputY, layer) {
  return [
    node('target_head', 'Vocabulary head', MAIN_X, headY, MAIN_W, 0.68, 'head', { layer }),
    node('output', 'Next token', MAIN_X, outputY, MAIN_W, 0.58, 'head', { kind: 'text', layer }),
  ];
}

function outputEdges(nodes, lastBlock, headY, outputY) {
  return [
    edge('to_head', lastBlock, 'target_head', 'flow', nodes),
    edge('head_out', 'target_head', 'output', 'flow', nodes),
  ];
}

function visionNodes() {
  return [
    node('vision_encoder', 'Vision encoder', AUX_X, 0.3, AUX_W, 0.72, 'vision'),
    node('vision_embedding', 'Vision projector', AUX_X, 1.3, AUX_W, 0.72, 'vision'),
  ];
}

function visionEdges(nodes) {
  return [
    edge('vision_encode', 'vision_encoder', 'vision_embedding', 'conditional', nodes),
    edge('vision_project', 'vision_embedding', 'embedding', 'conditional', nodes),
  ];
}

function positionNode(y) {
  return node('position', 'Rotary position', AUX_X, y, AUX_W, 0.62, 'position', { kind: 'position' });
}

function positionEdge(nodes, target) {
  return edge('position_to_attention', 'position', target, 'position', nodes);
}

function draftNode(y) {
  return node('mtp', 'MTP drafts', AUX_X, y, AUX_W, 0.72, 'speed', { branch: 'auxiliary' });
}

function draftEdge(nodes) {
  return edge('draft', 'target_head', 'mtp', 'draft', nodes);
}

function qwen38() {
  const nodes = [
    ...inputNodes('Gated residual'),
    node('encoder_gdn0', 'GDN', MAIN_X, 2.8, MAIN_W, 0.62, 'attention', { layer: 0 }),
    node('encoder_moe_gdn0', 'MoE', MAIN_X, 3.65, MAIN_W, 0.62, 'ffn', { layer: 0 }),
    node('encoder_gdn1', 'GDN', MAIN_X, 4.7, MAIN_W, 0.62, 'attention', { layer: 1 }),
    node('encoder_moe_gdn1', 'MoE', MAIN_X, 5.55, MAIN_W, 0.62, 'ffn', { layer: 1 }),
    node('encoder_gdn2', 'GDN', MAIN_X, 6.6, MAIN_W, 0.62, 'attention', { layer: 2 }),
    node('encoder_moe_gdn2', 'MoE', MAIN_X, 7.45, MAIN_W, 0.62, 'ffn', { layer: 2 }),
    node('encoder_qsa', 'QSA', MAIN_X, 8.6, MAIN_W, 0.62, 'attention', { layer: 3 }),
    node('encoder_moe_qsa', 'MoE', MAIN_X, 9.45, MAIN_W, 0.62, 'ffn', { layer: 3 }),
    node('hybrid_note', '12 cells · 3 GDN + 1 QSA', MAIN_X, 10.35, MAIN_W, 0.34, '', { kind: 'text' }),
    ...outputNodes(11.45, 12.45, 47),
    ...visionNodes(),
    positionNode(2.25),
    node('ngram', 'N-gram memory', AUX_X, 5.0, AUX_W, 0.76, 'engram', { layer: 2 }),
    node('candidate_pool', 'QSA indexer', AUX_X, 8.6, AUX_W, 0.76, 'indexer', { layer: 3 }),
    draftNode(11.45),
  ];
  const edges = [
    ...inputEdges(nodes, 'encoder_gdn0'),
    edge('gdn0', 'encoder_gdn0', 'encoder_moe_gdn0', 'flow', nodes),
    edge('moe0', 'encoder_moe_gdn0', 'encoder_gdn1', 'flow', nodes),
    edge('gdn1', 'encoder_gdn1', 'encoder_moe_gdn1', 'flow', nodes),
    edge('moe1', 'encoder_moe_gdn1', 'encoder_gdn2', 'flow', nodes),
    edge('gdn2', 'encoder_gdn2', 'encoder_moe_gdn2', 'flow', nodes),
    edge('moe2', 'encoder_moe_gdn2', 'encoder_qsa', 'flow', nodes),
    edge('qsa', 'encoder_qsa', 'encoder_moe_qsa', 'flow', nodes),
    ...outputEdges(nodes, 'encoder_moe_qsa'),
    ...visionEdges(nodes),
    positionEdge(nodes, 'encoder_gdn0'),
    edge('ngram_lookup', 'ngram', 'encoder_gdn1', 'conditional', nodes),
    edge('qsa_candidates', 'candidate_pool', 'encoder_qsa', 'indexer', nodes),
    feedback('gated_residual_loop', 'encoder_moe_qsa', 'embedding', nodes),
    draftEdge(nodes),
  ];
  const frames = [
    frame('hybrid_cell', '×12', ['encoder_gdn0', 'encoder_moe_gdn0', 'encoder_gdn1', 'encoder_moe_gdn1', 'encoder_gdn2', 'encoder_moe_gdn2', 'encoder_qsa', 'encoder_moe_qsa'], nodes),
    frame('gdn_triple', '×3', ['encoder_gdn0', 'encoder_moe_gdn0', 'encoder_gdn1', 'encoder_moe_gdn1', 'encoder_gdn2', 'encoder_moe_gdn2'], nodes, { dashed: true, tx: -0.05 }),
    frame('qsa_pair', '×1', ['encoder_qsa', 'encoder_moe_qsa'], nodes, { dashed: true, tx: -0.05, layer: 3 }),
  ];
  return graph('qwen38', nodes, edges, frames);
}

function kimiK3() {
  const nodes = [
    ...inputNodes('AttnRes residual'),
    node('encoder_kda0', 'KDA', MAIN_X, 2.8, MAIN_W, 0.62, 'attention', { layer: 0 }),
    node('encoder_moe_kda0', 'LatentMoE', MAIN_X, 3.65, MAIN_W, 0.62, 'ffn', { layer: 0 }),
    node('encoder_kda1', 'KDA', MAIN_X, 4.7, MAIN_W, 0.62, 'attention', { layer: 1 }),
    node('encoder_moe_kda1', 'LatentMoE', MAIN_X, 5.55, MAIN_W, 0.62, 'ffn', { layer: 1 }),
    node('encoder_kda2', 'KDA', MAIN_X, 6.6, MAIN_W, 0.62, 'attention', { layer: 2 }),
    node('encoder_moe_kda2', 'LatentMoE', MAIN_X, 7.45, MAIN_W, 0.62, 'ffn', { layer: 2 }),
    node('encoder_mla', 'Gated MLA', MAIN_X, 8.6, MAIN_W, 0.62, 'attention', { layer: 3 }),
    node('encoder_moe_mla', 'LatentMoE', MAIN_X, 9.45, MAIN_W, 0.62, 'ffn', { layer: 3 }),
    node('cell_note', '23 cells · 3 KDA + 1 MLA', MAIN_X, 10.35, MAIN_W, 0.34, '', { kind: 'text' }),
    ...outputNodes(11.45, 12.45, 92),
    ...visionNodes(),
    positionNode(2.25),
    node('latent_router', 'Latent router', AUX_X, 3.65, AUX_W, 0.76, 'indexer'),
    node('attnres', 'AttnRes memory', AUX_X, 6.2, AUX_W, 1.0, 'residual'),
    node('hidden_states', 'Latent KV', AUX_X, 8.6, AUX_W, 0.76, 'hidden', { layer: 3 }),
    draftNode(11.45),
  ];
  const edges = [
    ...inputEdges(nodes, 'encoder_kda0'),
    edge('kda0', 'encoder_kda0', 'encoder_moe_kda0', 'flow', nodes),
    edge('moe0', 'encoder_moe_kda0', 'encoder_kda1', 'flow', nodes),
    edge('kda1', 'encoder_kda1', 'encoder_moe_kda1', 'flow', nodes),
    edge('moe1', 'encoder_moe_kda1', 'encoder_kda2', 'flow', nodes),
    edge('kda2', 'encoder_kda2', 'encoder_moe_kda2', 'flow', nodes),
    edge('moe2', 'encoder_moe_kda2', 'encoder_mla', 'flow', nodes),
    edge('mla', 'encoder_mla', 'encoder_moe_mla', 'flow', nodes),
    ...outputEdges(nodes, 'encoder_moe_mla'),
    ...visionEdges(nodes),
    positionEdge(nodes, 'encoder_kda0'),
    edge('latent_route', 'latent_router', 'encoder_moe_kda0', 'indexer', nodes),
    edge('attnres_write', 'encoder_moe_kda2', 'attnres', 'residual', nodes),
    edge('attnres_read', 'attnres', 'encoder_mla', 'residual', nodes),
    edge('latent_kv', 'hidden_states', 'encoder_mla', 'shared_kv', nodes),
    draftEdge(nodes),
  ];
  const frames = [
    frame('hybrid_cell', '×23', ['encoder_kda0', 'encoder_moe_kda0', 'encoder_kda1', 'encoder_moe_kda1', 'encoder_kda2', 'encoder_moe_kda2', 'encoder_mla', 'encoder_moe_mla'], nodes),
    frame('kda_triple', '×3', ['encoder_kda0', 'encoder_moe_kda0', 'encoder_kda1', 'encoder_moe_kda1', 'encoder_kda2', 'encoder_moe_kda2'], nodes, { dashed: true, tx: -0.05 }),
    frame('mla_pair', '×1', ['encoder_mla', 'encoder_moe_mla'], nodes, { dashed: true, tx: -0.05, layer: 3 }),
  ];
  return graph('kimi-k3', nodes, edges, frames);
}

function glm5() {
  const nodes = [
    ...inputNodes('RMSNorm residual'),
    node('dense_attn', 'MLA · dense prefix', MAIN_X, 2.8, MAIN_W, 0.62, 'attention', { layer: 0 }),
    node('dense_ffn', 'Dense FFN', MAIN_X, 3.65, MAIN_W, 0.62, 'ffn', { layer: 0, dense: true }),
    node('encoder_dsa', 'MLA + DSA', MAIN_X, 5.0, MAIN_W, 0.62, 'attention', { layer: 3 }),
    node('encoder_moe_dsa', 'MoE', MAIN_X, 5.85, MAIN_W, 0.62, 'ffn', { layer: 3 }),
    node('sparse_note', '75 DSA layers · top-k 2,048', MAIN_X, 6.8, MAIN_W, 0.34, '', { kind: 'text' }),
    ...outputNodes(8.0, 9.0, 77),
    positionNode(2.25),
    node('hidden_states', 'Latent KV', AUX_X, 5.0, AUX_W, 0.76, 'hidden', { layer: 3 }),
    node('candidate_pool', 'Lightning indexer', AUX_X, 6.25, AUX_W, 0.76, 'indexer', { layer: 3 }),
    draftNode(8.0),
  ];
  const edges = [
    ...inputEdges(nodes, 'dense_attn'),
    edge('dense_attention', 'dense_attn', 'dense_ffn', 'flow', nodes),
    edge('dense_out', 'dense_ffn', 'encoder_dsa', 'flow', nodes),
    edge('dsa', 'encoder_dsa', 'encoder_moe_dsa', 'flow', nodes),
    ...outputEdges(nodes, 'encoder_moe_dsa'),
    positionEdge(nodes, 'dense_attn'),
    edge('latent_kv', 'hidden_states', 'encoder_dsa', 'shared_kv', nodes),
    edge('dsa_candidates', 'candidate_pool', 'encoder_dsa', 'indexer', nodes),
    draftEdge(nodes),
  ];
  const frames = [
    frame('dense_prefix', '×3', ['dense_attn', 'dense_ffn'], nodes, { dashed: true }),
    frame('sparse_block', '×75', ['encoder_dsa', 'encoder_moe_dsa'], nodes, { layer: 3 }),
  ];
  return graph('glm5', nodes, edges, frames);
}

function deepseekV4() {
  const nodes = [
    ...inputNodes('mHC residual'),
    node('encoder_hca0', 'HCA · 128× KV', MAIN_X, 2.8, MAIN_W, 0.62, 'attention', { layer: 0 }),
    node('encoder_moe_hca0', 'Hash-MoE', MAIN_X, 3.65, MAIN_W, 0.62, 'ffn', { layer: 0 }),
    node('encoder_csa', 'CSA · 4× KV', MAIN_X, 4.9, MAIN_W, 0.62, 'attention', { layer: 2 }),
    node('encoder_moe_csa', 'Hash-MoE', MAIN_X, 5.75, MAIN_W, 0.62, 'ffn', { layer: 2 }),
    node('encoder_hca', 'HCA · 128× KV', MAIN_X, 7.0, MAIN_W, 0.62, 'attention', { layer: 3 }),
    node('encoder_moe_hca', 'MoE', MAIN_X, 7.85, MAIN_W, 0.62, 'ffn', { layer: 3 }),
    node('hybrid_note', '2 HCA + 30 CSA + 29 HCA', MAIN_X, 8.8, MAIN_W, 0.34, '', { kind: 'text' }),
    ...outputNodes(10.0, 11.0, 60),
    positionNode(2.25),
    node('hca_kv', 'HCA KV · 128×', AUX_X, 2.8, AUX_W, 0.76, 'hidden'),
    node('csa_kv', 'CSA KV · 4×', AUX_X, 4.0, AUX_W, 0.76, 'hidden', { layer: 2 }),
    node('candidate_pool', 'CSA indexer', AUX_X, 4.9, AUX_W, 0.76, 'indexer', { layer: 2 }),
    node('local_window', 'Local SWA · 128', AUX_X, 7.0, AUX_W, 0.76, 'memory'),
    draftNode(10.0),
  ];
  const edges = [
    ...inputEdges(nodes, 'encoder_hca0'),
    edge('hca0', 'encoder_hca0', 'encoder_moe_hca0', 'flow', nodes),
    edge('hca0_out', 'encoder_moe_hca0', 'encoder_csa', 'flow', nodes),
    edge('csa', 'encoder_csa', 'encoder_moe_csa', 'flow', nodes),
    edge('moe_csa', 'encoder_moe_csa', 'encoder_hca', 'flow', nodes),
    edge('hca', 'encoder_hca', 'encoder_moe_hca', 'flow', nodes),
    ...outputEdges(nodes, 'encoder_moe_hca'),
    positionEdge(nodes, 'encoder_hca0'),
    edge('hca_kv_prefix', 'hca_kv', 'encoder_hca0', 'shared_kv', nodes),
    edge('hca_kv_repeat', 'hca_kv', 'encoder_hca', 'shared_kv', nodes),
    edge('csa_kv', 'csa_kv', 'encoder_csa', 'shared_kv', nodes),
    edge('csa_candidates', 'candidate_pool', 'encoder_csa', 'indexer', nodes),
    edge('local_to_csa', 'local_window', 'encoder_csa', 'indexer', nodes),
    edge('local_to_hca', 'local_window', 'encoder_hca', 'indexer', nodes),
    feedback('mhc_loop', 'encoder_moe_hca', 'embedding', nodes),
    draftEdge(nodes),
  ];
  const frames = [
    frame('hca_prefix', '×2', ['encoder_hca0', 'encoder_moe_hca0'], nodes, { dashed: true }),
    frame('hybrid_cell', '×29 + 1 CSA', ['encoder_csa', 'encoder_moe_csa', 'encoder_hca', 'encoder_moe_hca'], nodes, { layer: 2 }),
    frame('csa_pair', 'CSA', ['encoder_csa', 'encoder_moe_csa'], nodes, { dashed: true, tx: -0.05, layer: 2 }),
    frame('hca_pair', 'HCA', ['encoder_hca', 'encoder_moe_hca'], nodes, { dashed: true, tx: -0.05, layer: 3 }),
  ];
  return graph('deepseek-v4', nodes, edges, frames);
}

function gemma4() {
  const nodes = [
    ...inputNodes('RMSNorm residual'),
    node('encoder_swa', 'SWA · 1,024', MAIN_X, 2.8, MAIN_W, 0.62, 'attention', { layer: 0 }),
    node('encoder_ffn_swa', 'Dense FFN', MAIN_X, 3.65, MAIN_W, 0.62, 'ffn', { layer: 0, dense: true }),
    node('encoder_global', 'Global attention', MAIN_X, 5.0, MAIN_W, 0.62, 'attention', { layer: 5 }),
    node('encoder_ffn_global', 'Dense FFN', MAIN_X, 5.85, MAIN_W, 0.62, 'ffn', { layer: 5, dense: true }),
    node('hybrid_note', '10 cells · 5 SWA + 1 Global', MAIN_X, 6.8, MAIN_W, 0.34, '', { kind: 'text' }),
    ...outputNodes(8.0, 9.0, 59),
    ...visionNodes(),
    positionNode(2.25),
    node('local_window', 'Local SWA · 1,024', AUX_X, 2.8, AUX_W, 0.76, 'memory'),
    node('global_kv', 'Global KV · K = V', AUX_X, 5.0, AUX_W, 0.76, 'hidden', { layer: 5 }),
    draftNode(8.0),
  ];
  const edges = [
    ...inputEdges(nodes, 'encoder_swa'),
    edge('swa', 'encoder_swa', 'encoder_ffn_swa', 'flow', nodes),
    edge('swa_out', 'encoder_ffn_swa', 'encoder_global', 'flow', nodes),
    edge('global', 'encoder_global', 'encoder_ffn_global', 'flow', nodes),
    ...outputEdges(nodes, 'encoder_ffn_global'),
    ...visionEdges(nodes),
    positionEdge(nodes, 'encoder_swa'),
    edge('local_window', 'local_window', 'encoder_swa', 'indexer', nodes),
    edge('global_kv', 'global_kv', 'encoder_global', 'shared_kv', nodes),
    draftEdge(nodes),
  ];
  const frames = [
    frame('hybrid_cell', '×10', ['encoder_swa', 'encoder_ffn_swa', 'encoder_global', 'encoder_ffn_global'], nodes),
    frame('swa_group', '×5', ['encoder_swa', 'encoder_ffn_swa'], nodes, { dashed: true, tx: -0.05 }),
    frame('global_pair', '×1', ['encoder_global', 'encoder_ffn_global'], nodes, { dashed: true, tx: -0.05, layer: 5 }),
  ];
  return graph('gemma4', nodes, edges, frames);
}

function minimaxM25() {
  const nodes = [
    ...inputNodes('RMSNorm residual'),
    node('encoder_gqa0', 'GQA', MAIN_X, 2.8, MAIN_W, 0.62, 'attention', { layer: 0 }),
    node('encoder_moe0', 'MoE · top-8', MAIN_X, 3.65, MAIN_W, 0.62, 'ffn', { layer: 0 }),
    node('encoder_gqa', 'GQA', MAIN_X, 4.9, MAIN_W, 0.62, 'attention', { layer: 1 }),
    node('encoder_moe', 'MoE · top-8', MAIN_X, 5.75, MAIN_W, 0.62, 'ffn', { layer: 1 }),
    node('repeat_note', '62 identical layers · no shared expert', MAIN_X, 6.8, MAIN_W, 0.34, '', { kind: 'text' }),
    ...outputNodes(8.0, 9.0, 61),
    positionNode(2.25),
    draftNode(8.0),
  ];
  const edges = [
    ...inputEdges(nodes, 'encoder_gqa0'),
    edge('gqa0', 'encoder_gqa0', 'encoder_moe0', 'flow', nodes),
    edge('moe0', 'encoder_moe0', 'encoder_gqa', 'flow', nodes),
    edge('gqa', 'encoder_gqa', 'encoder_moe', 'flow', nodes),
    ...outputEdges(nodes, 'encoder_moe'),
    positionEdge(nodes, 'encoder_gqa0'),
    draftEdge(nodes),
  ];
  const frames = [
    frame('repeat_cell', '×31', ['encoder_gqa0', 'encoder_moe0', 'encoder_gqa', 'encoder_moe'], nodes),
  ];
  return graph('minimax-m25', nodes, edges, frames);
}

function step35() {
  const nodes = [
    ...inputNodes('RMSNorm residual'),
    node('encoder_full0', 'Full · 64 heads', MAIN_X, 2.8, MAIN_W, 0.62, 'attention', { layer: 0 }),
    node('encoder_dense', 'Dense FFN', MAIN_X, 3.65, MAIN_W, 0.62, 'ffn', { layer: 0, dense: true }),
    node('encoder_swa', 'SWA · 96 heads', MAIN_X, 4.7, MAIN_W, 0.62, 'attention', { layer: 1 }),
    node('encoder_dense_swa', 'Dense FFN', MAIN_X, 5.55, MAIN_W, 0.62, 'ffn', { layer: 1, dense: true }),
    node('encoder_swa2', 'SWA · 96 heads', MAIN_X, 6.6, MAIN_W, 0.62, 'attention', { layer: 2 }),
    node('encoder_dense_swa2', 'Dense FFN', MAIN_X, 7.45, MAIN_W, 0.62, 'ffn', { layer: 2, dense: true }),
    node('encoder_swa3', 'SWA · 96 heads', MAIN_X, 8.5, MAIN_W, 0.62, 'attention', { layer: 3 }),
    node('encoder_moe_swa', 'MoE', MAIN_X, 9.35, MAIN_W, 0.62, 'ffn', { layer: 3 }),
    node('encoder_full', 'Full · 64 heads', MAIN_X, 10.4, MAIN_W, 0.62, 'attention', { layer: 4 }),
    node('encoder_moe_full', 'MoE', MAIN_X, 11.25, MAIN_W, 0.62, 'ffn', { layer: 4 }),
    node('hybrid_note', '11 cells · 3 SWA + 1 Full', MAIN_X, 12.2, MAIN_W, 0.34, '', { kind: 'text' }),
    ...outputNodes(13.3, 14.3, 44),
    positionNode(2.25),
    node('local_window', 'Local SWA · 512', AUX_X, 6.6, AUX_W, 0.76, 'memory'),
    draftNode(13.3),
  ];
  const edges = [
    ...inputEdges(nodes, 'encoder_full0'),
    edge('full0', 'encoder_full0', 'encoder_dense', 'flow', nodes),
    edge('dense0', 'encoder_dense', 'encoder_swa', 'flow', nodes),
    edge('swa1', 'encoder_swa', 'encoder_dense_swa', 'flow', nodes),
    edge('dense1', 'encoder_dense_swa', 'encoder_swa2', 'flow', nodes),
    edge('swa2', 'encoder_swa2', 'encoder_dense_swa2', 'flow', nodes),
    edge('dense2', 'encoder_dense_swa2', 'encoder_swa3', 'flow', nodes),
    edge('swa3', 'encoder_swa3', 'encoder_moe_swa', 'flow', nodes),
    edge('moe_swa', 'encoder_moe_swa', 'encoder_full', 'flow', nodes),
    edge('full', 'encoder_full', 'encoder_moe_full', 'flow', nodes),
    ...outputEdges(nodes, 'encoder_moe_full'),
    positionEdge(nodes, 'encoder_full0'),
    edge('local_window_1', 'local_window', 'encoder_swa', 'indexer', nodes),
    edge('local_window_3', 'local_window', 'encoder_swa3', 'indexer', nodes),
    draftEdge(nodes),
  ];
  const frames = [
    frame('lead_full', 'lead', ['encoder_full0', 'encoder_dense'], nodes, { dashed: true }),
    frame('hybrid_cell', '×11', ['encoder_swa', 'encoder_dense_swa', 'encoder_swa2', 'encoder_dense_swa2', 'encoder_swa3', 'encoder_moe_swa', 'encoder_full', 'encoder_moe_full'], nodes, { layer: 1 }),
    frame('swa_triple', '×3', ['encoder_swa', 'encoder_dense_swa', 'encoder_swa2', 'encoder_dense_swa2', 'encoder_swa3', 'encoder_moe_swa'], nodes, { dashed: true, tx: -0.05, layer: 1 }),
    frame('dense_ffn_prefix', 'dense FFN ×3', ['encoder_full0', 'encoder_dense', 'encoder_swa', 'encoder_dense_swa', 'encoder_swa2', 'encoder_dense_swa2'], nodes, { dashed: true, tx: -0.05 }),
  ];
  return graph('step35', nodes, edges, frames);
}

const BLUEPRINTS = new Map([
  ['deepseek-v4', deepseekV4()],
  ['qwen38', qwen38()],
  ['kimi-k3', kimiK3()],
  ['glm5', glm5()],
  ['gemma4', gemma4()],
  ['minimax-m25', minimaxM25()],
  ['step35', step35()],
]);

export function blueprintFor(id) {
  const blueprint = BLUEPRINTS.get(id);
  return blueprint ? structuredClone(blueprint) : null;
}

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function validRect(item) {
  return finite(item.x) && finite(item.y) && finite(item.w) && finite(item.h) && item.w > 0 && item.h > 0;
}

export function validateBlueprint(graph) {
  const issues = [];
  if (!graph || typeof graph !== 'object') return ['blueprint must be an object'];
  if (!Array.isArray(graph.nodes)) issues.push('nodes must be an array');
  if (!Array.isArray(graph.edges)) issues.push('edges must be an array');
  if (!Array.isArray(graph.frames)) issues.push('frames must be an array');
  if (!Array.isArray(graph.bounds) || graph.bounds.length !== 4 || !graph.bounds.every(finite)) {
    issues.push('bounds must contain four finite numbers');
  }
  if (!Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) return issues;

  const nodeIds = new Set();
  for (const [index, item] of graph.nodes.entries()) {
    const label = `node[${index}]${item?.id ? ` ${item.id}` : ''}`;
    if (!item || typeof item !== 'object') {
      issues.push(`${label} must be an object`);
      continue;
    }
    if (typeof item.id !== 'string' || !item.id) issues.push(`${label} has an invalid id`);
    else if (nodeIds.has(item.id)) issues.push(`duplicate node id ${item.id}`);
    else nodeIds.add(item.id);
    if (typeof item.label !== 'string') issues.push(`${label} has an invalid label`);
    if (!validRect(item)) issues.push(`${label} has invalid geometry`);
    if (!PARTS.has(item.part)) issues.push(`${label} has invalid part ${item.part}`);
    if (typeof item.branch !== 'string') issues.push(`${label} has an invalid branch`);
    if (!Number.isInteger(item.layer) || item.layer < 0) issues.push(`${label} has an invalid layer`);
    if (!['box', 'text', 'position', 'plus'].includes(item.kind)) issues.push(`${label} has an invalid kind`);
    if (typeof item.dense !== 'boolean') issues.push(`${label} has an invalid dense flag`);
  }

  const edgeIds = new Set();
  for (const [index, item] of graph.edges.entries()) {
    const label = `edge[${index}]${item?.id ? ` ${item.id}` : ''}`;
    if (!item || typeof item !== 'object') {
      issues.push(`${label} must be an object`);
      continue;
    }
    if (typeof item.id !== 'string' || !item.id) issues.push(`${label} has an invalid id`);
    else if (edgeIds.has(item.id)) issues.push(`duplicate edge id ${item.id}`);
    else edgeIds.add(item.id);
    if (!nodeIds.has(item.source)) issues.push(`${label} references missing source ${item.source}`);
    if (!nodeIds.has(item.target)) issues.push(`${label} references missing target ${item.target}`);
    if (typeof item.role !== 'string' || !item.role) issues.push(`${label} has an invalid role`);
    if (!Array.isArray(item.path) || item.path.length < 2 || !item.path.every(point => Array.isArray(point) && point.length >= 2 && finite(point[0]) && finite(point[1]))) {
      issues.push(`${label} has an invalid path`);
    }
  }

  const frameIds = new Set();
  for (const [index, item] of graph.frames.entries()) {
    const label = `frame[${index}]${item?.id ? ` ${item.id}` : ''}`;
    if (!item || typeof item !== 'object') {
      issues.push(`${label} must be an object`);
      continue;
    }
    if (typeof item.id !== 'string' || !item.id) issues.push(`${label} has an invalid id`);
    else if (frameIds.has(item.id)) issues.push(`duplicate frame id ${item.id}`);
    else frameIds.add(item.id);
    if (typeof item.label !== 'string') issues.push(`${label} has an invalid label`);
    if (!validRect(item)) issues.push(`${label} has invalid geometry`);
    if (!finite(item.tx) || !finite(item.ty)) issues.push(`${label} has an invalid label position`);
    if (typeof item.branch !== 'string') issues.push(`${label} has an invalid branch`);
    if (!Number.isInteger(item.layer) || item.layer < 0) issues.push(`${label} has an invalid layer`);
    if (typeof item.dashed !== 'boolean') issues.push(`${label} has an invalid dashed flag`);
  }

  if (Array.isArray(graph.bounds) && graph.bounds.length === 4 && graph.bounds.every(finite)) {
    const [minX, maxX, minY, maxY] = graph.bounds;
    if (minX > maxX || minY > maxY) issues.push('bounds are inverted');
    for (const item of graph.nodes) {
      if (!validRect(item)) continue;
      if (item.x - item.w / 2 < minX || item.x + item.w / 2 > maxX || item.y - item.h / 2 < minY || item.y + item.h / 2 > maxY) {
        issues.push(`bounds do not cover node ${item.id}`);
      }
    }
  }
  return issues;
}

export function prepareGraph(input) {
  const graph = structuredClone(input);
  for (const item of graph.edges) {
    const depth = item.role === 'residual' ? 0.84 : ['draft', 'conditional', 'shared_kv'].includes(item.role) ? 0.78 : 0.72;
    item.spatial_path = item.path.map(([x, y]) => [x, y, depth]);
  }
  return graph;
}
