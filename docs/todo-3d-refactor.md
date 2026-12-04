# 3D 目录增量代码重构待办

> 状态：待执行。本文件只描述任务，不含实现。
> 目标读者：接手 `3d/` 重构的 agent。

## 背景

`3d/` 是两份上游代码的混合体：

| 上游 | 地址 | 许可证 | 备注 |
|:--|:--|:--|:--|
| A. 原始项目 | https://github.com/petergpt/transformer-architecture | **MIT**，`Copyright (c) 2026 Peter Gostev` | 提交 `c4259a6`（2026-09-11） |
| B. 二次改编 | https://github.com/CalvinXKY/InfraTech 的 `models/3d_model_arch_tool` | **无 LICENSE**（默认保留所有权利） | 提交 `a4c42d3`（2026-09-20） |

- A 的部分可以自由使用，只需保留版权声明与 MIT 许可全文。
- B 在 A 基础上新增的代码没有授权，**不得继续分发**。
- 本文档要求：以 A 为基线重建 `3d/`，移除 B 的增量，保留现有功能。

本地参考副本（均在 `.gitignore` 的 `_refs/` 下，不会提交）：

- `_refs/transformer-architecture/`：A 的完整克隆，可作 MIT 基线
- `_refs/InfraTech/models/3d_model_arch_tool/`：B 的完整副本，**只用于比对，禁止复制代码**

## 现状文件分类

### A 类：MIT 覆盖，可以保留

以下文件与 A 的 `dist/` 字节完全相同，保留即可：

```
3d/assets/detail_kit.glb
3d/assets/spatial-data.json
3d/assets/spatial-deepseek.glb
3d/assets/spatial-original.glb
3d/facts.js
3d/presentation.mjs
3d/sources.js
3d/vendor/build/three.core.js
3d/vendor/build/three.module.js
3d/vendor/examples/jsm/controls/OrbitControls.js
3d/vendor/examples/jsm/loaders/GLTFLoader.js
3d/vendor/examples/jsm/utils/BufferGeometryUtils.js
3d/vendor/LICENSE
```

注意：`vendor/` 本身是 three.js 的 MIT 代码，与 B 无关。

### B 类：B 的增量，必须替换或重写

**整文件由 B 编写：**

```
3d/models/catalog.js
3d/models/spatial-deepseek-v4.js
3d/models/spatial-gemma4.js
3d/models/spatial-glm5.js
3d/models/spatial-kimi.js
3d/models/spatial-minimax.js
3d/models/spatial-qwen38.js
3d/models/spatial-step35.js
3d/spatial-build.js
3d/theme-toggle.js
```

**在 A 基础上混入 B 代码的文件：**

| 文件 | A 行数 | B 行数 | B 新增 / 删除 |
|:--|--:|--:|:--|
| `3d/app.js` | 221 | 312 | +135 / −44 |
| `3d/index.html` | 57 | 86 | +44 / −15 |
| `3d/story.mjs` | 62 | 112 | +55 / −5 |
| `3d/style.css` | 51 | 105 | +63 / −9 |
| `3d/camera-path.mjs` | 43 | 43 | 内容有差异，需逐行核对 |

这些文件不能只做「删几行」，因为 B 的改动与 A 的代码交织。建议直接从 A 的 `dist/` 取原文件，再重新实现所需功能。

### C 类：本仓库原创，可以保留

```
3d/quant.js                 # 量化剖面着色，本仓库原创
3d/assets/detail_units.glb  # 从 A 的 detail_kit.glb 提取 cache_unit / token_unit，仍属 A 的 MIT 资产
3d/README.md                # 本仓库文档，需更新来源说明
```

中文标签与文案：现有 `app.js` 中的 `ZH_LABEL` / `zhLabel()` 由本仓库加入，但词条来源与 B 的界面文案有重合。重写时按 A 的英文结构自行翻译，不要复制 B 的字典或句式。

## 重构方案

以 A 为基线，自己实现扩展功能：

1. **冻结现状**：把当前 `3d/` 复制到 `_refs/backup-3d-<date>/`，仅用于行为对照，不提交。
2. **重建基线**：把 A 的 `dist/` 全量复制到 `3d/`，再覆盖回 C 类文件（`quant.js`、`detail_units.glb`、`README.md`）。
3. **重写多模型支持**：
   - 不复制 B 的 `models/*.js` 与 `catalog.js`；
   - 按公开模型配置（Hugging Face `config.json`、技术报告）重新生成模型目录与层数据；
   - 自定义数据结构与文件命名，避免与 B 的文件结构一一对应。
4. **重写中文化**：基于 A 的英文界面自行翻译，建立本仓库自己的字典与术语表。
5. **重写主题切换**：可改为纯 CSS（`prefers-color-scheme` + `data-theme`）实现，避免沿用 B 的 `theme-toggle.js`。
6. **重挂量化剖面**：保留 `quant.js` 的数据与判定逻辑；在重写后的 `app.js` 中自行实现挂载点（节点着色、图例、导览切换）。
7. **删除 B 专用文件**：`spatial-build.js` 不进入公开仓库；如需构建脚本，另写。
8. **更新版本号与入口**：所有 ES module 的 `?v=N` 同步升级；确认 `runtime.html` 的 iframe 仍指向 `3d/?embed=1`。

## 功能清单（重构后必须仍然可用）

- 双模型并排对照、模型选择器、年份与层数信息
- 导览模式（含量化导览），可暂停/退出
- 三维交互：旋转、缩放、平移、点选模块、内部结构展开
- 量化剖面开关、图例、方案配色
- 深浅色主题
- `?embed=1` 嵌入模式（隐藏顶栏与导览，铺满 iframe）
- 窄屏单模型布局（<980px 自动单模型，≥980px 可切换）
- 键盘操作：方向键平移、`+/-` 缩放、导览中方向键翻页
- 加载失败提示与降级

## 验收标准

1. **代码来源检查**：除 A 类文件外，`3d/` 中不得有与 `_refs/InfraTech/models/3d_model_arch_tool/` 字节相同的文件。可用：

   ```powershell
   $root=(Resolve-Path 3d).Path
   $up=(Resolve-Path _refs\InfraTech\models\3d_model_arch_tool).Path
   Get-ChildItem 3d -Recurse -File | ForEach-Object {
     $rel=$_.FullName.Substring($root.Length+1); $u=Join-Path $up $rel
     if (Test-Path $u -and (Get-FileHash $_.FullName).Hash -eq (Get-FileHash $u).Hash) { "SAME: $rel" }
   }
   ```

   预期只输出 A 类中同时属于 A 的文件（资源、vendor、facts、presentation、sources）。

2. **代码检索**：`3d/` 内不得出现 B 特有的标识（如 `spatial-build`、B 的 `catalog` 字段命名、B 的中文文案原句）。允许在 README 与 NOTICE 中以文字形式提及 InfraTech。

3. **许可文件**：新增 `THIRD_PARTY_NOTICES.md`，包含 A 的项目名、地址、`Copyright (c) 2026 Peter Gostev`、MIT 全文、修改说明；保留 `3d/vendor/LICENSE`。

4. **本地验证**：`node serve.mjs 8123` 后打开：

   - `http://127.0.0.1:8123/3d/`
   - `http://127.0.0.1:8123/3d/?embed=1`
   - `http://127.0.0.1:8123/runtime.html`

   控制台无报错；模型切换、导览、量化开关、主题、窄屏布局均正常。

5. **文档同步**：根 `README.md` 与 `3d/README.md` 的来源说明改为指向 A（MIT）与本仓库原创部分，不再声称依赖 B。

## 注意事项

- 不要用 `file://` 验证；ES module 与 `.glb` 需要 `serve.mjs` 的 MIME 设置。
- 不要直接修改 `_refs/` 下的参考副本。
- 重构属于重大修改，完成后按 `AGENTS.md` 走 `codex/` 分支、PR、合入 `main` 的流程。
