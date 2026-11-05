# 运行链路浏览器

通过仓库根目录的 `node serve.mjs 8123` 启动，访问 `/runtime.html`。

## 浏览

- 从模型总览双击 Decoder，或从左侧直接选择具体层。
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
| `assets/runtime/quantization.js` | 量化声明、规则匹配、头部读取；不依赖 DOM |
| `assets/runtime/graph.js` | 逻辑节点与边、布局、连线路由；不依赖 DOM |
| `assets/runtime/app.js` | 浏览器交互、详情面板、本地导入导出 |
| `assets/runtime/runtime.css` | 运行链路页面独立样式 |

Qwen3.8 的二维、三维目录和重复层框共享 `model.js` 中的事实。旧二维图中的 64 层与目录中的 48 层冲突，当前统一采用仓库目录的 48 层；没有声称已验证官方版本。GLM-5.3 沿用旧二维图的记录，保留版本待核对提示；三维 GLM-5 是另一个条目，不混用其版本。

增加适配器时，先在模型层识别 config，再为图模板提供专属语义与精确参数路径。未知模型仅展示通用概览，不展开假定为标准注意力的内部图。GDN 使用递归状态，MLA 显示压缩 KV，与标准 QKᵀ Attention 分开。

## 证据边界与后续接入

当前实现不执行 Transformers 或下载权重。模块路径和逻辑 shape 来自架构模板，尚未与 `named_modules()` 清单逐项核对；没有真实 token 路由、耗时、逐算子 dtype 或 Quantize/Dequantize 边界的测量数据。Prefill/Decode 切换解释状态建立和复用，不是时间线回放。

`scripts/export-runtime-model.py` 提供离线导出。基础模式仅用 Python 标准库读取 config 和权重头部；加 `--inspect-transformers` 时使用本地安装的 torch / transformers，在 meta device 上构建模块，记录 `named_modules()`、参数 shape 与 Transformers 版本，不读取权重 payload，不执行 forward，不启用自定义远程代码。某些模型不支持 meta 初始化或需要专用模型类，此时可先使用基础模式。

```powershell
python scripts/export-runtime-model.py C:/models/my-model --output C:/models/model-description.json --revision <commit>
python scripts/export-runtime-model.py C:/models/my-model --output C:/models/model-modules.json --inspect-transformers
```

在页面中导入导出的 JSON。提供模块清单后，模板路径不在清单中的节点不会套用量化规则；实际参数 shape 覆盖模板 shape。revision 来自配置或用户参数，导出器不联网验证。输出文件存在时会报错以避免覆盖。

后续可加入可选的 FX/export 或 profiler 跟踪，用执行证据替换模板连线。FX 对动态控制流和 MoE 可能不完整，单次 trace 也仅覆盖当次输入路径。

三维现有量化着色统一标记为教学方案；本地导入目前仅接入二维。三维仍使用独立场景渲染器与模型选择器。
