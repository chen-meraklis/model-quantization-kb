/* ==========================================================================
   大模型量化知识库 — 量化配方拼图数据与 Schema
   依据 Ascend/msmodelslim docs/zh/api_reference/config 与 lab_practice 整理
   ========================================================================== */
(function () {
  'use strict';

  window.RECIPE_SCHEMA = {
  "apiversions": [
    {
      "id": "modelslim_v1",
      "label": "modelslim_v1 · 文本大模型 (LLM)",
      "short": "LLM · v1",
      "desc": "标准大语言模型量化协议，支持 auto/layer_wise/dp_layer_wise/model_wise 调度与 prior 先验阶段。",
      "defaultRunner": "auto"
    },
    {
      "id": "multimodal_vlm_modelslim_v1",
      "label": "multimodal_vlm_modelslim_v1 · 多模态理解 (VLM)",
      "short": "VLM · v1",
      "desc": "视觉语言理解模型专用协议，在 v1 基础上增加 spec.default_text 默认图文提示词。",
      "defaultRunner": "auto"
    },
    {
      "id": "multimodal_sd_modelslim_v1",
      "label": "multimodal_sd_modelslim_v1 · 多模态生成 (SD/DiT)",
      "short": "SD/DiT · v1",
      "desc": "视频/图像生成扩散模型协议，支持 per_expert 与 multimodal_sd_config；当前仅支持 layer_wise，不支持 adapt_rotation。",
      "defaultRunner": "layer_wise"
    }
  ],
  "runners": [
    {
      "id": "auto",
      "label": "auto（默认）",
      "desc": "单设备自动选 layer_wise，多设备自动选 dp_layer_wise"
    },
    {
      "id": "layer_wise",
      "label": "layer_wise",
      "desc": "逐层加载与校准，单卡可量化 70B+ 超大模型"
    },
    {
      "id": "dp_layer_wise",
      "label": "dp_layer_wise",
      "desc": "多卡数据并行逐层计算"
    },
    {
      "id": "model_wise",
      "label": "model_wise",
      "desc": "整模型前向计算（显存需求最高，部分默认模板使用）"
    }
  ],
  "datasets": [
    {
      "id": "mix_calib.jsonl",
      "modality": "text",
      "desc": "默认通用中英文混合文本校准集"
    },
    {
      "id": "qwen3_cot.json",
      "modality": "text",
      "desc": "长思维链（CoT）推理文本校准集"
    },
    {
      "id": "qwen3_cot_w4a4.json",
      "modality": "text",
      "desc": "面向 W4A4 / W4A8 的长思维链校准集"
    },
    {
      "id": "laos_calib.jsonl",
      "modality": "text",
      "desc": "LAOS / AutoRound 低比特训练校准集"
    },
    {
      "id": "long_calib.jsonl",
      "modality": "text",
      "desc": "长上下文文本校准集（稀疏 / 长序列常用）"
    },
    {
      "id": "autocodebench.jsonl",
      "modality": "text",
      "desc": "代码生成类模型校准集"
    },
    {
      "id": "cn_en.jsonl",
      "modality": "text",
      "desc": "双语均衡校准集"
    },
    {
      "id": "boolq.jsonl",
      "modality": "text",
      "desc": "BoolQ 问答校准集"
    },
    {
      "id": "humaneval_x.jsonl",
      "modality": "text",
      "desc": "多语言代码评测校准集"
    },
    {
      "id": "data_list_1.jsonl",
      "modality": "text",
      "desc": "Step 等模型适配文本校准集"
    },
    {
      "id": "calibImages",
      "modality": "vlm",
      "desc": "VLM 图文对校准目录（COCO 等图文样本）"
    },
    {
      "id": "qwen3_cot_vlm_text",
      "modality": "vlm",
      "desc": "VLM 纯文本推理增强校准目录"
    },
    {
      "id": "calibVideos",
      "modality": "vlm",
      "desc": "Omni / 视频多模态校准目录（音视频+图像）"
    },
    {
      "id": "wan2_2_t2v",
      "modality": "sd",
      "desc": "Wan2.2 文生视频校准目录"
    },
    {
      "id": "wan2_2_i2v",
      "modality": "sd",
      "desc": "Wan2.2 图生视频校准目录"
    },
    {
      "id": "wan2_2_ti2v",
      "modality": "sd",
      "desc": "Wan2.2 文图生视频校准目录"
    },
    {
      "id": "hunyuanvideo",
      "modality": "sd",
      "desc": "HunyuanVideo 视频生成校准目录"
    }
  ],
  "savers": [
    {
      "id": "ascendv1_saver",
      "label": "ascendv1_saver",
      "desc": "昇腾标准落盘格式（quant_model_description.json + safetensors），适配 vLLM-Ascend / MindIE / SGLang",
      "defaultPartSize": 4
    },
    {
      "id": "mindie_format_saver",
      "label": "mindie_format_saver",
      "desc": "MindIE-SD 多模态生成模型落盘格式（通常 part_file_size 设为 0 不分片）",
      "defaultPartSize": 0
    },
    {
      "id": "compressed_tensors",
      "label": "compressed_tensors",
      "desc": "HF / vLLM 通用压缩张量格式（写入 config.json quantization_config）",
      "defaultPartSize": 4
    }
  ],
  "subgraphs": [
    "norm-linear",
    "linear-linear",
    "ov",
    "up-down",
    "non-fusion"
  ],
  "patternChips": [
    "*",
    "*self_attn*",
    "*mlp*",
    "*mlp.experts*",
    "*mlp.shared_experts*",
    "*ffn*",
    "*linear_attn*",
    "*visual*",
    "*vision_tower*",
    "*kv_b_proj",
    "*gate",
    "*router*",
    "*indexer*",
    "*mtp*",
    "lm_head",
    "model.layers.0.*"
  ],
  "tagEngines": [
    "vLLM-Ascend",
    "MindIE",
    "SGLang",
    "MindIE-SD"
  ],
  "tagHardwares": [
    "Atlas_A2_Inference",
    "Atlas_A3_Inference",
    "Atlas_300I_Duo",
    "Ascend_950",
    "Atlas_350"
  ],
  "actValid": [
    {
      "dtype": "float",
      "scope": "per_tensor",
      "symmetric": true,
      "method": "none"
    },
    {
      "dtype": "int8",
      "scope": "per_tensor",
      "symmetric": true,
      "method": "minmax"
    },
    {
      "dtype": "int8",
      "scope": "per_tensor",
      "symmetric": false,
      "method": "minmax"
    },
    {
      "dtype": "int8",
      "scope": "per_tensor",
      "symmetric": true,
      "method": "histogram"
    },
    {
      "dtype": "int8",
      "scope": "per_tensor",
      "symmetric": false,
      "method": "histogram"
    },
    {
      "dtype": "int8",
      "scope": "per_token",
      "symmetric": true,
      "method": "minmax"
    },
    {
      "dtype": "int8",
      "scope": "per_token",
      "symmetric": false,
      "method": "minmax"
    },
    {
      "dtype": "int8",
      "scope": "per_channel",
      "symmetric": true,
      "method": "minmax"
    },
    {
      "dtype": "int8",
      "scope": "per_channel",
      "symmetric": false,
      "method": "minmax"
    },
    {
      "dtype": "int8",
      "scope": "pd_mix",
      "symmetric": false,
      "method": "minmax"
    },
    {
      "dtype": "int4",
      "scope": "per_token",
      "symmetric": true,
      "method": "minmax"
    },
    {
      "dtype": "fp8_e4m3",
      "scope": "per_tensor",
      "symmetric": true,
      "method": "minmax"
    },
    {
      "dtype": "fp8_e4m3",
      "scope": "per_token",
      "symmetric": true,
      "method": "minmax"
    },
    {
      "dtype": "fp8_e4m3",
      "scope": "per_channel",
      "symmetric": true,
      "method": "minmax"
    },
    {
      "dtype": "mxfp8",
      "scope": "per_block",
      "symmetric": true,
      "method": "minmax"
    },
    {
      "dtype": "mxfp8",
      "scope": "per_channel",
      "symmetric": true,
      "method": "minmax"
    },
    {
      "dtype": "mxfp4",
      "scope": "per_block",
      "symmetric": true,
      "method": "minmax"
    },
    {
      "dtype": "mxfp4",
      "scope": "dual_scale",
      "symmetric": true,
      "method": "dualscale"
    }
  ],
  "weightValid": [
    {
      "dtype": "int8",
      "scope": "per_channel",
      "symmetric": true,
      "method": "minmax"
    },
    {
      "dtype": "int8",
      "scope": "per_channel",
      "symmetric": true,
      "method": "ssz"
    },
    {
      "dtype": "int8",
      "scope": "per_channel",
      "symmetric": true,
      "method": "gptq"
    },
    {
      "dtype": "int8",
      "scope": "per_channel",
      "symmetric": false,
      "method": "gptq"
    },
    {
      "dtype": "int8",
      "scope": "per_channel",
      "symmetric": false,
      "method": "hqq"
    },
    {
      "dtype": "int8",
      "scope": "per_group",
      "symmetric": true,
      "method": "gptq"
    },
    {
      "dtype": "int8",
      "scope": "per_group",
      "symmetric": false,
      "method": "gptq"
    },
    {
      "dtype": "int8",
      "scope": "per_channel",
      "symmetric": true,
      "method": "autoround"
    },
    {
      "dtype": "int4",
      "scope": "per_channel",
      "symmetric": true,
      "method": "minmax"
    },
    {
      "dtype": "int4",
      "scope": "per_channel",
      "symmetric": true,
      "method": "ssz"
    },
    {
      "dtype": "int4",
      "scope": "per_channel",
      "symmetric": true,
      "method": "gptq"
    },
    {
      "dtype": "int4",
      "scope": "per_channel",
      "symmetric": false,
      "method": "gptq"
    },
    {
      "dtype": "int4",
      "scope": "per_group",
      "symmetric": true,
      "method": "gptq"
    },
    {
      "dtype": "int4",
      "scope": "per_group",
      "symmetric": false,
      "method": "gptq"
    },
    {
      "dtype": "int4",
      "scope": "per_channel",
      "symmetric": true,
      "method": "autoround"
    },
    {
      "dtype": "fp8_e4m3",
      "scope": "per_channel",
      "symmetric": true,
      "method": "minmax"
    },
    {
      "dtype": "mxfp8",
      "scope": "per_block",
      "symmetric": true,
      "method": "minmax"
    },
    {
      "dtype": "mxfp8",
      "scope": "per_block",
      "symmetric": true,
      "method": "mse_round"
    },
    {
      "dtype": "mxfp4",
      "scope": "per_block",
      "symmetric": true,
      "method": "minmax"
    },
    {
      "dtype": "mxfp4",
      "scope": "per_block",
      "symmetric": true,
      "method": "ceil_x"
    },
    {
      "dtype": "mxfp4",
      "scope": "per_block",
      "symmetric": true,
      "method": "fouroversix"
    },
    {
      "dtype": "mxfp4",
      "scope": "dual_scale",
      "symmetric": true,
      "method": "dualscale"
    }
  ],
  "qconfigPresets": [
    {
      "id": "w8a8_dynamic",
      "label": "W8A8 动态",
      "qconfig": {
        "act": {
          "scope": "per_token",
          "dtype": "int8",
          "symmetric": true,
          "method": "minmax"
        },
        "weight": {
          "scope": "per_channel",
          "dtype": "int8",
          "symmetric": true,
          "method": "minmax"
        }
      }
    },
    {
      "id": "w8a8_static",
      "label": "W8A8 静态",
      "qconfig": {
        "act": {
          "scope": "per_tensor",
          "dtype": "int8",
          "symmetric": false,
          "method": "minmax"
        },
        "weight": {
          "scope": "per_channel",
          "dtype": "int8",
          "symmetric": true,
          "method": "minmax"
        }
      }
    },
    {
      "id": "w8a8_pdmix",
      "label": "W8A8 PD-Mix",
      "qconfig": {
        "act": {
          "scope": "pd_mix",
          "dtype": "int8",
          "symmetric": false,
          "method": "minmax"
        },
        "weight": {
          "scope": "per_channel",
          "dtype": "int8",
          "symmetric": true,
          "method": "minmax"
        }
      }
    },
    {
      "id": "w8a8_mxfp8",
      "label": "W8A8 MXFP8",
      "qconfig": {
        "act": {
          "scope": "per_block",
          "dtype": "mxfp8",
          "symmetric": true,
          "method": "minmax"
        },
        "weight": {
          "scope": "per_block",
          "dtype": "mxfp8",
          "symmetric": true,
          "method": "minmax"
        }
      }
    },
    {
      "id": "w4a8_ssz",
      "label": "W4A8 SSZ",
      "qconfig": {
        "act": {
          "scope": "per_token",
          "dtype": "int8",
          "symmetric": true,
          "method": "minmax"
        },
        "weight": {
          "scope": "per_channel",
          "dtype": "int4",
          "symmetric": true,
          "method": "ssz"
        }
      }
    },
    {
      "id": "w4a8_mxfp",
      "label": "W4A8 MXFP",
      "qconfig": {
        "act": {
          "scope": "per_block",
          "dtype": "mxfp8",
          "symmetric": true,
          "method": "minmax"
        },
        "weight": {
          "scope": "per_block",
          "dtype": "mxfp4",
          "symmetric": true,
          "method": "minmax"
        }
      }
    },
    {
      "id": "w4a4_mxfp4",
      "label": "W4A4 MXFP4",
      "qconfig": {
        "act": {
          "scope": "per_block",
          "dtype": "mxfp4",
          "symmetric": true,
          "method": "minmax",
          "ext": {
            "axes": -1
          }
        },
        "weight": {
          "scope": "per_block",
          "dtype": "mxfp4",
          "symmetric": true,
          "method": "minmax"
        }
      }
    },
    {
      "id": "w4a4_ceilx",
      "label": "W4A4 CeilX",
      "qconfig": {
        "act": {
          "scope": "per_block",
          "dtype": "mxfp4",
          "symmetric": true,
          "method": "minmax",
          "ext": {
            "axes": -1
          }
        },
        "weight": {
          "scope": "per_block",
          "dtype": "mxfp4",
          "symmetric": true,
          "method": "ceil_x",
          "ext": {
            "axes": -1,
            "ceil_x_value": 7.25,
            "enable_search": true,
            "search_min": 6.0,
            "search_max": 12.0,
            "search_step": 0.25
          }
        }
      }
    },
    {
      "id": "w8a8_fp8",
      "label": "W8A8 FP8",
      "qconfig": {
        "act": {
          "scope": "per_token",
          "dtype": "fp8_e4m3",
          "symmetric": true,
          "method": "minmax"
        },
        "weight": {
          "scope": "per_channel",
          "dtype": "fp8_e4m3",
          "symmetric": true,
          "method": "minmax"
        }
      }
    },
    {
      "id": "w8a16_static",
      "label": "W8A16 纯权重",
      "qconfig": {
        "weight": {
          "scope": "per_channel",
          "dtype": "int8",
          "symmetric": true,
          "method": "minmax"
        }
      }
    },
    {
      "id": "w4a16_gptq",
      "label": "W4A16 GPTQ",
      "qconfig": {
        "weight": {
          "scope": "per_group",
          "dtype": "int4",
          "symmetric": true,
          "method": "gptq",
          "ext": {
            "group_size": 128,
            "block_size": 128,
            "percdamp": 0.01
          }
        }
      }
    }
  ],
  "processors": [
    {
      "type": "quarot",
      "phase": "transform",
      "phaseLabel": "分布变换",
      "title": "QuaRot 离线旋转",
      "desc": "正交 Hadamard 旋转打散全局离群值，可选导出全局旋转矩阵供推理融合。",
      "defaults": {
        "type": "quarot",
        "online": false,
        "block_size": -1,
        "max_tp_size": 4,
        "export_extra_info": true
      }
    },
    {
      "type": "online_quarot",
      "phase": "transform",
      "phaseLabel": "分布变换",
      "title": "Online QuaRot 在线旋转",
      "desc": "对指定模块（如 DiT self_attn）注入在线 Hadamard 旋转。",
      "defaults": {
        "type": "online_quarot",
        "block_size": -1,
        "include": [
          "*"
        ],
        "exclude": []
      }
    },
    {
      "type": "adapt_rotation",
      "phase": "transform",
      "phaseLabel": "分布变换",
      "title": "AdaptRotation 自适应旋转",
      "desc": "Stage 1 在 prior 中收集激活训练旋转矩阵，Stage 2 在 process 中应用旋转。",
      "defaults": {
        "type": "adapt_rotation",
        "stage": 2,
        "online": false,
        "block_size": -1,
        "max_tp_size": 1
      }
    },
    {
      "type": "iter_smooth",
      "phase": "suppress",
      "phaseLabel": "离群抑制",
      "title": "IterSmooth 迭代平滑",
      "desc": "迭代缩放迁移激活离群值到权重，适用于 Dense/VLM 起步与主流平滑。",
      "defaults": {
        "type": "iter_smooth",
        "alpha": 0.9,
        "scale_min": 1e-05,
        "symmetric": true,
        "enable_subgraph_type": [
          "norm-linear",
          "linear-linear",
          "ov",
          "up-down"
        ],
        "include": [
          "*"
        ],
        "exclude": []
      }
    },
    {
      "type": "flex_smooth_quant",
      "phase": "suppress",
      "phaseLabel": "离群抑制",
      "title": "FlexSmoothQuant 灵活平滑",
      "desc": "支持自动搜索或指定 alpha/beta，广泛用于 DeepSeek / GLM / Kimi 等 MoE。",
      "defaults": {
        "type": "flex_smooth_quant",
        "enable_subgraph_type": [
          "norm-linear",
          "ov"
        ],
        "include": [
          "*"
        ],
        "exclude": []
      }
    },
    {
      "type": "flex_awq_ssz",
      "phase": "suppress",
      "phaseLabel": "离群抑制",
      "title": "Flex AWQ SSZ 平滑",
      "desc": "结合目标 QConfig 的 AWQ/SSZ 联合缩放搜索，常用于 W4A8 场景下降低权重误差。",
      "defaults": {
        "type": "flex_awq_ssz",
        "enable_subgraph_type": [
          "up-down"
        ],
        "qconfig": {
          "act": {
            "scope": "per_token",
            "dtype": "int8",
            "symmetric": true,
            "method": "minmax"
          },
          "weight": {
            "scope": "per_channel",
            "dtype": "int4",
            "symmetric": true,
            "method": "ssz",
            "ext": {
              "step": 10
            }
          }
        },
        "include": [
          "*mlp.experts*"
        ],
        "exclude": []
      }
    },
    {
      "type": "smooth_quant",
      "phase": "suppress",
      "phaseLabel": "离群抑制",
      "title": "SmoothQuant 经典平滑",
      "desc": "经典固定 alpha 激活-权重迁移因子平滑处理器。",
      "defaults": {
        "type": "smooth_quant",
        "alpha": 0.5,
        "symmetric": true,
        "include": [
          "*"
        ],
        "exclude": []
      }
    },
    {
      "type": "awq",
      "phase": "suppress",
      "phaseLabel": "离群抑制",
      "title": "AWQ 激活感知缩放",
      "desc": "仅按权重量化配置进行网格搜索保护显著通道。",
      "defaults": {
        "type": "awq",
        "weight_qconfig": {
          "scope": "per_group",
          "dtype": "int4",
          "symmetric": true,
          "method": "minmax"
        },
        "enable_subgraph_type": [
          "norm-linear",
          "linear-linear",
          "ov",
          "up-down"
        ],
        "n_grid": 20,
        "include": [
          "*"
        ],
        "exclude": []
      }
    },
    {
      "type": "oasq",
      "phase": "suppress",
      "phaseLabel": "离群抑制",
      "title": "OASQ 离群感知平滑",
      "desc": "迭代寻优离群感知缩放因子，常用于 SD/DiT FFN 模块。",
      "defaults": {
        "type": "oasq",
        "max_iters": 8,
        "symmetric": true,
        "enable_subgraph_type": [
          "norm-linear"
        ],
        "include": [
          "*"
        ],
        "exclude": []
      }
    },
    {
      "type": "kv_smooth",
      "phase": "suppress",
      "phaseLabel": "离群抑制",
      "title": "KV Smooth 缓存平滑",
      "desc": "对 Key/Value 投影与缓存分布执行平滑迁移。",
      "defaults": {
        "type": "kv_smooth",
        "smooth_factor": 1.0,
        "include": [
          "*"
        ],
        "exclude": []
      }
    },
    {
      "type": "linear_quant",
      "phase": "quant",
      "phaseLabel": "线性量化",
      "title": "LinearQuant 线性层量化",
      "desc": "核心算子：按 qconfig（act + weight）及 include/exclude 匹配规则量化 Linear 层。",
      "defaults": {
        "type": "linear_quant",
        "qconfig": {
          "act": {
            "scope": "per_token",
            "dtype": "int8",
            "symmetric": true,
            "method": "minmax"
          },
          "weight": {
            "scope": "per_channel",
            "dtype": "int8",
            "symmetric": true,
            "method": "minmax"
          }
        },
        "include": [
          "*"
        ],
        "exclude": []
      }
    },
    {
      "type": "autoround_quant",
      "phase": "quant",
      "phaseLabel": "线性量化",
      "title": "AutoRound 训练舍入",
      "desc": "通过块级短程迭代优化取整方向与 minmax 裁剪边界，适用于 W4A4 等极低比特。",
      "defaults": {
        "type": "autoround_quant",
        "iters": 200,
        "enable_minmax_tuning": true,
        "enable_round_tuning": true,
        "strategies": [
          {
            "qconfig": {
              "act": {
                "scope": "per_token",
                "dtype": "int4",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_channel",
                "dtype": "int4",
                "symmetric": true,
                "method": "autoround"
              }
            },
            "include": [
              "*"
            ],
            "exclude": [
              "lm_head"
            ]
          }
        ]
      }
    },
    {
      "type": "trainable_linear_quant",
      "phase": "quant",
      "phaseLabel": "线性量化",
      "title": "TLQ 可训练线性量化",
      "desc": "块级训练管线（minmax_tune + round_tune / trainable_smooth），含 train_config。",
      "defaults": {
        "type": "trainable_linear_quant",
        "train_with_act_quant": false,
        "enable_quanted_input": false,
        "operations": [
          {
            "type": "minmax_tune"
          },
          {
            "type": "round_tune"
          }
        ],
        "train_config": {
          "iters": 100,
          "lr": 0.01,
          "gradient_accumulate_steps": 8,
          "select_best": {
            "mode": "ema",
            "ema_beta": 0.7,
            "ema_window_size": 5,
            "early_stop_patience": -1
          },
          "loss_type": "l1",
          "train_seed": 42
        },
        "strategies": [
          {
            "qconfig": {
              "act": {
                "scope": "per_block",
                "dtype": "mxfp4",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_block",
                "dtype": "mxfp4",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*"
            ],
            "exclude": []
          }
        ]
      }
    },
    {
      "type": "flatquant",
      "phase": "quant",
      "phaseLabel": "线性量化",
      "title": "FlatQuant 平坦化训练",
      "desc": "基于 Kronecker / SVD 变换矩阵联合训练权重与激活平坦化。",
      "defaults": {
        "type": "flatquant",
        "a_bits": 4,
        "w_bits": 4,
        "epochs": 10,
        "cali_bsz": 4,
        "flat_lr": 0.001,
        "lwc": true,
        "lac": true,
        "strategies": [
          {
            "qconfig": {
              "act": {
                "scope": "per_token",
                "dtype": "int4",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_channel",
                "dtype": "int4",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*"
            ],
            "exclude": []
          }
        ]
      }
    },
    {
      "type": "fa3_quant",
      "phase": "attention",
      "phaseLabel": "注意与缓存",
      "title": "FA3 注意力量化",
      "desc": "对 FlashAttention Q/K/V 分支量化，支持统一 qconfig 或分支级 details（二者互斥）。",
      "defaults": {
        "type": "fa3_quant",
        "details": {
          "fa_q": {
            "dtype": "int8",
            "scope": "per_token",
            "symmetric": true,
            "method": "minmax"
          },
          "fa_k": {
            "dtype": "int8",
            "scope": "per_head",
            "symmetric": true,
            "method": "minmax"
          },
          "fa_v": {
            "dtype": "int8",
            "scope": "per_head",
            "symmetric": true,
            "method": "minmax"
          }
        },
        "include": [
          "*self_attn*"
        ],
        "exclude": []
      }
    },
    {
      "type": "dynamic_cache",
      "phase": "attention",
      "phaseLabel": "注意与缓存",
      "title": "DynamicCache KVCache 量化",
      "desc": "量化推理期动态 KV Cache（典型配置为 INT8 per_channel 对称 minmax）。",
      "defaults": {
        "type": "dynamic_cache",
        "qconfig": {
          "scope": "per_channel",
          "dtype": "int8",
          "symmetric": true,
          "method": "minmax"
        },
        "include": [
          "*"
        ],
        "exclude": []
      }
    },
    {
      "type": "float_sparse",
      "phase": "attention",
      "phaseLabel": "稀疏与低秩",
      "title": "FloatSparse 浮点稀疏",
      "desc": "保留 16-bit 浮点精度，按 sparse_ratio 将绝对值较小权重置零（W16A16S）。",
      "defaults": {
        "type": "float_sparse",
        "sparse_ratio": 0.4,
        "include": [
          "*"
        ],
        "exclude": []
      }
    },
    {
      "type": "svd_res",
      "phase": "attention",
      "phaseLabel": "稀疏与低秩",
      "title": "SVD Residual 低秩补偿",
      "desc": "提取低秩残差支路补偿高压缩率线性层损失（SVDQuant）。",
      "defaults": {
        "type": "svd_res",
        "rank": 32,
        "include": [
          "*"
        ],
        "exclude": []
      }
    },
    {
      "type": "group",
      "phase": "container",
      "phaseLabel": "容器与分析",
      "title": "Group 混合精度容器",
      "desc": "将多条子处理器（如不同层/专家的 linear_quant）合并为一组顺序执行，常用于 MoE 混合精度。",
      "defaults": {
        "type": "group",
        "configs": [
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_token",
                "dtype": "int8",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_channel",
                "dtype": "int8",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*self_attn*"
            ],
            "exclude": [
              "*kv_b_proj"
            ]
          },
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_token",
                "dtype": "int8",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_channel",
                "dtype": "int4",
                "symmetric": true,
                "method": "ssz"
              }
            },
            "include": [
              "*mlp.experts*"
            ],
            "exclude": [
              "*gate"
            ]
          }
        ]
      }
    },
    {
      "type": "unary_analysis",
      "phase": "container",
      "phaseLabel": "容器与分析",
      "title": "UnaryAnalysis 敏感度分析",
      "desc": "统计各层激活分布指标（kurtosis / quantile / std / ra_compress），辅助筛选回退层。",
      "defaults": {
        "type": "unary_analysis",
        "metrics": "kurtosis",
        "patterns": [
          "*"
        ]
      }
    },
    {
      "type": "binary_operator_layer_wise",
      "phase": "container",
      "phaseLabel": "容器与分析",
      "title": "BinaryLayerWise 逐块误差分析",
      "desc": "对比浮点块与量化块输出 MSE（mse_layer_wise），定位需回退层。",
      "defaults": {
        "type": "binary_operator_layer_wise",
        "metrics": "mse_layer_wise",
        "quant_modules": [
          "*"
        ],
        "configs": [
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_token",
                "dtype": "int8",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_channel",
                "dtype": "int8",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*"
            ]
          }
        ]
      }
    }
  ]
};

  window.RECIPE_PRESETS = [
  {
    "id": "default-w8a8",
    "source": "lab_practice/default/default-w8a8.yaml",
    "category": "通用回退与稀疏",
    "title": "标准 W8A8 动态起步模板",
    "recipe": {
      "apiversion": "modelslim_v1",
      "metadata": {
        "config_id": "default-w8a8",
        "score": 50,
        "verified_model_types": [],
        "label": {
          "w_bit": 8,
          "a_bit": 8,
          "is_sparse": false,
          "kv_cache": false
        }
      },
      "spec": {
        "process": [
          {
            "type": "iter_smooth",
            "include": [
              "*"
            ]
          },
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_token",
                "dtype": "int8",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_channel",
                "dtype": "int8",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*"
            ]
          }
        ],
        "runner": "model_wise",
        "save": [
          {
            "type": "ascendv1_saver",
            "part_file_size": 4
          }
        ]
      }
    }
  },
  {
    "id": "default-w8a16",
    "source": "lab_practice/default/default-w8a16.yaml",
    "category": "通用回退与稀疏",
    "title": "通用 W8A16 纯权重量化",
    "recipe": {
      "apiversion": "modelslim_v1",
      "metadata": {
        "config_id": "default-w8a16",
        "score": 50,
        "verified_model_types": [],
        "label": {
          "w_bit": 8,
          "a_bit": 16,
          "is_sparse": false,
          "kv_cache": false
        }
      },
      "spec": {
        "process": [
          {
            "type": "linear_quant",
            "qconfig": {
              "weight": {
                "scope": "per_channel",
                "dtype": "int8",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*"
            ]
          }
        ],
        "runner": "model_wise",
        "save": [
          {
            "type": "ascendv1_saver",
            "part_file_size": 4
          }
        ]
      }
    }
  },
  {
    "id": "qwen3-32b-dense-w8a8c8",
    "source": "lab_practice/qwen3/qwen3-32b-dense-w8a8c8.yaml",
    "category": "Dense LLM",
    "title": "Qwen3-32B W8A8 + KV Cache (PD-Mix)",
    "recipe": {
      "apiversion": "modelslim_v1",
      "metadata": {
        "config_id": "qwen3-32b-dense-w8a8c8",
        "score": 90,
        "verified_model_types": [
          "Qwen3-32B"
        ],
        "label": {
          "w_bit": 8,
          "a_bit": 8,
          "is_sparse": false,
          "kv_cache": true
        }
      },
      "spec": {
        "process": [
          {
            "type": "iter_smooth",
            "alpha": 0.5,
            "scale_min": "1e-5",
            "enable_subgraph_type": [
              "norm-linear",
              "linear-linear",
              "ov",
              "up-down"
            ],
            "include": [
              "*"
            ]
          },
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "pd_mix",
                "dtype": "int8",
                "symmetric": false,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_channel",
                "dtype": "int8",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*"
            ],
            "exclude": [
              "model.layers.1.mlp.down_proj",
              "model.layers.2.mlp.down_proj",
              "model.layers.6.mlp.down_proj",
              "model.layers.7.mlp.down_proj",
              "model.layers.11.mlp.down_proj",
              "model.layers.43.mlp.down_proj",
              "model.layers.44.mlp.down_proj",
              "model.layers.45.mlp.down_proj",
              "model.layers.62.mlp.down_proj"
            ]
          },
          {
            "type": "dynamic_cache",
            "qconfig": {
              "scope": "per_channel",
              "dtype": "int8",
              "symmetric": true,
              "method": "minmax"
            },
            "include": [
              "*"
            ]
          }
        ],
        "save": [
          {
            "type": "ascendv1_saver",
            "part_file_size": 4
          }
        ],
        "dataset": "qwen3_cot.json"
      }
    }
  },
  {
    "id": "qwen3-32b-dense-w4a4",
    "source": "lab_practice/qwen3/qwen3-32b-dense-w4a4.yaml",
    "category": "Dense LLM",
    "title": "Qwen3-32B W4A4 (AdaptRotation + AutoRound)",
    "recipe": {
      "apiversion": "modelslim_v1",
      "metadata": {
        "config_id": "qwen3-32b-dense-w4a4",
        "score": 90,
        "verified_model_types": [
          "Qwen3-32B"
        ],
        "label": {
          "w_bit": 4,
          "a_bit": 4,
          "is_sparse": false,
          "kv_cache": false
        }
      },
      "spec": {
        "prior": [
          {
            "process": [
              {
                "type": "adapt_rotation",
                "stage": 1,
                "steps": 20,
                "layer_type": [
                  "up_proj"
                ]
              }
            ]
          }
        ],
        "process": [
          {
            "type": "adapt_rotation",
            "stage": 2,
            "online": false,
            "block_size": -1,
            "max_tp_size": 1
          },
          {
            "type": "autoround_quant",
            "iters": 400,
            "enable_round_tuning": true,
            "strategies": [
              {
                "qconfig": {
                  "weight": {
                    "scope": "per_channel",
                    "dtype": "int8",
                    "symmetric": true,
                    "method": "autoround",
                    "ext": {
                      "scale_dtype": "bfloat16"
                    }
                  },
                  "act": {
                    "scope": "per_token",
                    "dtype": "int8",
                    "symmetric": true,
                    "method": "minmax",
                    "ext": {
                      "scale_dtype": "bfloat16"
                    }
                  }
                },
                "include": [
                  "*self_attn*",
                  "*.down_proj",
                  "model.layers.{1,2,3,4,5,6,7,8,30,31,32,43,44,45,46,52,60,61,62,63}.mlp.up_proj",
                  "model.layers.{1,2,3,4,5,6,7,8,30,31,32,43,44,45,46,52,60,61,62,63}.mlp.gate_proj"
                ]
              },
              {
                "qconfig": {
                  "weight": {
                    "scope": "per_channel",
                    "dtype": "int4",
                    "symmetric": true,
                    "method": "autoround",
                    "ext": {
                      "scale_dtype": "bfloat16"
                    }
                  },
                  "act": {
                    "scope": "per_token",
                    "dtype": "int4",
                    "symmetric": true,
                    "method": "minmax",
                    "ext": {
                      "scale_dtype": "bfloat16"
                    }
                  }
                },
                "include": [
                  "*.up_proj",
                  "*.gate_proj"
                ],
                "exclude": [
                  "model.layers.{1,2,3,4,5,6,7,8,30,31,32,43,44,45,46,52,60,61,62,63}.mlp.up_proj",
                  "model.layers.{1,2,3,4,5,6,7,8,30,31,32,43,44,45,46,52,60,61,62,63}.mlp.gate_proj"
                ]
              }
            ]
          }
        ],
        "dataset": "laos_calib.jsonl",
        "save": [
          {
            "type": "ascendv1_saver",
            "part_file_size": 4
          }
        ]
      }
    }
  },
  {
    "id": "qwen3-32b-dense-w16a16s",
    "source": "lab_practice/qwen3/qwen3-32b-dense-w16a16s.yaml",
    "category": "通用回退与稀疏",
    "title": "Qwen3-32B 浮点稀疏 W16A16S",
    "recipe": {
      "apiversion": "modelslim_v1",
      "metadata": {
        "config_id": "qwen3-32b-dense-w16a16s",
        "score": 90,
        "verified_model_types": [
          "Qwen3-32B"
        ],
        "label": {
          "w_bit": 16,
          "a_bit": 16,
          "is_sparse": true,
          "kv_cache": false
        }
      },
      "spec": {
        "process": [
          {
            "type": "float_sparse",
            "sparse_ratio": 0.4,
            "include": [
              "*"
            ],
            "exclude": []
          }
        ],
        "save": [
          {
            "type": "ascendv1_saver",
            "part_file_size": 4
          }
        ],
        "dataset": "long_calib.jsonl"
      }
    }
  },
  {
    "id": "qwq-32b-w8a8",
    "source": "lab_practice/qwq/qwq-32b-w8a8.yaml",
    "category": "Dense LLM",
    "title": "QwQ-32B W8A8 (QuaRot + IterSmooth)",
    "recipe": {
      "apiversion": "modelslim_v1",
      "metadata": {
        "config_id": "qwq-32b-dense-w8a8",
        "score": 90,
        "verified_model_types": [
          "Qwen-QwQ-32B",
          "QwQ-32B"
        ],
        "label": {
          "w_bit": 8,
          "a_bit": 8,
          "is_sparse": false,
          "kv_cache": false
        }
      },
      "spec": {
        "process": [
          {
            "type": "quarot",
            "block_size": 32
          },
          {
            "type": "iter_smooth",
            "alpha": 0.5,
            "scale_min": "1e-5",
            "symmetric": true,
            "enable_subgraph_type": [
              "norm-linear",
              "up-down"
            ],
            "include": [
              "*"
            ]
          },
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_tensor",
                "dtype": "int8",
                "symmetric": false,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_channel",
                "dtype": "int8",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*"
            ],
            "exclude": [
              "lm_head",
              "*.down_proj"
            ]
          }
        ],
        "dataset": "autocodebench.jsonl",
        "save": [
          {
            "type": "ascendv1_saver",
            "part_file_size": 4
          }
        ]
      }
    }
  },
  {
    "id": "deepseek-r1-w4a8c8",
    "source": "lab_practice/deepseek_v3/deepseekr1_w4a8c8_per_channel.yaml",
    "category": "MoE / MLA",
    "title": "DeepSeek-R1 W4A8 + FA3 C8",
    "recipe": {
      "apiversion": "modelslim_v1",
      "metadata": {
        "config_id": "deepseekr1_w4a8c8_per_channel",
        "score": 90,
        "verified_model_types": [
          "DeepSeek-R1-0528"
        ],
        "label": {
          "w_bit": 4,
          "a_bit": 8,
          "is_sparse": false,
          "kv_cache": true
        }
      },
      "spec": {
        "process": [
          {
            "type": "quarot",
            "block_size": 32
          },
          {
            "type": "flex_smooth_quant",
            "enable_subgraph_type": [
              "norm-linear",
              "ov"
            ],
            "include": [
              "*"
            ]
          },
          {
            "type": "group",
            "configs": [
              {
                "type": "linear_quant",
                "qconfig": {
                  "act": {
                    "scope": "per_tensor",
                    "dtype": "int8",
                    "symmetric": false,
                    "method": "minmax"
                  },
                  "weight": {
                    "scope": "per_channel",
                    "dtype": "int8",
                    "symmetric": true,
                    "method": "minmax"
                  }
                },
                "include": [
                  "*self_attn*"
                ],
                "exclude": [
                  "*kv_b_proj"
                ]
              },
              {
                "type": "linear_quant",
                "qconfig": {
                  "act": {
                    "scope": "per_token",
                    "dtype": "int8",
                    "symmetric": true,
                    "method": "minmax"
                  },
                  "weight": {
                    "scope": "per_channel",
                    "dtype": "int8",
                    "symmetric": true,
                    "method": "minmax"
                  }
                },
                "include": [
                  "*mlp*"
                ],
                "exclude": [
                  "*gate",
                  "*mlp.experts.*"
                ]
              },
              {
                "type": "linear_quant",
                "qconfig": {
                  "act": {
                    "scope": "per_token",
                    "dtype": "int8",
                    "symmetric": true,
                    "method": "minmax"
                  },
                  "weight": {
                    "scope": "per_channel",
                    "dtype": "int8",
                    "symmetric": true,
                    "method": "minmax"
                  }
                },
                "include": [
                  "model.layers.61.mlp.experts*"
                ]
              },
              {
                "type": "linear_quant",
                "qconfig": {
                  "act": {
                    "scope": "per_token",
                    "dtype": "int8",
                    "symmetric": true,
                    "method": "minmax"
                  },
                  "weight": {
                    "scope": "per_channel",
                    "dtype": "int4",
                    "symmetric": true,
                    "method": "ssz"
                  }
                },
                "include": [
                  "*mlp.experts*"
                ],
                "exclude": [
                  "model.layers.61.*"
                ]
              }
            ]
          },
          {
            "type": "fa3_quant",
            "include": [
              "*"
            ],
            "exclude": [
              "model.layers.0.*",
              "model.layers.1.*",
              "model.layers.2.*",
              "model.layers.46.*",
              "model.layers.47.*",
              "model.layers.50.*",
              "model.layers.54.*",
              "model.layers.55.*",
              "model.layers.56.*",
              "model.layers.57.*",
              "model.layers.58.*",
              "model.layers.59.*",
              "model.layers.60.*",
              "model.layers.61.*"
            ]
          }
        ],
        "save": [
          {
            "type": "ascendv1_saver",
            "part_file_size": 4
          }
        ]
      }
    }
  },
  {
    "id": "deepseek-v31-w4a4c8",
    "source": "lab_practice/deepseek_v3/deepseekv31_terminus_w4a4c8.yaml",
    "category": "MoE / MLA",
    "title": "DeepSeek-V3.1 W4A4 MXFP4 + FA3",
    "recipe": {
      "apiversion": "modelslim_v1",
      "metadata": {
        "config_id": "deepseekv31_w4a4c8",
        "score": 90,
        "verified_tags": {
          "DeepSeek-V3.1-Terminus": [
            [
              "vLLM-Ascend",
              "Ascend_950"
            ],
            [
              "vLLM-Ascend",
              "Atlas_350"
            ]
          ]
        },
        "label": {
          "w_bit": 4,
          "a_bit": 4,
          "is_sparse": false,
          "kv_cache": true
        }
      },
      "spec": {
        "process": [
          {
            "type": "fa3_quant",
            "details": {
              "fa_q": {
                "dtype": "fp8_e4m3",
                "scope": "per_token",
                "symmetric": true,
                "method": "minmax"
              },
              "fa_k": {
                "dtype": "fp8_e4m3",
                "scope": "per_head",
                "symmetric": true,
                "method": "minmax"
              },
              "fa_v": {
                "dtype": "fp8_e4m3",
                "scope": "per_head",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*"
            ]
          },
          {
            "type": "group",
            "configs": [
              {
                "type": "linear_quant",
                "qconfig": {
                  "act": {
                    "scope": "per_block",
                    "dtype": "mxfp4",
                    "symmetric": true,
                    "method": "minmax"
                  },
                  "weight": {
                    "scope": "per_block",
                    "dtype": "mxfp4",
                    "symmetric": true,
                    "method": "minmax"
                  }
                },
                "include": [
                  "*mlp*"
                ]
              },
              {
                "type": "linear_quant",
                "qconfig": {
                  "act": {
                    "scope": "per_block",
                    "dtype": "mxfp8",
                    "symmetric": true,
                    "method": "minmax"
                  },
                  "weight": {
                    "scope": "per_block",
                    "dtype": "mxfp8",
                    "symmetric": true,
                    "method": "minmax"
                  }
                },
                "include": [
                  "*self_attn*"
                ],
                "exclude": [
                  "*self_attn.kv_b_proj*"
                ]
              }
            ]
          }
        ],
        "save": [
          {
            "type": "ascendv1_saver",
            "part_file_size": 4
          }
        ]
      }
    }
  },
  {
    "id": "deepseek-v4-flash-w8a8",
    "source": "lab_practice/deepseek_v4/deepseek_v4_flash_w8a8.yaml",
    "category": "MoE / MLA",
    "title": "DeepSeek-V4-Flash W8A8",
    "recipe": {
      "apiversion": "modelslim_v1",
      "metadata": {
        "config_id": "deepseek_v4_flash_w8a8",
        "score": 90,
        "verified_model_types": [
          "DeepSeek-V4-Flash"
        ],
        "verified_tags": {
          "DeepSeek-V4-Flash": [
            [
              "vLLM-Ascend",
              "Atlas_A3_Inference"
            ]
          ]
        },
        "label": {
          "w_bit": 8,
          "a_bit": 8,
          "is_sparse": false,
          "kv_cache": false
        }
      },
      "spec": {
        "process": [
          {
            "type": "quarot",
            "block_size": 32
          },
          {
            "type": "flex_smooth_quant",
            "enable_subgraph_type": [
              "norm-linear"
            ],
            "include": [
              "*"
            ]
          },
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_token",
                "dtype": "int8",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_channel",
                "dtype": "int8",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*attn*"
            ],
            "exclude": [
              "*wo_a",
              "*wo_b",
              "*compressor.wgate",
              "*compressor.wkv",
              "*indexer.weights_proj",
              "*indexer.compressor.wgate",
              "*indexer.compressor.wkv"
            ]
          },
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_token",
                "dtype": "int8",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_channel",
                "dtype": "int8",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*ffn*"
            ],
            "exclude": [
              "*gate"
            ]
          }
        ],
        "dataset": "mix_calib.jsonl",
        "save": [
          {
            "type": "ascendv1_saver",
            "part_file_size": 4
          }
        ]
      }
    }
  },
  {
    "id": "deepseek-v4-flash-w4a4c8",
    "source": "lab_practice/deepseek_v4/deepseek_v4_flash_w4a4c8.yaml",
    "category": "MoE / MLA",
    "title": "DeepSeek-V4-Flash MXFP4/8 混精",
    "recipe": {
      "apiversion": "modelslim_v1",
      "metadata": {
        "config_id": "deepseek_v4_flash_w4a4c8",
        "score": 90,
        "verified_model_types": [
          "DeepSeek-V4-Flash-0731"
        ],
        "verified_tags": {
          "DeepSeek-V4-Flash-0731": [
            [
              "vLLM-Ascend",
              "Ascend_950"
            ],
            [
              "vLLM-Ascend",
              "Atlas_350"
            ]
          ]
        },
        "label": {
          "w_bit": 4,
          "a_bit": 4,
          "is_sparse": false,
          "kv_cache": true
        }
      },
      "spec": {
        "process": [
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "minmax",
                "ext": {
                  "axes": -1
                }
              },
              "weight": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*attn*"
            ],
            "exclude": [
              "*wo_a",
              "*wo_b",
              "*compressor.wgate",
              "*compressor.wkv",
              "*indexer.weights_proj",
              "*indexer.compressor.wgate",
              "*indexer.compressor.wkv",
              "*mtp*"
            ]
          },
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_block",
                "dtype": "mxfp4",
                "symmetric": true,
                "method": "minmax",
                "ext": {
                  "axes": -1
                }
              },
              "weight": {
                "scope": "per_block",
                "dtype": "mxfp4",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*ffn*"
            ],
            "exclude": [
              "*gate",
              "*shared_experts*",
              "*mtp*"
            ]
          },
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "minmax",
                "ext": {
                  "axes": -1
                }
              },
              "weight": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*ffn.shared_experts*"
            ],
            "exclude": [
              "*mtp*"
            ]
          }
        ],
        "dataset": "mix_calib.jsonl",
        "save": [
          {
            "type": "ascendv1_saver",
            "part_file_size": 4
          }
        ]
      }
    }
  },
  {
    "id": "glm-5-3-w8a8c8-mxfp8",
    "source": "lab_practice/glm_5_2/glm_5_3_w8a8c8_mxfp8.yaml",
    "category": "MoE / MLA",
    "title": "GLM-5.3 MXFP8 + FA3 C8",
    "recipe": {
      "apiversion": "modelslim_v1",
      "metadata": {
        "config_id": "glm_5_3_w8a8c8_mxfp8",
        "score": 90,
        "verified_tags": {
          "GLM-5.3": [
            [
              "vLLM-Ascend",
              "Atlas_350"
            ]
          ]
        },
        "label": {
          "w_bit": 8,
          "a_bit": 8,
          "is_sparse": false,
          "kv_cache": true
        }
      },
      "spec": {
        "process": [
          {
            "type": "quarot",
            "export_extra_info": true
          },
          {
            "type": "flex_smooth_quant",
            "enable_subgraph_type": [
              "norm-linear",
              "ov"
            ],
            "include": [
              "*"
            ]
          },
          {
            "type": "fa3_quant",
            "qconfig": {
              "dtype": "fp8_e4m3",
              "scope": "per_token",
              "symmetric": true,
              "method": "minmax"
            },
            "include": [
              "*indexer*"
            ],
            "exclude": [
              "model.layers.0.*",
              "model.layers.1.*",
              "model.layers.2.*",
              "model.layers.70.*",
              "model.layers.74.*",
              "model.layers.78.*"
            ]
          },
          {
            "type": "fa3_quant",
            "qconfig": {
              "dtype": "mxfp8",
              "scope": "per_block",
              "symmetric": true,
              "method": "minmax"
            },
            "include": [
              "*self_attn"
            ],
            "exclude": [
              "*indexer*",
              "model.layers.0.*",
              "model.layers.1.*",
              "model.layers.2.*",
              "model.layers.74.*",
              "model.layers.75.*",
              "model.layers.76.*",
              "model.layers.77.*",
              "model.layers.78.*"
            ]
          },
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*self_attn*"
            ],
            "exclude": [
              "*kv_b_proj",
              "*wk",
              "*weights_proj"
            ]
          },
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*mlp*"
            ],
            "exclude": [
              "*gate"
            ]
          }
        ],
        "dataset": "mix_calib.jsonl",
        "save": [
          {
            "type": "ascendv1_saver",
            "part_file_size": 4
          }
        ]
      }
    }
  },
  {
    "id": "glm-5-3-w4a4c8-mxfp4",
    "source": "lab_practice/glm_5_2/glm_5_3_w4a4c8_mxfp4.yaml",
    "category": "MoE / MLA",
    "title": "GLM-5.3 MXFP4/8 + FA3 C8",
    "recipe": {
      "apiversion": "modelslim_v1",
      "metadata": {
        "config_id": "glm_5_3_w4a4c8_mxfp4",
        "score": 90.0,
        "verified_tags": {
          "GLM-5.3": [
            [
              "vLLM-Ascend",
              "Atlas_350"
            ]
          ]
        },
        "label": {
          "w_bit": 4,
          "a_bit": 4,
          "is_sparse": false,
          "kv_cache": true
        }
      },
      "spec": {
        "process": [
          {
            "type": "quarot",
            "export_extra_info": true
          },
          {
            "type": "flex_smooth_quant",
            "enable_subgraph_type": [
              "norm-linear",
              "ov"
            ],
            "include": [
              "*"
            ]
          },
          {
            "type": "fa3_quant",
            "qconfig": {
              "dtype": "fp8_e4m3",
              "scope": "per_token",
              "symmetric": true,
              "method": "minmax"
            },
            "include": [
              "*indexer*"
            ],
            "exclude": [
              "model.layers.0.*",
              "model.layers.1.*",
              "model.layers.2.*",
              "model.layers.70.*",
              "model.layers.74.*",
              "model.layers.78.*"
            ]
          },
          {
            "type": "fa3_quant",
            "qconfig": {
              "dtype": "mxfp8",
              "scope": "per_block",
              "symmetric": true,
              "method": "minmax"
            },
            "include": [
              "*self_attn"
            ],
            "exclude": [
              "*indexer*",
              "model.layers.0.*",
              "model.layers.1.*",
              "model.layers.2.*",
              "model.layers.74.*",
              "model.layers.75.*",
              "model.layers.76.*",
              "model.layers.77.*",
              "model.layers.78.*"
            ]
          },
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "mse_round"
              }
            },
            "include": [
              "*self_attn*"
            ],
            "exclude": [
              "*kv_b_proj",
              "*wk",
              "*weights_proj"
            ]
          },
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "mse_round"
              }
            },
            "include": [
              "*mlp*"
            ],
            "exclude": [
              "*gate",
              "*mlp.experts.*"
            ]
          },
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_block",
                "dtype": "mxfp4",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_block",
                "dtype": "mxfp4",
                "symmetric": true,
                "method": "ceil_x",
                "ext": {
                  "ceil_x_value": 7.25,
                  "enable_search": false
                }
              }
            },
            "include": [
              "*mlp.experts.*"
            ]
          }
        ],
        "dataset": "qwen3_cot_w4a4.json",
        "save": [
          {
            "type": "ascendv1_saver",
            "part_file_size": 4
          }
        ]
      }
    }
  },
  {
    "id": "longcat-flash-w4a4-mxfp4",
    "source": "lab_practice/longcat_flash/longcat_flash_w4a4_mxfp4.yaml",
    "category": "MoE / MLA",
    "title": "LongCat-Flash MXFP4/8",
    "recipe": {
      "apiversion": "modelslim_v1",
      "metadata": {
        "config_id": "longcat_flash_w4a4_mxfp4",
        "score": 95,
        "verified_tags": {
          "LongCat-Flash-Chat": [
            [
              "SGLang",
              "Ascend_950"
            ]
          ]
        },
        "label": {
          "w_bit": 4,
          "a_bit": 4,
          "is_sparse": false,
          "kv_cache": false
        }
      },
      "spec": {
        "process": [
          {
            "type": "iter_smooth",
            "enable_subgraph_type": [
              "norm-linear",
              "up-down"
            ],
            "include": [
              "*mlp.experts*",
              "*input_layernorm*",
              "*q_a_layernorm*"
            ],
            "exclude": [
              "*mlps*",
              "*kv_b_proj*",
              "*o_proj*",
              "*mlp.router*"
            ]
          },
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_block",
                "dtype": "mxfp4",
                "symmetric": true,
                "method": "minmax",
                "ext": {
                  "axes": -1
                }
              },
              "weight": {
                "scope": "per_block",
                "dtype": "mxfp4",
                "symmetric": true,
                "method": "minmax",
                "ext": {
                  "axes": -1
                }
              }
            },
            "include": [
              "*mlp.experts*"
            ],
            "exclude": [
              "*mlps*",
              "*self_attn*",
              "*mlp.router*"
            ]
          },
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*kv_a_proj_with_mqa*",
              "*q_a_proj*",
              "*q_b_proj*",
              "*mlps*"
            ],
            "exclude": [
              "*mlp.experts*",
              "*kv_b_proj*",
              "*o_proj*",
              "*mlp.router*"
            ]
          }
        ],
        "dataset": "mix_calib.jsonl",
        "save": [
          {
            "type": "ascendv1_saver",
            "part_file_size": 4
          }
        ]
      }
    }
  },
  {
    "id": "minimax-m27-w8a8c8",
    "source": "lab_practice/minimax_m2/minimax_m27_w8a8c8.yaml",
    "category": "MoE / MLA",
    "title": "MiniMax-M2.7 W8A8 + DynamicCache",
    "recipe": {
      "apiversion": "modelslim_v1",
      "metadata": {
        "config_id": "minimax_m27_w8a8c8",
        "score": 95,
        "verified_tags": {
          "MiniMax-M2.7": [
            [
              "vllm-ascend",
              "Atlas_A3_Interface"
            ]
          ]
        },
        "label": {
          "w_bit": 8,
          "a_bit": 8,
          "is_sparse": false,
          "kv_cache": true
        }
      },
      "spec": {
        "process": [
          {
            "type": "quarot",
            "export_extra_info": true
          },
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_token",
                "dtype": "int8",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_channel",
                "dtype": "int8",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*block_sparse_moe.experts*",
              "*self_attn*"
            ]
          },
          {
            "type": "dynamic_cache",
            "qconfig": {
              "scope": "per_channel",
              "dtype": "int8",
              "symmetric": true,
              "method": "minmax"
            },
            "include": [
              "*"
            ]
          }
        ],
        "dataset": "qwen3_cot.json",
        "save": [
          {
            "type": "ascendv1_saver",
            "part_file_size": 4
          }
        ]
      }
    }
  },
  {
    "id": "qwen3-6-35b-a3b-w8a8c8-mxfp8",
    "source": "lab_practice/qwen3_5_moe/qwen3_6_35b_a3b_w8a8c8_mxfp8.yaml",
    "category": "VLM 多模态理解",
    "title": "Qwen3.6-35B-A3B VLM MXFP8 + FA3",
    "recipe": {
      "apiversion": "multimodal_vlm_modelslim_v1",
      "metadata": {
        "config_id": "qwen3_6_35b_a3b_w8a8c8_mxfp8",
        "score": 90,
        "verified_tags": {
          "Qwen3.6-35B-A3B": [
            [
              "vLLM-Ascend",
              "Ascend_950"
            ]
          ]
        },
        "label": {
          "w_bit": 8,
          "a_bit": 8,
          "is_sparse": false,
          "kv_cache": true
        }
      },
      "spec": {
        "process": [
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*self_attn*",
              "*mlp.experts*"
            ],
            "exclude": [
              "*self_attn.o_proj*",
              "*visual*",
              "*mtp*"
            ]
          },
          {
            "type": "fa3_quant",
            "details": {
              "fa_q": {
                "dtype": "mxfp8",
                "scope": "per_block",
                "symmetric": true,
                "method": "minmax"
              },
              "fa_k": {
                "dtype": "mxfp8",
                "scope": "per_block",
                "symmetric": true,
                "method": "minmax"
              },
              "fa_v": {
                "dtype": "mxfp8",
                "scope": "per_channel",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*self_attn*"
            ],
            "exclude": [
              "*linear_attn*",
              "*visual*",
              "*mtp*"
            ]
          }
        ],
        "save": [
          {
            "type": "ascendv1_saver",
            "part_file_size": 4
          }
        ],
        "dataset": "qwen3_cot_vlm_text"
      }
    }
  },
  {
    "id": "qwen3-vl-moe-w8a8-mxfp8",
    "source": "lab_practice/qwen3_vl_moe/qwen3_vl_moe_w8a8_mxfp8.yaml",
    "category": "VLM 多模态理解",
    "title": "Qwen3-VL-MoE MXFP8 (图文校准)",
    "recipe": {
      "apiversion": "multimodal_vlm_modelslim_v1",
      "metadata": {
        "config_id": "qwen3_vl_moe_w8a8_mxfp8",
        "score": 90,
        "verified_tags": {
          "Qwen3-VL-30B-A3B": [
            [
              "vLLM-Ascend",
              "Ascend_950"
            ],
            [
              "vLLM-Ascend",
              "Atlas_350"
            ]
          ],
          "Qwen3-VL-235B-A22B": [
            [
              "vLLM-Ascend",
              "Ascend_950"
            ],
            [
              "vLLM-Ascend",
              "Atlas_350"
            ]
          ]
        },
        "label": {
          "w_bit": 8,
          "a_bit": 8,
          "is_sparse": false,
          "kv_cache": false
        }
      },
      "spec": {
        "process": [
          {
            "type": "quarot",
            "block_size": 32
          },
          {
            "type": "iter_smooth",
            "alpha": 0.9,
            "scale_min": "1e-5",
            "symmetric": true,
            "enable_subgraph_type": [
              "norm-linear",
              "linear-linear",
              "ov",
              "up-down"
            ],
            "include": [
              "*"
            ]
          },
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*"
            ],
            "exclude": [
              "*linear_fc2",
              "*merger*",
              "*deepstack_merger_list*",
              "*mlp.gate",
              "*visual.blocks.*.attn.proj*"
            ]
          }
        ],
        "save": [
          {
            "type": "ascendv1_saver",
            "part_file_size": 4
          }
        ],
        "dataset": "calibImages",
        "default_text": "Describe this image in detail."
      }
    }
  },
  {
    "id": "kimi-k3-w4a8c8",
    "source": "lab_practice/kimi_k3/kimi_k3_w4a8c8.yaml",
    "category": "VLM 多模态理解",
    "title": "Kimi-K3 W4A8 + FA3 C8",
    "recipe": {
      "apiversion": "multimodal_vlm_modelslim_v1",
      "metadata": {
        "config_id": "kimi_k3_w4a8c8",
        "score": 90,
        "verified_tags": {
          "Kimi-K3": [
            [
              "vLLM-Ascend",
              "Atlas_A2_Inference"
            ],
            [
              "vLLM-Ascend",
              "Atlas_A3_Inference"
            ]
          ]
        },
        "label": {
          "w_bit": 4,
          "a_bit": 8,
          "is_sparse": false,
          "kv_cache": true
        }
      },
      "spec": {
        "runner": "auto",
        "process": [
          {
            "type": "quarot"
          },
          {
            "type": "flex_awq_ssz",
            "qconfig": {
              "act": {
                "scope": "per_token",
                "dtype": "int8",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_channel",
                "dtype": "int4",
                "symmetric": true,
                "method": "ssz",
                "ext": {
                  "step": 10
                }
              }
            },
            "enable_subgraph_type": [
              "up-down"
            ],
            "include": [
              "language_model.model.layers.*.block_sparse_moe.experts.*.w3"
            ]
          },
          {
            "type": "flex_smooth_quant",
            "enable_subgraph_type": [
              "norm-linear"
            ],
            "include": [
              "language_model.model.layers.*.block_sparse_moe.routed_expert_norm",
              "language_model.model.layers.*.input_layernorm",
              "language_model.model.layers.*.self_attn.q_a_layernorm"
            ]
          },
          {
            "type": "fa3_quant",
            "details": {
              "fa_q": {
                "dtype": "int8",
                "scope": "per_token",
                "symmetric": true,
                "method": "minmax"
              },
              "fa_k": {
                "dtype": "int8",
                "scope": "per_head",
                "symmetric": true,
                "method": "minmax"
              },
              "fa_v": {
                "dtype": "int8",
                "scope": "per_head",
                "symmetric": true,
                "method": "minmax"
              }
            },
            "include": [
              "*"
            ]
          },
          {
            "type": "group",
            "configs": [
              {
                "type": "linear_quant",
                "qconfig": {
                  "act": {
                    "scope": "per_token",
                    "dtype": "int8",
                    "symmetric": true,
                    "method": "minmax"
                  },
                  "weight": {
                    "scope": "per_channel",
                    "dtype": "int4",
                    "symmetric": true,
                    "method": "ssz"
                  }
                },
                "include": [
                  "language_model.model.layers.*.block_sparse_moe.experts.*.w3",
                  "language_model.model.layers.*.block_sparse_moe.experts.*.w2",
                  "language_model.model.layers.*.block_sparse_moe.experts.*.w1",
                  "language_model.model.layers.*.block_sparse_moe.shared_experts.up_proj",
                  "language_model.model.layers.*.block_sparse_moe.shared_experts.down_proj",
                  "language_model.model.layers.*.block_sparse_moe.shared_experts.gate_proj"
                ]
              },
              {
                "type": "linear_quant",
                "qconfig": {
                  "act": {
                    "scope": "per_token",
                    "dtype": "int8",
                    "symmetric": true,
                    "method": "minmax"
                  },
                  "weight": {
                    "scope": "per_channel",
                    "dtype": "int8",
                    "symmetric": true,
                    "method": "minmax"
                  }
                },
                "include": [
                  "language_model.model.layers.*.self_attn.q_proj",
                  "language_model.model.layers.*.self_attn.k_proj",
                  "language_model.model.layers.*.self_attn.v_proj",
                  "language_model.model.layers.*.self_attn.q_a_proj",
                  "language_model.model.layers.*.self_attn.q_b_proj",
                  "language_model.model.layers.*.self_attn.kv_a_proj_with_mqa",
                  "language_model.model.layers.0.mlp.gate_proj",
                  "language_model.model.layers.0.mlp.up_proj",
                  "language_model.model.layers.0.mlp.down_proj",
                  "language_model.model.layers.*.block_sparse_moe.routed_expert_up_proj",
                  "language_model.model.layers.*.block_sparse_moe.routed_expert_down_proj"
                ]
              }
            ]
          }
        ],
        "dataset": "calibImages",
        "save": [
          {
            "type": "ascendv1_saver",
            "part_file_size": 4
          }
        ]
      }
    }
  },
  {
    "id": "gemma4-moe-mxfp8-mxfp4",
    "source": "lab_practice/gemma4_moe/gemma4_moe_mxfp8_mxfp4.yaml",
    "category": "VLM 多模态理解",
    "title": "Gemma-4-26B-A4B MXFP8/4 + CeilX",
    "recipe": {
      "apiversion": "multimodal_vlm_modelslim_v1",
      "metadata": {
        "config_id": "gemma4_moe_mxfp8_mxfp4",
        "score": 90,
        "verified_tags": {
          "gemma-4-26B-A4B-it": [
            [
              "vLLM-Ascend",
              "Ascend_950"
            ]
          ]
        },
        "label": {
          "w_bit": 4,
          "a_bit": 4,
          "is_sparse": false,
          "kv_cache": false
        }
      },
      "spec": {
        "process": [
          {
            "type": "group",
            "configs": [
              {
                "type": "linear_quant",
                "qconfig": {
                  "act": {
                    "scope": "per_block",
                    "dtype": "mxfp8",
                    "symmetric": true,
                    "method": "minmax"
                  },
                  "weight": {
                    "scope": "per_block",
                    "dtype": "mxfp8",
                    "symmetric": true,
                    "method": "minmax"
                  }
                },
                "include": [
                  "*self_attn*",
                  "*mlp*"
                ],
                "exclude": [
                  "*vision_tower*",
                  "*embed_vision*"
                ]
              },
              {
                "type": "linear_quant",
                "qconfig": {
                  "act": {
                    "scope": "per_block",
                    "dtype": "mxfp8",
                    "symmetric": true,
                    "method": "minmax"
                  },
                  "weight": {
                    "scope": "per_block",
                    "dtype": "mxfp8",
                    "symmetric": true,
                    "method": "minmax"
                  }
                },
                "include": [
                  "*vision_tower*"
                ],
                "exclude": [
                  "*embed_vision*"
                ]
              },
              {
                "type": "linear_quant",
                "qconfig": {
                  "act": {
                    "dtype": "mxfp4",
                    "scope": "per_block",
                    "symmetric": true,
                    "method": "minmax",
                    "ext": {
                      "axes": -1
                    }
                  },
                  "weight": {
                    "dtype": "mxfp4",
                    "scope": "per_block",
                    "symmetric": true,
                    "method": "ceil_x",
                    "ext": {
                      "axes": -1,
                      "ceil_x_value": 7.25,
                      "enable_search": true,
                      "search_min": 6.0,
                      "search_max": 12.0,
                      "search_step": 0.25
                    }
                  }
                },
                "include": [
                  "*experts*"
                ],
                "exclude": [
                  "*vision_tower*",
                  "*embed_vision*",
                  "*router*"
                ]
              }
            ]
          }
        ],
        "save": [
          {
            "type": "ascendv1_saver",
            "part_file_size": 4
          }
        ],
        "dataset": "calibImages",
        "default_text": "Describe this image in detail."
      }
    }
  },
  {
    "id": "flux1-w8a8f8-mxfp",
    "source": "lab_practice/flux1/flux1_w8a8f8_mxfp.yaml",
    "category": "SD / DiT 多模态生成",
    "title": "FLUX.1-dev MXFP8 + OnlineQuaRot + FA3",
    "recipe": {
      "apiversion": "multimodal_sd_modelslim_v1",
      "metadata": {
        "config_id": "flux1_w8a8f8_mxfp",
        "score": 90,
        "verified_tags": {
          "FLUX.1-dev": [
            [
              "MindIE-SD",
              "Ascend_950"
            ],
            [
              "MindIE-SD",
              "Atlas_350"
            ]
          ]
        },
        "label": {
          "w_bit": 8,
          "a_bit": 8,
          "is_sparse": false,
          "fa_quant": true
        }
      },
      "spec": {
        "process": [
          {
            "type": "online_quarot",
            "include": [
              "*"
            ]
          },
          {
            "type": "fa3_quant",
            "qconfig": {
              "dtype": "fp8_e4m3",
              "scope": "per_token",
              "symmetric": true,
              "method": "minmax"
            },
            "include": [
              "*"
            ]
          },
          {
            "type": "linear_quant",
            "qconfig": {
              "act": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "minmax"
              },
              "weight": {
                "scope": "per_block",
                "dtype": "mxfp8",
                "symmetric": true,
                "method": "minmax"
              }
            }
          }
        ],
        "save": [
          {
            "type": "mindie_format_saver",
            "part_file_size": 0
          }
        ],
        "multimodal_sd_config": {
          "dump_config": {
            "capture_mode": "args",
            "dump_data_dir": ""
          },
          "model_config": {
            "prompt": "Beautiful illustration of The ocean. in a serene landscape, magic realism, narrative realism, beautiful matte painting, heavenly lighting, retrowave, 4 k hd wallpaper",
            "height": 1024,
            "width": 1024,
            "save_path_suffix": "test",
            "save_path": "./results",
            "num_inference_steps": 50
          }
        }
      }
    }
  },
  {
    "id": "wan2-2-w4a4f4-daos",
    "source": "lab_practice/wan2_2/wan2_2_w4a4f4_mxfp_daos_t2v.yaml",
    "category": "SD / DiT 多模态生成",
    "title": "Wan2.2-T2V-A14B per_expert + TLQ + OASQ",
    "recipe": {
      "apiversion": "multimodal_sd_modelslim_v1",
      "metadata": {
        "config_id": "wan2_2_w4a4f4_mxfp_daos_t2v",
        "score": 80,
        "verified_tags": {
          "Wan2.2-T2V-A14B": [
            [
              "MindIE-SD",
              "Ascend_950"
            ]
          ]
        },
        "label": {
          "w_bit": 4,
          "a_bit": 4,
          "is_sparse": false,
          "fa_quant": true,
          "fa_bit": 4
        }
      },
      "spec": {
        "process": [],
        "dataset": "wan2_2_t2v",
        "per_expert": {
          "low_noise_model": [
            {
              "type": "trainable_linear_quant",
              "train_with_act_quant": false,
              "enable_quanted_input": false,
              "operations": [
                {
                  "type": "minmax_tune"
                },
                {
                  "type": "round_tune"
                }
              ],
              "train_config": {
                "iters": 100,
                "lr": 0.01,
                "gradient_accumulate_steps": 8,
                "select_best": {
                  "mode": "ema",
                  "ema_beta": 0.7,
                  "ema_window_size": 5,
                  "early_stop_patience": -1
                },
                "loss_type": "l1",
                "train_seed": 42
              },
              "strategies": [
                {
                  "qconfig": {
                    "act": {
                      "scope": "per_block",
                      "dtype": "mxfp4",
                      "symmetric": true,
                      "method": "minmax"
                    },
                    "weight": {
                      "scope": "per_block",
                      "dtype": "mxfp4",
                      "symmetric": true,
                      "method": "minmax"
                    }
                  },
                  "include": [
                    "*"
                  ],
                  "exclude": [
                    "*blocks.0.*",
                    "*blocks.1.*",
                    "*blocks.2.*",
                    "*blocks.3.*",
                    "*blocks.4.*"
                  ]
                },
                {
                  "qconfig": {
                    "act": {
                      "scope": "per_block",
                      "dtype": "mxfp8",
                      "symmetric": true,
                      "method": "minmax"
                    },
                    "weight": {
                      "scope": "per_block",
                      "dtype": "mxfp8",
                      "symmetric": true,
                      "method": "minmax"
                    }
                  },
                  "include": [
                    "*blocks.0.*",
                    "*blocks.1.*",
                    "*blocks.2.*",
                    "*blocks.3.*",
                    "*blocks.4.*"
                  ]
                }
              ]
            },
            {
              "type": "online_quarot",
              "include": [
                "*.self_attn.*"
              ]
            },
            {
              "type": "fa3_quant",
              "qconfig": {
                "dtype": "mxfp4",
                "scope": "per_block",
                "symmetric": true,
                "method": "minmax"
              },
              "include": [
                "*self_attn"
              ],
              "exclude": [
                "blocks.0*"
              ]
            },
            {
              "type": "fa3_quant",
              "qconfig": {
                "dtype": "fp8_e4m3",
                "scope": "per_token",
                "symmetric": true,
                "method": "minmax"
              },
              "include": [
                "blocks.0.self_attn"
              ]
            }
          ],
          "high_noise_model": [
            {
              "type": "oasq",
              "max_iters": 8,
              "enable_subgraph_type": [
                "norm-linear"
              ],
              "include": [
                "blocks.*.ffn.*"
              ],
              "exclude": [
                "blocks.0.ffn.*",
                "blocks.1.ffn.*",
                "blocks.2.ffn.*",
                "blocks.3.ffn.*",
                "blocks.4.ffn.*"
              ]
            },
            {
              "type": "trainable_linear_quant",
              "train_with_act_quant": false,
              "enable_quanted_input": false,
              "operations": [
                {
                  "type": "minmax_tune"
                },
                {
                  "type": "round_tune"
                }
              ],
              "train_config": {
                "iters": 100,
                "lr": 0.01,
                "gradient_accumulate_steps": 8,
                "select_best": {
                  "mode": "ema",
                  "ema_beta": 0.7,
                  "ema_window_size": 5,
                  "early_stop_patience": -1
                },
                "loss_type": "l1",
                "train_seed": 42
              },
              "strategies": [
                {
                  "qconfig": {
                    "act": {
                      "scope": "per_block",
                      "dtype": "mxfp4",
                      "symmetric": true,
                      "method": "minmax"
                    },
                    "weight": {
                      "scope": "per_block",
                      "dtype": "mxfp4",
                      "symmetric": true,
                      "method": "minmax"
                    }
                  },
                  "include": [
                    "*"
                  ],
                  "exclude": [
                    "*blocks.0.*",
                    "*blocks.1.*",
                    "*blocks.2.*",
                    "*blocks.3.*",
                    "*blocks.4.*"
                  ]
                },
                {
                  "qconfig": {
                    "act": {
                      "scope": "per_block",
                      "dtype": "mxfp8",
                      "symmetric": true,
                      "method": "minmax"
                    },
                    "weight": {
                      "scope": "per_block",
                      "dtype": "mxfp8",
                      "symmetric": true,
                      "method": "minmax"
                    }
                  },
                  "include": [
                    "*blocks.0.*",
                    "*blocks.1.*",
                    "*blocks.2.*",
                    "*blocks.3.*",
                    "*blocks.4.*"
                  ]
                }
              ]
            },
            {
              "type": "online_quarot",
              "include": [
                "*.self_attn.*"
              ]
            },
            {
              "type": "fa3_quant",
              "qconfig": {
                "dtype": "mxfp4",
                "scope": "per_block",
                "symmetric": true,
                "method": "minmax"
              },
              "include": [
                "*self_attn"
              ],
              "exclude": [
                "blocks.0*"
              ]
            },
            {
              "type": "fa3_quant",
              "qconfig": {
                "dtype": "fp8_e4m3",
                "scope": "per_token",
                "symmetric": true,
                "method": "minmax"
              },
              "include": [
                "blocks.0.self_attn"
              ]
            }
          ]
        },
        "save": [
          {
            "type": "mindie_format_saver",
            "part_file_size": 0
          }
        ],
        "multimodal_sd_config": {
          "dump_config": {
            "enable_dump": true,
            "capture_mode": "args",
            "dump_data_dir": ""
          },
          "inference_config": {
            "size": "1280*720",
            "frame_num": 41,
            "convert_model_dtype": true,
            "task": "t2v-A14B"
          }
        }
      }
    }
  }
];
})();
