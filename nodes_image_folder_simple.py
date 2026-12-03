"""Load exactly one image from a deterministically ordered folder."""

import hashlib
import json
import os
from pathlib import Path
import re

import numpy as np
from PIL import Image, ImageOps
import torch


EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff", ".gif", ".apng", ".avif"}
SORT_METHODS = ["Numerical (ASC)", "Numerical (DESC)", "Alphabetical (ASC)",
                "Alphabetical (DESC)", "Datetime (ASC)", "Datetime (DESC)"]


def _folder(value):
    value = str(value or "").strip().strip('"')
    if not value:
        raise ValueError("Set folder_path to an image folder.")
    path = Path(os.path.expandvars(os.path.expanduser(value)))
    if not path.is_absolute():
        import folder_paths
        path = Path(folder_paths.get_input_directory()) / path
    if not path.is_dir():
        raise ValueError(f"Image folder does not exist: {path}")
    return path.resolve()


def _natural(value):
    return tuple((1, int(part)) if part.isdigit() else (0, part.casefold())
                 for part in re.split(r"(\d+)", value))


def _select(folder_path, seed, include_subfolders, sort_method):
    root = _folder(folder_path)
    files = []
    for directory, dirs, names in os.walk(root, followlinks=False):
        dirs.sort(key=str.casefold)
        for name in names:
            path = Path(directory) / name
            if path.suffix.lower() in EXTENSIONS and path.is_file():
                files.append(path)
        if not include_subfolders:
            break
    if not files:
        raise ValueError(f"No images found in folder: {root}")
    if sort_method not in SORT_METHODS:
        raise ValueError(f"Unknown image sort method: {sort_method}")
    relative = lambda path: path.relative_to(root).as_posix()
    files.sort(key=lambda path: (relative(path).casefold(), relative(path)))
    if sort_method.startswith("Numerical"):
        files.sort(key=lambda path: _natural(relative(path)))
    elif sort_method.startswith("Datetime"):
        files.sort(key=lambda path: path.stat().st_mtime_ns)
    if sort_method.endswith("(DESC)"):
        files.reverse()
    if int(seed) < 0:
        raise ValueError("seed must be zero or greater.")
    return root, files, files[int(seed) % len(files)]


class ImageFromFolderSimple:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "folder_path": ("STRING", {"default": "", "tooltip": "Absolute image folder, or a path relative to ComfyUI/input."}),
            "seed": ("INT", {"default": 0, "min": 0, "max": 0xffffffffffffffff,
                "control_after_generate": True,
                "tooltip": "0 selects the first image. Increment loads the next image and wraps at the end."}),
            "include_subfolders": ("BOOLEAN", {"default": False}),
            "sort_method": (SORT_METHODS, {"default": "Numerical (ASC)"}),
        }}

    RETURN_TYPES = ("IMAGE", "MASK", "STRING", "STRING", "STRING", "INT")
    RETURN_NAMES = ("image", "mask", "filename", "filename_no_ext", "full_path", "image_count")
    FUNCTION = "load_image"
    CATEGORY = "Wildcard Image Iterator/image"
    DESCRIPTION = "Loads one image only. Original resolution is preserved. Animated files use the first frame. Seed increment cycles through sorted images."

    @classmethod
    def IS_CHANGED(cls, folder_path, seed=0, include_subfolders=False, sort_method="Numerical (ASC)"):
        try:
            root, files, selected = _select(folder_path, seed, include_subfolders, sort_method)
            stat = selected.stat()
            data = (str(root), [path.relative_to(root).as_posix() for path in files],
                    str(selected), stat.st_mtime_ns, stat.st_size)
            return hashlib.sha256(json.dumps(data, ensure_ascii=True).encode()).hexdigest()
        except (OSError, ValueError):
            return float("nan")

    def load_image(self, folder_path, seed=0, include_subfolders=False, sort_method="Numerical (ASC)"):
        _, files, selected = _select(folder_path, seed, include_subfolders, sort_method)
        with Image.open(selected) as source:
            source.seek(0)
            frame = ImageOps.exif_transpose(source)
            if frame.mode == "I":
                frame = frame.point(lambda value: value * (1 / 255))
            image = torch.from_numpy(np.asarray(frame.convert("RGB")).astype(np.float32) / 255.0).unsqueeze(0)
            if "A" in frame.getbands() or "transparency" in frame.info:
                alpha = np.asarray(frame.convert("RGBA").getchannel("A")).astype(np.float32) / 255.0
                mask = 1.0 - torch.from_numpy(alpha).unsqueeze(0)
            else:
                mask = torch.zeros(image.shape[:3], dtype=torch.float32)
        return image, mask, selected.name, selected.stem, str(selected), len(files)


NODE_CLASS_MAPPINGS = {"ImageFromFolderSimple": ImageFromFolderSimple}
NODE_DISPLAY_NAME_MAPPINGS = {"ImageFromFolderSimple": "Load Image From Folder (Simple)"}
