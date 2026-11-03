# Webfront 站点引擎

给这个知识库用的前端层：把「字号、间距、时长、颜色、图表、动效」收成一套公共决定，
新增页面直接引用，不再逐页重写 canvas 和临时像素值。

在线示例：`styleguide.html`（设计规范本身就是用法说明）。

## 接入

```html
<link rel="stylesheet" href="assets/site.css?v=15">
<link rel="stylesheet" href="assets/wf/engine.css?v=1">
<script src="assets/wf/engine.js?v=1" defer></script>
```

`defer` 很重要：引擎要在首次绘制前给 `<html>` 加 `wf-js`，否则入场动效会闪一下。
区块入场沿用站点既有的 `.reveal`/`.in`（由 `site.js` 处理），引擎不再重复实现。

## 设计变量（engine.css）

| 组 | 变量 | 说明 |
| --- | --- | --- |
| 字号 | `--wf-fs-2xs … --wf-fs-2xl`（11/12/13/15.5/17/20/26/34） | 只有八档，类名 `.wf-t-2xs … .wf-t-2xl` |
| 间距 | `--wf-s1 … --wf-s8`（4/8/12/16/24/32/48/64） | 4 的倍数 |
| 时长 | `--wf-d1 … --wf-d4`（120/220/380/700ms） | 减少动态时自动归零 |
| 曲线 | `--wf-ease`、`--wf-ease-out` | 全站统一缓动 |
| 图表 | `--wf-c1 … --wf-c6` | 指向 `--brand / --brand-2 / --amber / --purple / --green / --ink-3` |

## 图表

```html
<figure class="wf-figure">
  <div class="wf-figure-head"><b>标题</b><small>副标题</small></div>
  <div class="wf-chart" data-wf-chart="bar">
    <script type="application/json">
      {"categories":["A","B"],"series":[{"name":"x","values":[1,2]}],"unit":"%"}
    </script>
  </div>
  <div class="wf-legend"></div>
  <figcaption class="wf-caption">图注</figcaption>
</figure>
```

四种图型，共用字段：

| 字段 | 适用 | 说明 |
| --- | --- | --- |
| `type` | 全部 | `bar` / `line` / `area` / `heat` / `donut`，可省略（取 `data-wf-chart`） |
| `categories` `series` | bar/line/area | `series[].values` 与 `categories` 等长 |
| `stacked` | bar | 堆叠柱 |
| `labels` | bar | 柱顶标数值（窄屏自动隐藏） |
| `dots` | line/area | 是否画数据点，默认画 |
| `rows` `cols` `values` | heat | `values[r][c]`，颜色深浅按该图自身的最小/最大值归一 |
| `items` `center` | donut | `items[{label,value}]`，`center:{value,label}` |
| `unit` | 全部 | 数值后缀，如 `" GB"` |
| `height` | 全部 | 画布高度（px），默认按图型与宽度推断 |
| `title` | 全部 | 写入 SVG 的 `aria-label` |

引擎负责：坐标轴与刻度、标签截断、图例、悬浮提示、DPR、`ResizeObserver` 重绘、
进入视口后才生长、`prefers-reduced-motion` 尊重。

## 数值与动效

```html
<div class="wf-kpis">
  <div class="wf-stat is-good"><span>显存下降</span>
    <b data-wf-count="63.5" data-decimals="1" data-suffix="%">0%</b></div>
</div>
```

- `data-wf-count` + `data-decimals` / `data-prefix` / `data-suffix`：进入视口时数到位。
- `[data-wf-reveal]`：独立于本站的入场动效（本站用 `site.js` 的 `.reveal`，一般不需要）。
- `[data-wf-tabs]` + `[data-wf-tab]` / `[data-wf-panel]`：无障碍标签页。
- `[data-wf-steps]` + `[data-wf-step]`：滚动叙事，激活项加 `.is-active`，并派发 `wf:step` 事件。

## 布局与工具类

`wf-stack`（纵向节奏）、`wf-row`、`wf-split`、`wf-grid-2/3/4`（自动折行）、
`wf-pad`、`wf-pad-tight`、`wf-mt`、`wf-note`、`wf-table`、`wf-mono`、`wf-muted`、`wf-soft`。
这些类的作用是让页面里**不再出现 `style=""`**。

## 约定

1. 颜色一律走变量，不写十六进制。
2. 字号只从八档里选，需要新档位说明设计该升级，而不是页面自己加一个值。
3. 图表数据留在页面里（`type="application/json"`），引擎不引入构建步骤。
4. 新增页面后跑一次 `webfront_audit`，游离色值、内联样式、死链、标题跳级应当为 0。
