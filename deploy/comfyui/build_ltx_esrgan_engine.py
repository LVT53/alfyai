"""Export the installed Real-ESRGAN x2 checkpoint and build an alfyroot engine."""

import argparse
from pathlib import Path
import tempfile

from spandrel import ModelLoader
import tensorrt as trt
import torch


def build(weights, output):
    if not torch.cuda.is_available():
        raise RuntimeError("Run this on the GPU that will execute the engine")

    torch.set_num_threads(4)
    model = ModelLoader().load_from_file(weights).eval()
    if model.scale != 2:
        raise ValueError("Expected the existing Real-ESRGAN x2 checkpoint")
    logger = trt.Logger(trt.Logger.WARNING)
    builder = trt.Builder(logger)
    network = builder.create_network(0)
    parser = trt.OnnxParser(network, logger)
    with tempfile.TemporaryDirectory(prefix="alfy-ltx-onnx-") as directory:
        onnx = Path(directory) / "real-esrgan.onnx"
        torch.onnx.export(
            model.model, (torch.rand(1, 3, 64, 64),), str(onnx),
            dynamo=False, opset_version=18, input_names=["frame"],
            output_names=["upscaled"],
            dynamic_axes={
                "frame": {2: "height", 3: "width"},
                "upscaled": {2: "height2", 3: "width2"},
            },
        )
        if not parser.parse_from_file(str(onnx)):
            raise RuntimeError([str(parser.get_error(i)) for i in range(parser.num_errors)])

    config = builder.create_builder_config()
    config.set_flag(trt.BuilderFlag.FP16)
    config.builder_optimization_level = 2
    config.set_memory_pool_limit(trt.MemoryPoolType.WORKSPACE, 512 * 1024**2)
    profile = builder.create_optimization_profile()
    profile.set_shape("frame", (1, 3, 32, 32), (1, 3, 512, 512), (1, 3, 512, 512))
    if config.add_optimization_profile(profile) < 0:
        raise RuntimeError("Invalid Real-ESRGAN tile profile")
    engine = builder.build_serialized_network(network, config)
    if engine is None:
        raise RuntimeError("Unable to build the Real-ESRGAN TensorRT engine")
    with output.open("xb") as file:
        file.write(bytes(engine))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("weights", type=Path)
    cli.add_argument("output", type=Path, help="new .plan path")
    args = cli.parse_args()
    build(args.weights, args.output)
