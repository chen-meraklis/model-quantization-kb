export const QWEN38 = {
  id: 'qwen38', name: 'Qwen3.8-Flash-Next', family: 'qwen38', layers: 48,
  hidden: 2560, vocab: 248320, intermediate: 640, experts: 512, active: 10, shared: 1,
  pattern: ['GDN', 'GDN', 'GDN', 'QSA'], densePrefix: 0, repeat: 12,
  revision: null, dtype: null, quantization: null, tensors: {},
  evidence: '仓库模型目录与空间结构；未绑定官方 revision 或具体权重。旧二维图的 64 层与目录冲突，本视图统一采用目录中的 48 层，仍需用目标 config 核对。',
  sources: [{ title: '模型卡', url: 'https://huggingface.co/Qwen/Qwen3.8-Flash-Next' }],
};

export const GLM53 = {
  id: 'glm53', name: 'GLM-5.3', family: 'glm53', layers: 78,
  hidden: 6144, vocab: 154880, intermediate: 2048, denseIntermediate: 12288,
  experts: 256, active: 8, shared: 1, densePrefix: 3,
  revision: null, dtype: null, quantization: null, tensors: {},
  evidence: '沿用原二维图的架构记录：前 3 层 full，随后 3 shared + 1 full，末 3 层 shared。没有保存目标 config 和 revision，需导入核对；与三维目录中的 GLM-5 是不同版本。',
  sources: [],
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
  const groups = [];
  for (let start = 0; start < model.layers; start += 4) {
    const end = Math.min(start + 3, model.layers - 1);
    groups.push({ start, end, label: `L${String(start).padStart(2, '0')}–${String(end).padStart(2, '0')}` });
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
  const qwen = /qwen.*(3_8|3\.8)/.test(modelType);
  const glm = /glm.*(5_3|5\.3)/.test(modelType);
  const family = qwen ? 'qwen38' : glm ? 'glm53' : knownDense ? 'dense' : 'unknown';
  let layerTypes = config.layer_types;
  if (layerTypes && (!Array.isArray(layerTypes) || layerTypes.length !== layers || layerTypes.some(type => typeof type !== 'string'))) {
    throw new Error('layer_types 必须包含与层数一致的字符串条目。');
  }
  if (layerTypes) layerTypes = layerTypes.map(type => ({ full_attention: 'Attention', sliding_attention: 'SWA', linear_attention: '线性 Attention' })[type] || type);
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
    active: dimension(config.num_experts_per_tok, '激活专家数'), shared: config.n_shared_experts ?? config.num_shared_experts ?? null,
    densePrefix, layerTypes, indexerTypes: config.indexer_types || null,
    pattern: qwen ? ['GDN', 'GDN', 'GDN', 'QSA'] : knownDense ? ['Attention'] : null,
    revision: raw._commit_hash || raw.revision || null, dtype: config.dtype || config.torch_dtype || raw.dtype || raw.torch_dtype || null,
    tied: config.tie_word_embeddings ?? null, quantization, tensors: {}, config: raw,
    evidence: `本地文件 ${filename}。结构来自 config；算子连线为架构模板，未执行 forward。${family === 'unknown' ? '模型类型尚无专用适配器，仅显示模块概览，内部连接待验证。' : ''}`,
    sources: [],
  };
}

export function validateGraph(graph) {
  const ids = new Set(graph.nodes.map(node => node.id));
  if (ids.size !== graph.nodes.length) throw new Error('图中包含重复节点。');
  for (const edge of graph.edges) if (!ids.has(edge.source) || !ids.has(edge.target)) throw new Error('连线引用了不存在的节点。');
  return graph;
}
