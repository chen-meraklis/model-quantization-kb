const unknown = (source = '配置未声明') => ({ weight: null, activation: null, cache: null, status: 'unknown', source });

export const PREVIEWS = {
  w4a16: { label: 'W4A16', weight: 'INT4', activation: 'FP16', group: 128 },
  w8a8: { label: 'W8A8', weight: 'INT8', activation: 'INT8', group: null },
  fp8: { label: 'FP8', weight: 'FP8 E4M3', activation: 'FP8 E4M3', group: null },
};

function precision(args) {
  if (!args) return null;
  const bits = args.num_bits ?? args.bits;
  if (!bits) return null;
  return `${/float/i.test(args.type || '') ? 'FP' : 'INT'}${bits}`;
}

function matches(target, node) {
  if (target === 'Linear') return node.kind === 'linear';
  if (target === 'Embedding') return node.kind === 'embedding';
  if (target === node.path) return true;
  if (typeof target !== 'string' || target.length > 400) return false;
  if (target.startsWith('re:')) {
    const pattern = target.slice(3);
    if (/[(){}|]|\\[1-9]/.test(pattern) || /[+*?]{2}/.test(pattern)) return false;
    try { return new RegExp(pattern).test(node.path); } catch { return false; }
  }
  return node.path.startsWith(`${target}.`);
}

function excluded(config, node) {
  const ignore = config.ignore || config.modules_to_not_convert || [];
  return (Array.isArray(ignore) ? ignore : [ignore]).some(target => matches(target, node));
}

export function quantFor(model, node, mode = 'actual', preview = 'w4a16') {
  if (mode === 'preview') {
    if (node.kind === 'linear' && !node.router && !node.head) return { ...PREVIEWS[preview], status: 'preview', source: '方案预览；未校准，未验证硬件支持' };
    return unknown('该方案未指定此节点');
  }
  const config = model.quantization;
  const tensor = model.tensors?.[node.parameterPath || `${node.path}.weight`];
  const stored = tensor?.dtype || null;
  const base = { ...unknown(), stored, shape: tensor?.shape || null };
  if (model.modules && node.path && !model.modules[node.path] && !tensor && node.kind !== 'cache') return { ...base, source: '该模板路径未在 Transformers 模块快照中找到，不套用量化规则' };
  if (node.kind === 'cache') {
    const cache = precision(config?.kv_cache_scheme) || config?.kv_cache_dtype || null;
    return { ...base, cache, status: cache ? 'declared' : 'unknown', source: cache ? 'quantization_config · KV Cache 声明；执行方式待引擎验证' : 'KV Cache 精度未声明；与权重精度独立' };
  }
  if (!['linear', 'embedding', 'norm'].includes(node.kind)) return { ...base, source: '运行时精度未声明' };
  if (!config) return { ...base, source: stored ? 'safetensors 头部；存储 dtype 不代表逻辑位宽或计算精度' : '未导入权重量化配置' };
  if (model.checkpoint && node.path) {
    const parameter = (node.parameterPath || `${node.path}.weight`).replace(/(?<=\.)\d+(?=\.)/g, '{index}');
    if (!model.checkpoint.parameterTemplates.includes(parameter)) return { ...base, source: '该模板参数未在固定版本的权重索引中找到，不套用量化规则' };
  }
  if (excluded(config, node)) return { ...base, status: 'excluded', source: '量化配置排除规则命中；浮点精度仍需核对' };
  const method = String(config.quant_method || '').toLowerCase();
  let result = null;
  if (method === 'compressed-tensors' || config.config_groups) {
    const groups = Object.entries(config.config_groups || {});
    const matching = groups.filter(([, group]) => (group.targets || []).some(target => matches(target, node)));
    if (matching.length > 1) return { ...base, source: '多个量化组同时命中，规则冲突待确认' };
    if (matching.length) {
      const [name, group] = matching[0];
      result = { weight: precision(group.weights), activation: precision(group.input_activations), group: group.weights?.group_size,
        strategy: group.weights?.strategy, symmetric: group.weights?.symmetric, dynamic: group.input_activations?.dynamic,
        source: `quantization_config.config_groups.${name}` };
    }
  } else if (['gptq', 'awq'].includes(method) && node.kind === 'linear' && !node.head) {
    if (config.dynamic || config.modules_in_block_to_quantize) return { ...base, source: `${method.toUpperCase()} 存在模块级覆盖规则，当前解析器保留为未知` };
    result = { weight: config.bits ? `INT${config.bits}` : null, activation: null, group: config.group_size, symmetric: config.sym,
      source: `quantization_config · ${method.toUpperCase()} 全局声明；逐模块覆盖待权重核对` };
  } else if (method === 'bitsandbytes' && node.kind === 'linear' && !node.head) {
    result = { weight: config.load_in_4bit || config._load_in_4bit ? String(config.bnb_4bit_quant_type || 'INT4').toUpperCase() : config.load_in_8bit || config._load_in_8bit ? 'INT8' : null,
      activation: null, compute: config.bnb_4bit_compute_dtype, source: 'quantization_config · bitsandbytes；compute dtype 与激活位宽分开记录' };
  } else if (method === 'fp8' && node.kind === 'linear' && !node.head) {
    result = { weight: config.fmt ? `FP8 ${config.fmt}` : 'FP8', activation: null, group: config.weight_block_size,
      source: 'quantization_config · FP8；激活格式未推断' };
  }
  if (!result) return { ...base, source: method ? `${method} 未覆盖此节点或格式尚不支持` : '量化格式未识别' };
  return { ...base, ...result, status: result.weight || result.activation ? 'declared' : 'unknown' };
}

export function quantLabel(info) {
  if (info.cache) return `KV ${info.cache}`;
  if (info.status === 'excluded') return '已排除 · 精度待核对';
  if (!info.weight && !info.activation) return '精度未声明';
  return `W ${info.weight || '?'} · A ${info.activation || '?'}`;
}

export function validateQuantization(config) {
  if (config == null) return;
  if (typeof config !== 'object' || Array.isArray(config)) throw new Error('量化配置必须是 JSON 对象。');
  if (config.config_groups) {
    if (typeof config.config_groups !== 'object' || Array.isArray(config.config_groups)) throw new Error('config_groups 必须是对象。');
    for (const group of Object.values(config.config_groups)) {
      if (!group || !Array.isArray(group.targets) || group.targets.some(target => typeof target !== 'string')) throw new Error('每个量化组需要字符串数组 targets。');
      for (const key of ['weights', 'input_activations']) {
        const args = group[key];
        if (args != null && (typeof args !== 'object' || !Number.isInteger(args.num_bits ?? args.bits) || (args.num_bits ?? args.bits) < 1 || (args.num_bits ?? args.bits) > 64)) throw new Error(`${key} 位宽声明无效。`);
      }
    }
  }
  for (const key of ['ignore', 'modules_to_not_convert']) if (config[key] && (!Array.isArray(config[key]) || config[key].some(target => typeof target !== 'string'))) throw new Error(`${key} 必须是字符串数组。`);
}

export async function readSafetensorsHeader(file) {
  const prefix = await file.slice(0, 8).arrayBuffer();
  if (prefix.byteLength !== 8) throw new Error('safetensors 文件头不完整。');
  const length = Number(new DataView(prefix).getBigUint64(0, true));
  if (!Number.isSafeInteger(length) || length < 2 || length > 32 * 1024 * 1024 || length + 8 > file.size) throw new Error('safetensors 头部长度无效或超过 32 MB。');
  const header = JSON.parse(await file.slice(8, 8 + length).text());
  return Object.fromEntries(Object.entries(header).filter(([key, value]) => key !== '__metadata__' && value && typeof value.dtype === 'string' && Array.isArray(value.shape)));
}
