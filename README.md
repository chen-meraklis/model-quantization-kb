# 大模型量化知识库

面向大模型量化选型与落地的静态知识站：把量化模式、算法机制、粒度与时序、硬件适配和部署约束整理成可检索的页面，并配有可交互的图表、三维模型结构对照工具与 msModelSlim YAML 配方生成器。

内容以 msModelSlim、llm-compressor 等公开实现为知识来源之一，不绑定单一框架或仓库。

## 快速开始

需要 Node.js 22.22.2 或以上版本（开发工具链里的 stylelint 18 要求该最低版本；站点本身对运行时没有更高要求）。

```powershell
# 方式一：直接运行启动脚本（Windows）
start.bat

# 方式二：手动启动
node serve.mjs 8123
```

然后打开 <http://127.0.0.1:8123/>。

站点使用 ES Module 与 `.glb` 模型资源，浏览器会拦截 `file://` 下的模块加载，因此**不能直接双击 HTML 打开**，必须通过本地静态服务访问。`serve.mjs` 会为 `.js`、`.mjs`、`.glb` 等文件显式设置正确的 MIME 类型。

## 页面

| 页面 | 内容 |
|:--|:--|
| `index.html` | 首页：位宽转换、离群值、显存构成、粒度与知识目录 |
| `concepts.html` | 核心概念总览，拆分为数值表示、量化对象、方案坐标、粒度、误差五个子页 |
| `runtime.html` | 一次推理的运行链路：算子、分步拆解、三维剖面与常见疑问 |
| `methods.html` | 量化方法与机制：校准、缩放因子求解、误差补偿 |
| `algorithms.html` | 算法条目库：RTN、GPTQ、AWQ、SmoothQuant 等，含机制图解 |
| `modes.html` | 量化模式：权重/激活/缓存位宽组合与适用边界 |
| `practices.html` | 工程实践：校准集、执行顺序、耗时与显存、失败模式、评测口径 |
| `pipeline.html` | 端到端流程：从浮点基线到交付部署的各环节 |
| `hardware.html` | 硬件与部署：平台能力、引擎实现、导出格式的适配链 |
| `benchmarks.html` | 公开实测数据与收益边界 |
| `glossary.html` | 术语表与检索 |
| `recipe.html` | 交互式 msModelSlim YAML 配方生成器 |
| `styleguide.html` | 站点设计规范与组件示例 |

## 三维架构对照

`3d/` 是独立的交互式页面：左右各选一个模型，并排查看模块、连线和重复层结构，支持导览、量化剖面着色与深浅色主题。

入口：<http://127.0.0.1:8123/3d/>，也可从首页或 `runtime.html` 进入。

## 目录结构

```
.
├── *.html                 # 站点页面
├── assets/                # 共享样式、脚本与可视化组件
│   ├── site.css / site.js # 全局设计系统、导航、搜索
│   ├── data.js            # 条目与流程数据
│   ├── runtime/           # 运行链路二维图的渲染与布局
│   ├── wf/                # 首页动效
│   └── vendor/            # 本地依赖（d3 等）
├── 3d/                    # 三维架构对照工具（独立子站）
├── docs/                  # 内容归属、运行时说明与 UI 方法论
├── scripts/               # 内容审计与运行时数据导出脚本
├── serve.mjs              # 零依赖本地静态服务器
└── start.bat / start.sh   # 一键启动脚本
```

## 开发与校验

```powershell
npm install      # 首次需要安装开发依赖
npm test         # ESLint / Stylelint / html-validate + 三维模型与导览测试 + 全站内容审计
npm run test:e2e # Playwright 冒烟与无障碍扫描（首次需 npx playwright install chromium）
npm run format   # 可选：Prettier 格式化，尚未纳入 CI 门禁
```

`npm run test:e2e` 会自动拉起 `serve.mjs`，检查各页面加载无报错、无横向溢出、favicon 可用，并对三维对照工具检查 WebGL 渲染与传输体积预算。无障碍扫描对已知债务只报告不阻断，出现新的严重/关键规则即失败，清单见 `tests/e2e/smoke.spec.mjs`。

`docs/` 下记录了内容归属、页面分区与可视化约定，修改页面前可先阅读。

## 第三方资源与许可

- 本仓库新增内容以 MIT 许可证发布，全文见 `LICENSE`。
- `3d/vendor/`：three.js，MIT 许可证，全文见 `3d/vendor/LICENSE`。
- `3d/`：以 Peter Gostev 的 [transformer-architecture](https://github.com/petergpt/transformer-architecture)（MIT）为基线；本仓库新增九模型目录、程序化场景、中文导览与量化剖面。版权与修改说明见 `3d/THIRD_PARTY_NOTICES.md`。

## 免责声明

站点内容整理自公开技术资料与开源实现，用于技术讨论与选型参考；具体行为、支持范围与数值结果以对应版本的官方文档和实际环境为准。
