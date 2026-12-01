"""LTX finishing node for alfyroot's dedicated ComfyUI service."""

import logging
import math
import os
from pathlib import Path
import subprocess
import tempfile

import av
import folder_paths
import torch

from comfy import model_management, utils

ENGINE_PATH = os.environ.get("ALFY_LTX_UPSCALE_ENGINE")
LOG = logging.getLogger(__name__)


class TensorRTUpscaler:
    def __init__(self, path):
        import tensorrt as trt

        self.logger = trt.Logger(trt.Logger.WARNING)
        self.runtime = trt.Runtime(self.logger)
        self.engine = self.runtime.deserialize_cuda_engine(Path(path).read_bytes())
        if self.engine is None:
            raise RuntimeError("Could not load the Real-ESRGAN TensorRT engine")
        self.context = self.engine.create_execution_context()
        if self.context is None:
            raise RuntimeError("Could not create the Real-ESRGAN TensorRT context")

    def __call__(self, tile):
        source = tile.contiguous()
        if not self.context.set_input_shape("frame", tuple(source.shape)):
            raise RuntimeError(f"Unsupported Real-ESRGAN tile shape: {tuple(source.shape)}")
        output = torch.empty(
            tuple(self.context.get_tensor_shape("upscaled")),
            device=source.device, dtype=torch.float32,
        )
        self.context.set_tensor_address("frame", source.data_ptr())
        self.context.set_tensor_address("upscaled", output.data_ptr())
        if not self.context.execute_async_v3(torch.cuda.current_stream(source.device).cuda_stream):
            raise RuntimeError("Real-ESRGAN TensorRT inference failed")
        return output


def write_audio(path, audio, frames, fps):
    rate = int(audio["sample_rate"])
    waveform = audio["waveform"][0, :, :math.ceil(rate * frames / fps)]
    layout = {1: "mono", 2: "stereo", 6: "5.1"}[waveform.shape[0]]
    samples = waveform.float().cpu().contiguous().numpy()
    frame = av.AudioFrame.from_ndarray(samples, format="fltp", layout=layout)
    frame.sample_rate = rate
    with av.open(str(path), "w") as file:
        stream = file.add_stream("pcm_f32le", rate=rate, layout=layout)
        file.mux(stream.encode(frame))
        file.mux(stream.encode(None))


def save_frames(images, audio, fps, output):
    count, height, width, _ = images.shape
    device = model_management.get_torch_device()
    model_management.free_memory(1024**3, device)
    upscaler = TensorRTUpscaler(ENGINE_PATH)
    stream = torch.cuda.Stream(device=device)
    stream.wait_stream(torch.cuda.current_stream(device))
    progress = utils.ProgressBar(count)
    # Use a fixed-memory pipeline: one upscaled frame on the CPU and a bounded
    # pipe to the encoder, even for a long square video.
    with tempfile.TemporaryDirectory(prefix="alfy-ltx-finish-", dir=output.parent) as scratch:
        scratch = Path(scratch)
        audio_path = scratch / "sound.wav"
        staged = scratch / "clip.mp4"
        write_audio(audio_path, audio, count, fps)
        command = [
            "/usr/bin/ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin",
            "-filter_threads", "4", "-f", "rawvideo", "-pixel_format", "rgb24",
            "-video_size", f"{width * 2}x{height * 2}", "-framerate", str(fps), "-i", "pipe:0",
            "-i", str(audio_path), "-map", "0:v:0", "-map", "1:a:0",
            "-vf", "scale=out_color_matrix=bt709,format=yuv420p",
            "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709",
            "-color_trc", "iec61966-2-1", "-c:v", "h264_nvenc", "-preset", "p6", "-tune", "hq",
            "-rc", "vbr", "-b:v", "0", "-cq", "20" if count > 121 else "21",
            "-spatial_aq", "1", "-bf", "3", "-c:a", "aac", "-b:a", "128k", str(staged),
        ]
        with (scratch / "ffmpeg.log").open("w+b") as errors:
            process = subprocess.Popen(command, stdin=subprocess.PIPE, stderr=errors)
            try:
                with torch.cuda.stream(stream), torch.inference_mode():
                    for image in images:
                        model_management.throw_exception_if_processing_interrupted()
                        frame = image[..., :3].movedim(-1, 0).unsqueeze(0).to(
                            device=device, dtype=torch.float32,
                        )
                        pixels = utils.tiled_scale(
                            frame, upscaler, tile_x=512, tile_y=512, overlap=32,
                            upscale_amount=2, output_device="cpu",
                        )
                        rgb = pixels[0].movedim(0, -1).mul_(255).clamp_(0, 255).byte().contiguous()
                        process.stdin.write(memoryview(rgb.numpy()))
                        progress.update(1)
                process.stdin.close()
                if process.wait(timeout=30):
                    raise RuntimeError("NVENC failed to encode the clip")
                staged.replace(output)
            except (BrokenPipeError, RuntimeError) as error:
                # The temp directory is removed even if ComfyUI cancels a take.
                errors.seek(0)
                LOG.error("LTX finishing failed: %s", errors.read().decode(errors="replace").strip())
                raise error
            finally:
                if process.poll() is None:
                    process.kill()
                    process.wait()
                process.stdin.close()


class AlfyLtxFinish:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "images": ("IMAGE",),
            "audio": ("AUDIO",),
            "fps": ("INT", {"default": 24, "min": 24, "max": 24}),
            "filename_prefix": ("STRING", {"default": "video/alfyai"}),
        }}

    RETURN_TYPES = ()
    FUNCTION = "finish"
    CATEGORY = "video"
    OUTPUT_NODE = True

    def finish(self, images, audio, fps, filename_prefix):
        directory, filename, counter, subfolder, _ = folder_paths.get_save_image_path(
            filename_prefix, folder_paths.get_output_directory(),
            images.shape[2] * 2, images.shape[1] * 2,
        )
        name = f"{filename}_{counter:05}_.mp4"
        save_frames(images, audio, fps, Path(directory) / name)
        return {"ui": {"videos": [{"filename": name, "subfolder": subfolder, "type": "output"}]}}


NODE_CLASS_MAPPINGS = {}
if ENGINE_PATH and Path(ENGINE_PATH).is_file():
    try:
        import tensorrt  # noqa: F401
    except ImportError:
        LOG.exception("TensorRT is unavailable for LTX finishing")
    else:
        NODE_CLASS_MAPPINGS["AlfyLtxFinish"] = AlfyLtxFinish
