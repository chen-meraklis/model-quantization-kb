import { quantFor } from './quantization.js?v=11';
import evidence from './model-evidence.js?v=11';

export const QWEN38 = {
  id: 'qwen38', name: 'Qwen3.8-Flash-Next', family: 'qwen38', repeat: 12,
};

export const GLM53 = {
  id: 'glm53', name: 'GLM-5.3', family: 'glm53',
};

export const GENERIC = {
  id: 'generic', name: '通用 Transformer', family: 'dense', layers: 12,
  hidden: null, vocab: null, intermediate: null, experts: 0, shared: 0,
  pattern: ['Attention'], densePrefix: 12, revision: null, dtype: null,
  quantization: null, tensors: {}, illustrative: true,
  evidence: '教学模板：12 层仅用于演示分层导航，维度和精度未声明。具体模型以导入的配置为准。', sources: [],
};

export const BUILTIN_MODELS = [GENERIC, QWEN38, GLM53];

export function layerType(model, layer) {
  if (model.layerTypes?.[layer]) return model.layerTypes[layer];
  if (model.indexerTypes?.[layer]) return `MLA · ${model.indexerTypes[layer]}`;
  if (model.family === 'glm53') return layer < 3 || (layer - 3) % 4 === 3 ? 'MLA · full' : 'MLA · shared';
  return model.pattern?.[layer % model.pattern.length] || '未知 Attention';
}

export function isMoe(model, layer) {
  return model.experts > 0 && layer >= (model.densePrefix || 0);
}

export function layerGroups(model) {
  const parameterNames = [...Object.keys(model.tensors || {}), ...Object.keys(model.parameters || {})];
  const signatures = Array.from({ length: model.layers }, (_, layer) => {
    const architecture = `${layerType(model, layer)}|${isMoe(model, layer) ? 'MoE' : 'Dense'}`;
    if (!model.quantization && !parameterNames.length) return architecture;
    const prefix = `${model.layerPrefix || 'model.layers'}.${layer}.`;
    const paths = new Set(['input_layernorm', 'post_attention_layernorm', 'self_attn.q_proj', 'self_attn.k_proj', 'self_attn.v_proj', 'self_attn.o_proj', 'self_attn.q_a_proj', 'self_attn.q_b_proj', 'self_attn.kv_a_proj_with_mqa', 'self_attn.kv_b_proj', 'linear_attn.in_proj_qkv', 'linear_attn.out_proj', 'mlp.gate', 'mlp.gate_proj', 'mlp.up_proj', 'mlp.down_proj', 'mlp.experts.0.gate_proj', 'mlp.experts.0.up_proj', 'mlp.experts.0.down_proj', 'mlp.experts.gate_up_proj', 'mlp.experts.down_proj']);
    for (const path of parameterNames) if (path.startsWith(prefix)) paths.add(path.slice(prefix.length).replace(/\.weight$/, ''));
    const precision = [...paths].sort().map(path => {
      const parameterPath = model.tensors?.[prefix + path] || model.parameters?.[prefix + path] ? prefix + path : undefined;
      const info = quantFor(model, { path: prefix + path, parameterPath, kind: /norm/.test(path) ? 'norm' : 'linear' });
      const parameter = model.parameters?.[parameterPath || `${prefix + path}.weight`];
      return [path, info.status, info.weight, info.activation, info.cache, info.group, info.strategy, info.compute, info.dynamic, info.symmetric, info.stored, info.shape, parameter?.dtype, parameter?.shape];
    });
    return `${architecture}|${JSON.stringify(precision)}`;
  });
  const groups = [];
  let start = 0;
  while (start < model.layers) {
    let period = 1;
    let repeats = 1;
    let span = 1;
    for (let candidate = 1; candidate <= Math.min(16, Math.floor((model.layers - start) / 2)); candidate++) {
      let count = 1;
      while (start + (count + 1) * candidate <= model.layers && Array.from({ length: candidate }, (_, offset) => signatures[start + offset] === signatures[start + count * candidate + offset]).every(Boolean)) count++;
      if (count > 1 && candidate * count > span) { period = candidate; repeats = count; span = candidate * count; }
    }
    const parts = [];
    for (let offset = 0; offset < period; offset++) {
      const previous = parts.at(-1);
      if (previous && signatures[start + previous.offset] === signatures[start + offset]) previous.count++;
      else parts.push({ offset, count: 1, title: `${layerType(model, start + offset)} + ${isMoe(model, start + offset) ? 'MoE' : 'Dense MLP'}` });
    }
    const end = start + span - 1;
    groups.push({ start, end, period, repeats, parts, label: parts.map(part => `${part.count > 1 ? `${part.count}× ` : ''}${part.title}`).join(' → '), range: `L${String(start).padStart(2, '0')}–${String(end).padStart(2, '0')}` });
    start = end + 1;
  }
  return groups;
}

function dimension(value, label, required = false, allowZero = false) {
  if (value == null && !required) return null;
  if (!Number.isInteger(value) || value < (allowZero ? 0 : 1) || value > 10000000) throw new Error(`${label} 必须是有效的${allowZero ? '非负' : '正'}整数。`);
  return value;
}

export function modelFromConfig(raw, filename = 'config.json') {
  if (!raw || Array.isArray(raw) || typeof raw !== 'object') throw new Error('模型配置必须是 JSON 对象。');
  const config = raw.text_config || raw;
  const modelType = String(config.model_type || raw.model_type || 'unknown').toLowerCase();
  const layers = dimension(config.num_hidden_layers ?? config.n_layer ?? config.num_layers, '层数', true);
  if (layers > 2048) throw new Error('当前可视化支持最多 2,048 层。');
  const knownDense = /^(llama|mistral|qwen2|qwen3|gemma|gemma2)$/.test(modelType);
  const qwen = /qwen.*(3_8|3\.8)|^qwen4_exp(_text)?$/.test(modelType);
  const glm = /glm.*(5_3|5\.3)|^glm_moe_dsa$/.test(modelType);
  const family = qwen ? 'qwen38' : glm ? 'glm53' : knownDense ? 'dense' : 'unknown';
  let layerTypes = config.layer_types;
  if (layerTypes && (!Array.isArray(layerTypes) || layerTypes.length !== layers || layerTypes.some(type => typeof type !== 'string'))) {
    throw new Error('layer_types 必须包含与层数一致的字符串条目。');
  }
  if (layerTypes) layerTypes = layerTypes.map(type => ({ full_attention: qwen ? 'QSA' : 'Attention', sliding_attention: 'SWA', linear_attention: qwen ? 'GDN' : '线性 Attention' })[type] || type);
  const quantization = config.quantization_config || raw.quantization_config || null;
  if (config.indexer_types && (!Array.isArray(config.indexer_types) || config.indexer_types.length !== layers || config.indexer_types.some(type => !['full', 'shared'].includes(type)))) throw new Error('indexer_types 必须与层数一致，且只能为 full 或 shared。');
  const densePrefix = config.first_k_dense_replace ?? (glm ? 3 : 0);
  if (!Number.isInteger(densePrefix) || densePrefix < 0 || densePrefix > layers) throw new Error('稠密前缀层数无效。');
  return {
    id: 'local', name: String(raw._name_or_path || config._name_or_path || filename.replace(/\.json$/i, '')),
    family, modelType, layers, hidden: dimension(config.hidden_size ?? config.n_embd, '隐藏维度'),
    vocab: dimension(config.vocab_size, '词表大小'), intermediate: dimension(config.moe_intermediate_size ?? config.intermediate_size, '中间维度'),
    denseIntermediate: dimension(config.intermediate_size, '稠密中间维度'),
    experts: dimension(config.n_routed_experts ?? config.num_experts ?? config.num_local_experts, '专家数', false, true) || 0,
    active: dimension(config.num_experts_per_tok, '激活专家数'), shared: config.n_shared_experts ?? config.num_shared_experts ?? (config.shared_expert_intermediate_size ? 1 : null),
    densePrefix, layerTypes, indexerTypes: config.indexer_types || null,
    pattern: qwen ? ['GDN', 'GDN', 'GDN', 'QSA'] : knownDense ? ['Attention'] : null,
    revision: raw._commit_hash || raw.revision || null, dtype: config.dtype || config.torch_dtype || raw.dtype || raw.torch_dtype || null,
    tied: config.tie_word_embeddings ?? null, quantization, tensors: {}, config: raw,
    mtpLayers: config.mtp_num_hidden_layers ?? config.num_nextn_predict_layers ?? config.mtp?.num_hidden_layers ?? 0,
    layerPrefix: qwen && raw.text_config ? 'model.language_model.layers' : 'model.layers',
    modelPrefix: qwen && raw.text_config ? 'model.language_model' : 'model',
    pleLayers: qwen ? (config.ple_layer_ids || []).map(layer => layer - 1) : [],
    expertLayout: qwen ? 'fused' : 'split',
    evidence: `本地文件 ${filename}。结构来自 config；算子连线为架构模板，未执行 forward。${family === 'unknown' ? '模型类型尚无专用适配器，仅显示模块概览，内部连接待验证。' : ''}`,
    sources: [],
  };
}

for (const model of [QWEN38, GLM53]) {
  const record = evidence.models[model.id];
  const adapted = modelFromConfig(record.config);
  const identity = { id: model.id, name: model.name, family: model.family };
  Object.assign(model, adapted, identity, {
    revision: record.revision, checkpoint: record,
    pleLayers: record.pleLayers,
    transformersVersion: record.config.transformers_version,
    sourceRevision: record.implementation?.revision || null,
    mtpSupport: record.implementation?.mtpLoadIgnored ? '核对的 Transformers 实现忽略 MTP 权重；此循环需支持 MTP 的推理引擎。' : record.implementation && !record.implementation.hasMtpSymbols ? '核对的 Transformers 模型源码未实现 MTP 分支；此循环需推理引擎支持。' : 'MTP 参数已记录，是否执行取决于推理引擎。',
    evidence: `官方 config 与权重索引已固定至 ${record.revision.slice(0, 12)}；索引包含 ${record.tensorCount.toLocaleString()} 个张量，MTP ${record.mtpTensorCount} 个。索引验证参数名称，不提供形状或逐算子执行精度；连线仍为架构与调度示意。`,
    sources: [...Object.entries(record.files).map(([title, file]) => ({ title: `官方 ${title} · 固定版本`, url: file.url })), ...(record.implementation ? [{ title: 'Transformers 模型源码 · 固定版本', url: record.implementation.url }] : [])],
  });
}

export function validateGraph(graph) {
  const ids = new Set(graph.nodes.map(node => node.id));
  if (ids.size !== graph.nodes.length) throw new Error('图中包含重复节点。');
  for (const edge of graph.edges) if (!ids.has(edge.source) || !ids.has(edge.target)) throw new Error('连线引用了不存在的节点。');
  return graph;
}
