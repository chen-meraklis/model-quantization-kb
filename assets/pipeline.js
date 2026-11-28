/* ==========================================================================
   端到端流程 — 交互控制器与分步视觉图解生成器
   依赖：assets/data.js (window.STEPS / window.RAW / window.sourceReference)
   ========================================================================== */
(function () {
  'use strict';

  var STEPS = window.STEPS || [];
  var RAW = window.RAW || [];
  if (!STEPS.length) return;

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* 提炼每个环节的超短视觉标签，减少批量文字阅读压力 */
  var COMPACT = {
    s1: {
      headline: '锁定组合与基线门槛，决定走一键还是调优',
      diagTitle: '图解 · 准入判断与路径分流',
      diagSub: '确认支持矩阵 → 选择执行路径',
      diagFoot: '未建立同集同参的浮点基线前，不要开始对比量化收益。',
      actions: ['查支持矩阵锁定 model_type × quant_type × 引擎', '在相同评测集上完成浮点基线验证并确定验收阈值', '已验证走一键量化；未验证进调优流程'],
      outputs: ['MODEL_TYPE / QUANT_TYPE / --tags', '浮点基线报告与阈值', '目标导出格式选型'],
      warn: '未传 --config 与 --quant_type 时默认按 w8a8 匹配；未验证组合不保证精度。',
      cta: { label: '查看量化模式矩阵', href: 'modes.html' }
    },
    s2: {
      headline: '读取结构参数并匹配模型适配器',
      diagTitle: '图解 · 模型结构识别与适配器路由',
      diagSub: 'config.json → 适配器分级命中',
      diagFoot: '--model_type 区分大小写；未命中专用适配器会静默回退 default。',
      actions: ['读 config.json 判别 Dense / MoE / MLA / VLM / DiT', '检查是否含原生量化包装（避免重复量化）', '核对 --model_type 适配器命中，必要时注册新适配器'],
      outputs: ['架构与特殊模块清单', '适配器路由结果', '原生权重格式结论'],
      warn: 'transformers 通用适配器仅支持 w8a16 / w8a8，且 runner 仅限 model_wise。',
      cta: { label: '打开二维架构核对结构', href: 'runtime.html' }
    },
    s3: {
      headline: '准备与业务同分布的校准样本',
      diagTitle: '图解 · 校准样本输入与分布边界',
      diagSub: '分布对齐 · 模态同质 · 严禁评测泄漏',
      diagFoot: '校准集代表输入分布，不能混入待评测问答对，否则会虚高分数。',
      actions: ['默认用 mix_calib.jsonl，或按业务分布自定义路径', '控制样本规模与序列长度以平衡耗时/显存', '多模态任务保持单次运行内模态签名同质'],
      outputs: ['校准集文件（JSON / JSONL）', '样本数与序列长度记录'],
      warn: '样本太少会漏掉偶发离群值；VLM 混用纯文本与图文样本会报错。',
      cta: { label: '查看校准规模与配比', href: 'practices.html#p1' }
    },
    s4: {
      headline: '量化前扫描敏感层与注意力头',
      diagTitle: '图解 · 四维敏感度扫描与回退分流',
      diagSub: '只分析不量化 → 生成回退清单',
      diagFoot: 'score 仅表示同一次分析内的相对排序，不可跨模型或不同配置直接比值。',
      actions: ['按 linear(kurtosis) / layer(mse) / attn 定位高敏感层', '长序列 KV 压缩运行 RA Compress 输出 head.pt', '将 top N 敏感层转入后续 YAML 的 exclude 清单'],
      outputs: ['敏感层排序 YAML（disable_names）', 'head.pt（KV 头保留清单）'],
      warn: 'analyze 不执行量化；回退层会永久增加模型体积与推理计算代价。',
      cta: { label: '理解敏感度原理', href: 'concepts-error.html#c7' }
    },
    s5: {
      headline: '固化调度器、处理器链与保存器配置',
      diagTitle: '图解 · modelslim_v1 配置流水线结构',
      diagSub: '先变换抑制 → 再量化 → 最后保存',
      diagFoot: '处理器链顺序不可颠倒；建议直接使用配方拼图在线生成并校验 YAML。',
      actions: ['一键模式传 --quant_type；自定义模式传 --config YAML', '按「旋转 → 抑制 → 量化 → 保存」编排 spec.process', '需要自动调优时配置 standing_high / binary_fallback'],
      outputs: ['可执行 modelslim_v1 YAML', 'include / exclude 与 qconfig', 'saver 与分片配置'],
      warn: '--config 与 --quant_type 互斥，同时传入会直接报错。',
      cta: { label: '打开配方拼图生成 YAML', href: 'recipe.html', primary: true }
    },
    s6: {
      headline: '按逐层或分布式模式执行量化并落盘',
      diagTitle: '图解 · 逐层执行调度与产物落盘',
      diagSub: 'auto 自动选择单卡逐层 / 多卡分布式',
      diagFoot: '日志出现 ===========SUCCESS=========== 即完成；--debug 仅写入比对信息，不改权重。',
      actions: ['执行 msmodelslim quant，用 ASCEND_RT_VISIBLE_DEVICES 选卡', '70B+ 大模型优先使用 layer_wise / dp_layer_wise 防 OOM', '需要逐层排查时追加 --debug 导出比对快照'],
      outputs: ['量化权重分片（*.safetensors）', 'quant_model_description.json', '运行日志与耗时记录'],
      warn: '量化阶段与推理阶段对 transformers 版本要求常不同，须分别固定。',
      cta: { label: '查看显存峰值示意', href: 'methods.html#md4' }
    },
    s7: {
      headline: '同集同参对比基线，定位并修复精度异常',
      diagTitle: '图解 · 精度验收与六步定位闭环',
      diagSub: 'AISBench / 伪量化 → 不达标则逐层定位',
      diagFoot: '验收以数据集准确率为准；PPL 仅作诊断指标，不可替代任务验收。',
      actions: ['小样本用 msmodelslim eval 快速复现 badcase（仅 LLM/VLM）', '正式验收用 AISBench 同数据集、同采样配置对照浮点基线', '异常时按「抑制 → 粒度 → 校准 → 回退」顺序调优'],
      outputs: ['任务准确率对比报告', '逐样本生成结果日志', '调优回退清单'],
      warn: '伪量化推理使用小算子逐层加载，性能慢，切勿用于大规模全量评测。',
      cta: { label: '查看 Qwen3-32B 调优阶梯', href: 'benchmarks.html#b-tune' }
    },
    s8: {
      headline: '降低量化耗时与显存占用，规划推理并行策略',
      diagTitle: '图解 · 量化期与推理期双侧性能调优',
      diagSub: '算力/显存受限时调整调度与并行',
      diagFoot: '多卡加速与显存收益依赖具体算法是否支持并行，不可套用固定倍数。',
      actions: ['多卡使用 DP 或专家并行（EP 按本地专家数降显存）', '耗时或显存受限时，慎用带迭代训练的算法（AutoRound / TLQ）', '推理侧配合图模式、张量并行与 CPU-NPU 亲和绑核'],
      outputs: ['耗时与峰值显存记录', '并行设备分配方案', '推理侧图模式与绑核参数'],
      warn: '模型级 MSE 分析与 model_wise 整模型模式极易 OOM，注意缩减校准批大小。',
      cta: { label: '查看资源与并发数据', href: 'benchmarks.html#b-cost' }
    },
    s9: {
      headline: '按目标推理栈导出匹配的量化权重格式',
      diagTitle: '图解 · 三大导出格式与生态边界',
      diagSub: '格式由目标推理引擎唯一决定',
      diagFoot: '三种格式不可互换加载；更换推理框架或模型品类时需重新导出或转换。',
      actions: ['vLLM-Ascend / MindIE 选 ascendv1_saver', 'HF / vLLM 通用生态选 compressed-tensors（注意能力限制）', '核对描述文件、分片索引与实际张量名是否完全一致'],
      outputs: ['描述 JSON + 权重分片', '可选 optional/quarot.safetensors'],
      warn: 'compressed-tensors 当前 ModelSlim 导出器不支持 KV 量化与分布式导出。',
      cta: { label: '核对格式 × 引擎矩阵', href: 'hardware.html#h-format' }
    },
    s10: {
      headline: '完成引擎加载、预热与冒烟验证再上线',
      diagTitle: '图解 · 上线前四步健康检查',
      diagSub: '切版本 → 加载权重 → 预热 → 冒烟',
      diagFoot: '部署验证只证明「能加载、能输出」；质量看 07，稳态性能需独立压测。',
      actions: ['将 transformers 切换到目标推理引擎要求的版本', '使用匹配参数启动服务（如 vLLM-Ascend 加 --quantization ascend）', '执行健康检查与预热（预热不计入稳态指标），排查乱码与告警'],
      outputs: ['已就绪的服务端点', '冒烟请求与健康检查日志', '版本与加载核对单'],
      warn: '严禁用 --quantization ascend 加载 compressed-tensors 产物；注意 OOM 与图捕获限制。',
      cta: { label: '查看完整部署检查单', href: 'hardware.html#h-performance' }
    }
  };

  var GATES = {
    g1: {
      no: '!',
      color: '#b42318',
      phase: '常见误判 · 环节 01 前',
      title: '误判：跳过浮点基线直接量化',
      brief: '没有同集同参的浮点基线，后续一切精度分数与加速比都失去参照系。',
      diagTitle: '图解 · 缺少基线导致的不可比闭环',
      diagSub: '为什么必须先测基线',
      diagFoot: '基线与量化模型必须使用同一测评集、对话模板与采样参数。',
      actions: ['先在目标评测集与固定采样参数下跑出浮点基线分', '记录模板、max_tokens、BOS/EOS 与随机种子'],
      outputs: ['可复现的浮点基准分', '明确的可接受精度损失阈值'],
      warn: '直接引用论文/模型卡公开分数对比本地量化产物，环境差异会导致结论失真。',
      cta: { label: '核对评测口径', href: 'benchmarks.html#b-eval' }
    },
    g2: {
      no: '!',
      color: '#9a6200',
      phase: '常见误判 · 环节 05 前',
      title: '误判：起步就把处理器链配得过度复杂',
      brief: '一次性叠加旋转 + 多种抑制 + 混合位宽 + 自动回退，出问题后无法定位是哪一环失效。',
      diagTitle: '图解 · 最小闭环 vs 过度叠加',
      diagSub: '推荐的渐进调优节奏',
      diagFoot: '先使用已验证的标准配方完成端到端流程，再每次仅调整单一变量进行消融验证。',
      actions: ['首轮使用一键最佳实践或标准 W8A8 模板走通全链路', '精度不达标再按「抑制 → 粒度 → 校准 → 回退」逐项叠加'],
      outputs: ['干净的对照组记录', '可定位的单变量增益'],
      warn: '两种激活补偿串联可能互相破坏等价变换假设，造成精度不升反降。',
      cta: { label: '查看算法组合原则', href: 'practices.html#p2' }
    },
    g3: {
      no: '!',
      color: '#6b4c9a',
      phase: '常见误判 · 环节 09 后',
      title: '误判：导出成功就等于可正常部署并加速',
      brief: '格式不匹配会直接加载报错；算子未注册会静默回退到反量化浮点，只省显存不提速。',
      diagTitle: '图解 · 导出与加速之间的两道闸门',
      diagSub: '导出 ≠ 可加载 ≠ 真加速',
      diagFoot: '换推理栈通常需要重新导出，而不仅是修改权重文件名。',
      actions: ['核对导出格式与推理引擎加载参数是否成对匹配', '确认目标模式（dtype + scope + symmetric）已在引擎注册低精度内核'],
      outputs: ['引擎实测加载日志', '实际算子命中确认'],
      warn: 'C8、稀疏、PD-Mix 仅在特定引擎支持；MXFP8 在 A2/A3 通常不可用。',
      cta: { label: '核对引擎三道闸门', href: 'hardware.html#h-gate' }
    }
  };

  /* 专属单步 SVG 图解：用图形直觉替代大段文字 */
  function stepDiagramSvg(key) {
    var box = function (x, y, w, h, fill, stroke, t1, t2, tc) {
      return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="9" fill="' + fill + '" stroke="' + stroke + '"/>' +
        '<text x="' + (x + w / 2) + '" y="' + (y + (t2 ? 22 : h / 2 + 4)) + '" font-size="12" font-weight="600" fill="' + (tc || '#101828') + '" text-anchor="middle">' + esc(t1) + '</text>' +
        (t2 ? '<text x="' + (x + w / 2) + '" y="' + (y + 39) + '" font-size="10.5" fill="#5b7185" text-anchor="middle">' + esc(t2) + '</text>' : '');
    };
    var defs = '<defs><marker id="plDAr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#8ea7bd"/></marker></defs>';
    var ar = function (d) { return '<path d="' + d + '" fill="none" stroke="#8ea7bd" stroke-width="1.5" marker-end="url(#plDAr)"/>'; };

    switch (key) {
      case 's1':
        return '<svg viewBox="0 0 560 156" role="img" aria-label="需求评估分流图">' + defs +
          box(12, 46, 134, 62, '#f4f8fb', '#cfe0ee', '确定三要素', '模型 · 硬件 · 引擎', '#0b4a7a') +
          ar('M148,77 L186,77') +
          '<path d="M262,36 L336,77 L262,118 L188,77 Z" fill="#fff" stroke="#8fb8d6" stroke-width="1.5"/>' +
          '<text x="262" y="74" font-size="11.5" font-weight="600" fill="#101828" text-anchor="middle">支持矩阵</text>' +
          '<text x="262" y="90" font-size="10.5" fill="#5b7185" text-anchor="middle">已验证？</text>' +
          ar('M336,77 L366,77 L366,38 L394,38') +
          ar('M336,77 L366,77 L366,116 L394,116') +
          '<text x="358" y="32" font-size="10.5" fill="#1d7a4c" font-weight="600">是</text>' +
          '<text x="358" y="132" font-size="10.5" fill="#0b4a7a" font-weight="600">否</text>' +
          box(398, 12, 150, 52, '#edf7f1', '#bfe2ce', '一键量化', '--quant_type 匹配', '#1d7a4c') +
          box(398, 90, 150, 54, '#fdf4e6', '#eed7b0', '新模型调优', '先测浮点基线阈值', '#9a6200') +
          '</svg>';

      case 's2':
        return '<svg viewBox="0 0 560 156" role="img" aria-label="模型结构与适配器路由图">' + defs +
          box(12, 42, 136, 70, '#f4f8fb', '#cfe0ee', 'config.json', '架构 · MLA · MoE', '#0b4a7a') +
          ar('M150,77 L188,77') +
          box(192, 42, 152, 70, '#fff', '#c6d6e4', '--model_type', '区分大小写匹配', '#101828') +
          ar('M346,77 L374,77 L374,38 L396,38') +
          ar('M346,77 L374,77 L374,116 L396,116') +
          '<text x="368" y="31" font-size="10" fill="#1d7a4c">命中</text>' +
          '<text x="366" y="132" font-size="10" fill="#b26a00">未命中</text>' +
          box(400, 12, 148, 52, '#edf7f1', '#bfe2ce', '专用适配器', '支持全部特性与逐层', '#1d7a4c') +
          box(400, 90, 148, 54, '#fdf4e6', '#eed7b0', 'default / 通用', '能力受限 · 需注册适配', '#9a6200') +
          '</svg>';

      case 's3':
        return '<svg viewBox="0 0 560 156" role="img" aria-label="校准集来源与隔离图">' + defs +
          box(12, 12, 156, 38, '#f4f8fb', '#cfe0ee', 'mix_calib.jsonl', '内置通用校准集', '#0b4a7a') +
          box(12, 59, 156, 38, '#eef7f8', '#c4e1e4', '业务真实样本', '分布与长度对齐', '#0e7c86') +
          box(12, 106, 156, 38, '#f3effa', '#ddd1f1', '多模态 / 图文对', '保持同质模态签名', '#6b4c9a') +
          ar('M170,31 L212,77') + ar('M170,78 L212,77') + ar('M170,125 L212,77') +
          box(216, 42, 146, 70, '#fff', '#c6d6e4', '分布校验漏斗', '隔离评测集问答对', '#101828') +
          ar('M364,77 L398,77') +
          box(402, 42, 146, 70, '#edf7f1', '#bfe2ce', '校准输入就绪', '统计激活与离群值', '#1d7a4c') +
          '</svg>';

      case 's4':
        return '<svg viewBox="0 0 560 156" role="img" aria-label="敏感层分析排序图">' + defs +
          box(12, 22, 148, 112, '#f4f8fb', '#cfe0ee', '四维扫描探针', 'kurtosis · MSE · Attn', '#0b4a7a') +
          ar('M162,78 L194,78') +
          '<rect x="198" y="16" width="174" height="124" rx="9" fill="#fff" stroke="#dbe3ec"/>' +
          '<text x="210" y="34" font-size="11" font-weight="600" fill="#344054">敏感度排序（相对分）</text>' +
          '<rect x="210" y="45" width="144" height="12" rx="3" fill="#d92d20" fill-opacity=".8"/>' +
          '<rect x="210" y="65" width="112" height="12" rx="3" fill="#e67e22" fill-opacity=".8"/>' +
          '<rect x="210" y="85" width="76" height="12" rx="3" fill="#3d88b8" fill-opacity=".75"/>' +
          '<rect x="210" y="105" width="46" height="12" rx="3" fill="#93b6cf" fill-opacity=".85"/>' +
          '<line x1="210" y1="61" x2="358" y2="61" stroke="#b42318" stroke-dasharray="3 3"/>' +
          '<text x="210" y="131" font-size="10" fill="#98a2b3">虚线以上：建议回退浮点</text>' +
          ar('M374,78 L404,78') +
          box(408, 22, 140, 50, '#fef3f2', '#f3c6c2', 'disable_names', '写入 exclude 清单', '#b42318') +
          box(408, 84, 140, 50, '#eef7f8', '#c4e1e4', 'head.pt', '交付 MindIE KV 压缩', '#0e7c86') +
          '</svg>';

      case 's5':
        return '<svg viewBox="0 0 560 156" role="img" aria-label="YAML 配置处理器链顺序图">' + defs +
          box(12, 24, 108, 66, '#f3effa', '#ddd1f1', '① 旋转变换', 'quarot', '#6b4c9a') +
          ar('M122,57 L142,57') +
          box(146, 24, 114, 66, '#eef7f8', '#c4e1e4', '② 离群抑制', 'iter_smooth', '#0e7c86') +
          ar('M262,57 L282,57') +
          box(286, 24, 124, 66, '#f4f8fb', '#cfe0ee', '③ 量化核', 'linear / fa3', '#0b4a7a') +
          ar('M412,57 L432,57') +
          box(436, 24, 112, 66, '#edf7f1', '#bfe2ce', '④ 落盘格式', 'ascendv1', '#1d7a4c') +
          '<rect x="12" y="106" width="536" height="36" rx="8" fill="#fffaf2" stroke="#f0d9b5"/>' +
          '<text x="280" y="128" font-size="11" fill="#9a6200" text-anchor="middle">规则：--config 与 --quant_type 互斥；处理器链必须先变换抑制、后量化</text>' +
          '</svg>';

      case 's6':
        return '<svg viewBox="0 0 560 156" role="img" aria-label="逐层与分布式量化执行图">' + defs +
          box(12, 16, 128, 52, '#f4f8fb', '#cfe0ee', '单卡逐层', 'layer_wise', '#0b4a7a') +
          box(12, 86, 128, 52, '#eef7f8', '#c4e1e4', '多卡分布式', 'dp_layer_wise', '#0e7c86') +
          ar('M142,42 L176,77') + ar('M142,112 L176,77') +
          '<rect x="180" y="22" width="184" height="110" rx="10" fill="#fff" stroke="#c6d6e4"/>' +
          '<text x="272" y="45" font-size="11.5" font-weight="600" fill="#101828" text-anchor="middle">逐层循环执行</text>' +
          '<text x="272" y="68" font-size="10.5" fill="#5b7185" text-anchor="middle">载入单层 → 统计/量化 → 释放</text>' +
          '<rect x="206" y="84" width="24" height="28" rx="3" fill="#93b6cf"/>' +
          '<rect x="242" y="74" width="24" height="38" rx="3" fill="#0b4a7a"/>' +
          '<rect x="278" y="94" width="24" height="18" rx="3" fill="#1d7a4c"/>' +
          '<rect x="314" y="84" width="24" height="28" rx="3" fill="#93b6cf"/>' +
          ar('M366,77 L400,77') +
          box(404, 34, 144, 86, '#edf7f1', '#bfe2ce', '产物落盘', '权重 + 描述JSON + YAML', '#1d7a4c') +
          '</svg>';

      case 's7':
        return '<svg viewBox="0 0 560 156" role="img" aria-label="精度对齐校验与回退定位图">' + defs +
          box(12, 22, 144, 54, '#f4f8fb', '#cfe0ee', '浮点基线分数', '同数据集 · 同采样', '#0b4a7a') +
          box(12, 84, 144, 54, '#fdf4e6', '#eed7b0', '量化后评测', 'AISBench / 伪量化', '#9a6200') +
          ar('M158,49 L196,77') + ar('M158,111 L196,77') +
          '<path d="M266,40 L334,77 L266,114 L198,77 Z" fill="#fff" stroke="#c6d6e4" stroke-width="1.5"/>' +
          '<text x="266" y="75" font-size="11" font-weight="600" fill="#101828" text-anchor="middle">误差在</text>' +
          '<text x="266" y="90" font-size="11" font-weight="600" fill="#101828" text-anchor="middle">阈值内？</text>' +
          ar('M334,77 L366,77 L366,38 L396,38') +
          ar('M334,77 L366,77 L366,116 L396,116') +
          '<text x="358" y="31" font-size="10" fill="#1d7a4c" font-weight="600">是</text>' +
          '<text x="358" y="132" font-size="10" fill="#b42318" font-weight="600">否</text>' +
          box(400, 12, 148, 52, '#edf7f1', '#bfe2ce', '精度达标', '放行至 08 / 09', '#1d7a4c') +
          box(400, 90, 148, 54, '#fef3f2', '#f3c6c2', '六步定位调优', '抑制 → 粒度 → 回退', '#b42318') +
          '</svg>';

      case 's8':
        return '<svg viewBox="0 0 560 156" role="img" aria-label="双侧性能优化图">' + defs +
          box(12, 18, 252, 120, '#f4f8fb', '#cfe0ee', '量化阶段 · 降显存与耗时', '多卡 DP / EP · 慎用训练型算法', '#0b4a7a') +
          '<text x="138" y="96" font-size="11" fill="#5b7185" text-anchor="middle">EP 按本地专家数线性降单卡显存</text>' +
          '<text x="138" y="116" font-size="10.5" fill="#9a6200" text-anchor="middle">AutoRound / TLQ 开销显著更高</text>' +
          ar('M266,78 L292,78') +
          box(296, 18, 252, 120, '#edf7f1', '#bfe2ce', '推理阶段 · 吞吐与时延', '图模式 · TP 并行 · CPU 绑核', '#1d7a4c') +
          '<text x="422" y="96" font-size="11" fill="#5b7185" text-anchor="middle">记录 TTFT / TPOT / 峰值显存</text>' +
          '<text x="422" y="116" font-size="10.5" fill="#1d7a4c" text-anchor="middle">确认低精度算子真正命中</text>' +
          '</svg>';

      case 's9':
        return '<svg viewBox="0 0 560 156" role="img" aria-label="三种导出格式分支图">' + defs +
          box(12, 46, 134, 64, '#f4f8fb', '#cfe0ee', '量化内部权重', '张量 + 配置映射', '#0b4a7a') +
          ar('M148,78 L188,30') + ar('M148,78 L188,78') + ar('M148,78 L188,126') +
          box(192, 10, 176, 40, '#edf7f1', '#bfe2ce', 'AscendV1', 'vLLM-Ascend · MindIE', '#1d7a4c') +
          box(192, 58, 176, 40, '#f4f8fb', '#cfe0ee', 'compressed-tensors', 'HF / vLLM（暂不含 KV）', '#0b4a7a') +
          box(192, 106, 176, 40, '#eef7f8', '#c4e1e4', 'MindIE SD', '多模态生成专用', '#0e7c86') +
          ar('M370,30 L404,78') + ar('M370,78 L404,78') + ar('M370,126 L404,78') +
          box(408, 36, 140, 84, '#fffaf2', '#f0d9b5', '格式不可互换', '换引擎须重新导出', '#9a6200') +
          '</svg>';

      case 's10':
        return '<svg viewBox="0 0 560 156" role="img" aria-label="部署上线四步验证图">' + defs +
          box(10, 38, 120, 74, '#f4f8fb', '#cfe0ee', '① 切换依赖', '匹配推理版本', '#0b4a7a') +
          ar('M132,75 L150,75') +
          box(154, 38, 122, 74, '#eef7f8', '#c4e1e4', '② 加载权重', '核对量化参数', '#0e7c86') +
          ar('M278,75 L296,75') +
          box(300, 38, 120, 74, '#fdf4e6', '#eed7b0', '③ 预热服务', '不计入稳态', '#9a6200') +
          ar('M422,75 L440,75') +
          box(444, 38, 106, 74, '#edf7f1', '#bfe2ce', '④ 冒烟放行', '无乱码/告警', '#1d7a4c') +
          '</svg>';

      case 'g1':
        return '<svg viewBox="0 0 560 146" role="img" aria-label="缺少浮点基线对比图">' + defs +
          box(14, 16, 240, 52, '#fef3f2', '#f3c6c2', '× 跳过基线直接量化', '仅有量化分数，无法判断精度是否下降', '#b42318') +
          box(14, 82, 240, 52, '#edf7f1', '#bfe2ce', '√ 先测同集同参基线', '确立精度/延迟基准与验收底线', '#1d7a4c') +
          ar('M258,42 L308,42') + ar('M258,108 L308,108') +
          box(312, 16, 234, 52, '#fff', '#e4e7ec', '结果不可比 → 只能重跑', '浪费整轮量化与部署时间', '#b42318') +
          box(312, 82, 234, 52, '#fff', '#bfe2ce', '每步改动都有量化依据', '可直接判别是否满足上线门槛', '#1d7a4c') +
          '</svg>';

      case 'g2':
        return '<svg viewBox="0 0 560 146" role="img" aria-label="配置复杂度对比图">' + defs +
          box(14, 16, 240, 52, '#fef3f2', '#f3c6c2', '× 起步全量叠加多策略', '旋转+平滑+混精+回退同时上', '#b42318') +
          box(14, 82, 240, 52, '#edf7f1', '#bfe2ce', '√ 最小可用配方先行', '先完成标准基线验证，再单变量迭代', '#1d7a4c') +
          ar('M258,42 L308,42') + ar('M258,108 L308,108') +
          box(312, 16, 234, 52, '#fff', '#e4e7ec', '故障域无限扩大', '出乱码时无法定位失效环节', '#b42318') +
          box(312, 82, 234, 52, '#fff', '#bfe2ce', '问题边界清晰可控', '逐项验证增益，不引入负优化', '#1d7a4c') +
          '</svg>';

      case 'g3':
        return '<svg viewBox="0 0 560 146" role="img" aria-label="导出与加速闸门图">' + defs +
          box(12, 42, 130, 60, '#f4f8fb', '#cfe0ee', '导出落盘成功', '仅代表文件写入', '#0b4a7a') +
          ar('M144,72 L176,72') +
          box(180, 42, 160, 60, '#fdf4e6', '#eed7b0', '核对格式 & 内核', '加载通过 + 算子注册', '#9a6200') +
          ar('M342,72 L374,72') +
          box(378, 14, 170, 52, '#edf7f1', '#bfe2ce', '√ 内核直通：真加速', '显存与算力同时降低', '#1d7a4c') +
          box(378, 80, 170, 52, '#fef3f2', '#f3c6c2', '× 回退反量化', '仅省显存，速度不提升', '#b42318') +
          '</svg>';

      default:
        return '';
    }
  }

  var state = { active: 's1' };

  var RAIL_SHORT = {
    s1: '需求评估', s2: '结构解析', s3: '校准集', s4: '风险预判', s5: '参数配置',
    s6: '量化执行', s7: '精度校验', s8: '性能优化', s9: '模型导出', s10: '部署验证'
  };

  function renderRail() {
    var rail = el('plRail');
    if (!rail) return;
    rail.innerHTML = STEPS.map(function (s) {
      return '<button type="button" class="pl-rail-btn" id="' + esc(s.id) + '" data-step="' + esc(s.id) + '" title="' + esc(s.no + ' ' + s.title) + '">' +
        '<span class="n" style="background:' + esc(s.color) + '">' + esc(s.no) + '</span>' +
        '<span class="t">' + esc(RAIL_SHORT[s.id] || s.title) + '</span></button>';
    }).join('');
  }

  function renderSummaryTable() {
    var tbody = el('plSummaryBody');
    if (!tbody) return;
    tbody.innerHTML = STEPS.map(function (s) {
      var c = COMPACT[s.id] || {};
      return '<tr>' +
        '<td><a href="#' + esc(s.id) + '" data-jump="' + esc(s.id) + '"><b>' + esc(s.no + ' ' + s.title) + '</b></a></td>' +
        '<td>' + esc((c.actions && c.actions[0]) || s.brief) + '</td>' +
        '<td>' + esc((c.outputs || []).join(' · ')) + '</td>' +
        '<td>' + (c.cta ? '<a href="' + esc(c.cta.href) + '">' + esc(c.cta.label) + ' →</a>' : '') + '</td>' +
        '</tr>';
    }).join('');
  }

  function bindCopyIn(root) {
    $$('.copy-btn', root).forEach(function (btn) {
      var pre = btn.closest('.codebar') && btn.closest('.codebar').nextElementSibling;
      if (!pre) return;
      btn.addEventListener('click', function () {
        var text = pre.innerText;
        function done() { btn.textContent = '已复制'; setTimeout(function () { btn.textContent = '复制'; }, 1400); }
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, done);
        else done();
      });
    });
  }

  function renderInspector() {
    var host = el('stepInspector');
    if (!host) return;
    var key = state.active;
    var isGate = !!GATES[key];
    var step = !isGate ? STEPS.filter(function (s) { return s.id === key; })[0] || STEPS[0] : null;
    var gate = isGate ? GATES[key] : null;
    var info = isGate ? gate : COMPACT[step.id];
    var idx = step ? STEPS.indexOf(step) : -1;
    var prev = idx > 0 ? STEPS[idx - 1] : null;
    var next = idx >= 0 && idx < STEPS.length - 1 ? STEPS[idx + 1] : null;

    var color = isGate ? gate.color : step.color;
    var no = isGate ? gate.no : step.no;
    var title = isGate ? gate.title : step.title;
    var phase = isGate ? gate.phase : step.phase;
    var rel = step ? RAW.filter(function (r) { return (r.steps || []).indexOf(step.id) >= 0; }) : [];

    var navHtml = '';
    if (isGate) {
      navHtml = '<button type="button" class="ghost-btn" data-select="s1">返回主流程</button>';
    } else {
      navHtml =
        (prev ? '<button type="button" class="ghost-btn" data-select="' + esc(prev.id) + '">← ' + esc(prev.no) + '</button>' : '') +
        (next ? '<button type="button" class="ghost-btn" data-select="' + esc(next.id) + '">' + esc(next.no) + ' →</button>' : '');
    }
    if (info.cta) {
      navHtml += '<a class="btn ' + (info.cta.primary ? 'primary' : 'line') + '" href="' + esc(info.cta.href) + '">' + esc(info.cta.label) + ' →</a>';
    }

    var cmdHtml = '';
    if (step && step.cmd) {
      var lang = step.cmd.indexOf('apiversion') >= 0 || step.cmd.indexOf('spec:') >= 0 ? 'yaml' : 'bash';
      cmdHtml =
        '<details class="pl-cmd-fold">' +
        '<summary><span>参考命令 / 配置示例 &amp; 官方文档（' + (step.docs || []).length + '）</span><span>展开 ▾</span></summary>' +
        '<div class="pl-cmd-inner">' +
        '<div class="codebar"><span>' + lang + '</span><button class="copy-btn" type="button">复制</button></div>' +
        '<pre><code>' + esc(step.cmd) + '</code></pre>' +
        ((step.docs || []).length ? '<div class="pl-links-row"><span class="lab">原始文档</span>' + step.docs.map(function (d) {
          var ref = window.sourceReference ? window.sourceReference(d[1]) : [d[0], d[1]];
          return '<a class="badge ghost" href="' + esc(ref[1]) + '" target="_blank" rel="noopener">' + esc(d[0]) + '</a>';
        }).join('') + '</div>' : '') +
        '</div></details>';
    }

    var relHtml = '';
    if (rel.length) {
      relHtml = '<div class="pl-links-row"><span class="lab">关联条目</span>' +
        rel.slice(0, 5).map(function (r) {
          return '<a class="badge ghost" href="algorithms.html#algo-' + esc(r.id) + '">' + esc(r.name) + '</a>';
        }).join('') +
        (rel.length > 5 ? '<a class="badge step" href="algorithms.html?step=' + encodeURIComponent(step.id) + '">全部 ' + rel.length + ' 条 →</a>' : '') +
        '</div>';
    }

    host.innerHTML =
      '<div class="pl-insp-head">' +
      '<div class="pl-insp-title">' +
      '<div class="pl-insp-no" style="background:' + esc(color) + '">' + esc(no) + '</div>' +
      '<div>' +
      '<div class="flexrow" style="gap:6px;margin-bottom:3px"><span class="badge ghost">' + esc(phase) + '</span>' +
      (rel.length ? '<span class="badge step">' + rel.length + ' 个条目</span>' : '') + '</div>' +
      '<h3>' + esc(title) + '</h3>' +
      '<p>' + esc(isGate ? gate.brief : info.headline) + '</p>' +
      '</div></div>' +
      '<div class="pl-insp-nav">' + navHtml + '</div>' +
      '</div>' +
      '<div class="pl-insp-grid">' +
      '<figure class="pl-diagram-card" style="margin:0">' +
      '<div class="pl-diagram-head"><b>' + esc(info.diagTitle) + '</b><span>' + esc(info.diagSub) + '</span></div>' +
      '<div class="pl-diagram-svg">' + stepDiagramSvg(key) + '</div>' +
      '<figcaption class="pl-diagram-foot">' + esc(info.diagFoot) + '</figcaption>' +
      '</figure>' +
      '<div class="pl-facts">' +
      '<div class="pl-fact-box"><div class="pl-fact-k"><i style="background:' + esc(color) + '"></i>关键动作</div>' +
      '<ul class="pl-bullets">' + info.actions.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ul></div>' +
      '<div class="pl-fact-box"><div class="pl-fact-k"><i style="background:#1d7a4c"></i>交付产物</div>' +
      '<div class="pl-tags">' + info.outputs.map(function (o) { return '<span class="pl-tag">' + esc(o) + '</span>'; }).join('') + '</div></div>' +
      '<div class="pl-fact-box ' + (isGate ? 'is-danger' : 'is-warn') + '"><div class="pl-fact-k"><i style="background:' + (isGate ? '#b42318' : '#b26a00') + '"></i>注意事项与边界</div>' +
      '<div style="font-size:13px;line-height:1.55">' + esc(info.warn) + '</div></div>' +
      cmdHtml + relHtml +
      '</div></div>';

    bindCopyIn(host);
  }

  function select(key, updateHash) {
    if (!GATES[key] && !STEPS.some(function (s) { return s.id === key; })) key = 's1';
    state.active = key;

    $$('.pl-node').forEach(function (n) {
      var hit = n.getAttribute('data-step') === key;
      n.classList.toggle('is-active', hit);
      n.setAttribute('aria-pressed', hit ? 'true' : 'false');
    });
    $$('.pl-gate').forEach(function (g) {
      var hit = g.getAttribute('data-gate') === key;
      g.classList.toggle('is-active', hit);
      g.setAttribute('aria-pressed', hit ? 'true' : 'false');
    });
    $$('.pl-rail-btn').forEach(function (b) {
      var hit = b.getAttribute('data-step') === key;
      b.classList.toggle('is-active', hit);
      b.setAttribute('aria-pressed', hit ? 'true' : 'false');
    });

    renderInspector();

    if (updateHash && history.replaceState) {
      history.replaceState(null, '', '#' + key);
    }
  }

  function bindEvents() {
    var board = el('pipelineBoard');
    if (!board) return;

    board.addEventListener('click', function (e) {
      var node = e.target.closest('.pl-node');
      if (node) { select(node.getAttribute('data-step'), true); return; }
      var gate = e.target.closest('.pl-gate');
      if (gate) { select(gate.getAttribute('data-gate'), true); return; }
      var railBtn = e.target.closest('.pl-rail-btn');
      if (railBtn) { select(railBtn.getAttribute('data-step'), true); return; }
      var selBtn = e.target.closest('[data-select]');
      if (selBtn) { select(selBtn.getAttribute('data-select'), true); }
    });

    board.addEventListener('keydown', function (e) {
      var target = e.target.closest('.pl-node, .pl-gate');
      if (target && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        select(target.getAttribute('data-step') || target.getAttribute('data-gate'), true);
      }
    });

    var summaryTable = el('plSummaryBody');
    if (summaryTable) {
      summaryTable.addEventListener('click', function (e) {
        var a = e.target.closest('a[data-jump]');
        if (!a) return;
        e.preventDefault();
        var key = a.getAttribute('data-jump');
        select(key, true);
        el('pipelineBoard').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }

    window.addEventListener('hashchange', function () {
      var h = location.hash.slice(1);
      if (GATES[h] || STEPS.some(function (s) { return s.id === h; })) select(h, false);
    });
  }

  function boot() {
    renderRail();
    renderSummaryTable();
    bindEvents();
    var h = location.hash.slice(1);
    select((GATES[h] || STEPS.some(function (s) { return s.id === h; })) ? h : 's1', false);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
