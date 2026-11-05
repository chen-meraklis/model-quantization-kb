import argparse
import json
import struct
from pathlib import Path


def read_json(path):
    with path.open(encoding="utf-8-sig") as stream:
        return json.load(stream)


def tensor_headers(directory):
    tensors = {}
    for path in sorted(directory.glob("*.safetensors")):
        with path.open("rb") as stream:
            prefix = stream.read(8)
            if len(prefix) != 8:
                raise ValueError(f"{path.name}: incomplete safetensors header")
            length = struct.unpack("<Q", prefix)[0]
            if not 2 <= length <= 32 * 1024 * 1024 or length + 8 > path.stat().st_size:
                raise ValueError(f"{path.name}: invalid or oversized safetensors header")
            header = json.loads(stream.read(length))
        for name, metadata in header.items():
            if name == "__metadata__":
                continue
            if name in tensors:
                raise ValueError(f"Duplicate tensor across shards: {name}")
            tensors[name] = {"dtype": metadata["dtype"], "shape": metadata["shape"], "file": path.name}
    return tensors


def inspect_transformers(directory):
    try:
        import torch
        import transformers
        from transformers import AutoConfig, AutoModelForCausalLM
    except ImportError as error:
        raise ValueError("--inspect-transformers requires installed torch and transformers") from error
    config = AutoConfig.from_pretrained(directory, local_files_only=True, trust_remote_code=False)
    with torch.device("meta"):
        model = AutoModelForCausalLM.from_config(config, trust_remote_code=False)
    modules = {name: {"className": type(module).__name__} for name, module in model.named_modules()}
    parameters = {
        name: {"shape": list(parameter.shape), "dtype": str(parameter.dtype)}
        for name, parameter in model.named_parameters(remove_duplicate=False)
    }
    return modules, parameters, transformers.__version__


def main():
    parser = argparse.ArgumentParser(description="Export local config and weight headers for runtime.html; no inference or weight payload loading.")
    parser.add_argument("model_directory", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--quant-config", type=Path)
    parser.add_argument("--revision", help="User-supplied source revision, not independently verified")
    parser.add_argument("--inspect-transformers", action="store_true", help="Build modules on meta device using locally installed Transformers; custom remote code is disabled")
    args = parser.parse_args()
    try:
        directory = args.model_directory.resolve(strict=True)
        config = read_json(directory / "config.json")
        text_config = config.get("text_config", config)
        quantization = text_config.get("quantization_config", config.get("quantization_config"))
        if args.quant_config:
            if quantization:
                raise ValueError("Both config.json and --quant-config contain quantization settings; choose one authoritative configuration")
            quantization = read_json(args.quant_config)
        data = {
            "schema": "quant-kb.model.v1",
            "config": config,
            "filename": "config.json",
            "quantization": quantization,
            "tensors": tensor_headers(directory),
            "revision": args.revision or config.get("_commit_hash"),
            "evidence": "Local config and safetensors headers; no forward execution. Revision supplied by user/config.",
        }
        if args.inspect_transformers:
            modules, parameters, version = inspect_transformers(directory)
            data.update(modules=modules, parameters=parameters, transformersVersion=version)
        if args.output.exists():
            raise ValueError(f"Output already exists: {args.output}; choose a new output path")
        with args.output.open("x", encoding="utf-8") as stream:
            json.dump(data, stream, ensure_ascii=False, indent=2)
        print(f"Exported {len(data['tensors'])} tensor headers to {args.output}")
    except (ValueError, OSError, KeyError, RuntimeError) as error:
        parser.exit(1, f"Export failed: {error}\n")


if __name__ == "__main__":
    main()
