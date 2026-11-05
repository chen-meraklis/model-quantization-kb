import argparse
import hashlib
import json
import re
import subprocess
import urllib.request
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description="Pin public model config and weight index metadata; never download weight payloads.")
    parser.add_argument("--output", type=Path, default=Path("assets/runtime/model-evidence.js"))
    parser.add_argument("--offline", action="store_true")
    parser.add_argument("--cache", type=Path, default=Path("_refs/model-metadata"))
    parser.add_argument("--transformers", type=Path, default=Path("_refs/transformers"))
    args = parser.parse_args()
    proxy = subprocess.run(["git", "config", "--get", "http.proxy"], capture_output=True, text=True).stdout.strip()
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({"https": proxy, "http": proxy}) if proxy else urllib.request.ProxyHandler())

    def download(url, limit=32 * 1024 * 1024):
        with opener.open(url, timeout=45) as response:
            content = response.read(limit + 1)
        if len(content) > limit:
            raise ValueError("Metadata exceeds size limit")
        return content

    snapshot = {"schema": "quant-kb.evidence.v1", "models": {}}
    if (args.transformers / "src/transformers").exists():
        snapshot["transformersRevision"] = subprocess.check_output(["git", "-C", str(args.transformers), "rev-parse", "HEAD"], text=True).strip()
    for key, repository in [("qwen38", "Qwen/Qwen3.8-Flash-Next"), ("glm53", "zai-org/GLM-5.3")]:
        if args.offline:
            directories = sorted((args.cache / repository.replace("/", "--")).iterdir())
            if len(directories) != 1:
                raise ValueError("Offline cache must contain exactly one pinned revision per model")
            revision = directories[0].name
        else:
            revision = json.loads(download(f"https://huggingface.co/api/models/{repository}"))["sha"]
        directory = args.cache / repository.replace("/", "--") / revision
        directory.mkdir(parents=True, exist_ok=True)
        record = {"repository": repository, "revision": revision, "files": {}}
        for filename in ["config.json", "model.safetensors.index.json"]:
            url = f"https://huggingface.co/{repository}/resolve/{revision}/{filename}"
            content = (directory / filename).read_bytes() if args.offline else download(url)
            (directory / filename).write_bytes(content)
            record["files"][filename] = {"url": url, "sha256": hashlib.sha256(content).hexdigest()}
            data = json.loads(content)
            if filename == "config.json":
                record["config"] = data
            else:
                names = list(data.get("weight_map", {}))
                record["tensorCount"] = len(names)
                record["totalBytes"] = data.get("metadata", {}).get("total_size")
                config = record["config"].get("text_config", record["config"])
                main_layers = config["num_hidden_layers"]
                mtp_names = [name for name in names if re.search(r"mtp|predict", name, re.I) or ((match := re.search(r"layers\.(\d+)\.", name)) and int(match.group(1)) >= main_layers)]
                record["mtpTensorCount"] = len(mtp_names)
                record["mtpParameters"] = sorted(set(re.sub(r"(?<=experts\.)\d+(?=\.)", "{expert}", name) for name in mtp_names))
                record["layerSamples"] = [name for name in names if re.search(r"layers\.[0-3]\.", name)][:220]
                layer_numbers = [int(match.group(1)) for name in names if (match := re.search(r"layers\.(\d+)\.", name))]
                record["indexedLayerNumbers"] = sorted(set(layer_numbers))
                record["pleLayers"] = sorted({int(match.group(1)) for name in names if (match := re.search(r"layers\.(\d+)\.ple\.", name))})
                record["parameterTemplates"] = sorted(set(re.sub(r"(?<=\.)\d+(?=\.)", "{index}", name) for name in names))
        source_family = "qwen4_exp" if key == "qwen38" else "glm_moe_dsa"
        source_file = f"src/transformers/models/{source_family}/modeling_{source_family}.py"
        source_path = args.transformers / source_file
        if source_path.exists() and snapshot.get("transformersRevision"):
            source = source_path.read_text(encoding="utf-8")
            record["implementation"] = {
                "revision": snapshot["transformersRevision"],
                "url": f"https://github.com/huggingface/transformers/blob/{snapshot['transformersRevision']}/{source_file}",
                "sha256": hashlib.sha256(source_path.read_bytes()).hexdigest(),
                "mtpLoadIgnored": '^mtp.*' in source,
                "hasMtpSymbols": bool(re.search(r"mtp|nextn|eh_proj", source, re.I)),
            }
        snapshot["models"][key] = record
        config = record["config"].get("text_config", record["config"])
        print(json.dumps({"id": key, "revision": revision, "model_type": config.get("model_type"), "layers": config.get("num_hidden_layers"), "tensors": record["tensorCount"], "mtp_parameters": len(record["mtpParameters"]), "cache": str(directory)}, ensure_ascii=False))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text("export default " + json.dumps(snapshot, ensure_ascii=False, indent=2) + ";\n", encoding="utf-8")


if __name__ == "__main__":
    main()
