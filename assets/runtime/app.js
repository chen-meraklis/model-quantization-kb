import { BUILTIN_MODELS, modelFromConfig, layerGroups, layerType, isMoe } from './model.js';
import { createGraph, layoutGraph, routeEdge } from './graph.js';
import { PREVIEWS, quantFor, quantLabel, readSafetensorsHeader, validateQuantization } from './quantization.js';

const element = id => document.getElementById(id);
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const models = new Map(BUILTIN_MODELS.map(model => [model.id, model]));
const initial = new URLSearchParams(location.hash.slice(1));
const levels = ['overview', 'layer', 'attention', 'ffn', 'generation'];
const state = {
  model: models.get(initial.get('model')) || BUILTIN_MODELS[0],
  level: levels.includes(initial.get('level')) ? initial.get('level') : 'overview',
  layer: Math.max(0, Number.parseInt(initial.get('layer'), 10) || 0),
  mode: ['structure', 'actual', 'preview'].includes(initial.get('mode')) ? initial.get('mode') : 'structure',
  preview: PREVIEWS[initial.get('scheme')] ? initial.get('scheme') : 'w4a16',
  phase: initial.get('phase') === 'prefill' ? 'prefill' : 'decode',
  selected: null, focus: false, view: 'flow',
};
let graph;
let camera = { x: 0, y: 0, scale: 1 };
let fitted = true;
let pointer = null;
let toastTimeout;
let searchTimeout;
let narrowCanvas = null;
const svg = element('flowSvg');
const viewport = element('flowVp');
const canvas = element('graphCanvas');
const inspector = element('inspector');

function notify(message) {
  clearTimeout(toastTimeout);
  element('runtimeStatus').textContent = message;
  element('runtimeStatus').hidden = false;
  toastTimeout = setTimeout(() => { element('runtimeStatus').hidden = true; }, 4500);
}

function updateUrl() {
  const params = new URLSearchParams({ model: state.model.id, level: state.level, layer: state.layer, mode: state.mode, scheme: state.preview, phase: state.phase });
  history.replaceState(null, '', `#${params}`);
}

function renderModelPicker() {
  element('modelPick').innerHTML = [...models.values()].map(model => `<option value="${escape(model.id)}">${escape(model.name)}</option>`).join('');
  element('modelPick').value = state.model.id;
}

function renderNavigation() {
  element('layerCount').textContent = `${state.model.layers} 层`;
  element('overviewButton').setAttribute('aria-current', state.level === 'overview' ? 'page' : 'false');
  element('layerList').innerHTML = layerGroups(state.model).map(group => {
    const active = !['overview', 'generation'].includes(state.level) && state.layer >= group.start && state.layer <= group.end;
    const instanceStart = active ? group.start + Math.floor((state.layer - group.start) / group.period) * group.period : group.start;
    return `<details class="rt-repeat-group" ${active ? 'open' : ''}><summary><span class="rt-repeat-title">${escape(group.label)}</span><b>×${group.repeats}</b><small>${group.range} · ${group.end - group.start + 1} 层</small></summary><div class="rt-repeat-parts">${group.parts.map(part => {
      const layer = active && state.layer >= instanceStart + part.offset && state.layer < instanceStart + part.offset + part.count ? state.layer : instanceStart + part.offset;
      return `<button type="button" class="rt-layer" data-layer="${layer}" aria-current="${active && state.layer === layer ? 'page' : 'false'}"><span>${escape(part.title)}</span><b>×${part.count}</b></button>`;
    }).join('')}</div><label class="rt-instance-picker">查看具体层<select data-instance aria-label="${group.range} 查看具体层">${Array.from({ length: group.end - group.start + 1 }, (_, offset) => { const layer = group.start + offset; return `<option value="${layer}" ${active && state.layer === layer ? 'selected' : ''}>Layer ${layer} · ${escape(layerType(state.model, layer))}</option>`; }).join('')}</select></label><p class="rt-repeat-note">主干模式与已知精度重复，权重各自独立。辅助分支单列。</p></details>`;
  }).join('') + (state.model.pleLayers || []).map(layer => `<button type="button" class="rt-overview rt-aux-nav" data-layer="${layer}">PLE / N-gram · Layer ${layer}<small>仅此层注入 · 不随主干重复</small></button>`).join('') + (state.model.mtpLayers > 0 ? `<button type="button" class="rt-overview rt-mtp-nav" data-generation aria-current="${state.level === 'generation' ? 'page' : 'false'}">MTP 生成与验证 ↗<small>${state.model.mtpLayers} 层预测分支 · 不计入主干</small></button>` : '');
  element('modelSummary').innerHTML = `<strong>${state.model.illustrative ? '教学结构模板' : state.model.hidden ? `${state.model.hidden.toLocaleString()} hidden · ${state.model.layers} layers` : `${state.model.layers} layers`}</strong>${state.model.quantization ? '已读取量化配置 · 尚未执行验证' : '未绑定量化权重'}<br>层号从 0 开始 · 重复层各有独立权重`;
}

function renderBreadcrumbs() {
  const parts = [state.level === 'overview' ? '<strong>模型总览</strong>' : '<button type="button" data-level="overview">模型总览</button>'];
  if (state.level === 'generation') parts.push('<strong>MTP 生成与验证</strong>');
  else if (state.level !== 'overview') parts.push(state.level === 'layer' ? `<strong>Layer ${state.layer}</strong>` : `<button type="button" data-level="layer">Layer ${state.layer}</button>`);
  if (state.level === 'attention') parts.push(`<strong>${escape(layerType(state.model, state.layer))}</strong>`);
  if (state.level === 'ffn') parts.push(`<strong>${isMoe(state.model, state.layer) ? 'MoE' : 'Dense MLP'}</strong>`);
  element('breadcrumbs').innerHTML = parts.join('<span aria-hidden="true">/</span>');
}

function renderControls() {
  document.querySelectorAll('[data-mode]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mode === state.mode)));
  document.querySelectorAll('[data-phase]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.phase === state.phase)));
  element('previewControl').hidden = state.mode !== 'preview';
  element('previewPick').value = state.preview;
  element('quantFocus').disabled = state.mode === 'structure';
  element('evidenceNotice').dataset.mode = state.mode;
  element('evidenceText').textContent = state.mode === 'preview'
    ? `${PREVIEWS[state.preview].label} 方案预览 · 作用于模板中的普通 Linear；Router、LM Head、缓存未指定，未校准或验证执行。`
    : state.mode === 'actual'
      ? state.model.quantization ? '已读取配置声明 · 在模板参数路径上匹配量化规则，计算精度与实际覆盖需进一步验证。' : '尚未绑定量化权重 · 精度未声明；导入 config 与权重元数据后查看配置。'
      : state.level === 'generation' ? `MTP 投机解码示意 · ${state.model.mtpSupport || '循环在 Decode 阶段由引擎启用。'}`
      : `${state.model.illustrative ? '通用教学模板' : state.model.family === 'unknown' ? '通用概览 · 尚无专用适配器' : '架构模板'} · ${state.phase === 'prefill' ? 'Prefill 建立序列状态；MTP 为后续可选解码路径' : 'Decode 复用历史状态；MTP 需引擎启用'} · 非实测执行图`;
  if (state.level === 'generation' && state.mode !== 'structure') element('evidenceText').textContent += ` ${state.model.mtpSupport || '生成循环为引擎调度示意。'}`;
  element('precisionLegend').textContent = state.mode === 'structure' ? '结构视图 · 精度信息见节点详情' : '琥珀 = 整数量化 · 绿 = FP8 · 灰 = 未声明 · 紫 = 排除';
}

function infoFor(node) {
  return quantFor(state.model, node, state.mode === 'preview' ? 'preview' : 'actual', state.preview);
}

function precisionClass(info) {
  if (state.mode === 'structure') return '';
  if (info.status === 'excluded') return 'excluded';
  if (/FP8/.test(`${info.weight} ${info.cache}`)) return 'fp8';
  return info.weight || info.activation || info.cache ? 'low' : '';
}

function renderGraph(resetCamera = true) {
  state.layer = Math.min(state.layer, state.model.layers - 1);
  if (state.model.family === 'unknown' && ['attention', 'ffn'].includes(state.level)) state.level = 'layer';
  if (state.level === 'generation' && !state.model.mtpLayers) state.level = 'overview';
  graph = layoutGraph(createGraph(state.model, state.level, state.layer, state.phase));
  narrowCanvas = canvas.clientWidth < 480;
  if (narrowCanvas) {
    graph.nodes.forEach((node, index) => { node.column = 0; node.row = index; node.x = 30; node.y = 40 + index * 145; });
    graph.width = 278;
    graph.height = 80 + graph.nodes.length * 145;
  }
  element('graphHint').textContent = narrowCanvas ? '上下拖动画布 · 适配查看全图' : '单击查看 · 双击展开 · 拖动平移';
  if (!graph.nodes.some(node => node.id === state.selected)) state.selected = null;
  const edgeMarkup = graph.edges.map(edge => {
    const route = routeEdge(edge, graph.nodes);
    return `<path class="rt-edge" data-edge="${escape(edge.id)}" data-role="${edge.role}" d="${route.path}"/>${edge.label ? `<text class="rt-edge-label" data-label="${escape(edge.id)}" x="${route.x}" y="${route.y}">${escape(edge.label)}</text>` : ''}`;
  }).join('');
  viewport.innerHTML = edgeMarkup + graph.nodes.map(node => {
    const info = infoFor(node);
    const badge = state.mode === 'structure' ? node.kind === 'group' ? 'MODULE GROUP' : node.kind === 'cache' ? 'STATE / CACHE' : node.kind === 'linear' ? 'LINEAR' : 'OPERATOR' : node.kind === 'group' ? node.enter ? '展开查看内部配置' : '参数组 · 路径待核对' : quantLabel(info);
    return `<g class="rt-node" data-node="${escape(node.id)}" data-precision="${precisionClass(info)}" role="button" tabindex="0" aria-label="${escape(`${node.title}，${node.subtitle}${node.enter ? '，可展开' : ''}`)}" aria-pressed="false" transform="translate(${node.x},${node.y})"><rect class="rt-node-box" width="${node.width}" height="${node.height}" rx="10"/><text class="rt-node-icon" x="16" y="24">${node.kind === 'group' ? '▦' : node.kind === 'cache' ? '≋' : '◈'}</text><text class="rt-node-badge" x="36" y="23">${escape(badge)}</text><text class="rt-node-title" x="16" y="50">${escape(node.title)}</text><text class="rt-node-subtitle" x="16" y="73">${escape(node.subtitle)}</text>${node.enter ? '<text class="rt-node-open" x="193" y="87">↗</text>' : ''}</g>`;
  }).join('');
  element('graphStats').textContent = `${graph.nodes.length} 模块 · ${graph.edges.length} 连线${state.model.mtpLayers && ['overview', 'generation'].includes(state.level) ? ' · 紫：草稿　绿：验证　虚线：反馈' : ''}`;
  renderBreadcrumbs(); renderControls(); renderSelection(); renderInspector();
  if (resetCamera) fit(true); else applyCamera();
  updateUrl();
}

function applyCamera() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  viewport.setAttribute('transform', `translate(${camera.x} ${camera.y}) scale(${camera.scale})`);
  element('zoomLabel').textContent = `${Math.round(camera.scale * 100)}%`;
  viewport.classList.toggle('rt-low-detail', camera.scale < .5);
  const map = element('miniMap');
  map.setAttribute('viewBox', `0 0 ${graph.width} ${graph.height}`);
  map.innerHTML = graph.nodes.map(node => `<rect x="${node.x}" y="${node.y}" width="${node.width}" height="${node.height}" rx="8" fill="${node.id === state.selected ? '#6aadb5' : '#dce7ee'}"/>`).join('') + `<rect x="${-camera.x / camera.scale}" y="${-camera.y / camera.scale}" width="${width / camera.scale}" height="${height / camera.scale}" fill="#3a929911" stroke="#4d969e" stroke-width="5"/>`;
}

function fit(readable = false) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const scale = Math.max(readable ? .82 : .12, Math.min(1.16, (width - 26) / graph.width, (height - 58) / graph.height));
  camera = { scale, x: Math.max(8, (width - graph.width * scale) / 2), y: Math.max(8, (height - 42 - graph.height * scale) / 2) };
  fitted = true; applyCamera();
}

function zoom(factor, x = canvas.clientWidth / 2, y = canvas.clientHeight / 2) {
  const scale = Math.max(.12, Math.min(2.8, camera.scale * factor));
  const ratio = scale / camera.scale;
  camera = { x: x - (x - camera.x) * ratio, y: y - (y - camera.y) * ratio, scale };
  fitted = false; applyCamera();
}

function focusSelected() {
  const node = graph.nodes.find(value => value.id === state.selected);
  if (!node) { notify('先选择一个节点，再定位。'); return; }
  const scale = Math.max(1, camera.scale);
  camera = { scale, x: canvas.clientWidth / 2 - (node.x + node.width / 2) * scale, y: (canvas.clientHeight - 40) / 2 - (node.y + node.height / 2) * scale };
  fitted = false; applyCamera();
}

function renderSelection() {
  const adjacent = new Set(state.selected ? [state.selected] : []);
  graph.edges.forEach(edge => { if (edge.source === state.selected || edge.target === state.selected) { adjacent.add(edge.source); adjacent.add(edge.target); } });
  viewport.querySelectorAll('[data-node]').forEach(group => {
    const node = graph.nodes.find(value => value.id === group.dataset.node);
    const info = infoFor(node);
    const muted = state.selected ? !adjacent.has(node.id) : state.focus && state.mode !== 'structure' && !info.weight && !info.activation && !info.cache && node.kind !== 'group';
    group.classList.toggle('is-muted', Boolean(muted));
    group.classList.toggle('is-selected', node.id === state.selected);
    group.setAttribute('aria-pressed', String(node.id === state.selected));
  });
  graph.edges.forEach(edge => {
    const group = viewport.querySelector(`[data-edge="${edge.id}"]`);
    const label = viewport.querySelector(`[data-label="${edge.id}"]`);
    const selected = edge.source === state.selected || edge.target === state.selected;
    group.classList.toggle('is-adjacent', selected);
    group.classList.toggle('is-muted', Boolean(state.selected && !selected));
    label?.classList.toggle('is-muted', Boolean(state.selected && !selected));
  });
}

function detailCard(title, value) { return `<div class="rt-detail-card"><span>${escape(title)}</span><strong>${escape(value ?? '未声明')}</strong></div>`; }
function rows(values) { return `<dl>${values.map(([key, value]) => `<dt>${escape(key)}</dt><dd>${escape(value ?? '未声明')}</dd>`).join('')}</dl>`; }
function safeSource(source) {
  try { return new URL(source.url).protocol === 'https:'; } catch { return false; }
}

function renderInspector(showSources = false) {
  const node = graph.nodes.find(value => value.id === state.selected);
  if (!node || showSources) {
    inspector.innerHTML = `<div class="eyebrow">${showSources ? 'EVIDENCE & SOURCES' : 'MODEL OVERVIEW'}</div><h2>${escape(state.model.name)}</h2><span class="rt-info-tag">${state.model.id === 'local' ? '本地配置' : state.model.illustrative ? '教学模板' : '仓库架构记录'}</span><p>${state.phase === 'prefill' ? 'Prefill 并行处理提示序列，建立后续解码需要的状态。' : 'Decode 复用历史状态，为新增 token 计算下一步分布。'}</p><div class="rt-detail-grid">${detailCard('主干层数', state.model.layers)}${detailCard('隐藏维度', state.model.hidden)}${detailCard('路由专家', state.model.experts || '无 / 未声明')}${detailCard('激活专家', state.model.active)}</div><h3>如何探索</h3><p>双击 Decoder 层组进入；也可从左侧选层。单击节点查看路径、张量与精度，再沿上下游继续浏览。</p><h3>版本与证据</h3>${rows([['Revision', state.model.revision || '未绑定'], ['配置 dtype', state.model.dtype], ['Transformers', state.model.transformersVersion || '未记录'], ['执行跟踪', '未提供']])}<p class="rt-evidence">${escape(state.model.evidence)}</p>${state.model.sources.filter(safeSource).map(source => `<p><a href="${escape(source.url)}" target="_blank" rel="noopener">${escape(source.title)} ↗</a></p>`).join('')}<p>配置 dtype 是默认声明，不能证明每个算子的实际运行精度。</p>`;
    return;
  }
  const info = infoFor(node);
  const incoming = graph.edges.filter(edge => edge.target === node.id).map(edge => graph.nodes.find(value => value.id === edge.source));
  const outgoing = graph.edges.filter(edge => edge.source === node.id).map(edge => graph.nodes.find(value => value.id === edge.target));
  const neighbors = values => values.length ? `<div class="rt-neighbors">${values.map(value => `<button type="button" data-select="${escape(value.id)}">${escape(value.title)}</button>`).join('')}</div>` : '<p>当前层级没有连接。</p>';
  inspector.innerHTML = `<div class="eyebrow">NODE INSPECTOR</div><h2>${escape(node.title)}</h2><span class="rt-info-tag ${state.mode === 'preview' ? 'preview' : ''}">${state.mode === 'preview' ? '方案预览 · 非权重事实' : '架构模板节点'}</span><p>${escape(node.description || '逻辑计算节点；具体实现需结合目标模型代码核对。')}</p>${node.path ? `<div class="rt-path">${escape(node.path)}</div>` : ''}${node.enter ? `<button type="button" class="rt-detail-enter" data-enter="${node.enter}">展开${node.enter === 'layer' ? '具体层' : '内部结构'} ↗</button>` : ''}<h3>${state.mode === 'preview' ? '预览精度' : '配置声明'}</h3><div class="rt-detail-grid">${detailCard('权重 W', info.weight)}${detailCard('激活 A', info.activation)}${node.kind === 'cache' ? detailCard('缓存', info.cache) : ''}</div>${rows([['逻辑形状', node.shape || '未推导'], ['存储形状', info.shape?.join(' × ') || '未读取'], ['存储 dtype', info.stored || '未读取'], ['粒度 / group', info.strategy || (info.group != null ? JSON.stringify(info.group) : null)], ['对称量化', info.symmetric == null ? null : info.symmetric ? '是' : '否'], ['动态激活', info.dynamic == null ? null : info.dynamic ? '是' : '否'], ['计算 dtype', info.compute]])}<p class="rt-evidence">${escape(info.source)}</p><p class="rt-evidence">${escape(node.evidence)}。路径与逻辑形状按模板推导；存储 dtype 不等同于逻辑位宽或内核计算精度。</p><h3>上游</h3>${neighbors(incoming)}<h3>下游</h3>${neighbors(outgoing)}`;
  inspector.scrollTop = 0;
}

function select(id) {
  state.selected = id;
  renderSelection(); renderInspector(); applyCamera();
}

function navigate(level, layer = state.layer) {
  state.level = level; state.layer = layer; state.selected = null;
  renderNavigation(); renderGraph();
}

function chooseModel(model) {
  state.model = model; state.layer = 0; state.level = 'overview'; state.selected = null;
  element('nodeSearch').value = ''; element('searchResults').hidden = true;
  renderModelPicker(); renderNavigation(); renderGraph();
}

element('modelPick').addEventListener('change', event => chooseModel(models.get(event.target.value)));
element('overviewButton').addEventListener('click', () => navigate('overview'));
element('layerList').addEventListener('click', event => { const button = event.target.closest('[data-layer]'); if (button) navigate('layer', Number(button.dataset.layer)); if (event.target.closest('[data-generation]')) navigate('generation'); });
element('layerList').addEventListener('change', event => { if (event.target.matches('[data-instance]')) navigate('layer', Number(event.target.value)); });
element('breadcrumbs').addEventListener('click', event => { const button = event.target.closest('[data-level]'); if (button) navigate(button.dataset.level); });
inspector.addEventListener('click', event => {
  const enter = event.target.closest('[data-enter]');
  const neighbor = event.target.closest('[data-select]');
  if (enter) navigate(enter.dataset.enter);
  if (neighbor) select(neighbor.dataset.select);
});
element('sourcesButton').addEventListener('click', () => renderInspector(true));
document.querySelectorAll('[data-mode]').forEach(button => button.addEventListener('click', () => { state.mode = button.dataset.mode; renderGraph(false); }));
document.querySelectorAll('[data-phase]').forEach(button => button.addEventListener('click', () => { state.phase = button.dataset.phase; renderGraph(false); }));
element('previewPick').addEventListener('change', event => { state.preview = event.target.value; renderGraph(false); });
element('quantFocus').addEventListener('change', event => { state.focus = event.target.checked; state.selected = null; renderSelection(); renderInspector(); });
document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => {
  state.view = button.dataset.view;
  document.querySelectorAll('[data-view]').forEach(value => value.setAttribute('aria-pressed', String(value.dataset.view === state.view)));
  element('flowView').hidden = state.view !== 'flow'; element('flowControls').hidden = state.view !== 'flow'; element('stackView').hidden = state.view !== 'stack';
  element('modelPick').disabled = state.view === 'stack';
  if (state.view === 'stack') {
    const frame = element('stackFrame');
    if (!frame.getAttribute('src')) frame.src = frame.dataset.src;
  } else fit();
}));
element('fullscreenButton').addEventListener('click', async () => {
  try { if (document.fullscreenElement) await document.exitFullscreen(); else await element('explorer').requestFullscreen(); } catch { notify('当前浏览器未允许全屏，可使用浏览器全屏模式。'); }
});
document.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', () => {
  if (button.dataset.action === 'in') zoom(1.2);
  if (button.dataset.action === 'out') zoom(1 / 1.2);
  if (button.dataset.action === 'fit') fit();
  if (button.dataset.action === 'focus') focusSelected();
}));

svg.addEventListener('wheel', event => {
  event.preventDefault();
  const rect = svg.getBoundingClientRect();
  zoom(Math.exp(-Math.max(-120, Math.min(120, event.deltaY)) * .0025), event.clientX - rect.left, event.clientY - rect.top);
}, { passive: false });
svg.addEventListener('pointerdown', event => {
  if (event.button !== 0 || !event.isPrimary) return;
  pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, cameraX: camera.x, cameraY: camera.y, node: event.target.closest('[data-node]')?.dataset.node, moved: false };
});
svg.addEventListener('pointermove', event => {
  if (!pointer || pointer.id !== event.pointerId) return;
  const deltaX = event.clientX - pointer.x;
  const deltaY = event.clientY - pointer.y;
  if (Math.abs(deltaX) + Math.abs(deltaY) > 5) pointer.moved = true;
  if (!pointer.moved) return;
  if (!svg.hasPointerCapture(event.pointerId)) svg.setPointerCapture(event.pointerId);
  fitted = false; camera.x = pointer.cameraX + deltaX; camera.y = pointer.cameraY + deltaY;
  svg.classList.add('is-dragging'); applyCamera();
});
svg.addEventListener('pointerup', event => {
  if (!pointer || pointer.id !== event.pointerId) return;
  if (!pointer.moved) select(pointer.node || null);
  pointer = null; svg.classList.remove('is-dragging');
  if (svg.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId);
});
svg.addEventListener('pointercancel', () => { pointer = null; svg.classList.remove('is-dragging'); });
svg.addEventListener('dblclick', event => {
  const id = event.target.closest('[data-node]')?.dataset.node;
  const node = graph.nodes.find(value => value.id === id);
  if (node?.enter) navigate(node.enter);
});
svg.addEventListener('keydown', event => {
  const id = event.target.closest('[data-node]')?.dataset.node;
  if (id && ['Enter', ' '].includes(event.key)) { event.preventDefault(); select(id); }
  if (id && event.key === 'ArrowRight') { const node = graph.nodes.find(value => value.id === id); if (node?.enter) { event.preventDefault(); navigate(node.enter); } }
  if (['+', '='].includes(event.key)) { event.preventDefault(); zoom(1.2); }
  if (event.key === '-') { event.preventDefault(); zoom(1 / 1.2); }
  if (event.key === '0') { event.preventDefault(); fit(); }
});
document.addEventListener('keydown', event => {
  if (element('importDialog').open || /INPUT|TEXTAREA|SELECT/.test(event.target.tagName)) return;
  if (event.key === '/') { event.preventDefault(); element('nodeSearch').focus(); }
  if (event.key === 'Escape') { if (state.selected) select(null); else if (state.level !== 'overview') navigate(['attention', 'ffn'].includes(state.level) ? 'layer' : 'overview'); }
});
new ResizeObserver(() => {
  if (!graph || state.view !== 'flow') return;
  if ((canvas.clientWidth < 480) !== narrowCanvas) { renderGraph(); return; }
  if (fitted) fit(true); else applyCamera();
}).observe(canvas);

function search() {
  const query = element('nodeSearch').value.trim().toLowerCase();
  const host = element('searchResults');
  host.hidden = !query;
  if (!query) return;
  const hits = [];
  const number = /^(?:layer\s*|l|层\s*)?(\d+)$/.exec(query);
  if (number) {
    const layer = Number(number[1]);
    if (layer < state.model.layers) hits.push({ level: 'layer', layer, title: `Layer ${layer} · ${layerType(state.model, layer)}` });
  } else {
    for (let layer = 0; layer < state.model.layers && hits.length < 30; layer++) {
      for (const level of state.model.family === 'unknown' ? ['layer'] : ['layer', 'attention', 'ffn']) {
        for (const node of createGraph(state.model, level, layer, state.phase).nodes) {
          if (`${node.title} ${node.path} ${node.subtitle}`.toLowerCase().includes(query)) hits.push({ level, layer, id: node.id, title: `L${layer} · ${node.title}`, path: node.path });
          if (hits.length >= 30) break;
        }
        if (hits.length >= 30) break;
      }
    }
  }
  host.innerHTML = hits.length ? hits.map(hit => `<button type="button" data-result-level="${hit.level}" data-result-layer="${hit.layer}" data-result-node="${escape(hit.id || '')}">${escape(hit.title)}${hit.path ? `<br>${escape(hit.path)}` : ''}</button>`).join('') : '<p>没有匹配项。可搜索 3、q_proj 或 model.layers.3。</p>';
}
element('nodeSearch').addEventListener('input', () => { clearTimeout(searchTimeout); searchTimeout = setTimeout(search, 120); });
element('searchResults').addEventListener('click', event => {
  const button = event.target.closest('[data-result-level]');
  if (!button) return;
  navigate(button.dataset.resultLevel, Number(button.dataset.resultLayer));
  if (button.dataset.resultNode) select(button.dataset.resultNode);
  element('searchResults').hidden = true;
});

element('importButton').addEventListener('click', () => element('importDialog').showModal());
element('modelFiles').addEventListener('change', event => {
  element('importFiles').textContent = [...event.target.files].map(file => `${file.name} (${(file.size / 1024).toFixed(1)} KB)`).join(' · ');
  element('confirmImport').disabled = !event.target.files.length;
  element('importError').textContent = '';
});
element('confirmImport').addEventListener('click', async () => {
  const button = element('confirmImport');
  button.disabled = true; button.textContent = '正在读取元数据…';
  try {
    const files = [...element('modelFiles').files];
    const jsons = [];
    const tensors = {};
    for (const file of files) {
      if (/\.safetensors$/i.test(file.name)) {
        const header = await readSafetensorsHeader(file);
        if (Object.keys(header).some(name => Object.hasOwn(tensors, name))) throw new Error('不同权重分片包含同名张量，请核对模型版本。');
        Object.assign(tensors, header);
      }
      else if (/\.json$/i.test(file.name)) {
        if (file.size > 16 * 1024 * 1024) throw new Error(`${file.name} 超过 16 MB JSON 限制。`);
        jsons.push({ name: file.name, data: JSON.parse(await file.text()) });
      }
    }
    const saved = jsons.find(entry => entry.data?.schema === 'quant-kb.model.v1');
    let model;
    if (saved) {
      const data = saved.data;
      if (data.config) model = modelFromConfig(data.config, data.filename || 'config.json');
      else if (models.has(data.builtin) && data.builtin !== 'local') model = { ...models.get(data.builtin) };
      else throw new Error('模型描述缺少 config 或有效的内置模型 ID。');
      model = { ...model, originBuiltin: data.builtin || null, quantization: data.quantization || model.quantization, tensors: data.tensors || {}, modules: data.modules || null, parameters: data.parameters || null, transformersVersion: data.transformersVersion || null, revision: typeof data.revision === 'string' ? data.revision : model.revision, id: 'local' };
    } else {
      const configs = jsons.filter(entry => entry.data && (entry.data.text_config?.num_hidden_layers || entry.data.num_hidden_layers || entry.data.n_layer || entry.data.num_layers));
      if (configs.length !== 1) throw new Error('请选择一份模型 config.json；量化配置与权重头部可一并附带。');
      model = modelFromConfig(configs[0].data, configs[0].name);
      const quantConfigs = jsons.filter(entry => entry !== configs[0] && (entry.data?.quant_method || entry.data?.config_groups || entry.data?.bits));
      if (quantConfigs.length > 1 || (model.quantization && quantConfigs.length)) throw new Error('检测到多份量化配置，请只保留目标权重对应的一份。');
      if (quantConfigs.length) model.quantization = { ...quantConfigs[0].data, quant_method: quantConfigs[0].data.quant_method || (/awq/i.test(quantConfigs[0].name) ? 'awq' : /gptq/i.test(quantConfigs[0].name) ? 'gptq' : 'unknown') };
    }
    validateQuantization(model.quantization);
    model.tensors = { ...model.tensors, ...tensors };
    model.importFiles = files.map(file => file.name);
    model.transformersVersion = model.transformersVersion || model.config?.transformers_version || null;
    if (Object.values(model.tensors).some(tensor => !tensor || !Array.isArray(tensor.shape) || typeof tensor.dtype !== 'string' || tensor.shape.some(size => !Number.isInteger(size) || size < 0))) throw new Error('权重元数据格式无效。');
    if (model.parameters && Object.values(model.parameters).some(parameter => !parameter || !Array.isArray(parameter.shape) || parameter.shape.some(size => !Number.isInteger(size) || size < 0))) throw new Error('参数快照的形状无效。');
    model.sources = model.sources || [];
    models.set('local', model); chooseModel(model);
    state.mode = 'actual'; renderGraph(false);
    element('importDialog').close();
    notify(`已读取 ${model.layers} 层配置与 ${Object.keys(model.tensors).length} 个张量的头部元数据。`);
  } catch (error) { element('importError').textContent = `无法导入：${error.message}`; }
  finally { button.disabled = false; button.textContent = '解析并打开模型'; }
});

element('exportButton').addEventListener('click', () => {
  const model = state.model;
  const data = { schema: 'quant-kb.model.v1', builtin: model.originBuiltin || (model.id === 'local' ? null : model.id), config: model.config || null,
    quantization: model.quantization, tensors: model.tensors, modules: model.modules || null, parameters: model.parameters || null, transformersVersion: model.transformersVersion || null, revision: model.revision, evidence: model.evidence,
    graph: createGraph(model, state.level, state.layer, state.phase), view: { level: state.level, layer: state.layer, phase: state.phase },
    preview: state.mode === 'preview' ? { scheme: state.preview, verified: false } : null };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = `${model.id}-model.json`; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify('已导出结构与配置；方案预览单独标记，可重新导入。');
});

renderModelPicker(); renderNavigation(); renderGraph();
