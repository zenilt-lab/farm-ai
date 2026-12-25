"""
Second opinion for tomato leaf photos: a free, already trained model that runs on our own server.

Model: ixrbhii/tomato-disease-convnext (CC BY 4.0), converted to ONNX. The file is not in the repository;
the Dockerfile downloads it. Without the file or onnxruntime the app works as before, with one check only.
"""

from __future__ import annotations

import io
import logging
import os
import threading
from pathlib import Path
from typing import Optional

logger = logging.getLogger("uvicorn.error")

MODEL_FILE = Path(os.getenv("LEAF_MODEL_FILE", Path(__file__).resolve().parents[2] / "models" / "tomato-leaf.onnx"))

# In the order of the model's answers. None: a problem we did not test it on, so we never say it.
_LABELS = (
    "bacterial_spot", "early_blight", None, "healthy_leaf", "late_blight", None, "leaf_mold",
    "mosaic_virus", "septoria", "spider_mites", None, None, "leaf_curl_virus",
)
_SIZE = 224
_lock = threading.Lock()  # one photo at a time: the free server has little memory
_session = None


def _load():
    global _session
    if _session is None:
        import onnxruntime

        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = 1
        options.enable_cpu_mem_arena = False
        _session = onnxruntime.InferenceSession(str(MODEL_FILE), options, providers=["CPUExecutionProvider"])
    return _session


def second_opinion(crop_id: str, image_bytes: bytes) -> Optional[str]:
    """The problem id this model sees, or None when it cannot help. Never raises."""
    if crop_id != "tomato" or not MODEL_FILE.is_file():
        return None
    try:
        import numpy as np
        from PIL import Image, ImageOps

        with _lock:
            image = Image.open(io.BytesIO(image_bytes))
            image.draft("RGB", (_SIZE * 3, _SIZE * 3))  # reads a big phone photo small, to save memory
            image = ImageOps.exif_transpose(image).convert("RGB")
            scale = _SIZE / min(image.size)
            image = image.resize((round(image.width * scale), round(image.height * scale)), Image.Resampling.BILINEAR)
            left, top = (image.width - _SIZE) // 2, (image.height - _SIZE) // 2
            pixels = np.asarray(image.crop((left, top, left + _SIZE, top + _SIZE)), dtype="float32") / 255
            pixels = (pixels - np.array([0.485, 0.456, 0.406], "float32")) / np.array([0.229, 0.224, 0.225], "float32")
            scores = _load().run(None, {"x": pixels.transpose(2, 0, 1)[None]})[0][0]
        return max((s, label) for s, label in zip(scores.tolist(), _LABELS) if label)[1]
    except Exception as exc:
        logger.warning("Second leaf check failed: %s", type(exc).__name__)
        return None
