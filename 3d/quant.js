// 量化剖面：把知识库里的落点规则映射到三维组件上。
// 颜色只表达「主要量化方案」，一个组件可能同时包含多种处理（例如注意力投影 W8A8 +
// 内部矩阵乘 FP8），细节放在 tensor / effect 文案里，不叠加第二层颜色。

export const SCHEMES = {
  w4a8: {
    key: 'w4a8',
    label: 'W4A8',
    name: '专家权重 INT4',
    color: 0xb18cf0,
    ink: '#b18cf0',
  },
  w8a8: {
    key: 'w8a8',
    label: 'W8A8',
    name: '线性层 INT8',
    color: 0xf0b35b,
    ink: '#f0b35b',
  },
  fp8: {
    key: 'fp8',
    label: 'FP8',
    name: '注意力 E4M3',
    color: 0x5fd0c4,
    ink: '#5fd0c4',
  },
  kv: {
    key: 'kv',
    label: 'KV INT8',
    name: 'KV Cache 低精度',
    color: 0x63a8f0,
    ink: '#63a8f0',
  },
  bf16: {
    key: 'bf16',
    label: 'BF16',
    name: '保持浮点',
    color: 0x6e899a,
    ink: '#93a9b8',
  },
};

export const QUANT_LEGEND = [
  { ink: SCHEMES.w4a8.ink, label: 'W4A8 专家权重' },
  { ink: SCHEMES.w8a8.ink, label: 'W8A8 线性层' },
  { ink: SCHEMES.fp8.ink, label: 'FP8 注意力' },
  { ink: SCHEMES.kv.ink, label: 'KV Cache INT8' },
  { ink: SCHEMES.bf16.ink, label: '保持 BF16' },
];

const DETAIL = {
  w4a8: {
    tensor: '路由专家权重 · group 128 · 激活 INT8',
    effect: '专家参数通常占参数总量的九成以上，权重压缩至 1/4 的显存收益最为显著；group 缩放配合 GPTQ / AWQ 补偿误差。',
  },
  w8a8: {
    tensor: '线性层权重 · per-channel · 激活 per-token',
    effect: '矩阵乘走 INT8 通路，权重显存约减半；激活离群值需先做平滑或按 token 缩放，否则精度回退明显。',
  },
  fp8: {
    tensor: 'Q/K/V/O 投影 · QKᵀ 与 PV 中间结果',
    effect: 'E4M3 动态缩放让注意力算力减半；投影权重可同时走 INT8，KV 缓存另按独立方案处理。',
  },
  kv: {
    tensor: 'K/V 缓存 · per-channel INT8（对称或非对称）',
    effect: '上下文越长收益越大；解码阶段每一步都要读写 KV，位宽下降同时缓解显存容量与带宽压力。',
  },
  bf16: {
    tensor: '归一化 · 残差 · 位置编码 · 采样',
    effect: '逐元素与归约算子算力占比低，量化收益小于数值风险；放在浮点域还能阻断误差沿长链路累积。',
  },
};

const SPECIAL = {
  text_embedding: {
    key: 'w8a8',
    tensor: '词表矩阵 · per-channel INT8',
    effect: '只影响查表与权重显存，不改变注意力计算；长尾词频的误差需要按通道校准。',
  },
  embedding: {
    key: 'bf16',
    tensor: '残差主干 · 保持浮点',
    effect: '残差与归一化是误差累积的通道，通常留在 BF16；量化收益主要来自两侧的矩阵乘。',
  },
  residual_input: {
    key: 'bf16',
    tensor: '输入流 · 保持浮点',
    effect: '输入嵌入与位置信息直接进入残差主干，保持浮点可避免第一步就引入偏移。',
  },
  target_head: {
    key: 'w8a8',
    tensor: 'LM Head 权重 INT8 · logits 回到 FP16',
    effect: '输出头对尾部概率敏感：权重降位宽省显存，logits 与 softmax 留在浮点，避免采样分布被抹平。',
  },
  output: {
    key: 'bf16',
    tensor: '采样与输出 · 保持浮点',
    effect: '采样在浮点域进行，量化误差不会直接改变概率排序之外的随机性。',
  },
  hca_kv: {
    key: 'kv',
    tensor: 'HCA 压缩后的 KV · 128× 再降 FP8',
    effect: '先做 128× 压缩再降位宽，两层收益叠加；压缩比越高，KV 位宽对精度的边际影响越小。',
  },
  csa_kv: {
    key: 'kv',
    tensor: 'CSA 压缩后的 KV · 4× 再降 FP8',
    effect: '压缩比低于 HCA，KV 位宽更敏感；通常配合 per-head 缩放与离群通道保护。',
  },
  local_window: {
    key: 'kv',
    tensor: '局部窗口 KV · 滑动缓存',
    effect: '窗口长度固定，容量收益有限，但每步读写频繁，低精度主要省带宽。',
  },
  global_kv: {
    key: 'kv',
    tensor: '全局 KV · per-head 缩放',
    effect: '全局层数量少但缓存增长快，是长上下文显存的主要来源。',
  },
  kv_label: {
    key: 'kv',
    tensor: 'KV Cache · 跨 token 复用',
    effect: '缓存不参与训练，量化误差只影响推理；需要按 head 统计缩放系数。',
  },
  candidate_pool: {
    key: 'w8a8',
    tensor: '索引器投影 · top-k 分数',
    effect: '索引器只决定候选集合，量化误差会改变召回；通常保持 W8A8 并单独校准。',
  },
  ngram: {
    key: 'w8a8',
    tensor: 'N-gram 查表参数 · per-channel INT8',
    effect: '参数量可达百 B 级，INT8 存储直接减半；查表是访存操作，收益在显存而非算力。',
  },
  engram: {
    key: 'w8a8',
    tensor: '条件记忆查表 · per-channel INT8',
    effect: '大容量查表参数可下沉到主机内存，低精度进一步压缩常驻显存。',
  },
  vision_encoder: {
    key: 'w8a8',
    tensor: '视觉塔权重 · 线性层 INT8',
    effect: '视觉 token 数量少、层数浅，W8A8 已能覆盖大部分收益；投影层精度需与文本侧对齐。',
  },
  vision_embedding: {
    key: 'w8a8',
    tensor: '视觉投影层 · 线性 INT8',
    effect: '把视觉特征映射到文本空间，量化误差会直接改变跨模态对齐，通常保守校准。',
  },
  mtp: {
    key: 'w8a8',
    tensor: 'MTP 草稿层权重',
    effect: '草稿层参与接受率判定，低比特误差会降低投机解码收益，实践中偏保守。',
  },
  position: {
    key: 'bf16',
    tensor: '位置编码 · 逐元素',
    effect: '正弦位置或 RoPE 都是逐元素运算，量化收益极低，保持浮点。',
  },
};

function detailFor(key) {
  return DETAIL[key] || DETAIL.bf16;
}

function isKvNode(node) {
  if (node.part === 'attention' || node.part === 'cross') return false;
  const id = node.id || '';
  return /kv|cache/i.test(id) || /\bKV\b/i.test(node.label || '');
}

function isLocalWindow(node) {
  return node.part === 'memory' && /swa|window|local/i.test(`${node.id} ${node.label || ''}`);
}

// 线性注意力（GDN / KDA 等）没有 QKᵀ 与 PV 这两个 GEMM，低精度只落在投影层上。
const LINEAR_ATTENTION = /^(gdn|kda|mamba|rwkv|linear)/i;

function schemeKey(node) {
  if (SPECIAL[node.id]) return SPECIAL[node.id].key;
  if (isKvNode(node) || isLocalWindow(node)) return 'kv';
  switch (node.part) {
    case 'attention':
    case 'cross':
      return LINEAR_ATTENTION.test(node.label || '') ? 'w8a8' : 'fp8';
    case 'ffn':
      return node.dense || !/moe/i.test(node.label || '') ? 'w8a8' : 'w4a8';
    case 'embedding':
    case 'head':
    case 'indexer':
    case 'vision':
    case 'speed':
    case 'engram':
      return 'w8a8';
    case 'memory':
      return 'kv';
    case 'residual':
    case 'position':
      return 'bf16';
    default:
      return 'bf16';
  }
}

export function quantInfoFor(node) {
  if (!node) return { ...SCHEMES.bf16, ...DETAIL.bf16, html: '' };
  const key = schemeKey(node);
  const scheme = SCHEMES[key];
  const special = SPECIAL[node.id];
  const base = special || detailFor(key);
  const tensor = base.tensor;
  const effect = base.effect;
  return {
    ...scheme,
    tensor,
    effect,
    html: `<span class="q-scheme" style="color:${scheme.ink}">${scheme.label}</span><small>方案示意 · ${scheme.name} · ${tensor}</small>`,
  };
}

export function legendHTML() {
  return `<span class="ql-title">方案示意 · 非权重配置</span>${QUANT_LEGEND.map(
    (item) => `<span class="ql-item"><i style="background:${item.ink}"></i>${item.label}</span>`,
  ).join('')}`;
}
