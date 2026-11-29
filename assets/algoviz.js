/* 条目级算法图解：GPTQ 步进机制 + RTN 直接取整。 */
(function () {
  'use strict';
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  function matrix(cls, label) {
    return '<div class="av-matrix ' + cls + '" aria-hidden="true">' +
      '<i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i>' +
      '<em>' + label + '</em></div>';
  }

  function rtnHtml() {
    return '<figure class="av av-rtn" aria-label="RTN 最近格点舍入图解">' +
      '<div class="av-head"><div><span class="vz-tag">图解</span><b>RTN：每个值独立落到最近格点</b><p>教学简化示例 · 无跨权重误差补偿</p></div></div>' +
      '<div class="av-panel">' +
      '<div class="av-panel-head"><div><b>直接取整路径</b><span>MinMax 决定区间，RTN 只决定取整</span></div><code>q = round(w/s)</code></div>' +
      '<div class="av-rtn-flow">' + matrix('', 'W (FP16)') +
      '<div class="av-arrow"><b>逐值取整</b><span>无补偿</span></div>' + matrix('is-q', 'Ŵ (INT4)') +
      '<div class="av-toy is-rtn" aria-label="RTN 单行取整示例">' +
      '<div class="av-toy-cell"><span>1.4</span><b>→ 1</b><em>少 0.4</em></div>' +
      '<div class="av-toy-cell"><span>1.4</span><b>→ 1</b><em>少 0.4</em></div>' +
      '<div class="av-toy-cell"><span>1.4</span><b>→ 1</b><em>少 0.4</em></div>' +
      '<div class="av-toy-cell"><span>1.4</span><b>→ 1</b><em>少 0.4</em></div>' +
      '<div class="av-toy-total"><span>[1,1,1,1] = 4.0</span><b>输出少 1.6</b></div>' +
      '</div></div>' +
      '<figcaption class="av-note"><b>读法</b><p>每个权重只看自己离哪个格点最近；单行示例中四次偏差同向累积，RTN 不会把偏差转交给其他权重。</p></figcaption>' +
      '</div></figure>';
  }

  function gptqHtml() {
    return '<figure class="av av-gptq" data-av data-step="0" tabindex="0" aria-label="GPTQ 二阶权重量化机制图解">' +
      '<div class="av-head"><div><span class="vz-tag">图解</span><b>GPTQ：用校准激活决定误差该交给谁</b><p>教学简化示例 · 机制参考 Frantar et al., GPTQ（ICLR 2023）</p></div>' +
      '<div class="av-controls" aria-label="图解步进控制"><button type="button" data-av-prev>← 上一步</button><button type="button" data-av-play>播放</button><button type="button" data-av-next>下一步 →</button><span data-av-count>1 / 6</span></div></div>' +

      '<div class="av-panel">' +
      '<div class="av-panel-head"><div><b>PHASE 1 · 校准统计</b><span>先回答“哪些输入通道重要、彼此如何相关”</span></div><code>min ‖WX − ŴX‖²</code></div>' +
      '<div class="av-phase-strip">' +
      '<div class="av-card" data-part="0"><span>1</span><b>前向传播</b><div class="av-x">X</div><p>校准集输入<br>收集线性层激活</p></div><div class="av-arrow">→</div>' +
      '<div class="av-card" data-part="1"><span>2</span><b>统计 Hessian</b><code>H = 2XXᵀ + λI</code><p>通道敏感度<br>与相关性</p></div><div class="av-arrow">→</div>' +
      '<div class="av-card" data-part="2"><span>3</span><b>预计算分解</b><code>H⁻¹ = LLᵀ</code><p>后续逐列补偿<br>复用同一份分解</p></div>' +
      '</div></div>' +

      '<div class="av-panel">' +
      '<div class="av-panel-head"><div><b>PHASE 2 · 逐列量化与误差补偿</b><span>当前列的误差由尚未量化的列接手</span></div></div>' +
      '<div class="av-weight-map" data-part="3">' +
      '<div class="av-lane done"><span>已量化列</span><div><i>q₁</i><i>q₂</i><i>q₃</i><i>q₄</i></div></div>' +
      '<div class="av-lane current"><span>当前块 Block B</span><div><i>q</i><i></i><i></i><i></i></div><em>块内剩余列 · 即时局部补偿</em></div>' +
      '<div class="av-lane future"><span>后续未量化列 F</span><div><i></i><i></i><i></i><i></i><i></i></div><em>块末延迟批量更新</em></div>' +
      '</div>' +
      '<div class="av-comp-row">' +
      '<div class="av-formula" data-part="4"><b>当前列 q 的误差写回后续列</b><code>E = (w − q) / [H⁻¹]<sub>qq</sub></code><code>W<sub>:,F</sub> ← W<sub>:,F</sub> − E(H⁻¹)<sub>q,F</sub></code><p>列相关性越强，分到的补偿越多。右侧数值是直觉示例，真实幅度由 H⁻¹ 决定。</p></div>' +
      '<div class="av-toy" aria-label="GPTQ 单行逐列补偿示例">' +
      '<div class="av-toy-cell" data-part="4"><span>第 1 列<br>1.4</span><b>→ 1</b><em>欠 −0.4 · 补 +0.4 →</em></div>' +
      '<div class="av-toy-cell" data-part="5"><span>第 2 列<br>1.4 + 0.4 = 1.8</span><b>→ 2</b><em>多 +0.2 · 补 −0.2 →</em></div>' +
      '<div class="av-toy-cell" data-part="5"><span>第 3 列<br>1.4 − 0.2 = 1.2</span><b>→ 1</b><em>欠 −0.2 · 补 +0.2 →</em></div>' +
      '<div class="av-toy-cell" data-part="5"><span>第 4 列<br>1.4 + 0.2 = 1.6</span><b>→ 2</b><em>吸收完毕</em></div>' +
      '<div class="av-toy-total" data-part="5"><span>[1,2,1,2] = 6.0</span><b>输出多 0.4</b></div>' +
      '</div></div>' +
      '<figcaption class="av-step" aria-live="polite"><b data-av-step-title>校准集前向传播</b><p data-av-step-text>先用代表性校准样本跑前向传播，收集目标线性层的输入激活 X；它不是训练标签，而是衡量各输入通道重要性的证据。</p></figcaption>' +
      '</div></figure>';
  }


  var SIMPLE = {
    gridmap: {
      title: '格点映射与裁剪', sub: '观察范围 → scale/zero-point → 取整 → 反量化',
      steps: [
        ['观察数值范围', '先用 MinMax 或直方图看清主体分布与长尾。范围定得太宽会浪费码值，太窄又会增加裁剪。'],
        ['计算映射参数', 'scale 决定一个整数步长代表多少浮点范围；zero-point 决定整数格点如何对齐浮点零点附近。'],
        ['裁剪并取整', '超出边界的值被 clip 到端点，其余值 round 到最近整数格点；裁剪误差与舍入误差在这里同时产生。'],
        ['反量化回浮点', '部署或校验时按 x ≈ S(q−Z) 还原。图解中的高度差就是教学化的信息损失，不代表某模型实测误差。']
      ],
      cards: [
        ['输入分布', [18,32,78,24,12], '先看清主体与长尾'],
        ['scale / zero-point', [26,26,52,52,26], '把浮点区间切成等距格'],
        ['clip + round', [18,32,64,32,18], '端点外裁剪，内部就近落格'],
        ['反量化误差', [20,28,58,38,18], '与原值对比检查偏差']
      ]
    },
    outlier: {
      title: '离群值迁移与保护', sub: '激活尖峰 → 迁移或保护 → 更易量化',
      steps: [
        ['先看见激活尖峰', '少数激活通道幅值特别大。直接按它们定范围，会让大多数普通值挤在少数整数格里。'],
        ['把难度迁到权重侧', 'SmoothQuant 类方法用逐通道缩放，把激活的 scale 难度转移到通常更平滑的权重上。'],
        ['保护重要通道', 'AWQ 类方法不盲目平滑所有通道，而是按激活证据识别 salient 权重通道并施加保护。'],
        ['再进入量化', '处理后的分布更均匀或关键通道更受保护；仍须按模型验证，不能把机制图理解为必然精度收益。']
      ],
      cards: [
        ['激活尖峰', [12,18,96,16,10], '少数通道支配 scale'],
        ['迁移难度', [18,28,62,26,16], '激活变平，权重吸收缩放'],
        ['保护通道', [20,30,74,30,20], '重要通道少受误差'],
        ['量化后分布', [24,34,58,34,24], '普通值获得更细分辨率']
      ]
    },
    rotation: {
      title: '旋转摊平离群值', sub: '集中尖峰 → 正交旋转 → 分布变平 → 逆旋转',
      steps: [
        ['尖峰集中在少数坐标', '未处理的激活或权重能量可能集中在少数维度，使这些维度决定量化范围。'],
        ['施加正交旋转', 'QuaRot 类方法用旋转矩阵混合坐标。理想旋转不改变浮点计算结果，只改变数值在坐标间的分布。'],
        ['在旋转域量化', '能量被摊平后，单个尖峰对 scale 的支配减弱，低比特格点更容易覆盖主体分布。'],
        ['计算中吸收逆旋转', '网络实现会把逆旋转吸收到相邻权重或计算路径中；实现约束与内核支持决定它能否真实部署。']
      ],
      cards: [
        ['旋转前', [10,16,92,18,12], '能量集中'],
        ['正交旋转', [28,34,62,36,28], '坐标开始混合'],
        ['旋转域量化', [34,38,48,40,34], '分布更平，更易落格'],
        ['吸收逆旋转', [30,36,54,38,30], '数学上恢复原路径']
      ]
    },
    iterative: {
      title: '迭代 / 搜索型补偿', sub: '初始量化 → 评估误差 → 调整参数 → 接受改善',
      steps: [
        ['先得到一个初始解', 'SSZ、AutoRound、HQQ 等方法通常先有初始 scale、零点或取整结果，不会一次假定它已经最优。'],
        ['测量重构误差', '按层输出或权重重构误差评估当前解。不同算法目标不同，不能把它们的开销和精度直接固定排序。'],
        ['调整参数或取整', '迭代更新 scale / zero-point，或搜索更好的取整组合；每次只围绕当前候选继续改进。'],
        ['只保留改善结果', '贪心接受能降低误差的候选。它通常比一次取整更强，但非凸搜索不保证全局最优，也增加量化耗时。']
      ],
      cards: [
        ['初始量化', [20,30,70,28,18], '先落在附近格点'],
        ['评估误差', [18,26,82,34,16], '误差仍然可见'],
        ['调整候选', [24,34,58,36,24], '更新 scale / 取整'],
        ['接受改善', [28,38,42,40,28], '保留误差更低解']
      ]
    },
    kvpath: {
      title: 'KV Cache 写入 / 读取路径', sub: 'Prefill 写入 → 低比特缓存 → Decode 读取 → 注意力输出',
      steps: [
        ['Prefill 写入缓存', '处理 prompt 时，每层会计算 Key / Value 并写入 KV Cache；这是后续 Decode 不再重复计算整段历史的前提。'],
        ['量化的是缓存内容', 'KV Cache 量化压缩的是写入缓存的 K / V 表示。它直接降低缓存体积，但量化误差会随读取进入后续注意力。'],
        ['Decode 持续读写', 'Decode 每生成一个 token，都要读取历史 K/V，并追加当前 token 的 K/V；上下文越长，缓存容量与读取路径越关键。'],
        ['收益必须按长度验证', '显存收益随序列长度放大，精度风险也随缓存误差传播；要按目标序列长度、后端缓存格式和引擎能力分别实测。']
      ],
      cards: [
        ['Prefill 写入', null, '一次性写入 prompt K/V', ['prompt', 'K / V', 'cache write']],
        ['量化存储', null, '压缩缓存，不压缩计算本身', ['FP K/V', 'scale', 'low-bit KV']],
        ['Decode 读取', null, '读取历史并追加当前', ['history cache', 'new K/V', 'attention']],
        ['输出与校验', null, '容量下降，误差需实测', ['memory ↓', 'error ?', 'output']]
      ]
    },
    fapath: {
      title: 'FA 注意力量化计算路径', sub: 'Q/K/V 激活 → 粒度参数 → 低精度注意力算子 → 输出',
      steps: [
        ['先看三条分支', 'FA 量化作用于 Attention 路径中的 Q / K / V 激活。不同模式可对三条分支使用不同位宽、粒度与统计时机。'],
        ['按头或 token 取参数', 'per-head 贴合头间差异，per-token 贴合动态输入；粒度和静态/动态选择会改变误差与运行时开销。'],
        ['低精度算子执行', 'FA 量化压缩的是注意力计算路径，不只是缓存存储。是否生效依赖目标 FA 算子、数据布局和引擎支持。'],
        ['敏感头需要回退判断', '头内离群值和敏感头仍可能放大误差。应配合 Attention 敏感度分析决定回退或提高位宽，不能只看模式名。']
      ],
      cards: [
        ['Q / K / V', null, '三条分支可分别配置', ['Q', 'K', 'V']],
        ['粒度参数', null, 'per-head / per-token / per-block', ['scale', 'zero / dtype', 'scope']],
        ['FA kernel', null, '计算路径低精度', ['QK^T', 'PV', 'attention out']],
        ['支持与回退', null, '算子兼容后再看误差', ['engine ?', 'sensitive head ?', 'fallback']]
      ]
    },
    pdmix: {
      title: 'Prefill / Decode 分阶段参数', sub: '同一份权重参数 + 分阶段激活参数 → 引擎按阶段选择',
      steps: [
        ['先分清两个阶段', 'Prefill 一次处理整段 prompt，偏计算密集；Decode 逐 token 生成，更受访存与调度影响。单一激活策略很难同时最优。'],
        ['分别生成参数', 'PD-Mix 为 Prefill 与 Decode 准备不同激活量化参数：常见分工是 Prefill 动态、Decode 静态；权重参数仍是同一份。'],
        ['导出时写清两套配置', '导出产物必须让部署侧知道阶段边界、参数来源和切换方式；元数据缺失会让后端无法正确选择。'],
        ['运行时按阶段切换', '只有引擎支持分阶段调度，收益才会发生。验收要分别看首 token 时延、Decode 吞吐和端到端精度。']
      ],
      cards: [
        ['Prefill', null, '整段 prompt · 计算密集', ['prompt batch', 'dynamic act', 'first token']],
        ['Decode', null, '逐 token · 访存敏感', ['one token', 'static act', 'throughput']],
        ['导出元数据', null, '一份权重 + 两套激活参数', ['weight once', 'act prefill', 'act decode']],
        ['运行时选择', null, '后端支持才有收益', ['engine switch', 'TTFT', 'decode speed']]
      ]
    },
    sparsestruct: {
      title: '稀疏 / 低秩结构压缩路径', sub: '稠密权重 → 结构约束 → 稀疏内核或残差支路 → 验证收益',
      steps: [
        ['先看是否改变结构', '稀疏与低秩方法不只是换一个整数位宽。它们会改变权重中非零值的位置，或增加一条低秩残差计算支路。'],
        ['结构约束决定路径', '2:4 是固定图案，Float Sparse 通过优化把部分权重置零，SVDQuant 则用低秩支路吸收主支路量化残差。'],
        ['压缩不等于自动加速', '把稠密权重置零不会自动缩小文件或跳过计算；压缩存储格式、稀疏内核或低秩算子决定真实收益。'],
        ['必须三层验收', '分别验证体积/显存、内核吞吐和任务精度。若后端不支持对应结构，稀疏或低秩可能只是额外开销。']
      ],
      cards: [
        ['稠密 W', null, '先看结构而不是只看位宽', ['dense weight', 'distribution']],
        ['结构约束', null, 'mask / zero / residual', ['2:4 mask', 'ADMM zeros', 'SVD residual']],
        ['执行路径', null, '依赖专用内核或支路', ['sparse kernel', 'low-bit main', 'low-rank branch']],
        ['验收收益', null, '体积、速度、精度分开看', ['size ?', 'speed ?', 'quality ?']]
      ]
    },
    sensitivity: {
      title: '敏感度分析到回退决策', sub: '选定范围 → 固定样本统计 → 排序候选 → 回退并复测',
      steps: [
        ['先选定分析范围', 'linear、layer、attn 回答的是不同问题：线性层粗筛、整块回退、注意力结构评估。范围混用会让排序失去意义。'],
        ['固定样本与口径', 'Std / Quantile / Kurtosis 用分布统计粗筛，MSE 需要浮点与量化两次前向。样本、目标张量、规约方式必须固定。'],
        ['排序只是候选清单', '敏感度分数用于决定先检查哪些层，不是最终精度结论；局部指标和全局指标也不能随意互相替代。'],
        ['回退后重新评测', '对敏感层提高位宽或排除后，必须重新跑独立任务评测。否则只是把局部误差挪到别处，无法确认端到端收益。']
      ],
      cards: [
        ['选择范围', null, 'linear / layer / attn', ['scope', 'target tensor']],
        ['固定统计口径', null, '同数据、同规约、同尺度', ['calibration', 'float vs quant', 'metric']],
        ['生成排序', null, '排序指导排查，不是结论', ['score list', 'top candidates']],
        ['回退并复测', null, '排除/升位宽后独立验收', ['fallback', 'eval', 'accept ?']]
      ]
    }
  };

  function bars(values) {
    return '<div class="av-bars">' + values.map(function (v) { return '<i style="height:' + v + '%"></i>'; }).join('') + '</div>';
  }
  function chips(items) {
    return '<div class="av-chips">' + items.map(function (v) { return '<i>' + v + '</i>'; }).join('<b>↓</b>') + '</div>';
  }
  function simpleHtml(type) {
    var cfg = SIMPLE[type];
    if (!cfg) return '';
    var cards = cfg.cards.map(function (card, i) {
      var visual = card[3] ? chips(card[3]) : bars(card[1]);
      return '<div class="av-mini" data-part="' + i + '"><span>' + card[0] + '</span>' + visual + '<em>' + card[2] + '</em></div>';
    }).join('<div class="av-arrow">→</div>');
    return '<figure class="av av-simple" data-av data-step="0" tabindex="0" aria-label="' + cfg.title + '图解">' +
      '<div class="av-head"><div><span class="vz-tag">图解</span><b>' + cfg.title + '</b><p>教学简化示例 · ' + cfg.sub + '</p></div>' +
      '<div class="av-controls" aria-label="图解步进控制"><button type="button" data-av-prev>← 上一步</button><button type="button" data-av-play>播放</button><button type="button" data-av-next>下一步 →</button><span data-av-count>1 / 4</span></div></div>' +
      '<div class="av-panel"><div class="av-simpleflow">' + cards + '</div>' +
      '<figcaption class="av-step" aria-live="polite"><b data-av-step-title></b><p data-av-step-text></p></figcaption>' +
      '</div></figure>';
  }

  function initStepper(root, overrideSteps) {
    var steps = [
      { t: '校准集前向传播', x: '先用代表性校准样本跑前向传播，收集目标线性层的输入激活 X；它不是训练标签，而是衡量各输入通道重要性的证据。' },
      { t: '统计 Hessian 近似', x: '用 H = 2XXᵀ + λI 近似输出对权重误差的敏感程度。λ 是对角阻尼，用来缓解病态矩阵；H 同时描述通道强弱与列间相关性。' },
      { t: '预计算逆矩阵分解', x: '对 H⁻¹ 做一次三角分解。后续每量化一列，都复用这份分解来回答：剩下哪些列最应该接住当前误差。' },
      { t: '按块逐列量化', x: '权重列被分成已经量化、当前块、后续自由列三段。当前列量化后先更新块内剩余列，避免每一步都对整张矩阵做昂贵写回。' },
      { t: '第一列误差被后续列接手', x: '教学示例中 1.4 → 1 使输出少 0.4；GPTQ 不丢弃这个缺口，而是按 H⁻¹ 的列相关性把 +0.4 补偿写回尚未量化的列。' },
      { t: '补偿在列间抵消', x: '后续列先接收补偿再取整。亏欠与过量会在列间交替抵消；示例最终输出多 0.4。数值只是机制示例，不代表真实模型精度收益。' }
    ];
    if (overrideSteps) steps = overrideSteps;
    var parts = $$('[data-part]', root);
    var prev = $('[data-av-prev]', root);
    var next = $('[data-av-next]', root);
    var play = $('[data-av-play]', root);
    var count = $('[data-av-count]', root);
    var title = $('[data-av-step-title]', root);
    var text = $('[data-av-step-text]', root);
    var current = 0;
    var timer = null;
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var playLabel = reduced ? '看结果' : '播放';

    function stop() {
      if (timer) window.clearInterval(timer);
      timer = null;
      if (play) play.textContent = playLabel;
    }
    function setStep(i) {
      current = Math.max(0, Math.min(steps.length - 1, i));
      root.setAttribute('data-step', String(current));
      parts.forEach(function (part) {
        var n = Number(part.getAttribute('data-part'));
        part.classList.toggle('is-active', n === current);
        part.classList.toggle('is-seen', n < current);
      });
      title.textContent = steps[current].t;
      text.textContent = steps[current].x;
      count.textContent = (current + 1) + ' / ' + steps.length;
      prev.setAttribute('aria-disabled', current === 0 ? 'true' : 'false');
      next.setAttribute('aria-disabled', current === steps.length - 1 ? 'true' : 'false');
      if (current === steps.length - 1) stop();
    }
    function go(delta) {
      var target = current + delta;
      if (target < 0 || target >= steps.length) return;
      stop();
      setStep(target);
    }
    prev.addEventListener('click', function () { go(-1); });
    next.addEventListener('click', function () { go(1); });
    play.addEventListener('click', function () {
      if (timer) { stop(); return; }
      if (reduced) { setStep(steps.length - 1); return; }
      if (current === steps.length - 1) setStep(0);
      play.textContent = '暂停';
      timer = window.setInterval(function () { setStep(current + 1); }, 2400);
    });
    root.addEventListener('keydown', function (e) {
      if (!e.target.closest('.av-controls')) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    });
    play.textContent = playLabel;
    root.classList.add('is-enhanced');
    setStep(0);
  }

  function render(host) {
    if (host.firstChild) return;
    var type = host.getAttribute('data-entry-viz');
    if (type === 'rtn') host.innerHTML = rtnHtml();
    if (type === 'gptq') {
      host.innerHTML = gptqHtml();
      initStepper($('[data-av]', host));
    } else if (type !== 'rtn') {
      host.innerHTML = simpleHtml(type);
      var simpleSteps = SIMPLE[type].steps.map(function (row) { return { t: row[0], x: row[1] }; });
      initStepper($('[data-av]', host), simpleSteps);
    }
  }

  function renderAll() { $$('.entry-viz').forEach(render); }
  function boot() {
    renderAll();
    ['termList', 'algoList'].forEach(function (id) {
      var host = document.getElementById(id);
      if (!host || !window.MutationObserver) return;
      new MutationObserver(renderAll).observe(host, { childList: true });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
