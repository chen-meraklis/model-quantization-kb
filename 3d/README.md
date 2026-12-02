# 3D 模型架构对照工具

交互式静态站点：左右各选一个模型，并排查看模块、连线、重复层与量化落点。界面为中文，支持九个模型、导览、深浅色主题与嵌入模式。

在线预览：<https://chen-meraklis.github.io/model-quantization-kb/3d/>

## 启动

需要 Node.js 18 或以上版本。在仓库根目录运行：

```powershell
node serve.mjs 8123
```

打开 <http://127.0.0.1:8123/3d/>。不要使用 `file://`，浏览器会拦截 ES Module 与 `.glb` 加载。

其他入口：

- 二维架构：<http://127.0.0.1:8123/runtime.html>（普通链接跳转，不嵌入三维场景）
- 嵌入模式：<http://127.0.0.1:8123/3d/?embed=1>（隐藏顶栏与模型选择栏，铺满 iframe）
- 首页：<http://127.0.0.1:8123/>

## 操作

- 鼠标拖动旋转，右键拖动平移，滚轮或触控板缩放；左右视口相机同步。
- 点击模块或标签进入特写；缩放靠近模块时外壳淡出、内部结构展开。
- 顶部“全景”或模块名芯片返回整图。
- 底部可控制 token 流动、上下文长度、动画速度、双模型/单模型布局与量化剖面。
- 模型下拉菜单切换任意模型；窗口宽度小于 980px 时自动单模型显示。
- “导览”播放当前模型组合的对照讲解；量化模式下播放量化落点导览。支持暂停、章节跳转和退出。
- 主题默认跟随系统，也可手动选择深色或浅色，选择保存在本地。

## 键盘

| 按键 | 作用 |
|:--|:--|
| 方向键 | 平移；导览中切换章节 |
| Shift + 方向键 | 精细平移 |
| `+` / `-` | 缩放；配合 Shift 微调 |
| 空格 | 播放/暂停 token 流动或导览 |
| Esc | 退出导览或回到全景 |

## 模型与数据

支持 Original Transformer、DeepSeek V4.1 Flash、DeepSeek V4、Qwen3.8、Kimi K3、GLM-5、Gemma 4 31B、MiniMax M2.5 和 Step 3.5 Flash。

- `models/registry.js`：模型元数据、结构事实、来源与导览角色。
- `models/blueprints.js`：程序化模型的声明式结构蓝图。
- Original 与 DeepSeek V4.1 使用 MIT 基线的 GLB 与 `assets/spatial-data.json`。
- 其余七个模型由蓝图生成场景。重复层表示结构相同、权重不同，不是权重共享。
- `quant.js`：本仓库的量化落点判定与方案说明；颜色只表示教学方案，不代表检查点实际精度。
- token 流动、注意力矩阵与内部动画是确定性示意，不代表真实推理时序或实测性能。

各模型的公开配置、模型卡与技术报告链接可在页面“资料来源”中查看。事实按对应版本文档维护；资料不足的模型不加入目录。

## 开发与验证

```powershell
npm run test:3d   # 模型数据、导览与相机测试
npm run audit     # 全站内容、链接与来源审计
```

主要文件：

- `app.js`：双视口、交互、内部结构、导览与量化挂载。
- `scene.js`：声明式蓝图到 Three.js 场景的转换与资源释放。
- `story.mjs` / `camera-path.mjs`：剧本、时钟与连续相机路径。
- `i18n.js`：架构术语与界面翻译。
- `style.css`：主题、响应式、导览与嵌入布局。

## 来源与许可

三维实现以 [petergpt/transformer-architecture](https://github.com/petergpt/transformer-architecture)（MIT，Copyright (c) 2026 Peter Gostev）为基线。本仓库重写并维护模型目录、程序化场景、中文界面与导览扩展。完整版权、MIT 全文与修改说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)；Three.js 许可保留在 [vendor/LICENSE](vendor/LICENSE)。

模型名称与架构事实归各自权利人所有；几何图形与解说为本仓库依据公开资料制作的教学示意。
