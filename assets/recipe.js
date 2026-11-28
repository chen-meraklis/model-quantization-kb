/* ==========================================================================
   大模型量化知识库 — 量化配方拼图交互引擎
   依赖：assets/recipe-data.js（RECIPE_SCHEMA / RECIPE_PRESETS）
   ========================================================================== */
(function () {
  'use strict';

  var SCHEMA = window.RECIPE_SCHEMA;
  var PRESETS = window.RECIPE_PRESETS || [];
  if (!SCHEMA || !PRESETS.length) return;

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  var PHASE_COLORS = {
    transform: '#6b4c9a',
    suppress: '#0e7c86',
    quant: '#0b4a7a',
    attention: '#1d7a4c',
    container: '#9a6200'
  };

  function procMeta(type) {
    for (var i = 0; i < SCHEMA.processors.length; i++) {
      if (SCHEMA.processors[i].type === type) return SCHEMA.processors[i];
    }
    return { type: type, phase: 'quant', phaseLabel: '处理器', title: type, desc: '' };
  }

  /* ---------------- 应用状态 ---------------- */
  var state = {
    presetCategory: '全部',
    presetQuery: '',
    presetsOpen: false,
    metaExpanded: false,
    paletteOpen: false,
    checksExpanded: null,
    activePresetId: 'default-w8a8',
    presetSource: 'lab_practice/default/default-w8a8.yaml',
    palettePhase: 'all',
    includeMetadata: true,
    useAnchors: true,
    includeComments: false,
    targetModelType: 'Qwen3-32B',
    activeExpert: null,
    collapsed: {},
    benefitParamsB: null,
    benefitParamsTouched: false,
    recipe: null
  };

  function inferModelType(recipe) {
    var m = recipe && recipe.metadata;
    if (m && Array.isArray(m.verified_model_types) && m.verified_model_types.length) {
      return m.verified_model_types[0];
    }
    if (m && m.verified_tags && typeof m.verified_tags === 'object') {
      var keys = Object.keys(m.verified_tags);
      if (keys.length) return keys[0];
    }
    return 'Qwen3-32B';
  }

  function loadPreset(presetId) {
    var found = PRESETS.filter(function (p) { return p.id === presetId; })[0] || PRESETS[0];
    state.activePresetId = found.id;
    state.presetSource = found.source;
    state.recipe = clone(found.recipe);
    if (!state.recipe.metadata) state.recipe.metadata = {};
    if (!state.recipe.spec) state.recipe.spec = {};
    if (!Array.isArray(state.recipe.spec.process)) state.recipe.spec.process = [];
    if (!Array.isArray(state.recipe.spec.save)) state.recipe.spec.save = [{ type: 'ascendv1_saver', part_file_size: 4 }];
    state.collapsed = {};
    state.benefitParamsB = null;
    state.benefitParamsTouched = false;
    state.targetModelType = inferModelType(state.recipe);
    if (state.recipe.spec.per_expert && typeof state.recipe.spec.per_expert === 'object') {
      var eks = Object.keys(state.recipe.spec.per_expert);
      state.activeExpert = eks[0] || null;
    } else {
      state.activeExpert = null;
    }
    renderAll();
  }

  function resetBlank() {
    state.activePresetId = '';
    state.presetSource = '自定义配方';
    state.recipe = {
      apiversion: 'modelslim_v1',
      metadata: {
        config_id: 'custom_w8a8_recipe',
        score: 90,
        verified_model_types: ['Qwen3-32B'],
        label: { w_bit: 8, a_bit: 8, is_sparse: false, kv_cache: false }
      },
      spec: {
        runner: 'auto',
        process: [
          clone(procMeta('iter_smooth').defaults),
          clone(procMeta('linear_quant').defaults)
        ],
        dataset: 'mix_calib.jsonl',
        save: [{ type: 'ascendv1_saver', part_file_size: 4 }]
      }
    };
    state.targetModelType = 'Qwen3-32B';
    state.activeExpert = null;
    state.collapsed = {};
    state.benefitParamsB = null;
    state.benefitParamsTouched = false;
    renderAll();
  }

  /* ---------------- QConfig 校验与辅助 ---------------- */
  function isQuantizerRegistered(side, q) {
    if (!q) return false;
    var list = side === 'act' ? SCHEMA.actValid : SCHEMA.weightValid;
    for (var i = 0; i < list.length; i++) {
      var v = list[i];
      if (v.dtype === q.dtype && v.scope === q.scope && Boolean(v.symmetric) === Boolean(q.symmetric) && v.method === q.method) {
        return true;
      }
    }
    return false;
  }

  function formatQConfigBadge(qc) {
    if (!qc) return '';
    var a = qc.act ? (qc.act.dtype + '/' + qc.act.scope) : 'FP16';
    var w = qc.weight ? (qc.weight.dtype + '/' + qc.weight.scope + '/' + qc.weight.method) : '—';
    return 'W:' + w + ' · A:' + a;
  }

  function activeProcessList() {
    var spec = state.recipe.spec;
    if (state.recipe.apiversion === 'multimodal_sd_modelslim_v1' && spec.per_expert && state.activeExpert && Array.isArray(spec.per_expert[state.activeExpert])) {
      return spec.per_expert[state.activeExpert];
    }
    if (!Array.isArray(spec.process)) spec.process = [];
    return spec.process;
  }

  function inferLabelsFromRecipe() {
    var procs = [];
    var spec = state.recipe.spec;
    (spec.process || []).forEach(function (p) {
      if (p.type === 'group' && Array.isArray(p.configs)) procs = procs.concat(p.configs);
      else procs.push(p);
    });
    if (spec.per_expert) {
      Object.keys(spec.per_expert).forEach(function (k) {
        (spec.per_expert[k] || []).forEach(function (p) {
          if (p.type === 'group' && Array.isArray(p.configs)) procs = procs.concat(p.configs);
          else procs.push(p);
        });
      });
    }
    var wBit = 16, aBit = 16, isSparse = false, kvCache = false, faQuant = false, faBit = null;
    procs.forEach(function (p) {
      if (p.type === 'float_sparse') isSparse = true;
      if (p.type === 'dynamic_cache') kvCache = true;
      if (p.type === 'fa3_quant') {
        faQuant = true;
        var q = p.qconfig || (p.details && (p.details.fa_q || p.details.fa_k || p.details.fa_v));
        if (q && /4/.test(q.dtype || '')) faBit = 4;
        else if (q && /8/.test(q.dtype || '')) faBit = 8;
        if (!faBit) faBit = 8;
      }
      var qcs = [];
      if (p.qconfig && (p.qconfig.weight || p.qconfig.act)) qcs.push(p.qconfig);
      if (Array.isArray(p.strategies)) p.strategies.forEach(function (s) { if (s.qconfig) qcs.push(s.qconfig); });
      qcs.forEach(function (qc) {
        if (qc.weight && qc.weight.dtype) {
          if (/4/.test(qc.weight.dtype)) wBit = Math.min(wBit, 4);
          else if (/8/.test(qc.weight.dtype)) wBit = Math.min(wBit, 8);
        }
        if (qc.act && qc.act.dtype && qc.act.dtype !== 'float') {
          if (/4/.test(qc.act.dtype)) aBit = Math.min(aBit, 4);
          else if (/8/.test(qc.act.dtype)) aBit = Math.min(aBit, 8);
        }
      });
    });
    if (!state.recipe.metadata) state.recipe.metadata = {};
    var lbl = { w_bit: wBit, a_bit: aBit, is_sparse: isSparse, kv_cache: kvCache };
    if (faQuant) { lbl.fa_quant = true; if (faBit) lbl.fa_bit = faBit; }
    state.recipe.metadata.label = lbl;
    renderHeaderModule();
    updateOutput();
  }

  /* ---------------- 预设渲染 ---------------- */
  function presetBitsText(p) {
    var l = (p.recipe.metadata && p.recipe.metadata.label) || {};
    var txt = 'W' + (l.w_bit || '?') + 'A' + (l.a_bit || '?');
    if (l.is_sparse) txt += 'S';
    if (l.kv_cache) txt += 'C8';
    if (l.fa_quant) txt += 'F' + (l.fa_bit || '8');
    return txt;
  }

  function renderPresets() {
    var curHost = el('presetCurrent');
    if (curHost) {
      if (state.activePresetId) {
        var activeObj = PRESETS.filter(function (p) { return p.id === state.activePresetId; })[0];
        var bits = activeObj ? presetBitsText(activeObj) : '';
        curHost.innerHTML =
          '<span class="rcp-preset-label">当前底稿</span>' +
          '<span class="rcp-preset-badge">' + esc(state.activePresetId) + (bits ? ' · ' + esc(bits) : '') + '</span>' +
          '<span class="rcp-preset-meta" title="' + esc(state.presetSource) + '">' + esc((activeObj && activeObj.title) || state.presetSource) + '</span>';
      } else {
        curHost.innerHTML =
          '<span class="rcp-preset-label">当前底稿</span>' +
          '<span class="rcp-preset-badge">自定义空白</span>';
      }
    }

    var toggleBtn = el('togglePresetDrawer');
    var drawer = el('presetDrawer');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', state.presetsOpen ? 'true' : 'false');
      toggleBtn.textContent = state.presetsOpen ? '收起配方列表 ▴' : '浏览存量配方 (' + PRESETS.length + ') ▾';
    }
    if (drawer) {
      drawer.hidden = !state.presetsOpen;
    }
    if (!state.presetsOpen) return;

    var cats = ['全部', 'Dense LLM', 'MoE / MLA', 'VLM 多模态理解', 'SD / DiT 多模态生成', '通用回退与稀疏'];
    var catHost = el('presetCats');
    if (catHost) {
      catHost.innerHTML = cats.map(function (c) {
        return '<button type="button" class="rcp-pill" data-pcat="' + esc(c) + '" aria-pressed="' + (state.presetCategory === c) + '">' + esc(c) + '</button>';
      }).join('');
    }
    var q = state.presetQuery.trim().toLowerCase();
    var filtered = PRESETS.filter(function (p) {
      if (state.presetCategory !== '全部' && p.category !== state.presetCategory) return false;
      if (!q) return true;
      var hay = [p.id, p.title, p.category, p.source, JSON.stringify(p.recipe.metadata || {})].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    var grid = el('presetGrid');
    if (grid) {
      grid.innerHTML = filtered.length ? filtered.map(function (p) {
        var on = p.id === state.activePresetId;
        var apiShort = p.recipe.apiversion === 'multimodal_sd_modelslim_v1' ? 'SD'
          : p.recipe.apiversion === 'multimodal_vlm_modelslim_v1' ? 'VLM' : 'LLM';
        var benefitText = benefitCardText(p.recipe);
        return '<button type="button" class="rcp-preset-card' + (on ? ' on' : '') + '" data-pid="' + esc(p.id) + '">' +
          '<div class="rcp-preset-head"><span class="api-tag">' + apiShort + '</span><span class="rcp-preset-bits">' + esc(presetBitsText(p)) + '</span></div>' +
          '<b title="' + esc(p.id) + '">' + esc(p.id) + '</b>' +
          '<div class="rcp-preset-benefit" title="' + esc(benefitText) + '">' + esc(benefitText) + '</div>' +
          '<div class="rcp-preset-sub" title="' + esc(p.title) + '">' + esc(p.title) + '</div></button>';
      }).join('') : '<div class="rcp-help">没有匹配的存量配方，请更换关键词。</div>';
    }
  }

  /* ---------------- 拼图块 A：协议与元数据 ---------------- */
  var API_SHORT_DESC = {
    modelslim_v1: '通用大语言模型',
    multimodal_vlm_modelslim_v1: '图文理解 VLM',
    multimodal_sd_modelslim_v1: '文生图 / 视频 DiT'
  };

  function renderHeaderModule() {
    var host = el('pzHeaderBody');
    if (!host) return;
    var r = state.recipe;
    var m = r.metadata || {};
    var lbl = m.label || {};
    var models = Array.isArray(m.verified_model_types) ? m.verified_model_types : [];
    var tagsObj = m.verified_tags || {};
    var tagRows = [];
    if (tagsObj && typeof tagsObj === 'object') {
      Object.keys(tagsObj).forEach(function (mk) {
        (tagsObj[mk] || []).forEach(function (pair, idx) {
          tagRows.push({ model: mk, pair: pair, idx: idx });
        });
      });
    }

    var html = '<div class="rcp-field"><span class="rcp-lab">协议 <code>apiversion</code></span>' +
      '<div class="rcp-seg-cards">' + SCHEMA.apiversions.map(function (a) {
        var on = r.apiversion === a.id;
        return '<button type="button" class="rcp-seg-card" data-api="' + esc(a.id) + '" aria-pressed="' + on + '" title="' + esc(a.desc) + '">' +
          '<b>' + esc(a.short || a.id) + '</b><span>' + esc(API_SHORT_DESC[a.id] || a.id) + '</span></button>';
      }).join('') + '</div></div>';

    html += '<div class="rcp-subbox-head">' +
      '<label class="rcp-switch"><input type="checkbox" id="toggleMetadata"' + (state.includeMetadata ? ' checked' : '') + '> 导出 <code>metadata</code> 段</label>' +
      '</div>';

    if (state.includeMetadata) {
      var lblTxt = 'W' + (lbl.w_bit != null ? lbl.w_bit : 8) + 'A' + (lbl.a_bit != null ? lbl.a_bit : 8) +
        (lbl.is_sparse ? 'S' : '') + (lbl.kv_cache ? 'C8' : '') + (lbl.fa_quant ? 'F' + (lbl.fa_bit || 8) : '');
      html += '<div class="rcp-grid-2">' +
        '<div class="rcp-field"><label for="metaConfigId">配置 ID <code>config_id</code></label>' +
          '<input id="metaConfigId" type="text" data-meta="config_id" value="' + esc(m.config_id || '') + '" placeholder="my_model_w8a8"></div>' +
        '<div class="rcp-field"><label for="metaScore">推荐分 <code>score</code></label>' +
          '<input id="metaScore" type="number" min="0" step="5" data-meta="score" value="' + esc(m.score != null ? m.score : 90) + '"></div>' +
      '</div>' +
      '<details class="rcp-details" id="metaDetails"' + (state.metaExpanded ? ' open' : '') + '>' +
        '<summary><span>标签与验证信息 · <code>' + esc(lblTxt) + '</code> · ' + models.length + ' 个模型</span><span>展开/收起 ▾</span></summary>' +
        '<div class="rcp-details-body">' +
          '<div class="rcp-subbox-head"><b><code>metadata.label</code></b>' +
            '<button type="button" class="rcp-mini-btn" id="inferLabelBtn">自动推断</button></div>' +
          '<div class="rcp-grid-4">' +
            '<div class="rcp-field"><label for="lblW"><code>w_bit</code></label><input id="lblW" type="number" min="2" max="16" data-lbl="w_bit" value="' + esc(lbl.w_bit != null ? lbl.w_bit : 8) + '"></div>' +
            '<div class="rcp-field"><label for="lblA"><code>a_bit</code></label><input id="lblA" type="number" min="2" max="16" data-lbl="a_bit" value="' + esc(lbl.a_bit != null ? lbl.a_bit : 8) + '"></div>' +
            '<div class="rcp-field"><span class="rcp-lab">特性</span>' +
              '<label class="rcp-switch"><input type="checkbox" data-lbl-bool="is_sparse"' + (lbl.is_sparse ? ' checked' : '') + '> sparse</label>' +
              '<label class="rcp-switch"><input type="checkbox" data-lbl-bool="kv_cache"' + (lbl.kv_cache ? ' checked' : '') + '> kv_cache</label>' +
            '</div>' +
            '<div class="rcp-field"><span class="rcp-lab">FA3</span>' +
              '<label class="rcp-switch"><input type="checkbox" data-lbl-bool="fa_quant"' + (lbl.fa_quant ? ' checked' : '') + '> fa_quant</label>' +
              (lbl.fa_quant ? '<input type="number" min="4" max="8" step="4" data-lbl="fa_bit" value="' + esc(lbl.fa_bit || 8) + '" title="fa_bit">' : '') +
            '</div>' +
          '</div>' +
          '<div class="rcp-field"><span class="rcp-lab"><code>verified_model_types</code></span>' +
            '<div class="rcp-chiplist">' + models.map(function (nm, i) {
              return '<span class="rcp-chip">' + esc(nm) + '<button type="button" data-del-model="' + i + '" aria-label="移除">×</button></span>';
            }).join('') + '</div>' +
            '<div class="rcp-chip-add"><input type="text" id="addModelInput" placeholder="如 Qwen3-32B"><button type="button" id="addModelBtn">添加</button></div>' +
          '</div>' +
          '<div class="rcp-field"><span class="rcp-lab"><code>verified_tags</code></span>' +
            (tagRows.length ? '<div class="rcp-chiplist">' + tagRows.map(function (tr) {
              return '<span class="rcp-chip">' + esc(tr.model) + ': [' + esc((tr.pair || []).join(', ')) + ']' +
                '<button type="button" data-del-tag="' + esc(tr.model) + '" data-del-tag-i="' + tr.idx + '" aria-label="移除">×</button></span>';
            }).join('') + '</div>' : '') +
            '<div class="rcp-grid-3">' +
              '<input type="text" id="tagModelIn" value="' + esc(state.targetModelType) + '" placeholder="模型">' +
              '<select id="tagEngSel">' + SCHEMA.tagEngines.map(function (e) { return '<option value="' + esc(e) + '">' + esc(e) + '</option>'; }).join('') + '</select>' +
              '<div style="display:flex;gap:5px"><select id="tagHwSel">' + SCHEMA.tagHardwares.map(function (h) { return '<option value="' + esc(h) + '">' + esc(h) + '</option>'; }).join('') + '</select><button type="button" class="rcp-mini-btn" id="addTagBtn">添加</button></div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</details>';
    }
    host.innerHTML = html;
  }

  /* ---------------- 拼图块 B：调度、校准集与协议扩展 ---------------- */
  var RUNNER_SHORT = {
    auto: 'auto（自动选型）',
    layer_wise: 'layer_wise（逐层）',
    dp_layer_wise: 'dp_layer_wise（多卡逐层）',
    model_wise: 'model_wise（整模型）'
  };

  function renderRuntimeModule() {
    var host = el('pzRuntimeBody');
    if (!host) return;
    var r = state.recipe;
    var spec = r.spec;
    var runnerVal = spec.runner || (r.apiversion === 'multimodal_sd_modelslim_v1' ? 'layer_wise' : 'auto');
    var dsVal = spec.dataset || 'mix_calib.jsonl';
    var isKnownDs = SCHEMA.datasets.some(function (d) { return d.id === dsVal; });

    var html = '<div class="rcp-grid-2">' +
      '<div class="rcp-field"><label for="specRunner">调度 <code>spec.runner</code></label>' +
        '<select id="specRunner">' + SCHEMA.runners.map(function (rn) {
          return '<option value="' + esc(rn.id) + '" title="' + esc(rn.desc) + '"' + (runnerVal === rn.id ? ' selected' : '') + '>' + esc(RUNNER_SHORT[rn.id] || rn.label) + '</option>';
        }).join('') + '</select>' +
      '</div>' +
      '<div class="rcp-field"><label for="specDatasetSel">校准集 <code>spec.dataset</code></label>' +
        '<select id="specDatasetSel">' +
          '<optgroup label="LLM">' + SCHEMA.datasets.filter(function (d) { return d.modality === 'text'; }).map(function (d) {
            return '<option value="' + esc(d.id) + '"' + (dsVal === d.id ? ' selected' : '') + '>' + esc(d.id) + '</option>';
          }).join('') + '</optgroup>' +
          '<optgroup label="VLM / Omni">' + SCHEMA.datasets.filter(function (d) { return d.modality === 'vlm'; }).map(function (d) {
            return '<option value="' + esc(d.id) + '"' + (dsVal === d.id ? ' selected' : '') + '>' + esc(d.id) + '</option>';
          }).join('') + '</optgroup>' +
          '<optgroup label="SD / 视频">' + SCHEMA.datasets.filter(function (d) { return d.modality === 'sd'; }).map(function (d) {
            return '<option value="' + esc(d.id) + '"' + (dsVal === d.id ? ' selected' : '') + '>' + esc(d.id) + '</option>';
          }).join('') + '</optgroup>' +
          '<option value="__custom__"' + (!isKnownDs ? ' selected' : '') + '>自定义路径…</option>' +
        '</select>' +
        '<input type="text" id="specDatasetText" value="' + esc(dsVal) + '" placeholder="lab_calib 文件名或本地路径">' +
      '</div>' +
    '</div>';

    if (r.apiversion === 'multimodal_vlm_modelslim_v1') {
      html += '<div class="rcp-field"><label for="specDefaultText">默认提示词 <code>spec.default_text</code></label>' +
        '<input id="specDefaultText" type="text" value="' + esc(spec.default_text != null ? spec.default_text : 'Describe this image in detail.') + '" placeholder="Describe this image in detail."></div>';
    }

    if (r.apiversion === 'multimodal_sd_modelslim_v1') {
      var sd = spec.multimodal_sd_config || { dump_config: { enable_dump: true, capture_mode: 'args', dump_data_dir: '' } };
      var dc = sd.dump_config || { enable_dump: true, capture_mode: 'args', dump_data_dir: '' };
      var infObj = sd.inference_config || sd.model_config || null;
      html += '<div class="rcp-subbox">' +
        '<div class="rcp-subbox-head"><b><code>spec.multimodal_sd_config</code></b></div>' +
        '<div class="rcp-grid-3">' +
          '<div class="rcp-field"><span class="rcp-lab">浮点 Dump</span>' +
            '<label class="rcp-switch"><input type="checkbox" id="sdEnableDump"' + (dc.enable_dump !== false ? ' checked' : '') + '> enable_dump</label></div>' +
          '<div class="rcp-field"><label for="sdCaptureMode"><code>capture_mode</code></label>' +
            '<input id="sdCaptureMode" type="text" value="' + esc(dc.capture_mode || 'args') + '"></div>' +
          '<div class="rcp-field"><label for="sdDumpDir"><code>dump_data_dir</code></label>' +
            '<input id="sdDumpDir" type="text" value="' + esc(dc.dump_data_dir || '') + '" placeholder="留空默认 save_path"></div>' +
        '</div>' +
        '<div class="rcp-field"><label for="sdInfJson"><code>inference_config</code> (JSON)</label>' +
          '<textarea id="sdInfJson" rows="2" placeholder=\'{"size": "1280*720", "frame_num": 41}\'>' + esc(infObj ? JSON.stringify(infObj, null, 2) : '') + '</textarea>' +
          '<span id="sdInfErr" class="rcp-help"></span></div>' +
      '</div>';
    }

    var hasPrior = Array.isArray(spec.prior) && spec.prior.length > 0;
    var p1 = (hasPrior && spec.prior[0].process && spec.prior[0].process[0]) || { type: 'adapt_rotation', stage: 1, steps: 20, quant_dtype: 'int4', layer_type: ['up_proj'] };
    html += '<div class="rcp-subbox-head">' +
      '<label class="rcp-switch"><input type="checkbox" id="togglePrior"' + (hasPrior ? ' checked' : '') + '> 前置先验 <code>spec.prior</code>（<code>adapt_rotation</code> Stage 1）</label>' +
      '</div>';
    if (hasPrior) {
      html += '<div class="rcp-subbox"><div class="rcp-grid-4">' +
        '<div class="rcp-field"><label><code>steps</code></label><input type="number" min="1" max="1000" id="priorSteps" value="' + esc(p1.steps != null ? p1.steps : 20) + '"></div>' +
        '<div class="rcp-field"><label><code>quant_dtype</code></label><select id="priorDtype"><option value="int4"' + ((p1.quant_dtype || 'int4') === 'int4' ? ' selected' : '') + '>int4</option><option value="int8"' + (p1.quant_dtype === 'int8' ? ' selected' : '') + '>int8</option></select></div>' +
        '<div class="rcp-field"><label><code>layer_type</code></label><input type="text" id="priorLayers" value="' + esc((p1.layer_type || ['up_proj']).join(', ')) + '"></div>' +
        '<div class="rcp-field"><label><code>block_size</code></label><input type="number" id="priorBlock" value="' + esc(p1.block_size != null ? p1.block_size : -1) + '"></div>' +
      '</div></div>';
    }

    host.innerHTML = html;
  }

  /* ---------------- QConfig 编辑器渲染 ---------------- */
  function renderQSideEditor(pathPrefix, sideName, q, allowDisable) {
    var enabled = !!q;
    var dtypes = ['int8', 'int4', 'mxfp8', 'mxfp4', 'fp8_e4m3', 'hif8', 'float'];
    var scopes = sideName === 'act'
      ? ['per_token', 'per_tensor', 'per_block', 'per_channel', 'pd_mix', 'dual_scale']
      : sideName === 'fa'
        ? ['per_head', 'per_token', 'per_channel', 'per_block']
        : ['per_channel', 'per_group', 'per_block', 'dual_scale', 'per_channel_neg_offset'];
    var methods = sideName === 'act'
      ? ['minmax', 'histogram', 'none']
      : sideName === 'fa'
        ? ['minmax']
        : ['minmax', 'ssz', 'gptq', 'mse_round', 'ceil_x', 'fouroversix', 'dualscale', 'hqq', 'autoround'];

    var isValid = true;
    var statusText = '✓ 标准';
    if (enabled) {
      if (sideName === 'act') isValid = isQuantizerRegistered('act', q);
      else if (sideName === 'weight') isValid = isQuantizerRegistered('weight', q) || q.method === 'autoround';
      else isValid = true;
      statusText = isValid ? '✓ 标准' : '非标组合';
    }

    var title = sideName === 'act' ? 'act · 激活' : sideName === 'weight' ? 'weight · 权重' : sideName;
    var html = '<div class="rcp-qside">' +
      '<div class="rcp-qside-head"><b>' + esc(title) + '</b>' +
      (allowDisable
        ? '<label class="rcp-switch"><input type="checkbox" data-qtoggle="' + esc(pathPrefix) + '"' + (enabled ? ' checked' : '') + '> 启用</label>'
        : '<span class="rcp-qstatus ' + (isValid ? 'ok' : 'warn') + '">' + esc(statusText) + '</span>') +
      '</div>';

    if (!enabled) {
      html += '<div class="rcp-help">保持 FP16 浮点（勾选启用量化）</div></div>';
      return html;
    }
    if (allowDisable && !isValid) {
      html += '<div><span class="rcp-qstatus warn">' + esc(statusText) + '</span></div>';
    }

    html += '<div class="rcp-grid-2">' +
      '<div class="rcp-field"><label><code>dtype</code></label><select data-qfield="' + esc(pathPrefix) + '.dtype">' +
        dtypes.map(function (d) { return '<option value="' + d + '"' + (q.dtype === d ? ' selected' : '') + '>' + d + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="rcp-field"><label><code>scope</code></label><select data-qfield="' + esc(pathPrefix) + '.scope">' +
        scopes.map(function (s) { return '<option value="' + s + '"' + (q.scope === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="rcp-field"><label><code>method</code></label><select data-qfield="' + esc(pathPrefix) + '.method">' +
        methods.map(function (m) { return '<option value="' + m + '"' + (q.method === m ? ' selected' : '') + '>' + m + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="rcp-field"><label><code>symmetric</code></label><select data-qbool="' + esc(pathPrefix) + '.symmetric">' +
        '<option value="true"' + (q.symmetric ? ' selected' : '') + '>true</option>' +
        '<option value="false"' + (!q.symmetric ? ' selected' : '') + '>false</option>' +
      '</select></div>' +
    '</div>';

    if (q.scope === 'per_block' || q.method === 'gptq' || q.method === 'ssz' || q.method === 'ceil_x' || q.method === 'dualscale' || (q.ext && Object.keys(q.ext).length)) {
      var extStr = q.ext && Object.keys(q.ext).length ? JSON.stringify(q.ext) : '';
      var placeholder = q.method === 'gptq' ? '{"group_size": 128, "block_size": 128, "percdamp": 0.01}'
        : q.scope === 'per_block' ? '{"axes": -1}'
        : q.method === 'ssz' ? '{"step": 10}'
        : '{"axes": -1}';
      html += '<div class="rcp-field"><label><code>ext</code> (JSON)</label>' +
        '<input type="text" data-qext="' + esc(pathPrefix) + '" value="' + esc(extStr) + '" placeholder=\'' + esc(placeholder) + '\'></div>';
    }

    html += '</div>';
    return html;
  }

  function renderFullQConfigEditor(pathPrefix, qconfig, opts) {
    opts = opts || {};
    var html = '<div class="rcp-qconfig-box">';
    if (!opts.weightOnly) {
      html += '<div class="rcp-qpreset-row">' + SCHEMA.qconfigPresets.map(function (qp) {
        return '<button type="button" class="rcp-qpreset" data-qpreset-target="' + esc(pathPrefix) + '" data-qpreset="' + esc(qp.id) + '">' + esc(qp.label) + '</button>';
      }).join('') + '</div>';
      html += '<div class="rcp-qpair">' +
        renderQSideEditor(pathPrefix + '.act', 'act', qconfig && qconfig.act, true) +
        renderQSideEditor(pathPrefix + '.weight', 'weight', (qconfig && qconfig.weight) || { scope: 'per_channel', dtype: 'int8', symmetric: true, method: 'minmax' }, false) +
      '</div>';
    } else {
      html += renderQSideEditor(pathPrefix, 'weight', qconfig, false);
    }
    html += '</div>';
    return html;
  }

  /* ---------------- Include / Exclude 模式标签编辑器 ---------------- */
  function renderPatternField(pathPrefix, label, items, isExclude) {
    var arr = Array.isArray(items) ? items : [];
    return '<div class="rcp-field">' +
      '<span class="rcp-lab">' + esc(label) + ' <code>' + (isExclude ? 'exclude' : 'include') + '</code></span>' +
      (arr.length ? '<div class="rcp-chiplist">' + arr.map(function (pat, i) {
        return '<span class="rcp-chip' + (isExclude ? ' exc' : '') + '">' + esc(pat) +
          '<button type="button" data-pdel="' + esc(pathPrefix) + '" data-pi="' + i + '" aria-label="删除">×</button></span>';
      }).join('') + '</div>' : '') +
      '<div class="rcp-chip-add">' +
        '<input type="text" data-pinput="' + esc(pathPrefix) + '" placeholder="通配符如 *mlp.experts*">' +
        '<select data-pquick-sel="' + esc(pathPrefix) + '" aria-label="常用模式">' +
          '<option value="">+ 常用</option>' +
          SCHEMA.patternChips.map(function (ch) {
            return '<option value="' + esc(ch) + '">' + esc(ch) + '</option>';
          }).join('') +
        '</select>' +
        '<button type="button" data-padd="' + esc(pathPrefix) + '">添加</button>' +
      '</div>' +
    '</div>';
  }

  function renderSubgraphsField(pathPrefix, activeList) {
    var list = Array.isArray(activeList) ? activeList : [];
    return '<div class="rcp-field"><span class="rcp-lab">平滑子图范围 <code>enable_subgraph_type</code></span>' +
      '<div class="flexrow">' + SCHEMA.subgraphs.map(function (sg) {
        var on = list.indexOf(sg) >= 0;
        return '<label class="rcp-switch"><input type="checkbox" data-sg-path="' + esc(pathPrefix) + '" data-sg="' + esc(sg) + '"' + (on ? ' checked' : '') + '> <code>' + esc(sg) + '</code></label>';
      }).join('') + '</div></div>';
  }

  /* ---------------- 单个处理器表单渲染 ---------------- */
  function renderProcessorFields(p, pathPrefix) {
    var t = p.type;
    var html = '';

    if (t === 'quarot') {
      html += '<div class="rcp-grid-4">' +
        '<div class="rcp-field"><label>块大小 <code>block_size</code></label><input type="number" data-npath="' + pathPrefix + '.block_size" value="' + esc(p.block_size != null ? p.block_size : -1) + '"></div>' +
        '<div class="rcp-field"><label>最大 TP <code>max_tp_size</code></label><input type="number" min="1" max="64" data-npath="' + pathPrefix + '.max_tp_size" value="' + esc(p.max_tp_size != null ? p.max_tp_size : 4) + '"></div>' +
        '<div class="rcp-field"><span class="rcp-lab">在线旋转</span><label class="rcp-switch"><input type="checkbox" data-bpath="' + pathPrefix + '.online"' + (p.online ? ' checked' : '') + '> online</label></div>' +
        '<div class="rcp-field"><span class="rcp-lab">导出旋转信息</span><label class="rcp-switch"><input type="checkbox" data-bpath="' + pathPrefix + '.export_extra_info"' + (p.export_extra_info !== false ? ' checked' : '') + '> export_extra_info</label></div>' +
      '</div>';
    } else if (t === 'online_quarot') {
      html += '<div class="rcp-field"><label>旋转块大小 <code>block_size</code> (-1 表示整 hidden_dim)</label>' +
        '<input type="number" data-npath="' + pathPrefix + '.block_size" value="' + esc(p.block_size != null ? p.block_size : -1) + '"></div>';
      html += '<div class="rcp-grid-2">' +
        renderPatternField(pathPrefix + '.include', '包含模块', p.include, false) +
        renderPatternField(pathPrefix + '.exclude', '排除模块', p.exclude, true) +
      '</div>';
    } else if (t === 'adapt_rotation') {
      var st = p.stage != null ? p.stage : 2;
      html += '<div class="rcp-grid-4">' +
        '<div class="rcp-field"><label>阶段 <code>stage</code></label><select data-npath="' + pathPrefix + '.stage"><option value="1"' + (st === 1 ? ' selected' : '') + '>1 (先验训练)</option><option value="2"' + (st === 2 ? ' selected' : '') + '>2 (应用旋转)</option></select></div>' +
        '<div class="rcp-field"><label>块大小 <code>block_size</code></label><input type="number" data-npath="' + pathPrefix + '.block_size" value="' + esc(p.block_size != null ? p.block_size : -1) + '"></div>' +
        '<div class="rcp-field"><label>最大 TP <code>max_tp_size</code></label><input type="number" min="1" max="64" data-npath="' + pathPrefix + '.max_tp_size" value="' + esc(p.max_tp_size != null ? p.max_tp_size : 1) + '"></div>' +
        '<div class="rcp-field"><span class="rcp-lab">在线旋转</span><label class="rcp-switch"><input type="checkbox" data-bpath="' + pathPrefix + '.online"' + (p.online ? ' checked' : '') + '> online</label></div>' +
      '</div>';
    } else if (t === 'iter_smooth') {
      html += '<div class="rcp-grid-3">' +
        '<div class="rcp-field"><label>迁移强度 <code>alpha</code></label><input type="number" min="0.01" max="0.99" step="0.05" data-fpath="' + pathPrefix + '.alpha" value="' + esc(p.alpha != null ? p.alpha : 0.9) + '"></div>' +
        '<div class="rcp-field"><label>下限 <code>scale_min</code></label><input type="number" step="0.00001" data-fpath="' + pathPrefix + '.scale_min" value="' + esc(p.scale_min != null ? p.scale_min : 1e-5) + '"></div>' +
        '<div class="rcp-field"><span class="rcp-lab">对称性</span><label class="rcp-switch"><input type="checkbox" data-bpath="' + pathPrefix + '.symmetric"' + (p.symmetric !== false ? ' checked' : '') + '> symmetric</label></div>' +
      '</div>';
      html += renderSubgraphsField(pathPrefix + '.enable_subgraph_type', p.enable_subgraph_type || ['norm-linear', 'linear-linear', 'ov', 'up-down']);
      html += '<div class="rcp-grid-2">' +
        renderPatternField(pathPrefix + '.include', '包含模块', p.include, false) +
        renderPatternField(pathPrefix + '.exclude', '排除模块', p.exclude, true) +
      '</div>';
    } else if (t === 'flex_smooth_quant') {
      html += '<div class="rcp-grid-2">' +
        '<div class="rcp-field"><label>可选 <code>alpha</code> (留空自动搜索)</label><input type="number" min="0.01" max="0.99" step="0.05" data-opt-fpath="' + pathPrefix + '.alpha" value="' + esc(p.alpha != null ? p.alpha : '') + '" placeholder="auto"></div>' +
        '<div class="rcp-field"><label>可选 <code>beta</code> (留空自动搜索)</label><input type="number" min="0.01" max="0.99" step="0.05" data-opt-fpath="' + pathPrefix + '.beta" value="' + esc(p.beta != null ? p.beta : '') + '" placeholder="auto"></div>' +
      '</div>';
      html += renderSubgraphsField(pathPrefix + '.enable_subgraph_type', p.enable_subgraph_type || ['norm-linear', 'ov']);
      html += '<div class="rcp-grid-2">' +
        renderPatternField(pathPrefix + '.include', '包含模块', p.include, false) +
        renderPatternField(pathPrefix + '.exclude', '排除模块', p.exclude, true) +
      '</div>';
    } else if (t === 'flex_awq_ssz') {
      html += '<div class="rcp-grid-2">' +
        '<div class="rcp-field"><label>可选 <code>alpha</code></label><input type="number" min="0.01" max="0.99" step="0.05" data-opt-fpath="' + pathPrefix + '.alpha" value="' + esc(p.alpha != null ? p.alpha : '') + '" placeholder="auto"></div>' +
        '<div class="rcp-field"><label>可选 <code>beta</code></label><input type="number" min="0.01" max="0.99" step="0.05" data-opt-fpath="' + pathPrefix + '.beta" value="' + esc(p.beta != null ? p.beta : '') + '" placeholder="auto"></div>' +
      '</div>';
      html += renderSubgraphsField(pathPrefix + '.enable_subgraph_type', p.enable_subgraph_type || ['up-down']);
      html += renderFullQConfigEditor(pathPrefix + '.qconfig', p.qconfig);
      html += '<div class="rcp-grid-2">' +
        renderPatternField(pathPrefix + '.include', '包含模块', p.include, false) +
        renderPatternField(pathPrefix + '.exclude', '排除模块', p.exclude, true) +
      '</div>';
    } else if (t === 'smooth_quant') {
      html += '<div class="rcp-grid-2">' +
        '<div class="rcp-field"><label>迁移强度 <code>alpha</code></label><input type="number" min="0.01" max="0.99" step="0.05" data-fpath="' + pathPrefix + '.alpha" value="' + esc(p.alpha != null ? p.alpha : 0.5) + '"></div>' +
        '<div class="rcp-field"><span class="rcp-lab">对称性</span><label class="rcp-switch"><input type="checkbox" data-bpath="' + pathPrefix + '.symmetric"' + (p.symmetric !== false ? ' checked' : '') + '> symmetric</label></div>' +
      '</div>';
      html += '<div class="rcp-grid-2">' +
        renderPatternField(pathPrefix + '.include', '包含模块', p.include, false) +
        renderPatternField(pathPrefix + '.exclude', '排除模块', p.exclude, true) +
      '</div>';
    } else if (t === 'awq') {
      html += '<div class="rcp-field"><label>网格数 <code>n_grid</code></label><input type="number" min="1" max="200" data-npath="' + pathPrefix + '.n_grid" value="' + esc(p.n_grid != null ? p.n_grid : 20) + '"></div>';
      html += renderSubgraphsField(pathPrefix + '.enable_subgraph_type', p.enable_subgraph_type || ['norm-linear', 'linear-linear', 'ov', 'up-down']);
      html += renderFullQConfigEditor(pathPrefix + '.weight_qconfig', p.weight_qconfig, { weightOnly: true });
      html += '<div class="rcp-grid-2">' +
        renderPatternField(pathPrefix + '.include', '包含模块', p.include, false) +
        renderPatternField(pathPrefix + '.exclude', '排除模块', p.exclude, true) +
      '</div>';
    } else if (t === 'oasq') {
      html += '<div class="rcp-grid-2">' +
        '<div class="rcp-field"><label>最大迭代 <code>max_iters</code></label><input type="number" min="1" max="200" data-npath="' + pathPrefix + '.max_iters" value="' + esc(p.max_iters != null ? p.max_iters : 8) + '"></div>' +
        '<div class="rcp-field"><span class="rcp-lab">对称性</span><label class="rcp-switch"><input type="checkbox" data-bpath="' + pathPrefix + '.symmetric"' + (p.symmetric !== false ? ' checked' : '') + '> symmetric</label></div>' +
      '</div>';
      html += renderSubgraphsField(pathPrefix + '.enable_subgraph_type', p.enable_subgraph_type || ['norm-linear']);
      html += '<div class="rcp-grid-2">' +
        renderPatternField(pathPrefix + '.include', '包含模块', p.include, false) +
        renderPatternField(pathPrefix + '.exclude', '排除模块', p.exclude, true) +
      '</div>';
    } else if (t === 'kv_smooth') {
      html += '<div class="rcp-field"><label>平滑因子 <code>smooth_factor</code></label><input type="number" min="0.05" step="0.1" data-fpath="' + pathPrefix + '.smooth_factor" value="' + esc(p.smooth_factor != null ? p.smooth_factor : 1.0) + '"></div>';
      html += '<div class="rcp-grid-2">' +
        renderPatternField(pathPrefix + '.include', '包含模块', p.include, false) +
        renderPatternField(pathPrefix + '.exclude', '排除模块', p.exclude, true) +
      '</div>';
    } else if (t === 'linear_quant') {
      html += renderFullQConfigEditor(pathPrefix + '.qconfig', p.qconfig);
      html += '<div class="rcp-grid-2">' +
        renderPatternField(pathPrefix + '.include', '包含模块', p.include, false) +
        renderPatternField(pathPrefix + '.exclude', '排除模块', p.exclude, true) +
      '</div>';
    } else if (t === 'fa3_quant') {
      var useDetails = !!p.details;
      html += '<div class="rcp-subbox-head"><b>FA3 配置方式（<code>qconfig</code> 与 <code>details</code> 二选一）</b>' +
        '<div class="qseg"><button type="button" data-fa-mode="' + pathPrefix + '" data-fa-val="details" class="' + (useDetails ? 'on' : '') + '">Q/K/V 分支 details</button>' +
        '<button type="button" data-fa-mode="' + pathPrefix + '" data-fa-val="qconfig" class="' + (!useDetails ? 'on' : '') + '">统一 qconfig</button></div></div>';
      if (useDetails) {
        html += '<div class="rcp-grid-3">' +
          renderQSideEditor(pathPrefix + '.details.fa_q', 'fa', p.details.fa_q || { dtype: 'int8', scope: 'per_token', symmetric: true, method: 'minmax' }, false) +
          renderQSideEditor(pathPrefix + '.details.fa_k', 'fa', p.details.fa_k || { dtype: 'int8', scope: 'per_head', symmetric: true, method: 'minmax' }, false) +
          renderQSideEditor(pathPrefix + '.details.fa_v', 'fa', p.details.fa_v || { dtype: 'int8', scope: 'per_head', symmetric: true, method: 'minmax' }, false) +
        '</div>';
      } else {
        html += renderQSideEditor(pathPrefix + '.qconfig', 'fa', p.qconfig || { dtype: 'fp8_e4m3', scope: 'per_token', symmetric: true, method: 'minmax' }, false);
      }
      html += '<div class="rcp-grid-2">' +
        renderPatternField(pathPrefix + '.include', '包含模块', p.include, false) +
        renderPatternField(pathPrefix + '.exclude', '排除模块', p.exclude, true) +
      '</div>';
    } else if (t === 'dynamic_cache') {
      html += renderQSideEditor(pathPrefix + '.qconfig', 'fa', p.qconfig || { dtype: 'int8', scope: 'per_channel', symmetric: true, method: 'minmax' }, false);
      html += '<div class="rcp-grid-2">' +
        renderPatternField(pathPrefix + '.include', '包含模块', p.include, false) +
        renderPatternField(pathPrefix + '.exclude', '排除模块', p.exclude, true) +
      '</div>';
    } else if (t === 'float_sparse') {
      html += '<div class="rcp-field"><label>稀疏比例 <code>sparse_ratio</code> (0.0 ~ 1.0)</label>' +
        '<input type="number" min="0" max="1" step="0.05" data-fpath="' + pathPrefix + '.sparse_ratio" value="' + esc(p.sparse_ratio != null ? p.sparse_ratio : 0.4) + '"></div>';
      html += '<div class="rcp-grid-2">' +
        renderPatternField(pathPrefix + '.include', '包含模块', p.include, false) +
        renderPatternField(pathPrefix + '.exclude', '排除模块', p.exclude, true) +
      '</div>';
    } else if (t === 'svd_res') {
      html += '<div class="rcp-field"><label>低秩分解秩 <code>rank</code></label>' +
        '<input type="number" min="1" max="512" step="8" data-npath="' + pathPrefix + '.rank" value="' + esc(p.rank != null ? p.rank : 32) + '"></div>';
      html += '<div class="rcp-grid-2">' +
        renderPatternField(pathPrefix + '.include', '包含模块', p.include, false) +
        renderPatternField(pathPrefix + '.exclude', '排除模块', p.exclude, true) +
      '</div>';
    } else if (t === 'autoround_quant' || t === 'trainable_linear_quant' || t === 'flatquant') {
      if (t === 'autoround_quant') {
        html += '<div class="rcp-grid-3">' +
          '<div class="rcp-field"><label>迭代次数 <code>iters</code></label><input type="number" min="1" step="50" data-npath="' + pathPrefix + '.iters" value="' + esc(p.iters != null ? p.iters : 200) + '"></div>' +
          '<div class="rcp-field"><span class="rcp-lab">范围调优</span><label class="rcp-switch"><input type="checkbox" data-bpath="' + pathPrefix + '.enable_minmax_tuning"' + (p.enable_minmax_tuning !== false ? ' checked' : '') + '> enable_minmax_tuning</label></div>' +
          '<div class="rcp-field"><span class="rcp-lab">舍入调优</span><label class="rcp-switch"><input type="checkbox" data-bpath="' + pathPrefix + '.enable_round_tuning"' + (p.enable_round_tuning !== false ? ' checked' : '') + '> enable_round_tuning</label></div>' +
        '</div>';
      } else if (t === 'trainable_linear_quant') {
        var tc = p.train_config || {};
        html += '<div class="rcp-grid-4">' +
          '<div class="rcp-field"><label>迭代次数 <code>iters</code></label><input type="number" min="0" step="10" data-npath="' + pathPrefix + '.train_config.iters" value="' + esc(tc.iters != null ? tc.iters : 100) + '"></div>' +
          '<div class="rcp-field"><label>学习率 <code>lr</code></label><input type="number" min="0.0001" step="0.002" data-fpath="' + pathPrefix + '.train_config.lr" value="' + esc(tc.lr != null ? tc.lr : 0.01) + '"></div>' +
          '<div class="rcp-field"><label>梯度累加 <code>gradient_accumulate_steps</code></label><input type="number" min="1" data-npath="' + pathPrefix + '.train_config.gradient_accumulate_steps" value="' + esc(tc.gradient_accumulate_steps != null ? tc.gradient_accumulate_steps : 8) + '"></div>' +
          '<div class="rcp-field"><label>损失 <code>loss_type</code></label><select data-spath="' + pathPrefix + '.train_config.loss_type"><option value="l1"' + (tc.loss_type !== 'custom_outlier' ? ' selected' : '') + '>l1</option><option value="custom_outlier"' + (tc.loss_type === 'custom_outlier' ? ' selected' : '') + '>custom_outlier</option></select></div>' +
        '</div>';
      } else {
        html += '<div class="rcp-grid-4">' +
          '<div class="rcp-field"><label><code>w_bits</code></label><input type="number" min="2" max="8" data-npath="' + pathPrefix + '.w_bits" value="' + esc(p.w_bits != null ? p.w_bits : 4) + '"></div>' +
          '<div class="rcp-field"><label><code>a_bits</code></label><input type="number" min="2" max="8" data-npath="' + pathPrefix + '.a_bits" value="' + esc(p.a_bits != null ? p.a_bits : 4) + '"></div>' +
          '<div class="rcp-field"><label><code>epochs</code></label><input type="number" min="1" data-npath="' + pathPrefix + '.epochs" value="' + esc(p.epochs != null ? p.epochs : 10) + '"></div>' +
          '<div class="rcp-field"><label><code>flat_lr</code></label><input type="number" step="0.0005" data-fpath="' + pathPrefix + '.flat_lr" value="' + esc(p.flat_lr != null ? p.flat_lr : 0.001) + '"></div>' +
        '</div>';
      }
      var strats = Array.isArray(p.strategies) ? p.strategies : [];
      html += '<div class="rcp-subbox-head"><b>混合精度策略列表 <code>strategies</code> (' + strats.length + ')</b>' +
        '<button type="button" class="rcp-mini-btn" data-add-strat="' + pathPrefix + '">+ 添加策略</button></div>' +
        '<div class="rcp-group-children">' + strats.map(function (st, si) {
          var spath = pathPrefix + '.strategies.' + si;
          return '<div class="rcp-group-child">' +
            '<div class="rcp-subbox-head"><b>策略 #' + (si + 1) + ' · ' + esc(formatQConfigBadge(st.qconfig)) + '</b>' +
              '<button type="button" class="rcp-mini-btn danger" data-del-strat="' + pathPrefix + '" data-si="' + si + '">移除</button></div>' +
            renderFullQConfigEditor(spath + '.qconfig', st.qconfig) +
            '<div class="rcp-grid-2">' +
              renderPatternField(spath + '.include', '包含模块', st.include, false) +
              renderPatternField(spath + '.exclude', '排除模块', st.exclude, true) +
            '</div>' +
          '</div>';
        }).join('') + '</div>';
    } else if (t === 'group' || t === 'binary_operator_layer_wise') {
      if (t === 'binary_operator_layer_wise') {
        html += renderPatternField(pathPrefix + '.quant_modules', '分析模块后缀', p.quant_modules || ['*'], false);
      }
      var children = Array.isArray(p.configs) ? p.configs : [];
      html += '<div class="rcp-subbox-head"><b>子处理器列表 <code>configs</code> (' + children.length + ')</b>' +
        '<div style="display:flex;gap:6px">' +
          '<button type="button" class="rcp-mini-btn" data-add-child="' + pathPrefix + '" data-ctype="linear_quant">+ linear_quant</button>' +
          '<button type="button" class="rcp-mini-btn" data-add-child="' + pathPrefix + '" data-ctype="fa3_quant">+ fa3_quant</button>' +
        '</div></div>' +
        '<div class="rcp-group-children">' + (children.length ? children.map(function (cp, ci) {
          var cpath = pathPrefix + '.configs.' + ci;
          return '<div class="rcp-group-child">' +
            '<div class="rcp-subbox-head"><b>#' + (ci + 1) + ' <code>' + esc(cp.type) + '</code>' + (cp.qconfig ? ' · ' + esc(formatQConfigBadge(cp.qconfig)) : '') + '</b>' +
              '<div class="rcp-block-actions">' +
                '<button type="button" class="rcp-mini-btn" data-cmove="' + pathPrefix + '" data-ci="' + ci + '" data-dir="-1"' + (ci === 0 ? ' disabled' : '') + '>↑</button>' +
                '<button type="button" class="rcp-mini-btn" data-cmove="' + pathPrefix + '" data-ci="' + ci + '" data-dir="1"' + (ci === children.length - 1 ? ' disabled' : '') + '>↓</button>' +
                '<button type="button" class="rcp-mini-btn danger" data-cdel="' + pathPrefix + '" data-ci="' + ci + '">删除</button>' +
              '</div></div>' +
            renderProcessorFields(cp, cpath) +
          '</div>';
        }).join('') : '<div class="rcp-help">暂无子处理器，点击上方按钮添加。</div>') + '</div>';
    } else if (t === 'unary_analysis') {
      html += '<div class="rcp-field"><label>分析指标 <code>metrics</code></label><select data-spath="' + pathPrefix + '.metrics">' +
        ['kurtosis', 'quantile', 'std', 'ra_compress'].map(function (m) {
          return '<option value="' + m + '"' + (p.metrics === m ? ' selected' : '') + '>' + m + '</option>';
        }).join('') + '</select></div>';
      html += renderPatternField(pathPrefix + '.patterns', '分析层模式', p.patterns || ['*'], false);
    }

    return html;
  }

  /* ---------------- 拼图块 C：处理器流水线 ---------------- */
  function renderProcessModule() {
    var host = el('pzProcessBody');
    if (!host) return;
    var r = state.recipe;
    var spec = r.spec;
    var isSd = r.apiversion === 'multimodal_sd_modelslim_v1';
    var useExpert = isSd && spec.per_expert && typeof spec.per_expert === 'object';
    var procs = activeProcessList();

    var html = '';
    if (isSd) {
      var expertNames = useExpert ? Object.keys(spec.per_expert) : [];
      html += '<div class="rcp-subbox">' +
        '<div class="rcp-subbox-head">' +
          '<label class="rcp-switch"><input type="checkbox" id="togglePerExpert"' + (useExpert ? ' checked' : '') + '> 按专家整链覆盖 <code>spec.per_expert</code>（如 Wan2.2 low_noise / high_noise）</label>' +
        '</div>';
      if (useExpert) {
        html += '<div class="rcp-expert-tabs">' + expertNames.map(function (ek) {
          return '<button type="button" class="rcp-pill" data-expert="' + esc(ek) + '" aria-pressed="' + (state.activeExpert === ek) + '">' + esc(ek) + ' (' + (spec.per_expert[ek] || []).length + ')</button>';
        }).join('') +
        '<button type="button" class="rcp-mini-btn" id="addExpertBtn">+ 新增专家分支</button></div>';
      }
      html += '</div>';
    }

    // 流水线链条预览条
    html += '<div class="rcp-chain" aria-label="当前处理器执行顺序">';
    if (!procs.length) {
      html += '<span class="rcp-chain-empty">流水线为空，请添加处理器</span>';
    } else {
      html += procs.map(function (p, i) {
        var meta = procMeta(p.type);
        var color = PHASE_COLORS[meta.phase] || '#0b4a7a';
        return (i > 0 ? '<span class="rcp-chain-arrow">→</span>' : '') +
          '<button type="button" class="rcp-chain-node" data-focus-proc="' + i + '" title="' + esc(meta.title) + '">' +
          '<i style="background:' + color + '"></i>' + (i + 1) + '. ' + esc(p.type) + '</button>';
      }).join('');
    }
    html += '</div>';

    // 紧凑添加栏 + 可展开全量调色板
    var quickProcs = ['quarot', 'iter_smooth', 'flex_smooth_quant', 'linear_quant', 'fa3_quant', 'dynamic_cache'];
    html += '<div class="rcp-addbar"><span class="rcp-addbar-label">+ 添加</span>' +
      quickProcs.map(function (pt) {
        var pm = procMeta(pt);
        return '<button type="button" class="rcp-add-chip" data-add-proc="' + esc(pt) + '" title="' + esc(pm.title + '：' + pm.desc) + '">' + esc(pt) + '</button>';
      }).join('') +
      '<button type="button" class="rcp-add-more" id="togglePaletteBtn" aria-expanded="' + (state.paletteOpen ? 'true' : 'false') + '">' +
        (state.paletteOpen ? '收起全部 ▴' : '更多 (' + SCHEMA.processors.length + ') ▾') +
      '</button></div>';

    if (state.paletteOpen) {
      var phaseTabs = [
        { id: 'all', label: '全部' },
        { id: 'transform', label: '变换' },
        { id: 'suppress', label: '抑制' },
        { id: 'quant', label: '量化' },
        { id: 'attention', label: '注意/KV/稀疏' },
        { id: 'container', label: '容器/分析' }
      ];
      html += '<div class="rcp-palette">' +
        '<div class="rcp-palette-tabs">' + phaseTabs.map(function (tb) {
          return '<button type="button" class="rcp-ptab" data-ptab="' + tb.id + '" aria-pressed="' + (state.palettePhase === tb.id) + '">' + esc(tb.label) + '</button>';
        }).join('') + '</div>' +
        '<div class="rcp-palette-grid">' + SCHEMA.processors.filter(function (pm) {
          return state.palettePhase === 'all' || pm.phase === state.palettePhase;
        }).map(function (pm) {
          return '<button type="button" class="rcp-add-block" data-add-proc="' + esc(pm.type) + '" title="' + esc(pm.desc) + '">' +
            '<code>' + esc(pm.type) + '</code><span>' + esc(pm.title.split(' ').slice(1).join(' ') || pm.title) + '</span></button>';
        }).join('') + '</div></div>';
    }

    // 处理器拼图列表
    var basePath = useExpert ? ('spec.per_expert.' + state.activeExpert) : 'spec.process';
    html += '<div class="rcp-proc-list">' + procs.map(function (p, i) {
      var meta = procMeta(p.type);
      var key = basePath + '.' + i;
      var collapsed = !!state.collapsed[key];
      var summary = p.qconfig ? formatQConfigBadge(p.qconfig) : (p.type === 'group' ? (p.configs || []).length + ' 项' : meta.phaseLabel);
      return '<article class="rcp-block' + (collapsed ? ' collapsed' : '') + '" id="proc-card-' + i + '" data-phase="' + esc(meta.phase) + '">' +
        '<div class="rcp-block-head" title="' + esc(meta.desc) + '">' +
          '<span class="rcp-block-idx">#' + (i + 1) + '</span>' +
          '<div class="rcp-block-title"><b>' + esc(p.type) + '</b><span>' + esc(summary) + '</span></div>' +
          '<div class="rcp-block-actions">' +
            '<button type="button" class="rcp-mini-btn" data-pmove="' + i + '" data-dir="-1"' + (i === 0 ? ' disabled' : '') + ' title="上移">↑</button>' +
            '<button type="button" class="rcp-mini-btn" data-pmove="' + i + '" data-dir="1"' + (i === procs.length - 1 ? ' disabled' : '') + ' title="下移">↓</button>' +
            '<button type="button" class="rcp-mini-btn" data-pdup="' + i + '" title="复制">复制</button>' +
            '<button type="button" class="rcp-mini-btn" data-pcol="' + esc(key) + '">' + (collapsed ? '展开' : '收起') + '</button>' +
            '<button type="button" class="rcp-mini-btn danger" data-pdel-proc="' + i + '">删除</button>' +
          '</div>' +
        '</div>' +
        '<div class="rcp-block-body">' +
          renderProcessorFields(p, key) +
        '</div>' +
      '</article>';
    }).join('') + '</div>';

    host.innerHTML = html;
  }

  /* ---------------- 拼图块 D：保存格式 ---------------- */
  var SAVER_SHORT_DESC = {
    ascendv1_saver: 'MindIE-LLM / vLLM-Ascend',
    mindie_format_saver: 'MindIE-SD 扩散生成',
    compressed_tensors: '开源标准 safetensors'
  };

  function renderSaveModule() {
    var host = el('pzSaveBody');
    if (!host) return;
    var saves = state.recipe.spec.save || [];
    var sv = saves[0] || { type: 'ascendv1_saver', part_file_size: 4 };
    var html = '<div class="rcp-field"><span class="rcp-lab">格式 <code>spec.save[0].type</code></span>' +
      '<div class="rcp-seg-cards">' + SCHEMA.savers.map(function (s) {
        var on = sv.type === s.id;
        return '<button type="button" class="rcp-seg-card" data-saver="' + esc(s.id) + '" aria-pressed="' + on + '" title="' + esc(s.desc) + '">' +
          '<b>' + esc(s.id) + '</b><span>' + esc(SAVER_SHORT_DESC[s.id] || s.desc) + '</span></button>';
      }).join('') + '</div></div>' +
      '<div class="rcp-grid-2">' +
        '<div class="rcp-field"><label for="savePartSize">分片 <code>part_file_size</code> (GB, 0=不切)</label>' +
          '<input id="savePartSize" type="number" min="0" max="64" step="1" value="' + esc(sv.part_file_size != null ? sv.part_file_size : 4) + '"></div>' +
        '<div class="rcp-field"><label for="cliModelType">CLI <code>--model_type</code></label>' +
          '<input id="cliModelType" type="text" value="' + esc(state.targetModelType) + '" placeholder="Qwen3-32B"></div>' +
      '</div>';
    host.innerHTML = html;
  }

  /* ---------------- 路径读写工具 ---------------- */
  function getByPath(root, pathStr) {
    var parts = pathStr.split('.');
    var cur = root;
    for (var i = 0; i < parts.length; i++) {
      if (cur == null) return undefined;
      var k = parts[i];
      cur = cur[/^\d+$/.test(k) ? Number(k) : k];
    }
    return cur;
  }
  function setByPath(root, pathStr, val) {
    var parts = pathStr.split('.');
    var cur = root;
    for (var i = 0; i < parts.length - 1; i++) {
      var k = /^\d+$/.test(parts[i]) ? Number(parts[i]) : parts[i];
      if (cur[k] == null) cur[k] = /^\d+$/.test(parts[i + 1]) ? [] : {};
      cur = cur[k];
    }
    var last = /^\d+$/.test(parts[parts.length - 1]) ? Number(parts[parts.length - 1]) : parts[parts.length - 1];
    cur[last] = val;
  }
  function delByPath(root, pathStr) {
    var parts = pathStr.split('.');
    var cur = root;
    for (var i = 0; i < parts.length - 1; i++) {
      if (cur == null) return;
      cur = cur[/^\d+$/.test(parts[i]) ? Number(parts[i]) : parts[i]];
    }
    if (cur && typeof cur === 'object') {
      delete cur[parts[parts.length - 1]];
    }
  }

  /* ---------------- 校验器 ---------------- */
  function validateRecipe() {
    var issues = [];
    var r = state.recipe;
    var spec = r.spec || {};
    var procs = activeProcessList();

    if (!procs.length) {
      issues.push({ level: 'err', title: '缺少处理器', msg: '当前流水线 process 为空，请至少添加一个量化或分析处理器。' });
    }
    if (!Array.isArray(spec.save) || !spec.save.length) {
      issues.push({ level: 'err', title: '缺少保存格式', msg: 'spec.save 为空，模型量化后将无法导出落盘文件。' });
    }

    // 顺序检查
    var seenQuant = false;
    var suppressors = ['quarot', 'online_quarot', 'adapt_rotation', 'iter_smooth', 'flex_smooth_quant', 'flex_awq_ssz', 'smooth_quant', 'awq', 'oasq', 'kv_smooth'];
    var quantizers = ['linear_quant', 'autoround_quant', 'trainable_linear_quant', 'flatquant', 'group'];
    procs.forEach(function (p, i) {
      if (quantizers.indexOf(p.type) >= 0) seenQuant = true;
      if (seenQuant && suppressors.indexOf(p.type) >= 0) {
        issues.push({ level: 'warn', title: '执行顺序提醒', msg: '#' + (i + 1) + ' ' + p.type + ' 位于量化处理器之后；旋转或离群值平滑通常应在线性层量化之前执行。' });
      }
      if (p.type === 'fa3_quant' && p.qconfig && p.details) {
        issues.push({ level: 'err', title: 'FA3 互斥约束', msg: '#' + (i + 1) + ' fa3_quant 同时存在 qconfig 与 details，schema 校验将报错。' });
      }
      if (p.type === 'linear_quant') {
        if (p.qconfig && p.qconfig.act && !isQuantizerRegistered('act', p.qconfig.act)) {
          issues.push({ level: 'warn', title: '非标准激活 QConfig', msg: '#' + (i + 1) + ' linear_quant 的 act (' + p.qconfig.act.dtype + '/' + p.qconfig.act.scope + '/' + p.qconfig.act.method + ') 未在内置标准组合表中出现。' });
        }
        if (p.qconfig && p.qconfig.weight && !isQuantizerRegistered('weight', p.qconfig.weight)) {
          issues.push({ level: 'warn', title: '非标准权重 QConfig', msg: '#' + (i + 1) + ' linear_quant 的 weight (' + p.qconfig.weight.dtype + '/' + p.qconfig.weight.scope + '/' + p.qconfig.weight.method + ') 未在内置标准组合表中出现。' });
        }
        if (Array.isArray(p.include) && p.include.length === 0) {
          issues.push({ level: 'warn', title: '匹配范围为空', msg: '#' + (i + 1) + ' linear_quant 的 include 为空数组 []，将不会匹配任何线性层。' });
        }
      }
      if (p.type === 'group' && (!Array.isArray(p.configs) || !p.configs.length)) {
        issues.push({ level: 'warn', title: '空容器', msg: '#' + (i + 1) + ' group 容器内没有任何子处理器。' });
      }
    });

    // 协议约束检查
    if (r.apiversion === 'multimodal_sd_modelslim_v1') {
      if (spec.runner && spec.runner !== 'layer_wise') {
        issues.push({ level: 'warn', title: 'SD Runner 回退', msg: 'multimodal_sd_modelslim_v1 当前仅支持 layer_wise，设置 ' + spec.runner + ' 会在运行时回退。' });
      }
      var hasAdapt = procs.some(function (p) { return p.type === 'adapt_rotation'; }) ||
        (Array.isArray(spec.prior) && spec.prior.some(function (st) { return (st.process || []).some(function (p) { return p.type === 'adapt_rotation'; }); }));
      if (hasAdapt) {
        issues.push({ level: 'err', title: 'SD 协议禁用项', msg: 'multimodal_sd_modelslim_v1 不支持 adapt_rotation 处理器。' });
      }
      if (spec.save && spec.save[0] && spec.save[0].type === 'compressed_tensors') {
        issues.push({ level: 'warn', title: '保存器提示', msg: 'SD 多模态生成模型通常使用 mindie_format_saver 导出供 MindIE-SD 加载。' });
      }
    }

    if (r.apiversion === 'multimodal_vlm_modelslim_v1') {
      var ds = spec.dataset || 'mix_calib.jsonl';
      if (/\.jsonl$/.test(ds) && ds === 'mix_calib.jsonl') {
        issues.push({ level: 'warn', title: 'VLM 校准提示', msg: 'VLM 协议建议选用图文对目录（如 calibImages）或 VLM 文本集（qwen3_cot_vlm_text）。' });
      }
    }

    if (!issues.length) {
      issues.push({ level: 'ok', title: '结构校验通过', msg: '协议字段、处理器顺序与量化器组合符合 msModelSlim 规范，可直接导出使用。' });
    }
    return issues;
  }

  /* ---------------- 显存 / 性能收益估算 ---------------- */
  function dtypeBits(dtype) {
    if (!dtype || dtype === 'float') return 16;
    if (/8/.test(dtype)) return 8;
    if (/4/.test(dtype)) return 4;
    return 16;
  }

  function collectRecipeProcessors(recipe) {
    var out = [];
    function visitList(list) {
      if (!Array.isArray(list)) return;
      list.forEach(function (p) {
        if (!p || typeof p !== 'object') return;
        if (Array.isArray(p.configs)) visitList(p.configs);
        out.push(p);
      });
    }
    var spec = recipe && recipe.spec;
    if (!spec) return out;
    visitList(spec.process);
    if (spec.per_expert && typeof spec.per_expert === 'object') {
      Object.keys(spec.per_expert).forEach(function (k) { visitList(spec.per_expert[k]); });
    }
    return out;
  }

  function includeIsEmpty(owner) {
    return !!(owner && Array.isArray(owner.include) && owner.include.length === 0);
  }

  function hasFullCoverage(owner) {
    var includes = owner && Array.isArray(owner.include) ? owner.include : null;
    var excludes = owner && Array.isArray(owner.exclude) ? owner.exclude : [];
    if (includes && includes.length === 0) return false;
    var universal = !includes || includes.indexOf('*') >= 0;
    return universal && excludes.length === 0;
  }

  function summarizeBitItems(items) {
    var quantized = items.filter(function (x) { return x.bits < 16; });
    if (!quantized.length) return null;
    var minBits = Math.min.apply(Math, quantized.map(function (x) { return x.bits; }));
    var maxBits = Math.max.apply(Math, quantized.map(function (x) { return x.bits; }));
    var minRatio = minBits / 16;
    var maxRatio = maxBits / 16;
    var seen = {};
    var examples = [];
    quantized.forEach(function (x) {
      var label = x.label + (x.scope ? '/' + x.scope : '');
      var key = x.source + '|' + label;
      if (seen[key] || examples.length >= 3) return;
      seen[key] = true;
      examples.push({ source: x.source, label: label });
    });
    return {
      minBits: minBits,
      maxBits: maxBits,
      minRatio: minRatio,
      maxRatio: maxRatio,
      exact: minBits === maxBits,
      saveLo: Math.round((1 - maxRatio) * 100),
      saveHi: Math.round((1 - minRatio) * 100),
      fullCoverage: quantized.every(function (x) { return x.fullCoverage !== false; }),
      examples: examples
    };
  }

  function pushQConfigBits(p, qc, suffix, acc, coverageOwner) {
    var owner = coverageOwner || p;
    if (!qc || includeIsEmpty(owner)) return;
    var fullCoverage = hasFullCoverage(owner);
    if (qc.weight && qc.weight.dtype) {
      acc.weights.push({
        bits: dtypeBits(qc.weight.dtype),
        label: qc.weight.dtype,
        scope: qc.weight.scope,
        source: p.type + '.' + suffix + '.weight',
        fullCoverage: fullCoverage
      });
    }
    if (qc.act && qc.act.dtype && qc.act.dtype !== 'float') {
      acc.acts.push({
        bits: dtypeBits(qc.act.dtype),
        label: qc.act.dtype,
        scope: qc.act.scope,
        source: p.type + '.' + suffix + '.act',
        fullCoverage: fullCoverage
      });
    }
  }

  function estimateBenefits(recipe) {
    var acc = { weights: [], acts: [], cache: [], fa: [], sparse: [] };
    var quantTypes = ['linear_quant', 'autoround_quant', 'trainable_linear_quant', 'flatquant'];
    collectRecipeProcessors(recipe).forEach(function (p) {
      if (includeIsEmpty(p)) return;
      var pCoverage = hasFullCoverage(p);
      if (quantTypes.indexOf(p.type) >= 0) {
        pushQConfigBits(p, p.qconfig, 'qconfig', acc);
        if (p.weight_qconfig) pushQConfigBits(p, { weight: p.weight_qconfig }, 'weight_qconfig', acc);
        if (Array.isArray(p.strategies)) {
          p.strategies.forEach(function (st, si) {
            pushQConfigBits(p, st && st.qconfig, 'strategies.' + si + '.qconfig', acc, st || p);
          });
        }
        if (p.type === 'flatquant') {
          if (p.w_bits) acc.weights.push({ bits: Number(p.w_bits), label: 'int' + p.w_bits, scope: '', source: 'flatquant.w_bits', fullCoverage: pCoverage });
          if (p.a_bits) acc.acts.push({ bits: Number(p.a_bits), label: 'int' + p.a_bits, scope: '', source: 'flatquant.a_bits', fullCoverage: pCoverage });
        }
      }
      if (p.type === 'dynamic_cache' && p.qconfig && p.qconfig.dtype) {
        acc.cache.push({ bits: dtypeBits(p.qconfig.dtype), label: p.qconfig.dtype, scope: p.qconfig.scope, source: 'dynamic_cache.qconfig', fullCoverage: pCoverage });
      }
      if (p.type === 'fa3_quant') {
        if (p.qconfig && p.qconfig.dtype) {
          acc.fa.push({ bits: dtypeBits(p.qconfig.dtype), label: p.qconfig.dtype, scope: p.qconfig.scope, source: 'fa3_quant.qconfig', fullCoverage: pCoverage });
        }
        if (p.details && typeof p.details === 'object') {
          ['fa_q', 'fa_k', 'fa_v'].forEach(function (k) {
            var q = p.details[k];
            if (q && q.dtype) acc.fa.push({ bits: dtypeBits(q.dtype), label: q.dtype, scope: q.scope, source: 'fa3_quant.details.' + k, fullCoverage: pCoverage });
          });
        }
      }
      if (p.type === 'float_sparse') {
        acc.sparse.push(Number(p.sparse_ratio != null ? p.sparse_ratio : 0.4));
      }
    });
    return {
      weight: summarizeBitItems(acc.weights),
      act: summarizeBitItems(acc.acts),
      cache: summarizeBitItems(acc.cache),
      fa: summarizeBitItems(acc.fa),
      sparseRatio: acc.sparse.length ? Math.max.apply(Math, acc.sparse) : 0
    };
  }

  function savingText(sum) {
    if (!sum) return '—';
    return sum.saveLo === sum.saveHi ? '↓' + sum.saveLo + '%' : '↓' + sum.saveLo + '–' + sum.saveHi + '%';
  }

  function ratioText(sum) {
    if (!sum) return '100%';
    var lo = Math.round(sum.minRatio * 100);
    var hi = Math.round(sum.maxRatio * 100);
    return lo === hi ? hi + '%' : lo + '–' + hi + '%';
  }

  function bitRangeText(sum) {
    if (!sum) return 'FP16';
    return sum.exact ? ('W' + sum.minBits) : ('W' + sum.minBits + '–W' + sum.maxBits);
  }

  function gbValue(n) {
    var v = n >= 100 ? Math.round(n) : n >= 10 ? Math.round(n * 10) / 10 : Math.round(n * 100) / 100;
    return String(v).replace(/\.0$/, '');
  }

  function inferBenefitParamsB() {
    var text = state.targetModelType || '';
    var m = text.match(/(\d+(?:\.\d+)?)\s*B\b/i);
    return m ? Number(m[1]) : null;
  }

  function perfScore(bits) {
    if (bits == null || bits >= 16) return 1;
    if (bits <= 4) return 5;
    if (bits <= 8) return 4;
    return 2;
  }

  function buildPerfRows(est) {
    var wBits = est.weight ? est.weight.minBits : null;
    var aBits = est.act ? est.act.minBits : null;
    var faBits = est.fa ? est.fa.minBits : null;
    var kvBits = est.cache ? est.cache.minBits : null;
    return [
      {
        label: 'Decode 带宽',
        score: perfScore(wBits),
        text: est.weight ? bitRangeText(est.weight) + ' 降低权重读取流量' : '权重仍按 FP16 读取'
      },
      {
        label: 'Prefill 计算',
        score: perfScore(aBits),
        text: est.act ? '激活进入低比特 GEMM 路径' : '激活保持浮点，计算收益有限'
      },
      {
        label: 'Attention',
        score: perfScore(faBits),
        text: est.fa ? 'Q/K/V 使用低比特注意力' : '未配置 fa3_quant'
      },
      {
        label: '长上下文并发',
        score: perfScore(kvBits),
        text: est.cache ? 'KV Cache 占用 ' + ratioText(est.cache) + ' FP16' : '未配置 dynamic_cache'
      }
    ];
  }

  function renderPerfCell(row) {
    var dots = '';
    for (var i = 1; i <= 5; i++) dots += '<i class="' + (i <= row.score ? 'on' : '') + '"></i>';
    return '<div class="rcp-perf-cell"><span>' + esc(row.label) + '</span>' +
      '<div class="rcp-perf-dots" aria-label="收益潜力 ' + row.score + '/5">' + dots + '</div>' +
      '<small>' + esc(row.text) + '</small></div>';
  }

  function memoryMetricHtml(title, sum, emptyText, absText) {
    var ratioPct = sum ? Math.round(sum.maxRatio * 100) : 100;
    var scoped = !!(sum && sum.fullCoverage === false);
    var sub = sum ? (absText || ((scoped ? '覆盖层量化后约为 FP16 的 ' : '量化后约为 FP16 的 ') + ratioText(sum))) : emptyText;
    return '<div class="rcp-benefit-metric' + (sum ? '' : ' empty') + '">' +
      '<div class="rcp-benefit-metric-head"><span>' + esc(title) + '</span><b>' + esc(savingText(sum)) + '</b></div>' +
      '<div class="rcp-memory-bar"><i style="width:' + ratioPct + '%"></i></div>' +
      '<div class="rcp-memory-scale"><span>' + (scoped ? '覆盖层量化后 ' : '量化后 ') + esc(ratioText(sum)) + '</span><span>FP16 100%</span></div>' +
      '<small>' + esc(sub) + '</small></div>';
  }

  function renderBenefitPanel() {
    var host = el('benefitContent');
    if (!host || !state.recipe) return;
    var input = el('benefitParamsInput');
    var inferred = inferBenefitParamsB();
    if (input && !state.benefitParamsTouched) input.value = inferred == null ? '' : inferred;
    var params = state.benefitParamsTouched && state.benefitParamsB ? state.benefitParamsB : inferred;
    if (!params || params <= 0) params = null;

    var est = estimateBenefits(state.recipe);
    var fp16Gb = params ? params * 2 : null;
    var weightAbs = '';
    if (est.weight) {
      if (!est.weight.fullCoverage) {
        weightAbs = '仅统计 include/exclude 覆盖的量化层；整模型权重节省低于该比例';
      } else if (fp16Gb) {
        var lowGb = fp16Gb * est.weight.minRatio;
        var highGb = fp16Gb * est.weight.maxRatio;
        weightAbs = gbValue(fp16Gb) + ' GB → ' + (est.weight.exact ? gbValue(lowGb) : gbValue(lowGb) + '–' + gbValue(highGb)) + ' GB（仅权重）';
      } else {
        weightAbs = '模型规模未知，填写参数量后可换算 GB；当前仅显示比例';
      }
    }

    var perfRows = buildPerfRows(est);
    var links = [];
    if (est.weight && est.weight.examples.length) {
      links.push('<span class="rcp-benefit-link"><b>权重</b><code>' + esc(est.weight.examples[0].source + ' · ' + est.weight.examples[0].label) + '</code><em>' + esc(savingText(est.weight)) + '</em></span>');
    }
    if (est.cache && est.cache.examples.length) {
      links.push('<span class="rcp-benefit-link"><b>KV</b><code>' + esc(est.cache.examples[0].source + ' · ' + est.cache.examples[0].label) + '</code><em>' + esc(savingText(est.cache)) + '</em></span>');
    }
    if (est.act && est.act.examples.length) {
      links.push('<span class="rcp-benefit-link"><b>激活</b><code>' + esc(est.act.examples[0].source + ' · ' + est.act.examples[0].label) + '</code><em>Prefill 潜力</em></span>');
    }
    if (est.fa && est.fa.examples.length) {
      links.push('<span class="rcp-benefit-link"><b>FA3</b><code>' + esc(est.fa.examples[0].source + ' · ' + est.fa.examples[0].label) + '</code><em>Attention 潜力</em></span>');
    }
    if (est.sparseRatio) {
      links.push('<span class="rcp-benefit-link"><b>稀疏</b><code>float_sparse · ratio ' + esc(est.sparseRatio) + '</code><em>需内核支持</em></span>');
    }

    host.innerHTML =
      '<div class="rcp-benefit-grid">' +
        memoryMetricHtml(est.weight && est.weight.fullCoverage === false ? '量化层权重显存' : '权重显存', est.weight, '未配置线性权重量化', weightAbs) +
        memoryMetricHtml('KV Cache 显存', est.cache, '未启用 dynamic_cache；长上下文无缓存压缩收益') +
      '</div>' +
      '<div class="rcp-perf-title"><span>性能收益画像</span><em>结构潜力 · 非实测加速比</em></div>' +
      '<div class="rcp-perf-grid">' + perfRows.map(renderPerfCell).join('') + '</div>' +
      (links.length ? '<div class="rcp-benefit-links">' + links.join('') + '</div>' : '') +
      '<div class="rcp-benefit-note">位宽收益按 FP16 基线做理论换算；混合精度展示范围。实际吞吐/时延取决于硬件内核、batch、上下文长度与框架开销，需在目标环境 benchmark。<a href="benchmarks.html#b-eval">查看性能评测清单 →</a></div>';
  }

  function benefitCardText(recipe) {
    var est = estimateBenefits(recipe);
    var rows = buildPerfRows(est);
    var parts = [];
    if (est.weight) parts.push((est.weight.fullCoverage === false ? '局部权重' : '权重') + savingText(est.weight));
    if (est.cache) parts.push((est.cache.fullCoverage === false ? '局部KV' : 'KV') + savingText(est.cache));
    if (est.sparseRatio) parts.push('稀疏' + Math.round(est.sparseRatio * 100) + '%');
    parts.push('Decode ' + rows[0].score + '/5');
    return parts.join(' · ');
  }

  /* ---------------- YAML 序列化（支持可选锚点复用） ---------------- */
  function yamlScalar(v) {
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (typeof v === 'number') {
      if (v > 0 && v < 1e-4) return v.toExponential().replace('e-0', 'e-');
      return String(v);
    }
    var s = String(v);
    if (s === '') return '""';
    if (/^(true|false|null|yes|no|on|off|~)$/i.test(s) ||
      /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(s) ||
      /^[*&!%@`|>{\['"]/.test(s) ||
      /[:#,\[\]{}\n\r]/.test(s) ||
      /^\s|\s$/.test(s)) {
      return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r') + '"';
    }
    return s;
  }

  function isSimpleArray(arr) {
    return arr.length === 0 || (arr.length <= 4 && arr.every(function (x) {
      return x == null || typeof x !== 'object';
    }) && JSON.stringify(arr).length < 48);
  }

  function isInlineYamlValue(val, anchorsMap) {
    if (val === null || val === undefined || typeof val !== 'object') return true;
    if (!Array.isArray(val) && anchorsMap && anchorsMap[JSON.stringify(val)]) return true;
    if (Array.isArray(val)) {
      return !val.length || (isSimpleArray(val) && val.length <= 2 && JSON.stringify(val).length < 36);
    }
    return Object.keys(val).filter(function (k) { return val[k] !== undefined; }).length === 0;
  }

  function dumpYamlValue(val, indent, anchorsMap) {
    var pad = new Array(indent + 1).join('  ');
    if (val && typeof val === 'object' && !Array.isArray(val) && anchorsMap) {
      var sig = JSON.stringify(val);
      if (anchorsMap[sig]) {
        return '*' + anchorsMap[sig];
      }
    }
    if (val === null || val === undefined || typeof val !== 'object') {
      return yamlScalar(val);
    }
    if (Array.isArray(val)) {
      if (!val.length) return '[]';
      if (isSimpleArray(val) && val.length <= 2 && JSON.stringify(val).length < 36) {
        return '[' + val.map(yamlScalar).join(', ') + ']';
      }
      return val.map(function (item) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          var keys = Object.keys(item).filter(function (k) { return item[k] !== undefined; });
          if (!keys.length) return pad + '- {}';
          var firstK = keys[0];
          var firstV = dumpYamlValue(item[firstK], indent + 2, anchorsMap);
          var firstLine = isInlineYamlValue(item[firstK], anchorsMap)
            ? (pad + '- ' + firstK + ': ' + firstV)
            : (pad + '- ' + firstK + ':\n' + firstV);
          var rest = keys.slice(1).map(function (k) {
            var sub = dumpYamlValue(item[k], indent + 2, anchorsMap);
            return isInlineYamlValue(item[k], anchorsMap)
              ? (pad + '  ' + k + ': ' + sub)
              : (pad + '  ' + k + ':\n' + sub);
          });
          return [firstLine].concat(rest).join('\n');
        }
        var sv = dumpYamlValue(item, indent + 1, anchorsMap);
        return isInlineYamlValue(item, anchorsMap)
          ? (pad + '- ' + sv)
          : (pad + '-\n' + sv);
      }).join('\n');
    }
    var keys = Object.keys(val).filter(function (k) { return val[k] !== undefined; });
    if (!keys.length) return '{}';
    return keys.map(function (k) {
      var v = val[k];
      var dumped = dumpYamlValue(v, indent + 1, anchorsMap);
      if (isInlineYamlValue(v, anchorsMap)) {
        return pad + k + ': ' + dumped;
      }
      return pad + k + ':\n' + dumped;
    }).join('\n');
  }

  function collectQConfigAnchors(recipe) {
    var counts = {};
    var objs = {};
    function visit(node) {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(visit); return; }
      if (node.qconfig && typeof node.qconfig === 'object' && (node.qconfig.act || node.qconfig.weight)) {
        var s = JSON.stringify(node.qconfig);
        counts[s] = (counts[s] || 0) + 1;
        objs[s] = node.qconfig;
      }
      Object.keys(node).forEach(function (k) {
        if (k !== 'qconfig') visit(node[k]);
      });
    }
    visit(recipe.spec);

    var anchorsBySig = {};
    var anchorList = [];
    var usedNames = {};
    Object.keys(counts).forEach(function (sig) {
      var q = objs[sig];
      var w = (q.weight && q.weight.dtype) || 'fp';
      var a = (q.act && q.act.dtype && q.act.dtype !== 'float') ? q.act.dtype : 'fp16';
      var wb = /4/.test(w) ? '4' : /8/.test(w) ? '8' : '16';
      var ab = /4/.test(a) ? '4' : /8/.test(a) ? '8' : '16';
      var suffix = (/mxfp/.test(w) || /mxfp/.test(a)) ? '_mxfp'
        : (q.act && q.act.scope === 'per_tensor') ? '_static'
        : (q.act && q.act.scope === 'pd_mix') ? '_pdmix'
        : '_dynamic';
      var base = 'default_w' + wb + 'a' + ab + suffix;
      var name = base;
      var n = 2;
      while (usedNames[name]) { name = base + '_' + (n++); }
      usedNames[name] = true;
      anchorsBySig[sig] = name;
      anchorList.push({ name: name, obj: q });
    });
    return { map: anchorsBySig, list: anchorList };
  }

  function serializeYaml() {
    var r = state.recipe;
    var lines = [];
    if (state.includeComments) {
      lines.push('# 由大模型量化知识库「量化配方拼图」生成 · 参考 Ascend/msmodelslim');
    }
    lines.push('apiversion: ' + yamlScalar(r.apiversion || 'modelslim_v1'));

    if (state.includeMetadata && r.metadata) {
      lines.push('');
      if (state.includeComments) lines.push('# 元数据与最佳实践标签（可选）');
      lines.push('metadata:');
      lines.push(dumpYamlValue(r.metadata, 1, null));
    }

    var anchors = state.useAnchors ? collectQConfigAnchors(r) : { map: {}, list: [] };
    if (anchors.list.length) {
      lines.push('');
      if (state.includeComments) lines.push('# 复用 QConfig 锚点定义');
      anchors.list.forEach(function (item) {
        lines.push(item.name + ': &' + item.name);
        lines.push(dumpYamlValue(item.obj, 1, null));
      });
    }

    lines.push('');
    if (state.includeComments) lines.push('# 量化任务规格：调度、流水线处理器、校准集与保存格式');
    lines.push('spec:');
    var specOrder = {};
    var s = r.spec || {};
    if (s.runner) specOrder.runner = s.runner;
    if (Array.isArray(s.prior) && s.prior.length) specOrder.prior = s.prior;
    specOrder.process = s.process || [];
    if (s.per_expert && Object.keys(s.per_expert).length) specOrder.per_expert = s.per_expert;
    if (s.dataset) specOrder.dataset = s.dataset;
    if (r.apiversion === 'multimodal_vlm_modelslim_v1' && s.default_text) specOrder.default_text = s.default_text;
    if (r.apiversion === 'multimodal_sd_modelslim_v1' && s.multimodal_sd_config) specOrder.multimodal_sd_config = s.multimodal_sd_config;
    if (Array.isArray(s.save) && s.save.length) specOrder.save = s.save;

    lines.push(dumpYamlValue(specOrder, 1, anchors.map));
    return lines.join('\n') + '\n';
  }

  function highlightYaml(src) {
    return src.split('\n').map(function (line) {
      var out = esc(line);
      if (/^\s*#/.test(line)) return '<span class="tok-com">' + out + '</span>';
      out = out.replace(/^(\s*(?:-\s+)?)([\w.\-]+)(\s*:)(.*)$/, function (_, pre, k, col, rest) {
        var r = rest
          .replace(/(&amp;[\w\-]+|\*[\w\-]+)/g, '<span class="tok-anchor">$1</span>')
          .replace(/(&quot;[^&]*?&quot;)/g, '<span class="tok-str">$1</span>')
          .replace(/(^|\s)(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)(?=$|\s)/gi, '$1<span class="tok-num">$2</span>')
          .replace(/(^|\s)(true|false|null)(?=$|\s)/gi, '$1<span class="tok-fn">$2</span>');
        return pre + '<span class="tok-key">' + k + '</span>' + col + r;
      });
      if (/^\s*-\s+[^:]/.test(line)) {
        out = out.replace(/^(\s*-\s+)(.*)$/, function (_, pre, val) {
          return pre + val.replace(/(&quot;[^&]*?&quot;)/g, '<span class="tok-str">$1</span>');
        });
      }
      return out;
    }).join('\n');
  }

  function updateOutput() {
    renderBenefitPanel();
    var yamlText = serializeYaml();
    var codeEl = el('yamlPreviewCode');
    if (codeEl) {
      codeEl.innerHTML = highlightYaml(yamlText);
    }
    var fnameEl = el('yamlFilename');
    var cfgId = (state.recipe.metadata && state.recipe.metadata.config_id) || 'quant_recipe';
    var safeFile = cfgId.replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') || 'quant_recipe';
    if (fnameEl) fnameEl.textContent = safeFile + '.yaml';

    var cliEl = el('cliPreviewCode');
    if (cliEl) {
      var mt = state.targetModelType || 'Qwen3-32B';
      var cli = 'msmodelslim quant \\\n' +
        '  --model_path ./weights/' + mt + ' \\\n' +
        '  --save_path ./output/' + safeFile + ' \\\n' +
        '  --model_type ' + mt + ' \\\n' +
        '  --config ./' + safeFile + '.yaml \\\n' +
        '  --device npu \\\n' +
        '  --trust_remote_code true';
      cliEl.textContent = cli;
    }

    // 校验状态胶囊（仅在有错误/提示或手动点击展开时显示详情）
    var issues = validateRecipe();
    var errs = issues.filter(function (x) { return x.level === 'err'; });
    var warns = issues.filter(function (x) { return x.level === 'warn'; });
    var statusPill = el('rcpStatusPill');
    var checksHost = el('rcpChecks');
    if (statusPill) {
      if (errs.length) {
        statusPill.className = 'rcp-status-pill err';
        statusPill.textContent = '✕ ' + errs.length + ' 项错误';
      } else if (warns.length) {
        statusPill.className = 'rcp-status-pill warn';
        statusPill.textContent = '⚠ ' + warns.length + ' 项提示';
      } else {
        statusPill.className = 'rcp-status-pill ok';
        statusPill.textContent = '✓ 校验通过';
      }
      var hasAlert = errs.length > 0 || warns.length > 0;
      var showChecks = state.checksExpanded === null ? hasAlert : state.checksExpanded;
      statusPill.setAttribute('aria-expanded', showChecks ? 'true' : 'false');
      if (checksHost) {
        checksHost.hidden = !showChecks;
        checksHost.innerHTML = issues.map(function (it) {
          return '<div class="rcp-check-item ' + it.level + '"><b>' + esc(it.title) + '</b><span>' + esc(it.msg) + '</span></div>';
        }).join('');
      }
    }
  }

  function renderAll() {
    renderPresets();
    renderHeaderModule();
    renderRuntimeModule();
    renderProcessModule();
    renderSaveModule();
    updateOutput();
  }

  /* ---------------- 事件绑定（委托） ---------------- */
  function bindEvents() {
    var root = el('recipeApp');
    if (!root) return;

    // 折叠式存量配方抽屉
    var togglePresetBtn = el('togglePresetDrawer');
    if (togglePresetBtn) togglePresetBtn.addEventListener('click', function () {
      state.presetsOpen = !state.presetsOpen;
      renderPresets();
    });
    var presetCats = el('presetCats');
    if (presetCats) presetCats.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-pcat]');
      if (!btn) return;
      state.presetCategory = btn.getAttribute('data-pcat');
      renderPresets();
    });
    var presetQ = el('presetQ');
    if (presetQ) presetQ.addEventListener('input', function () {
      state.presetQuery = presetQ.value;
      renderPresets();
    });
    var presetGrid = el('presetGrid');
    if (presetGrid) presetGrid.addEventListener('click', function (e) {
      var card = e.target.closest('[data-pid]');
      if (!card) return;
      state.presetsOpen = false;
      loadPreset(card.getAttribute('data-pid'));
    });
    var resetBtn = el('resetBlankBtn');
    if (resetBtn) resetBtn.addEventListener('click', resetBlank);

    var benefitPanel = el('benefitPanel');
    if (benefitPanel) {
      benefitPanel.addEventListener('input', function (e) {
        if (e.target.id !== 'benefitParamsInput') return;
        state.benefitParamsTouched = true;
        state.benefitParamsB = Number(e.target.value || 0);
        renderBenefitPanel();
      });
    }

    // 模块 A：协议 & 元数据
    var hdr = el('pzHeaderBody');
    if (hdr) {
      hdr.addEventListener('toggle', function (e) {
        if (e.target && e.target.id === 'metaDetails') state.metaExpanded = e.target.open;
      }, true);
      hdr.addEventListener('click', function (e) {
        var apiBtn = e.target.closest('[data-api]');
        if (apiBtn) {
          var nextApi = apiBtn.getAttribute('data-api');
          state.recipe.apiversion = nextApi;
          if (nextApi === 'multimodal_sd_modelslim_v1') {
            if (!state.recipe.spec.runner || state.recipe.spec.runner === 'auto') state.recipe.spec.runner = 'layer_wise';
            if (!state.recipe.spec.multimodal_sd_config) {
              state.recipe.spec.multimodal_sd_config = { dump_config: { enable_dump: true, capture_mode: 'args', dump_data_dir: '' } };
            }
            if (state.recipe.spec.save && state.recipe.spec.save[0] && state.recipe.spec.save[0].type === 'ascendv1_saver') {
              state.recipe.spec.save[0] = { type: 'mindie_format_saver', part_file_size: 0 };
            }
          } else {
            if (state.recipe.spec.save && state.recipe.spec.save[0] && state.recipe.spec.save[0].type === 'mindie_format_saver') {
              state.recipe.spec.save[0] = { type: 'ascendv1_saver', part_file_size: 4 };
            }
            if (nextApi === 'multimodal_vlm_modelslim_v1' && !state.recipe.spec.default_text) {
              state.recipe.spec.default_text = 'Describe this image in detail.';
            }
          }
          renderAll();
          return;
        }
        if (e.target.id === 'inferLabelBtn') { inferLabelsFromRecipe(); return; }
        var delM = e.target.closest('[data-del-model]');
        if (delM) {
          state.recipe.metadata.verified_model_types.splice(Number(delM.getAttribute('data-del-model')), 1);
          renderHeaderModule(); updateOutput(); return;
        }
        if (e.target.id === 'addModelBtn') {
          var inp = el('addModelInput');
          var v = inp && inp.value.trim();
          if (v) {
            if (!Array.isArray(state.recipe.metadata.verified_model_types)) state.recipe.metadata.verified_model_types = [];
            state.recipe.metadata.verified_model_types.push(v);
            state.targetModelType = v;
            renderHeaderModule(); renderSaveModule(); updateOutput();
          }
          return;
        }
        var delT = e.target.closest('[data-del-tag]');
        if (delT) {
          var mk = delT.getAttribute('data-del-tag');
          var idx = Number(delT.getAttribute('data-del-tag-i'));
          state.recipe.metadata.verified_tags[mk].splice(idx, 1);
          if (!state.recipe.metadata.verified_tags[mk].length) delete state.recipe.metadata.verified_tags[mk];
          renderHeaderModule(); updateOutput(); return;
        }
        if (e.target.id === 'addTagBtn') {
          var tm = (el('tagModelIn').value || '').trim() || state.targetModelType || 'Qwen3-32B';
          var te = el('tagEngSel').value;
          var th = el('tagHwSel').value;
          if (!state.recipe.metadata.verified_tags) state.recipe.metadata.verified_tags = {};
          if (!Array.isArray(state.recipe.metadata.verified_tags[tm])) state.recipe.metadata.verified_tags[tm] = [];
          state.recipe.metadata.verified_tags[tm].push([te, th]);
          renderHeaderModule(); updateOutput(); return;
        }
      });
      hdr.addEventListener('change', function (e) {
        if (e.target.id === 'toggleMetadata') {
          state.includeMetadata = e.target.checked;
          renderHeaderModule(); updateOutput(); return;
        }
        var lb = e.target.getAttribute('data-lbl-bool');
        if (lb) {
          if (!state.recipe.metadata.label) state.recipe.metadata.label = {};
          if (e.target.checked) state.recipe.metadata.label[lb] = true;
          else if (lb === 'fa_quant') { delete state.recipe.metadata.label.fa_quant; delete state.recipe.metadata.label.fa_bit; }
          else state.recipe.metadata.label[lb] = false;
          renderHeaderModule(); updateOutput();
        }
      });
      hdr.addEventListener('input', function (e) {
        var mk = e.target.getAttribute('data-meta');
        if (mk) {
          state.recipe.metadata[mk] = mk === 'score' ? Number(e.target.value || 0) : e.target.value;
          updateOutput(); return;
        }
        var lk = e.target.getAttribute('data-lbl');
        if (lk) {
          if (!state.recipe.metadata.label) state.recipe.metadata.label = {};
          state.recipe.metadata.label[lk] = Number(e.target.value || 0);
          updateOutput();
        }
      });
    }

    // 模块 B：Runner / Dataset / Prior / SD
    var rt = el('pzRuntimeBody');
    if (rt) {
      rt.addEventListener('change', function (e) {
        var id = e.target.id;
        if (id === 'specRunner') { state.recipe.spec.runner = e.target.value; updateOutput(); }
        else if (id === 'specDatasetSel') {
          if (e.target.value !== '__custom__') {
            state.recipe.spec.dataset = e.target.value;
            var txt = el('specDatasetText');
            if (txt) txt.value = e.target.value;
          }
          updateOutput();
        } else if (id === 'sdEnableDump') {
          state.recipe.spec.multimodal_sd_config.dump_config.enable_dump = e.target.checked;
          updateOutput();
        } else if (id === 'togglePrior') {
          if (e.target.checked) {
            state.recipe.spec.prior = [{ process: [{ type: 'adapt_rotation', stage: 1, steps: 20, quant_dtype: 'int4', layer_type: ['up_proj'] }] }];
          } else {
            delete state.recipe.spec.prior;
          }
          renderRuntimeModule(); updateOutput();
        } else if (id === 'priorDtype') {
          state.recipe.spec.prior[0].process[0].quant_dtype = e.target.value;
          updateOutput();
        }
      });
      rt.addEventListener('input', function (e) {
        var id = e.target.id;
        if (id === 'specDatasetText') {
          state.recipe.spec.dataset = e.target.value.trim();
          updateOutput();
        } else if (id === 'specDefaultText') {
          state.recipe.spec.default_text = e.target.value;
          updateOutput();
        } else if (id === 'sdCaptureMode') {
          state.recipe.spec.multimodal_sd_config.dump_config.capture_mode = e.target.value;
          updateOutput();
        } else if (id === 'sdDumpDir') {
          state.recipe.spec.multimodal_sd_config.dump_config.dump_data_dir = e.target.value;
          updateOutput();
        } else if (id === 'sdInfJson') {
          var errEl = el('sdInfErr');
          var raw = e.target.value.trim();
          if (!raw) {
            delete state.recipe.spec.multimodal_sd_config.inference_config;
            delete state.recipe.spec.multimodal_sd_config.model_config;
            if (errEl) errEl.textContent = '留空则省略 inference_config。';
            updateOutput();
          } else {
            try {
              var parsed = JSON.parse(raw);
              delete state.recipe.spec.multimodal_sd_config.model_config;
              state.recipe.spec.multimodal_sd_config.inference_config = parsed;
              if (errEl) errEl.textContent = 'JSON 格式有效。';
              updateOutput();
            } catch (err) {
              if (errEl) errEl.textContent = 'JSON 解析错误：' + err.message;
            }
          }
        } else if (id === 'priorSteps') {
          state.recipe.spec.prior[0].process[0].steps = Number(e.target.value || 20);
          updateOutput();
        } else if (id === 'priorBlock') {
          state.recipe.spec.prior[0].process[0].block_size = Number(e.target.value || -1);
          updateOutput();
        } else if (id === 'priorLayers') {
          state.recipe.spec.prior[0].process[0].layer_type = e.target.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
          updateOutput();
        }
      });
    }

    // 模块 C：处理器流水线拼图
    var proc = el('pzProcessBody');
    if (proc) {
      proc.addEventListener('click', function (e) {
        var procs = activeProcessList();
        var t = e.target;

        var ptab = t.closest('[data-ptab]');
        if (ptab) { state.palettePhase = ptab.getAttribute('data-ptab'); renderProcessModule(); return; }

        if (t.id === 'togglePaletteBtn') {
          state.paletteOpen = !state.paletteOpen;
          renderProcessModule();
          return;
        }

        var addProc = t.closest('[data-add-proc]');
        if (addProc) {
          var meta = procMeta(addProc.getAttribute('data-add-proc'));
          procs.push(clone(meta.defaults));
          renderProcessModule(); updateOutput();
          var card = el('proc-card-' + (procs.length - 1));
          if (card) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          return;
        }

        var focusBtn = t.closest('[data-focus-proc]');
        if (focusBtn) {
          var fi = Number(focusBtn.getAttribute('data-focus-proc'));
          var fc = el('proc-card-' + fi);
          if (fc) { fc.classList.remove('collapsed'); fc.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
          return;
        }

        var moveBtn = t.closest('[data-pmove]');
        if (moveBtn) {
          var mi = Number(moveBtn.getAttribute('data-pmove'));
          var dir = Number(moveBtn.getAttribute('data-dir'));
          var targetIdx = mi + dir;
          if (targetIdx >= 0 && targetIdx < procs.length) {
            var tmp = procs[mi]; procs[mi] = procs[targetIdx]; procs[targetIdx] = tmp;
            renderProcessModule(); updateOutput();
          }
          return;
        }

        var dupBtn = t.closest('[data-pdup]');
        if (dupBtn) {
          var di = Number(dupBtn.getAttribute('data-pdup'));
          procs.splice(di + 1, 0, clone(procs[di]));
          renderProcessModule(); updateOutput(); return;
        }

        var colBtn = t.closest('[data-pcol]');
        if (colBtn) {
          var ck = colBtn.getAttribute('data-pcol');
          state.collapsed[ck] = !state.collapsed[ck];
          renderProcessModule(); return;
        }

        var delProcBtn = t.closest('[data-pdel-proc]');
        if (delProcBtn) {
          procs.splice(Number(delProcBtn.getAttribute('data-pdel-proc')), 1);
          renderProcessModule(); updateOutput(); return;
        }

        // 快捷 QConfig 预设
        var qpBtn = t.closest('[data-qpreset]');
        if (qpBtn) {
          var qid = qpBtn.getAttribute('data-qpreset');
          var qtarget = qpBtn.getAttribute('data-qpreset-target');
          var qfound = SCHEMA.qconfigPresets.filter(function (x) { return x.id === qid; })[0];
          if (qfound) {
            setByPath(state.recipe, qtarget, clone(qfound.qconfig));
            renderProcessModule(); updateOutput();
          }
          return;
        }

        // FA3 模式切换
        var faBtn = t.closest('[data-fa-mode]');
        if (faBtn) {
          var fpath = faBtn.getAttribute('data-fa-mode');
          var fval = faBtn.getAttribute('data-fa-val');
          var obj = getByPath(state.recipe, fpath);
          if (obj) {
            if (fval === 'details') {
              delete obj.qconfig;
              obj.details = {
                fa_q: { dtype: 'int8', scope: 'per_token', symmetric: true, method: 'minmax' },
                fa_k: { dtype: 'int8', scope: 'per_head', symmetric: true, method: 'minmax' },
                fa_v: { dtype: 'int8', scope: 'per_head', symmetric: true, method: 'minmax' }
              };
            } else {
              delete obj.details;
              obj.qconfig = { dtype: 'fp8_e4m3', scope: 'per_token', symmetric: true, method: 'minmax' };
            }
            renderProcessModule(); updateOutput();
          }
          return;
        }

        // include / exclude 芯片操作
        var pdel = t.closest('[data-pdel]');
        if (pdel) {
          var arr = getByPath(state.recipe, pdel.getAttribute('data-pdel'));
          if (Array.isArray(arr)) { arr.splice(Number(pdel.getAttribute('data-pi')), 1); renderProcessModule(); updateOutput(); }
          return;
        }
        var padd = t.closest('[data-padd]');
        if (padd) {
          var pp = padd.getAttribute('data-padd');
          var inp = proc.querySelector('[data-pinput="' + pp + '"]');
          var val = inp && inp.value.trim();
          if (val) {
            var arr2 = getByPath(state.recipe, pp);
            if (!Array.isArray(arr2)) { arr2 = []; setByPath(state.recipe, pp, arr2); }
            if (arr2.indexOf(val) < 0) arr2.push(val);
            renderProcessModule(); updateOutput();
          }
          return;
        }
        var pquick = t.closest('[data-pquick]');
        if (pquick) {
          var pqPath = pquick.getAttribute('data-pquick');
          var pqVal = pquick.getAttribute('data-pval');
          var arr3 = getByPath(state.recipe, pqPath);
          if (!Array.isArray(arr3)) { arr3 = []; setByPath(state.recipe, pqPath, arr3); }
          if (arr3.indexOf(pqVal) < 0) arr3.push(pqVal);
          renderProcessModule(); updateOutput(); return;
        }

        // Group 子处理器增删移
        var addChild = t.closest('[data-add-child]');
        if (addChild) {
          var gpath = addChild.getAttribute('data-add-child');
          var ctype = addChild.getAttribute('data-ctype');
          var carr = getByPath(state.recipe, gpath + '.configs');
          if (!Array.isArray(carr)) { carr = []; setByPath(state.recipe, gpath + '.configs', carr); }
          carr.push(clone(procMeta(ctype).defaults));
          renderProcessModule(); updateOutput(); return;
        }
        var cdel = t.closest('[data-cdel]');
        if (cdel) {
          var gpath2 = cdel.getAttribute('data-cdel');
          var carr2 = getByPath(state.recipe, gpath2 + '.configs');
          if (Array.isArray(carr2)) { carr2.splice(Number(cdel.getAttribute('data-ci')), 1); renderProcessModule(); updateOutput(); }
          return;
        }
        var cmove = t.closest('[data-cmove]');
        if (cmove) {
          var gpath3 = cmove.getAttribute('data-cmove');
          var ci = Number(cmove.getAttribute('data-ci'));
          var cdir = Number(cmove.getAttribute('data-dir'));
          var carr3 = getByPath(state.recipe, gpath3 + '.configs');
          if (Array.isArray(carr3) && ci + cdir >= 0 && ci + cdir < carr3.length) {
            var ctmp = carr3[ci]; carr3[ci] = carr3[ci + cdir]; carr3[ci + cdir] = ctmp;
            renderProcessModule(); updateOutput();
          }
          return;
        }

        // Strategies 增删
        var addStrat = t.closest('[data-add-strat]');
        if (addStrat) {
          var stPath = addStrat.getAttribute('data-add-strat');
          var sarr = getByPath(state.recipe, stPath + '.strategies');
          if (!Array.isArray(sarr)) { sarr = []; setByPath(state.recipe, stPath + '.strategies', sarr); }
          sarr.push({ qconfig: clone(SCHEMA.qconfigPresets[0].qconfig), include: ['*'], exclude: [] });
          renderProcessModule(); updateOutput(); return;
        }
        var delStrat = t.closest('[data-del-strat]');
        if (delStrat) {
          var stPath2 = delStrat.getAttribute('data-del-strat');
          var sarr2 = getByPath(state.recipe, stPath2 + '.strategies');
          if (Array.isArray(sarr2)) { sarr2.splice(Number(delStrat.getAttribute('data-si')), 1); renderProcessModule(); updateOutput(); }
          return;
        }

        // Expert tabs
        var expBtn = t.closest('[data-expert]');
        if (expBtn) { state.activeExpert = expBtn.getAttribute('data-expert'); renderProcessModule(); updateOutput(); return; }
        if (t.id === 'addExpertBtn') {
          var nm = 'expert_' + (Object.keys(state.recipe.spec.per_expert).length + 1);
          state.recipe.spec.per_expert[nm] = [clone(procMeta('linear_quant').defaults)];
          state.activeExpert = nm;
          renderProcessModule(); updateOutput(); return;
        }
      });

      proc.addEventListener('change', function (e) {
        var t = e.target;
        if (t.id === 'togglePerExpert') {
          if (t.checked) {
            var cur = clone(state.recipe.spec.process || []);
            state.recipe.spec.process = [];
            state.recipe.spec.per_expert = { low_noise_model: cur.length ? cur : [clone(procMeta('linear_quant').defaults)], high_noise_model: [clone(procMeta('linear_quant').defaults)] };
            state.activeExpert = 'low_noise_model';
          } else {
            var first = state.activeExpert && state.recipe.spec.per_expert[state.activeExpert];
            state.recipe.spec.process = clone(first || []);
            delete state.recipe.spec.per_expert;
            state.activeExpert = null;
          }
          renderProcessModule(); updateOutput(); return;
        }
        var pqs = t.getAttribute('data-pquick-sel');
        if (pqs) {
          var qval = t.value;
          if (qval) {
            var arrQ = getByPath(state.recipe, pqs);
            if (!Array.isArray(arrQ)) { arrQ = []; setByPath(state.recipe, pqs, arrQ); }
            if (arrQ.indexOf(qval) < 0) arrQ.push(qval);
            renderProcessModule(); updateOutput();
          }
          return;
        }
        var qt = t.getAttribute('data-qtoggle');
        if (qt) {
          if (t.checked) {
            setByPath(state.recipe, qt, { scope: 'per_token', dtype: 'int8', symmetric: true, method: 'minmax' });
          } else {
            delByPath(state.recipe, qt);
          }
          renderProcessModule(); updateOutput(); return;
        }
        var qf = t.getAttribute('data-qfield');
        if (qf) {
          setByPath(state.recipe, qf, t.value);
          renderProcessModule(); updateOutput(); return;
        }
        var qb = t.getAttribute('data-qbool');
        if (qb) {
          setByPath(state.recipe, qb, t.value === 'true');
          renderProcessModule(); updateOutput(); return;
        }
        var bp = t.getAttribute('data-bpath');
        if (bp) {
          setByPath(state.recipe, bp, t.checked);
          updateOutput(); return;
        }
        var sp = t.getAttribute('data-spath');
        if (sp) {
          setByPath(state.recipe, sp, t.value);
          updateOutput(); return;
        }
        var np = t.getAttribute('data-npath');
        if (np) {
          setByPath(state.recipe, np, Number(t.value || 0));
          updateOutput(); return;
        }
        var sgPath = t.getAttribute('data-sg-path');
        if (sgPath) {
          var sgName = t.getAttribute('data-sg');
          var arr = getByPath(state.recipe, sgPath);
          if (!Array.isArray(arr)) { arr = []; setByPath(state.recipe, sgPath, arr); }
          var idx = arr.indexOf(sgName);
          if (t.checked && idx < 0) arr.push(sgName);
          else if (!t.checked && idx >= 0) arr.splice(idx, 1);
          updateOutput(); return;
        }
      });

      proc.addEventListener('input', function (e) {
        var t = e.target;
        var np = t.getAttribute('data-npath');
        if (np) { setByPath(state.recipe, np, Number(t.value || 0)); updateOutput(); return; }
        var fp = t.getAttribute('data-fpath');
        if (fp) { setByPath(state.recipe, fp, Number(t.value || 0)); updateOutput(); return; }
        var ofp = t.getAttribute('data-opt-fpath');
        if (ofp) {
          var v = t.value.trim();
          if (v === '') delByPath(state.recipe, ofp);
          else setByPath(state.recipe, ofp, Number(v));
          updateOutput(); return;
        }
        var qext = t.getAttribute('data-qext');
        if (qext) {
          var raw = t.value.trim();
          if (!raw) { delByPath(state.recipe, qext + '.ext'); updateOutput(); }
          else {
            try { setByPath(state.recipe, qext + '.ext', JSON.parse(raw)); updateOutput(); } catch (err) { }
          }
        }
      });

      proc.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && e.target.hasAttribute('data-pinput')) {
          e.preventDefault();
          var pp = e.target.getAttribute('data-pinput');
          var btn = proc.querySelector('[data-padd="' + pp + '"]');
          if (btn) btn.click();
        }
      });
    }

    // 模块 D：保存格式
    var svBody = el('pzSaveBody');
    if (svBody) {
      svBody.addEventListener('click', function (e) {
        var card = e.target.closest('[data-saver]');
        if (!card) return;
        var sid = card.getAttribute('data-saver');
        var meta = SCHEMA.savers.filter(function (s) { return s.id === sid; })[0];
        state.recipe.spec.save = [{ type: sid, part_file_size: meta ? meta.defaultPartSize : 4 }];
        renderSaveModule(); updateOutput();
      });
      svBody.addEventListener('input', function (e) {
        if (e.target.id === 'savePartSize') {
          if (!state.recipe.spec.save || !state.recipe.spec.save.length) state.recipe.spec.save = [{ type: 'ascendv1_saver' }];
          state.recipe.spec.save[0].part_file_size = Number(e.target.value || 0);
          updateOutput();
        } else if (e.target.id === 'cliModelType') {
          state.targetModelType = e.target.value.trim() || 'Qwen3-32B';
          updateOutput();
        }
      });
    }

    // 右侧输出面板选项与导出
    var statusPill = el('rcpStatusPill');
    if (statusPill) statusPill.addEventListener('click', function () {
      var checksHost = el('rcpChecks');
      var next = checksHost ? checksHost.hidden : !state.checksExpanded;
      state.checksExpanded = next;
      if (checksHost) {
        checksHost.hidden = !next;
        statusPill.setAttribute('aria-expanded', next ? 'true' : 'false');
      }
    });
    var anchorToggle = el('toggleAnchors');
    if (anchorToggle) anchorToggle.addEventListener('change', function () {
      state.useAnchors = anchorToggle.checked; updateOutput();
    });
    var commentToggle = el('toggleComments');
    if (commentToggle) commentToggle.addEventListener('change', function () {
      state.includeComments = commentToggle.checked; updateOutput();
    });

    function copyText(txt, btn, origLabel) {
      function ok() { btn.textContent = '已复制'; setTimeout(function () { btn.textContent = origLabel; }, 1400); }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(ok, ok);
      } else {
        var ta = document.createElement('textarea');
        ta.value = txt; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); } catch (e) { }
        document.body.removeChild(ta); ok();
      }
    }

    var copyYamlBtn = el('copyYamlBtn');
    if (copyYamlBtn) copyYamlBtn.addEventListener('click', function () {
      copyText(serializeYaml(), copyYamlBtn, '复制');
    });
    var copyCliBtn = el('copyCliBtn');
    if (copyCliBtn) copyCliBtn.addEventListener('click', function () {
      copyText(el('cliPreviewCode').textContent, copyCliBtn, '复制');
    });
    var dlYamlBtn = el('downloadYamlBtn');
    if (dlYamlBtn) dlYamlBtn.addEventListener('click', function () {
      var yamlText = serializeYaml();
      var fname = (el('yamlFilename') && el('yamlFilename').textContent) || 'quant_recipe.yaml';
      var blob = new Blob([yamlText], { type: 'text/yaml;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = fname;
      document.body.appendChild(a); a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    });
  }

  function boot() {
    bindEvents();
    var initialPreset = PRESETS[0].id;
    try {
      var qp = new URLSearchParams(location.search).get('preset');
      if (qp && PRESETS.some(function (p) { return p.id === qp; })) initialPreset = qp;
    } catch (e) { }
    loadPreset(initialPreset);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
