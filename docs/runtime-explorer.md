# 二维架构浏览器

通过仓库根目录的 `node serve.mjs 8123` 启动，访问 `/runtime.html`。

「基础理解」中的二维架构与三维架构是独立页面，分别对应 `/runtime.html` 与 `/3d/`。二维页提供三维页面跳转，不再嵌入三维场景。

## 浏览

- 每个图层级都以悬空箭头标记「输入」与「输出」：输入箭头由空白处进入首个模块，输出箭头从末端模块指向空白处，不新增模块或真实连线。Attention 的 Q/K/V 等并行输入共用一个入口分支；生成闭环的边界显式指定，不把反馈边误认为外部输入输出。布局为箭头预留空间，窄屏重排后重新计算位置。

- 从模型总览双击 Decoder，或展开左侧重复层组。目录按主干结构和已知精度压缩为 `×N`，组合模式也能压缩，例如 Qwen 的 `(GDN ×3 → QSA) ×12`。下拉框可定位每一个具体层；重复表示主干模式相同，权重各自独立。已知的逐层精度例外会拆开分组。PLE 等特殊辅助分支单列，Qwen 配置的 `ple_layer_ids: [2]` 从 1 起始，对应权重与界面从 0 起始的 Layer 1。
- 内置模型可从目录或总览的 MTP 节点打开“生成与验证”：主干 hidden 与已接受 token 嵌入进入预测分支，草稿经过目标模型验证，接受前缀或在拒绝处修正，再反馈至下一轮。紫线表示草稿，绿线表示验证，虚线表示反馈。该循环在 Decode 阶段由引擎启用。
- 层视图中双击 Attention、Dense MLP 或 MoE，打开内部结构；单击节点在右侧查看详情和上下游。
- 搜索层号、算子名称或完整模板路径。`/` 聚焦搜索；画布内 `+` / `-` 缩放、`0` 适配、`Enter` 选择、右方向键展开；`Esc` 取消选择或返回上级。
- 结构、实际配置、方案预览是独立模式。实际配置展示配置声明与存储元数据，不等同于实测内核执行；方案预览不修改模型配置。
- URL 保存模型、层号、层级、阶段和预览方案。导入的本地模型仅存于当前页面会话，需导出 JSON 后保存。

## 本地接入

点击“导入配置”，选择一份模型 `config.json`。可以同时选择一份独立量化 JSON，以及一个或多个 `.safetensors` 分片。所有文件在浏览器本地解析，不上传。

`examples/runtime/config.json` 是明确标记为演示的混合精度配置，用于体验导入、不同层例外和精度详情；不包含真实模型权重。

配置读取顶层或 `text_config` 的层数、隐藏维度、词表、专家数、`layer_types`、`indexer_types` 和 `quantization_config`。支持 compressed-tensors 分组、排除规则，以及 GPTQ、AWQ、bitsandbytes、FP8 的基础声明。未支持的格式或模块级动态覆盖保留为未知。独立量化文件未声明算法时，仅在文件名明确包含 GPTQ / AWQ 时识别算法。

Quantization targets 支持 `Linear` / `Embedding`、完整路径、模块前缀，以及 `re:` 形式的有限正则。为避免阻塞浏览器，括号、分组、交替、重复量词与回溯引用不执行；不支持的模式不会匹配。多个组命中同一路径时显示冲突，不擅自确定优先级。

JSON 文件上限 16 MB；safetensors 只读取前 8 字节长度和不超过 32 MB 的 JSON 头部，不读取权重 payload。存储 dtype / shape 单独展示，尤其 INT32 打包存储不能直接解释为 INT32 逻辑权重。

导出格式 `quant-kb.model.v1` 保存原始 config、量化配置、读取到的张量头部、版本信息以及当前逻辑图。预览方案放在独立字段，重新导入时不当作实际配置。

## 数据与渲染

| 文件 | 职责 |
| --- | --- |
| `assets/runtime/model.js` | 内置事实、config 适配、层调度与图校验 |
| `assets/runtime/model-evidence.js` | 官方 config、固定 revision、文件哈希与权重索引的精简快照 |
| `assets/runtime/quantization.js` | 量化声明、规则匹配、头部读取；不依赖 DOM |
| `assets/runtime/graph.js` | 逻辑节点与边、布局、连线路由；不依赖 DOM |
| `assets/runtime/app.js` | 浏览器交互、详情面板、本地导入导出 |
| `assets/runtime/runtime.css` | 二维架构页面独立样式 |

Qwen3.8 的二维、三维目录和重复层框共享 `model.js` 中的事实。官方 `Qwen/Qwen3.8-Flash-Next` 的配置与索引确认主干 48 层、1 层 MTP，主干路径为 `model.language_model.layers`；路由专家融合存储，参数没有 `.weight` 后缀。官方 `zai-org/GLM-5.3` 确认主干 78 层、MTP 在 `model.layers.78`，专家按编号和 gate/up/down 分开存储。该 GLM 权重声明 FP8 E4M3、128×128 分块及逐模块排除项。三维 GLM-5 是另一个条目，不混用版本。

更新公开元数据（只下载 config 与索引，不下载权重 payload）：

```powershell
python scripts/sync-runtime-evidence.py
python scripts/sync-runtime-evidence.py --offline
```

脚本将原始文件缓存到忽略的 `_refs/model-metadata`，生成可离线使用的浏览器快照。在线模式先读取 Hugging Face 当前模型 SHA，再以该 SHA 下载文件，记录 SHA256。离线模式要求每个仓库仅有一个缓存版本，避免随意挑选。可选的 `_refs/transformers` 浅克隆用于源码核对并记录源码 SHA；网页运行无需安装 Transformers。

本次核对 Transformers `58d05ca5724a434979a9fb26d4ed65dce856b854`：Qwen 的 `_keys_to_ignore_on_load_unexpected` 包含 `^mtp.*`，GLM 的模型文件没有 MTP/nextn 分支，主干仅构建 `num_hidden_layers` 层。因此权重索引补全了仅从 Transformers 模块清单无法得到的 MTP 结构；图中的完整投机解码仍需要对应推理引擎实现。Transformers 内部可能将分开存储的 GLM 专家转换为融合参数；二维参数浏览以 checkpoint 的名字为准，模块快照另行核对。

增加适配器时，先在模型层识别 config，再为图模板提供专属语义与精确参数路径。未知模型仅展示通用概览，不展开假定为标准注意力的内部图。GDN 使用递归状态，MLA 显示压缩 KV，与标准 QKᵀ Attention 分开。

## 证据边界与后续接入

当前实现不执行 Transformers 或下载权重 payload。内置模型用固定版本权重索引验证参数名称；索引不包含 shape 或 dtype，逻辑 shape 仍为模板推导。没有真实 token 路由、耗时、逐算子 dtype 或 Quantize/Dequantize 边界的测量数据。Prefill/Decode 切换解释状态建立和复用，不是时间线回放。MTP 参数存在不代表当前引擎启用投机解码，也不能证明草稿长度、独立或共享输出 head、接受率或实际执行顺序；节点详情明确区分这些边界。

`scripts/export-runtime-model.py` 提供离线导出。基础模式仅用 Python 标准库读取 config 和权重头部；加 `--inspect-transformers` 时使用本地安装的 torch / transformers，在 meta device 上构建模块，记录 `named_modules()`、参数 shape 与 Transformers 版本，不读取权重 payload，不执行 forward，不启用自定义远程代码。某些模型不支持 meta 初始化或需要专用模型类，此时可先使用基础模式。

```powershell
python scripts/export-runtime-model.py C:/models/my-model --output C:/models/model-description.json --revision <commit>
python scripts/export-runtime-model.py C:/models/my-model --output C:/models/model-modules.json --inspect-transformers
```

在页面中导入导出的 JSON。提供模块清单后，模板路径不在清单中的节点不会套用量化规则；实际参数 shape 覆盖模板 shape。revision 来自配置或用户参数，导出器不联网验证。输出文件存在时会报错以避免覆盖。

后续可加入可选的 FX/export 或 profiler 跟踪，用执行证据替换模板连线。FX 对动态控制流和 MoE 可能不完整，单次 trace 也仅覆盖当次输入路径。

三维现有量化着色统一标记为教学方案；本地导入目前仅接入二维。三维仍使用独立场景渲染器与模型选择器。
