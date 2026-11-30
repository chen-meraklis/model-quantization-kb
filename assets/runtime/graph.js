import { layerType, isMoe, validateGraph } from './model.js';

const descriptions = {
  input: '文本经 Tokenizer 转成 token id。Prefill 处理提示序列，Decode 在已有状态上处理新增 token。',
  embed: '按 token id 读取词表矩阵。查表与矩阵乘不同；是否与 LM Head 共享权重取决于 tie_word_embeddings。',
  stack: '每层拥有独立权重。点击进入具体层，查看注意力、前馈和残差路径；左侧层列表可直接定位。',
  norm: '归一化是独立的归约计算。这里的结构模板不指定其运行时计算精度。',
  head: '将最终隐藏状态投影到词表，得到 logits。权重存储、矩阵乘累加和 logits 精度应分别核对。',
  sample: '对 logits 应用温度、top-k 或 top-p 并采样。标准自回归解码将新 token 送回输入；投机解码还需额外验证。',
  residual: '将子层输出加回残差主干。多流门控残差在这里用模块级示意表示，不展开全部混合系数。',
  attention: '点击查看注意力内部。连线按架构模板组织，尚未通过一次真实 forward 或算子跟踪验证。',
  ffn: '点击查看前馈内部。稠密前馈对所有 token 计算；MoE 由 Router 选择路由专家，并可叠加共享专家。',
  cache: 'Prefill 建立缓存，Decode 读取历史状态并追加当前状态。缓存的格式、位宽和落地位置由部署配置决定。',
};

function shape(...dimensions) {
  return dimensions.every(value => Number.isInteger(value) && value > 0) ? dimensions.join(' × ') : '维度未完整声明';
}

export function createGraph(model, level = 'overview', layer = 0, phase = 'decode') {
  const nodes = [];
  const edges = [];
  const base = `${model.layerPrefix || 'model.layers'}.${layer}`;
  const root = model.modelPrefix || 'model';
  const type = layerType(model, layer);
  const moe = isMoe(model, layer);
  const linearAttention = /GDN|线性|linear|KDA/i.test(type);
  const mla = /MLA/.test(type);
  function node(id, title, subtitle, column, row, extra = {}) {
    const value = { id, title, subtitle, column, row, kind: 'operation', path: '', description: descriptions[id] || '', evidence: '架构模板 · 未执行验证', ...extra };
    nodes.push(value);
    return value;
  }
  function edge(source, target, role = 'flow', label = '') {
    edges.push({ id: `${source}-${target}`, source, target, role, label });
  }
  if (level === 'overview') {
    node('input', phase === 'prefill' ? '提示序列' : '新增 token', 'Tokenizer → token id', 0, 0);
    node('embed', 'Embedding', model.hidden ? `隐藏维度 ${model.hidden.toLocaleString()}` : '词表查表', 1, 0,
      { kind: 'embedding', path: `${root}.embed_tokens`, shape: shape(model.vocab, model.hidden) });
    node('stack', 'Decoder 层组', `${model.layers} 层 · ${model.illustrative ? '教学模板' : '独立权重'}`, 2, 0, { enter: 'layer', kind: 'group' });
    node('norm', model.family === 'qwen38' ? '输出流混合' : 'Final Norm', '最终隐藏状态', 2, 1, model.family === 'qwen38' ? { kind: 'group', path: `${root}.hyper_connection_mixer`, description: '源码以 hc_norm 与门控混合将多路残差流合成输出；不是普通单流 Final Norm。' } : { kind: 'norm', path: `${root}.norm`, shape: shape(model.hidden) });
    node('head', 'LM Head', model.vocab ? `词表 ${model.vocab.toLocaleString()}` : 'hidden → vocab', 1, 1,
      { kind: 'linear', path: 'lm_head', head: true, shape: shape(model.vocab, model.hidden) });
    node('sample', 'Sampling / 输出', phase === 'prefill' ? '生成首个 token' : '生成下一个 token', 0, 1);
    edge('input', 'embed'); edge('embed', 'stack'); edge('stack', 'norm'); edge('norm', 'head'); edge('head', 'sample');
    if (model.mtpLayers > 0) {
      node('mtp', `MTP · ${model.mtpLayers} 层`, 'hidden + 已接受 token', 2, 2, { enter: 'generation', kind: 'group', description: '从主干隐藏状态和已接受 token 的嵌入生成后续候选。展开查看预测、目标验证、接受与回退；实际调度取决于推理引擎。' });
      node('draft', '草稿 token', '候选序列 · 仍待验证', 1, 2, { description: 'MTP 输出经词表投影与选词形成候选 token；候选不能直接作为已接受输出。' });
      node('verify', '主模型验证', '接受前缀 / 拒绝后回退', 0, 2, { enter: 'generation', description: '目标主干复用自身权重验证候选。接受有效前缀，在首个拒绝点按目标分布修正，再将已接受结果送入下一轮。此处为引擎调度示意。' });
      edge('stack', 'mtp', 'draft', '主干 hidden'); edge('sample', 'mtp', 'feedback', 'token 嵌入');
      edge('mtp', 'draft', 'draft', '预测'); edge('draft', 'verify', 'verification', '候选'); edge('verify', 'sample', 'verification', '已接受 / 修正');
    }
    if (model.family === 'qwen38') {
      node('vision', 'Vision encoder', '有图像输入时启用', 0, 3, { description: '视觉分支编码图像并投影到文本隐藏空间。当前只显示分支概览，内部精度未声明。' });
      const ple = model.pleLayers?.[0];
      node('ngram', 'N-gram memory / PLE', ple == null ? '配置未声明挂载层' : `Layer ${ple} · 条件查表`, 1, 3, { kind: 'group', path: ple == null ? '' : `${root}.layers.${ple}.ple`, description: '官方 config 的 ple_layer_ids 从 1 起始，参数索引 layers 从 0 起始。内置模型的 [2] 对应 Layer 1；辅助分支单列，不代表每个重复块都有 PLE。' });
      edge('vision', 'embed', 'conditional'); edge('ngram', 'stack', 'conditional');
    }
  } else if (level === 'generation') {
    const qwen = model.family === 'qwen38';
    const mtp = qwen ? 'mtp' : `${model.layerPrefix || 'model.layers'}.${model.layers}`;
    node('target', '① 主干 Decode', '复用主模型权重', 0, 0, { kind: 'group', enter: 'layer', description: '主干产生当前位置隐藏状态和下一 token 的目标分布。验证阶段仍调用同一目标模型；不是复制一套权重。' });
    node('token', '② 已接受 token', '查表得到 token embedding', 1, 0, { kind: 'embedding', path: `${root}.embed_tokens`, description: '主干正常采样或上一轮验证接受的 token，作为下一次 MTP 预测的 token 输入。' });
    node('fusion', '③ MTP 输入融合', qwen ? 'norm → 双投影 → 融合' : '双 norm → concat → eh_proj', 2, 0, { kind: 'group', path: mtp, description: qwen ? '索引包含 pre_fc_norm_hidden / embedding 与 fc_hidden / embedding 参数。融合关系为架构示意，具体运算顺序需目标实现核对。' : '索引在额外的 MTP 层中包含 hnorm、enorm 与 eh_proj，表示隐藏状态和 token 嵌入的融合参数。' });
    node('predict', '④ MTP 预测层', `${model.mtpLayers || 1} 层 · 主干层数之外`, 2, 1, { kind: 'group', path: qwen ? 'mtp.layers.0' : mtp, description: '权重索引证明预测层参数存在。展开层数与真实调用次数由推理引擎决定，不能仅凭 config 推导草稿长度。' });
    node('draftHead', '⑤ 词表投影 / 选词', '预测 hidden → 候选 token', 1, 1, { description: '这里表示形成草稿所需的逻辑输出。独立 head、共享主 LM Head 或引擎融合实现须以目标代码为准；索引未出现独立权重不能单独证明共享。' });
    node('candidates', '⑥ 草稿序列', '候选数由引擎决定', 0, 1, { description: '可迭代调用预测分支形成草稿。这里不模拟延迟、接受率或特定引擎的草稿策略。' });
    node('verify', '⑦ 目标模型验证', '同一主干处理候选', 0, 2, { description: '对候选前缀运行目标模型并取得目标分布；验证算法、KV Cache 提交与回滚依赖推理引擎。' });
    node('accept', '⑧ 接受 / 修正', '接受前缀 · 拒绝处回退', 1, 2, { description: '按引擎的验证算法接受候选前缀；首个拒绝点使用目标分布修正并丢弃后续候选。未提供引擎，不能将该示意视为执行跟踪。' });
    node('output', '⑨ 已确认输出', '提交 token 与缓存状态', 2, 2, { description: '只将确认后的 token 输出给用户。最新 token 与对应目标 hidden 回到下一轮；预测分支本身没有绕过验证的最终输出。' });
    edge('target', 'token', 'flow', '目标采样'); edge('target', 'fusion', 'draft', '主干 hidden'); edge('token', 'fusion', 'draft', 'embedding');
    edge('fusion', 'predict', 'draft'); edge('predict', 'draftHead', 'draft'); edge('draftHead', 'candidates', 'draft');
    edge('candidates', 'verify', 'verification'); edge('verify', 'accept', 'verification', '目标分布'); edge('accept', 'output', 'verification', '确认结果');
    edge('output', 'target', 'feedback', '下一轮 token + 状态');
  } else if (level === 'layer') {
    node('hidden', '层输入', `Layer ${layer} · 隐藏状态`, 0, 0, { description: '归一化之前的隐藏状态作为残差旁路，归一化后的张量进入注意力。' });
    node('norm', model.family === 'qwen38' ? 'Attention 输入混合' : 'Input Norm', `层 ${layer} · 输入准备`, 1, 0, model.family === 'qwen38' ? { kind: 'group', path: `${base}.attn_hyper_connection`, description: '包含 hc_norm 和门控混合投影，将多路残差流混合成 Attention 输入，同时保留各流作为注入旁路。' } : { kind: 'norm', path: `${base}.input_layernorm`, shape: shape(model.hidden) });
    node('attention', type, linearAttention ? '投影 → 状态更新 → 输出' : '投影 → 注意力 → 输出', 2, 0, { enter: 'attention', kind: 'group', path: `${base}.${linearAttention ? 'linear_attn' : 'self_attn'}` });
    node('add1', model.family === 'qwen38' ? 'Gated Residual' : 'Residual Add', '注意力输出 + 主干', 2, 1, { kind: 'op', description: descriptions.residual });
    node('norm2', model.family === 'qwen38' ? 'MLP 输入混合' : 'Post-attention Norm', '前馈输入准备', 1, 1, model.family === 'qwen38' ? { kind: 'group', path: `${base}.mlp_hyper_connection`, description: '对 Attention 注入后的残差流进行归一化与门控混合，再进入 MLP；MLP 输出按注入权重返回各残差流。' } : { kind: 'norm', path: `${base}.post_attention_layernorm`, shape: shape(model.hidden), description: descriptions.norm });
    node('ffn', moe ? 'Mixture of Experts' : 'Dense MLP', moe ? `${model.active || '?'} / ${model.experts} 路由专家` : '门控前馈', 0, 1, { enter: 'ffn', kind: 'group', path: `${base}.mlp` });
    node('add2', model.family === 'qwen38' ? 'Gated Residual' : 'Residual Add', layer + 1 < model.layers ? `进入层 ${layer + 1}` : model.family === 'qwen38' ? '进入输出流混合' : '进入 Final Norm', 0, 2, { kind: 'op', description: descriptions.residual });
    edge('hidden', 'norm'); edge('norm', 'attention'); edge('attention', 'add1'); edge('add1', 'norm2'); edge('norm2', 'ffn'); edge('ffn', 'add2');
    edge('hidden', 'add1', 'residual', 'Norm 前输入'); edge('add1', 'add2', 'residual', '残差旁路');
    if (model.pleLayers?.includes(layer)) {
      node('ple', 'PLE / N-gram 注入', `仅 Layer ${layer} · 辅助分支`, 1, 0, { kind: 'group', path: `${base}.ple`, description: '按原始 token id 查 n-gram 嵌入，经过投影、门控和卷积后注入多路残差流；此特殊分支不随主干模式重复。' });
      const positions = { norm: [2, 0], attention: [2, 1], add1: [1, 1], norm2: [0, 1], ffn: [0, 2], add2: [1, 2] };
      for (const value of nodes) if (positions[value.id]) [value.column, value.row] = positions[value.id];
      const connection = edges.find(value => value.source === 'hidden' && value.target === 'norm');
      connection.source = 'ple'; connection.id = 'ple-norm';
      const residual = edges.find(value => value.source === 'hidden' && value.target === 'add1');
      residual.source = 'ple'; residual.id = 'ple-add1';
      edge('hidden', 'ple');
    }
    if (model.family === 'unknown') {
      nodes.forEach(value => { value.enter = null; value.description = '尚无该模型的专用适配器。模块和连线仅作通用概览，需根据模型 forward 核对。'; value.evidence = '通用结构假设 · 待验证'; });
    }
  } else if (level === 'attention') {
    if (linearAttention) {
      node('in', '输入投影组', 'Q / K / V · 门控', 0, 0, { kind: 'group', path: `${base}.linear_attn`, description: '线性注意力的输入投影与门控。精确的融合参数名取决于模型实现；不将语义组当成单个 Linear 量化。' });
      node('core', '递归 / 分块状态更新', 'GDN · 不形成 QKᵀ', 1, 0, { description: 'Gated DeltaNet 更新固定维度状态，不套用标准 Softmax Attention 的 QKᵀ → Softmax → PV 图。' });
      node('out', 'out_proj', '回到隐藏维度', 2, 0, { kind: 'linear', path: `${base}.linear_attn.out_proj`, description: '线性注意力输出投影；内置模型参数名已用官方权重索引核对。' });
      node('state', '递归状态', phase === 'prefill' ? '分块建立状态' : '读取并更新状态', 1, 1, { kind: 'cache', path: `${base}.linear_attn.state`, description: '线性注意力维护递归状态，不等同于逐 token 增长的标准 KV Cache。当前没有声明状态精度。' });
      edge('in', 'core'); edge('core', 'out'); edge('core', 'state', 'state', '更新'); edge('state', 'core', 'state', '读取');
    } else if (mla) {
      node('query', 'q_a_proj', '查询低秩投影', 0, 0, { kind: 'linear', path: `${base}.self_attn.q_a_proj` });
      node('queryB', 'q_b_proj', '查询展开', 1, 0, { kind: 'linear', path: `${base}.self_attn.q_b_proj` });
      node('score', '稀疏 Attention', 'QKᵀ → Softmax → PV', 2, 0);
      node('kvA', 'kv_a_proj_with_mqa', '压缩 KV + RoPE', 0, 1, { kind: 'linear', path: `${base}.self_attn.kv_a_proj_with_mqa` });
      node('cache', 'Latent KV Cache', phase === 'prefill' ? '建立压缩缓存' : '历史状态 + 当前状态', 1, 1, { kind: 'cache', path: `${base}.self_attn.cache` });
      node('out', 'o_proj', '投影回隐藏维度', 2, 1, { kind: 'linear', path: `${base}.self_attn.o_proj` });
      node('kvB', 'kv_b_proj', 'KV 展开 · 示意', 0, 2, { kind: 'linear', path: `${base}.self_attn.kv_b_proj`, description: '逻辑 KV 展开；推理引擎可能使用矩阵吸收等不同执行方式。' });
      node('index', /shared/.test(type) ? '复用前层索引' : 'Indexer', /shared/.test(type) ? '沿用 full 层 top-k' : '选出 top-k 位置', 1, 2, { description: 'Indexer 与主体投影分开。top-k 来源依据当前层的 full/shared 类型；选中位置为示意，没有真实路由数据。' });
      edge('query', 'queryB'); edge('queryB', 'score'); edge('kvA', 'cache', 'state', '写入'); edge('cache', 'kvB', 'state', '读取'); edge('kvB', 'score'); edge('index', 'score', 'conditional', '候选位置'); edge('score', 'out');
    } else {
      for (const [column, title] of ['q_proj', 'k_proj', 'v_proj'].entries()) node(title, title, ['Query', 'Key', 'Value'][column], column, 0, { kind: 'linear', path: `${base}.self_attn.${title}` });
      node('rope', '位置编码 / RoPE', '作用于 Q、K · 模板', 0, 1, { description: '本模板以 RoPE 表示位置编码。实际位置编码方式需目标实现核对。' });
      node('score', 'Attention', model.family === 'qwen38' ? 'QSA · 稀疏候选' : 'QKᵀ → Softmax → PV', 1, 1, { description: '这是逻辑计算顺序。FlashAttention 等融合内核不会将所有中间张量持久化。' });
      node('cache', 'KV Cache', phase === 'prefill' ? '写入提示序列 K / V' : '读取历史并追加 K / V', 2, 1, { kind: 'cache', path: `${base}.self_attn.cache` });
      node('out', 'o_proj', '投影回隐藏维度', 1, 2, { kind: 'linear', path: `${base}.self_attn.o_proj` });
      edge('q_proj', 'rope'); edge('k_proj', 'rope'); edge('rope', 'score'); edge('v_proj', 'cache', 'state', 'V'); edge('rope', 'cache', 'state', 'K'); edge('cache', 'score', 'state', '读取 K / V'); edge('score', 'out');
      if (model.family === 'qwen38') {
        node('index', 'QSA Indexer', '筛选候选位置', 0, 2, { description: 'QSA 的索引分支筛选候选，具体索引预算来自目标配置；当前不模拟选中的位置。' });
        edge('index', 'score', 'conditional', '候选位置');
      }
    }
  } else if (level === 'ffn') {
    const prefix = `${base}.mlp`;
    const expertPrefix = moe ? `${prefix}.experts.0` : prefix;
    const width = !moe ? model.denseIntermediate || model.intermediate : model.intermediate;
    node('input', moe ? 'Router' : '隐藏状态', moe ? `top-${model.active || '?'} / ${model.experts}` : '进入门控前馈', 0, 0,
      moe ? { kind: 'linear', router: true, path: `${prefix}.gate`, shape: shape(model.experts, model.hidden), description: '为 token 选择路由专家。Router 与专家的 gate_proj 是不同参数，不应合并量化策略。' } : { description: 'gate_proj 与 up_proj 并行读取相同输入。' });
    if (moe) {
      nodes.find(value => value.id === 'input').row = 1;
      node('hidden', '隐藏状态', '专家输入与路由输入', 0, 0, { description: '隐藏状态同时送入 Router 和专家投影。Router 输出的是选择与分数，不替代专家接收的隐藏状态。' });
    }
    node('gate', 'gate_proj', moe ? '路由专家 0 · 代表实例' : '门控分支', 1, 0, { kind: 'linear', path: `${expertPrefix}.gate_proj`, shape: shape(width, model.hidden), description: '与 up_proj 并行计算。此路径为逻辑模板；若权重融合存放，应按实际参数名映射。' });
    node('up', 'up_proj', moe ? '路由专家 0 · 代表实例' : '升维分支', 1, 1, { kind: 'linear', path: `${expertPrefix}.up_proj`, shape: shape(width, model.hidden), description: '与 gate_proj 并行计算，随后与门控激活逐元素相乘。' });
    node('multiply', 'SiLU × Up', '门控逐元素相乘', 2, 0, { kind: 'op', description: '门控激活后逐元素相乘。激活函数需目标实现核对；不从权重位宽推断其计算精度。' });
    node('down', 'down_proj', '回到隐藏维度', 2, 1, { kind: 'linear', path: `${expertPrefix}.down_proj`, shape: shape(model.hidden, width), description: '将中间状态投回主干隐藏维度。' });
    node('output', moe ? '加权合并' : 'MLP 输出', moe ? '已选专家输出求和' : '进入残差相加', 2, 2, { description: moe ? '按路由权重合并被选专家的结果，再加共享专家结果。图中专家 0 仅为参数浏览实例，不代表真实 token 选中了它。' : '结果送回残差主干。' });
    edge(moe ? 'hidden' : 'input', 'gate'); edge(moe ? 'hidden' : 'input', 'up'); edge('gate', 'multiply'); edge('up', 'multiply'); edge('multiply', 'down'); edge('down', 'output');
    if (moe) { edge('hidden', 'input'); edge('input', 'output', 'conditional', '路由权重'); }
    if (moe && model.shared > 0) {
      node('shared', 'Shared expert', `${model.shared} 个 · 独立参数`, 0, 2, { kind: 'group', path: `${prefix}.${model.family === 'qwen38' ? 'shared_expert' : 'shared_experts'}`, description: '共享专家单独计算，不经过 top-k。其内部精度不能沿用路由专家参数。' });
      edge('hidden', 'shared'); edge('shared', 'output');
    }
    if (model.expertLayout === 'fused' && moe) {
      const gate = nodes.find(value => value.id === 'gate');
      gate.title = 'gate_up_proj'; gate.subtitle = '融合存储 · 专家权重各自独立'; gate.path = `${prefix}.experts.gate_up_proj`; gate.parameterPath = gate.path; gate.shape = shape(model.experts, width * 2, model.hidden);
      const up = nodes.find(value => value.id === 'up');
      up.title = '拆分 gate / up'; up.subtitle = '从融合投影取两路'; up.kind = 'operation'; up.path = ''; up.shape = null;
      const down = nodes.find(value => value.id === 'down');
      down.path = `${prefix}.experts.down_proj`; down.parameterPath = down.path; down.shape = shape(model.experts, model.hidden, width);
      edges.splice(0, edges.length);
      edge('hidden', 'input'); edge('hidden', 'gate'); edge('input', 'output', 'conditional', '路由权重'); edge('gate', 'up'); edge('up', 'multiply'); edge('multiply', 'down'); edge('down', 'output');
      if (nodes.some(value => value.id === 'shared')) { edge('hidden', 'shared'); edge('shared', 'output'); }
    }
  }
  for (const value of nodes) {
    const module = model.modules?.[value.path];
    const parameter = model.parameters?.[value.parameterPath || `${value.path}.weight`];
    if (model.checkpoint?.parameterTemplates.includes((value.parameterPath || `${value.path}.weight`).replace(/(?<=\.)\d+(?=\.)/g, '{index}'))) value.evidence = '固定版本的官方权重索引已验证参数名；逻辑连线未执行验证';
    if (module) value.evidence = `Transformers 模块快照 · ${module.className}`;
    if (parameter?.shape) value.shape = parameter.shape.join(' × ');
  }
  const inputs = level === 'attention' ? linearAttention ? ['in'] : mla ? ['query', 'kvA'] : ['q_proj', 'k_proj', 'v_proj'] : [level === 'generation' ? 'target' : level === 'layer' || level === 'ffn' && moe ? 'hidden' : 'input'];
  const output = level === 'overview' ? 'sample' : level === 'layer' ? 'add2' : level === 'attention' ? 'out' : 'output';
  const outputSide = 'bottom';
  const graph = validateGraph({ nodes, edges, level, layer, phase, type, template: true, boundaries: { inputs, output, outputSide } });
  return graph;
}

function fixedFlowPosition(graph) {
  const layouts = {
    overview: {
      input: [1, 0], embed: [1, 1], stack: [1, 2], norm: [1, 3], head: [1, 4], sample: [1, 5],
      vision: [0, 0], ngram: [0, 1], mtp: [2, 2], draft: [2, 3], verify: [2, 4],
    },
    layer: {
      hidden: [1, 0], ple: [0, 1], norm: [1, 1], attention: [1, 2], add1: [1, 3],
      norm2: [1, 4], ffn: [1, 5], add2: [1, 6],
    },
    attention: {
      q_proj: [0, 0], k_proj: [1, 0], v_proj: [2, 0], rope: [1, 1], cache: [2, 1], index: [0, 2], score: [1, 2], out: [1, 3],
      query: [0, 0], kvA: [2, 0], queryB: [0, 1], kvB: [2, 2], in: [1, 0], core: [1, 1], state: [0, 1],
    },
    ffn: {
      hidden: [1, 0], input: [2, 1], gate: [0, 1], up: [1, 1], multiply: [1, 2], down: [1, 3], output: [1, 4], shared: [2, 2],
    },
    generation: {
      target: [1, 0], token: [0, 1], fusion: [1, 1], predict: [1, 2], draftHead: [1, 3],
      candidates: [1, 4], verify: [1, 5], accept: [1, 6], output: [1, 7],
    },
  };
  const layout = layouts[graph.level] || {};
  return graph.nodes.map(node => {
    let position = layout[node.id];
    if (graph.level === 'ffn' && node.id === 'input' && !graph.nodes.some(value => value.id === 'hidden')) position = [1, 0];
    if (graph.level === 'attention' && node.id === 'out' && graph.nodes.some(value => value.id === 'core')) position = [1, 2];
    return position ? { ...node, column: position[0], row: position[1] } : node;
  });
}

export function layoutGraph(graph) {
  const width = 210;
  const height = 82;
  const positioned = fixedFlowPosition(graph);
  const nodes = positioned.map(node => ({ ...node, x: 84 + node.column * 244 + (node.kind === 'op' ? 30 : 0), y: 78 + node.row * 112 + (node.kind === 'op' ? 14 : 0), width: node.kind === 'op' ? 150 : width, height: node.kind === 'op' ? 54 : height }));
  const maxRow = Math.max(0, ...nodes.map(node => node.row));
  const maxColumn = Math.max(0, ...nodes.map(node => node.column));
  return { ...graph, nodes, width: 168 + maxColumn * 244 + width, height: 156 + maxRow * 112 + height };
}

function laneOffset(edges, edge, step = 26) {
  const index = edges.findIndex(value => value.id === edge.id);
  return (index - (edges.length - 1) / 2) * step;
}

function flowPorts(edge, edges = []) {
  const structural = value => !['residual', 'feedback'].includes(value.role);
  const incoming = edges.filter(value => value.target === edge.target && structural(value));
  const outgoing = edges.filter(value => value.source === edge.source && structural(value));
  return {
    source: laneOffset(outgoing, edge, 22),
    target: laneOffset(incoming, edge, 26),
  };
}

function reverseLaneOffset(edge, edges, step) {
  const index = edges.findIndex(value => value.id === edge.id);
  const reverse = edges.findIndex(value => value.source === edge.target && value.target === edge.source);
  return reverse >= 0 ? (index < reverse ? -step : step) : 0;
}


function adjustedTargetPort(edge, nodes, edges, offset) {
  if (offset !== 0) return offset;
  const incoming = edges.filter(value => value.target === edge.target && !['residual', 'feedback'].includes(value.role));
  const direct = incoming.find(value => {
    if (value.id === edge.id) return false;
    const from = nodes.find(node => node.id === value.source);
    const to = nodes.find(node => node.id === value.target);
    return from && to && from.column === to.column && Math.abs(from.row - to.row) === 1;
  });
  if (!direct) return offset;
  const source = nodes.find(node => node.id === edge.source);
  const target = nodes.find(node => node.id === edge.target);
  const offsets = incoming.map(value => Math.abs(laneOffset(incoming, value, 26)));
  const side = source.column >= target.column ? 1 : -1;
  return side * (Math.max(0, ...offsets) + 26);
}

export function routeEdge(edge, nodes, edges = []) {
  const source = nodes.find(node => node.id === edge.source);
  const target = nodes.find(node => node.id === edge.target);
  const sourceX = source.x + source.width / 2;
  const targetX = target.x + target.width / 2;
  const sourceY = source.y + source.height / 2;
  const targetY = target.y + target.height / 2;
  const ports = flowPorts(edge, edges);
  const targetPort = adjustedTargetPort(edge, nodes, edges, ports.target);
  if (Math.abs(source.row - target.row) > 1 && source.column !== target.column && !(edge.role === 'feedback' && edge.source === 'output')) {
    const left = source.column === 0;
    const longLinks = edges.filter(value => {
      const from = nodes.find(node => node.id === value.source);
      const to = nodes.find(node => node.id === value.target);
      return from && to && Math.abs(from.row - to.row) > 1 && from.column !== to.column && (from.column === 0) === left;
    });
    const lane = Math.max(0, longLinks.findIndex(value => value.id === edge.id));
    const rail = left ? Math.min(...nodes.map(node => node.x)) - 14 - lane * 18 : Math.max(...nodes.map(node => node.x + node.width)) + 14 + lane * 18;
    const direction = sourceY > targetY ? 1 : -1;
    const gap = targetY + direction * (target.height / 2 + 20);
    const endX = targetX + targetPort;
    return { path: `M${left ? source.x : source.x + source.width},${sourceY} H${rail} V${gap} H${endX} V${targetY + direction * target.height / 2}`, x: (rail + endX) / 2, y: gap - 7 };
  }
  if (edge.role === 'feedback' && edge.source === 'output') {
    const right = Math.max(...nodes.map(node => node.x + node.width)) + 14;
    const top = Math.min(...nodes.map(node => node.y)) - 20;
    return { path: `M${source.x + source.width},${sourceY} H${right} V${top} H${targetX} V${target.y}`, x: (targetX + right) / 2, y: top - 6 };
  }
  if (edge.role === 'residual') {
    const upward = source.row > target.row;
    const lane = Math.max(...nodes.map(node => node.x + node.width)) + (upward ? 50 : 28);
    const startY = sourceY + (edge.source === 'add1' ? 9 : 0);
    const endY = targetY - (/^add/.test(edge.target) ? 9 : 0);
    return { path: `M${source.x + source.width},${startY} H${lane} V${endY} H${target.x + target.width}`, x: lane - 12, y: (startY + endY) / 2 };
  }
  if (source.row === target.row) {
    if (Math.abs(source.column - target.column) > 1) {
      const rail = source.y + source.height + 20;
      return { path: `M${sourceX},${source.y + source.height} V${rail} H${targetX} V${target.y + target.height}`, x: (sourceX + targetX) / 2, y: rail - 7 };
    }
    const direction = targetX > sourceX ? 1 : -1;
    const lane = sourceY + reverseLaneOffset(edge, edges, 9);
    return { path: `M${sourceX + direction * source.width / 2},${lane} H${targetX - direction * target.width / 2}`, x: (sourceX + targetX) / 2, y: lane - 9 };
  }
  if (source.column === target.column && Math.abs(source.row - target.row) > 1) {
    const rail = source.x - 18;
    return { path: `M${source.x},${sourceY} H${rail} V${targetY} H${target.x}`, x: rail - 8, y: (sourceY + targetY) / 2 };
  }
  const direction = targetY > sourceY ? 1 : -1;
  if (source.column === target.column) {
    const reverseLane = reverseLaneOffset(edge, edges, 12);
    const x = sourceX + reverseLane;
    const startY = sourceY + direction * source.height / 2;
    const endY = targetY - direction * target.height / 2;
    return { path: `M${x},${startY} V${endY}`, x: x + 8, y: (startY + endY) / 2 };
  }
  const reverseLane = reverseLaneOffset(edge, edges, 12);
  if (Math.abs(source.row - target.row) === 1 && Math.abs(source.column - target.column) === 1) {
    const side = targetX > sourceX ? 1 : -1;
    const startX = sourceX + side * source.width / 2;
    const startY = sourceY + reverseLane;
    const endX = targetX - side * target.width / 2;
    const endY = targetY + Math.max(-18, Math.min(18, targetPort * .35)) + reverseLane;
    const siblings = edges.filter(value => {
      const from = nodes.find(node => node.id === value.source);
      const to = nodes.find(node => node.id === value.target);
      return from && to && Math.abs(from.row - to.row) === 1 && Math.abs(from.column - to.column) === 1 && Math.sign(to.column - from.column) === side;
    });
    const lane = Math.max(0, siblings.findIndex(value => value.id === edge.id)) - (siblings.length - 1) / 2;
    const middle = (startX + endX) / 2 + lane * 16;
    return { path: `M${startX},${startY} H${middle} V${endY} H${endX}`, x: middle, y: (startY + endY) / 2 };
  }
  const startX = sourceX + ports.source + reverseLane;
  const endX = targetX + targetPort + reverseLane;
  const startY = sourceY + direction * source.height / 2;
  const endY = targetY - direction * target.height / 2;
  if (Math.abs(startX - endX) < 1) {
    return { path: `M${startX},${startY} V${endY}`, x: startX + 8, y: (startY + endY) / 2 };
  }
  const middle = (startY + endY) / 2;
  return { path: `M${startX},${startY} V${middle} H${endX} V${endY}`, x: (startX + endX) / 2, y: middle - 7 };
}
