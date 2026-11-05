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
  const base = `model.layers.${layer}`;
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
      { kind: 'embedding', path: 'model.embed_tokens', shape: shape(model.vocab, model.hidden) });
    node('stack', 'Decoder 层组', `${model.layers} 层 · ${model.illustrative ? '教学模板' : '独立权重'}`, 2, 0, { enter: 'layer', kind: 'group' });
    node('norm', 'Final Norm', '最终隐藏状态', 2, 1, { kind: 'norm', path: 'model.norm', shape: shape(model.hidden) });
    node('head', 'LM Head', model.vocab ? `词表 ${model.vocab.toLocaleString()}` : 'hidden → vocab', 1, 1,
      { kind: 'linear', path: 'lm_head', head: true, shape: shape(model.vocab, model.hidden) });
    node('sample', 'Sampling / 输出', phase === 'prefill' ? '生成首个 token' : '生成下一个 token', 0, 1);
    edge('input', 'embed'); edge('embed', 'stack'); edge('stack', 'norm'); edge('norm', 'head'); edge('head', 'sample');
    if (model.family === 'qwen38') {
      node('vision', 'Vision encoder', '有图像输入时启用', 0, 2, { description: '视觉分支编码图像并投影到文本隐藏空间。当前只显示分支概览，内部精度未声明。' });
      node('ngram', 'N-gram memory', '层 2 · 条件查表', 1, 2, { kind: 'embedding', path: 'model.ngram', description: '仓库记录将 n-gram 挂在零起始层 2。此路径是语义标识，精确参数名需目标权重核对。' });
      node('mtp', 'MTP 草稿分支', '可选 · 主干之外', 2, 2, { description: '草稿分支是可选推理策略。这里只表示可用路径，不模拟候选生成、验证或接受率。' });
      edge('vision', 'embed', 'conditional'); edge('ngram', 'stack', 'conditional'); edge('stack', 'mtp', 'conditional');
    } else if (model.family === 'glm53') {
      node('mtp', 'MTP · 1 层', '可选 · 主干 78 层之外', 2, 2, { description: '沿用原架构记录。MTP 不计入主干层数；实际启用情况由推理引擎决定。' });
      edge('stack', 'mtp', 'conditional');
    }
  } else if (level === 'layer') {
    node('hidden', '层输入', `Layer ${layer} · 隐藏状态`, 0, 0, { description: '归一化之前的隐藏状态作为残差旁路，归一化后的张量进入注意力。' });
    node('norm', 'Input Norm', `层 ${layer} · pre-norm`, 1, 0, { kind: 'norm', path: `${base}.input_layernorm`, shape: shape(model.hidden) });
    node('attention', type, linearAttention ? '投影 → 状态更新 → 输出' : '投影 → 注意力 → 输出', 2, 0, { enter: 'attention', kind: 'group', path: `${base}.self_attn` });
    node('add1', model.family === 'qwen38' ? 'Gated Residual' : 'Residual Add', '注意力输出 + 主干', 2, 1, { description: descriptions.residual });
    node('norm2', 'Post-attention Norm', '前馈输入归一化', 1, 1, { kind: 'norm', path: `${base}.post_attention_layernorm`, shape: shape(model.hidden), description: descriptions.norm });
    node('ffn', moe ? 'Mixture of Experts' : 'Dense MLP', moe ? `${model.active || '?'} / ${model.experts} 路由专家` : '门控前馈', 0, 1, { enter: 'ffn', kind: 'group', path: `${base}.mlp` });
    node('add2', model.family === 'qwen38' ? 'Gated Residual' : 'Residual Add', layer + 1 < model.layers ? `进入层 ${layer + 1}` : '进入 Final Norm', 0, 2, { description: descriptions.residual });
    edge('hidden', 'norm'); edge('norm', 'attention'); edge('attention', 'add1'); edge('add1', 'norm2'); edge('norm2', 'ffn'); edge('ffn', 'add2');
    edge('hidden', 'add1', 'residual', 'Norm 前输入'); edge('add1', 'add2', 'residual', '残差旁路');
    if (model.family === 'unknown') {
      nodes.forEach(value => { value.enter = null; value.description = '尚无该模型的专用适配器。模块和连线仅作通用概览，需根据模型 forward 核对。'; value.evidence = '通用结构假设 · 待验证'; });
    }
  } else if (level === 'attention') {
    if (linearAttention) {
      node('in', '输入投影组', 'Q / K / V · 门控', 0, 0, { kind: 'group', path: `${base}.linear_attn`, description: '线性注意力的输入投影与门控。精确的融合参数名取决于模型实现；不将语义组当成单个 Linear 量化。' });
      node('core', '递归 / 分块状态更新', 'GDN · 不形成 QKᵀ', 1, 0, { description: 'Gated DeltaNet 更新固定维度状态，不套用标准 Softmax Attention 的 QKᵀ → Softmax → PV 图。' });
      node('out', '输出投影组', '回到隐藏维度', 2, 0, { kind: 'group', path: `${base}.linear_attn`, description: '线性注意力输出投影。精确路径待权重或模块清单确认。' });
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
    node('multiply', 'SiLU × Up', '门控逐元素相乘', 2, 0, { description: '门控激活后逐元素相乘。激活函数需目标实现核对；不从权重位宽推断其计算精度。' });
    node('down', 'down_proj', '回到隐藏维度', 2, 1, { kind: 'linear', path: `${expertPrefix}.down_proj`, shape: shape(model.hidden, width), description: '将中间状态投回主干隐藏维度。' });
    node('output', moe ? '加权合并' : 'MLP 输出', moe ? '已选专家输出求和' : '进入残差相加', 2, 2, { description: moe ? '按路由权重合并被选专家的结果，再加共享专家结果。图中专家 0 仅为参数浏览实例，不代表真实 token 选中了它。' : '结果送回残差主干。' });
    edge(moe ? 'hidden' : 'input', 'gate'); edge(moe ? 'hidden' : 'input', 'up'); edge('gate', 'multiply'); edge('up', 'multiply'); edge('multiply', 'down'); edge('down', 'output');
    if (moe) { edge('hidden', 'input'); edge('input', 'output', 'conditional', '路由权重'); }
    if (moe && model.shared > 0) {
      node('shared', 'Shared expert', `${model.shared} 个 · 独立参数`, 0, 2, { kind: 'group', path: `${prefix}.shared_experts`, description: '共享专家单独计算，不经过 top-k。其内部精度不能沿用路由专家参数。' });
      edge('hidden', 'shared'); edge('shared', 'output');
    }
    if (model.family === 'glm53' && moe) {
      const gate = nodes.find(value => value.id === 'gate');
      gate.title = 'gate_up_proj'; gate.subtitle = '融合专家权重 · 模板'; gate.path = `${prefix}.experts.gate_up_proj`; gate.shape = shape(model.experts, width * 2, model.hidden);
      const up = nodes.find(value => value.id === 'up');
      up.title = '拆分 gate / up'; up.subtitle = '从融合投影取两路'; up.kind = 'operation'; up.path = ''; up.shape = null;
      const down = nodes.find(value => value.id === 'down');
      down.path = `${prefix}.experts.down_proj`; down.shape = shape(model.experts, model.hidden, width);
      edges.splice(0, edges.length);
      edge('hidden', 'input'); edge('hidden', 'gate'); edge('input', 'output', 'conditional', '路由权重'); edge('gate', 'up'); edge('up', 'multiply'); edge('multiply', 'down'); edge('down', 'output');
      if (nodes.some(value => value.id === 'shared')) { edge('hidden', 'shared'); edge('shared', 'output'); }
    }
  }
  for (const value of nodes) {
    const module = model.modules?.[value.path];
    const parameter = model.parameters?.[`${value.path}.weight`];
    if (module) value.evidence = `Transformers 模块快照 · ${module.className}`;
    if (parameter?.shape) value.shape = parameter.shape.join(' × ');
  }
  const graph = validateGraph({ nodes, edges, level, layer, phase, type, template: true });
  return graph;
}

export function layoutGraph(graph) {
  const width = 218;
  const height = 100;
  const nodes = graph.nodes.map(node => ({ ...node, x: 24 + node.column * 250, y: 32 + node.row * 142, width, height }));
  const maxRow = Math.max(0, ...nodes.map(node => node.row));
  const maxColumn = Math.max(0, ...nodes.map(node => node.column));
  return { ...graph, nodes, width: 48 + maxColumn * 250 + width, height: 64 + maxRow * 142 + height };
}

export function routeEdge(edge, nodes) {
  const source = nodes.find(node => node.id === edge.source);
  const target = nodes.find(node => node.id === edge.target);
  const sourceX = source.x + source.width / 2;
  const targetX = target.x + target.width / 2;
  const sourceY = source.y + source.height / 2;
  const targetY = target.y + target.height / 2;
  if (edge.role === 'residual') {
    const rail = Math.min(source.y, target.y) - 22;
    const side = Math.max(...nodes.map(node => node.x + node.width)) + 18;
    return { path: `M${sourceX},${source.y} V${rail} H${side} V${targetY} H${target.x + target.width}`, x: (sourceX + side) / 2, y: rail - 8 };
  }
  if (source.row === target.row) {
    if (Math.abs(source.column - target.column) > 1) {
      const rail = source.y + source.height + 20;
      return { path: `M${sourceX},${source.y + source.height} V${rail} H${targetX} V${target.y + target.height}`, x: (sourceX + targetX) / 2, y: rail - 7 };
    }
    const direction = targetX > sourceX ? 1 : -1;
    return { path: `M${sourceX + direction * source.width / 2},${sourceY} H${targetX - direction * target.width / 2}`, x: (sourceX + targetX) / 2, y: sourceY - 9 };
  }
  if (source.column === target.column) {
    if (Math.abs(source.row - target.row) > 1) {
      const rail = source.x - 18;
      return { path: `M${source.x},${sourceY} H${rail} V${targetY} H${target.x}`, x: rail - 8, y: (sourceY + targetY) / 2 };
    }
    const direction = targetY > sourceY ? 1 : -1;
    const offset = edge.source === 'state' ? -48 : 0;
    return { path: `M${sourceX + offset},${sourceY + direction * source.height / 2} V${targetY - direction * target.height / 2}`, x: sourceX + offset + 8, y: (sourceY + targetY) / 2 };
  }
  const direction = targetY > sourceY ? 1 : -1;
  const middle = (sourceY + direction * source.height / 2 + targetY - direction * target.height / 2) / 2;
  return { path: `M${sourceX},${sourceY + direction * source.height / 2} V${middle} H${targetX} V${targetY - direction * target.height / 2}`, x: (sourceX + targetX) / 2, y: middle - 7 };
}
