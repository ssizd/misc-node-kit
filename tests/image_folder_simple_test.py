import importlib.util
import os
from pathlib import Path
import sys
import tempfile
import types
from unittest.mock import patch

from PIL import Image


spec = importlib.util.spec_from_file_location("image_folder_simple_test_module", Path(__file__).resolve().parents[1] / "nodes_image_folder_simple.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
node = module.ImageFromFolderSimple()

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    Image.new("RGB", (30, 20), "red").save(root / "image2.png")
    Image.new("RGB", (40, 25), "blue").save(root / "image10.png")
    (root / "nested").mkdir()
    Image.new("RGBA", (12, 10), (0, 255, 0, 128)).save(root / "nested" / "alpha.png")
    (root / "ignore.txt").write_text("not an image")
    with patch.object(module.Image, "open", wraps=Image.open) as opened:
        output = node.load_image(str(root))
        assert opened.call_count == 1
    assert tuple(output[0].shape) == (1, 20, 30, 3)
    assert tuple(output[1].shape) == (1, 20, 30)
    assert output[1].sum() == 0
    assert output[2:] == ("image2.png", "image2", str(root / "image2.png"), 2)
    assert node.load_image(str(root), seed=1)[2] == "image10.png"
    assert node.load_image(str(root), seed=2)[2] == "image2.png"
    assert node.load_image(str(root), seed=0, sort_method="Alphabetical (ASC)")[2] == "image10.png"
    assert node.load_image(str(root), sort_method="Numerical (DESC)")[2] == "image10.png"
    alpha = node.load_image(str(root), seed=2, include_subfolders=True)
    assert alpha[2] == "alpha.png" and alpha[5] == 3
    assert abs(float(alpha[1][0, 0, 0]) - (1 - 128 / 255)) < 1e-6
    os.utime(root / "image2.png", ns=(1000000000, 1000000000))
    os.utime(root / "image10.png", ns=(2000000000, 2000000000))
    assert node.load_image(str(root), sort_method="Datetime (ASC)")[2] == "image2.png"
    assert node.load_image(str(root), sort_method="Datetime (DESC)")[2] == "image10.png"
    initial = node.IS_CHANGED(str(root))
    assert initial == node.IS_CHANGED(str(root))
    Image.new("RGB", (35, 20), "green").save(root / "image2.png")
    assert initial != node.IS_CHANGED(str(root))
    Image.new("RGB", (5, 5), "white").save(root / "image3.png")
    assert node.load_image(str(root))[5] == 3
    assert initial != node.IS_CHANGED(str(root))
    folder_paths = types.ModuleType("folder_paths")
    folder_paths.get_input_directory = lambda: str(root)
    with patch.dict(sys.modules, {"folder_paths": folder_paths}):
        assert node.load_image("nested")[2] == "alpha.png"
    (root / "empty").mkdir()
    try:
        node.load_image(str(root / "empty"))
    except ValueError as error:
        assert "No images" in str(error)
    else:
        raise AssertionError("Empty folder accepted")
    assert node.INPUT_TYPES()["required"]["seed"][1]["control_after_generate"] is True
    assert not getattr(node, "OUTPUT_IS_LIST", False)

print("Simple image folder loader single-image, sorting, wrap and cache tests passed.")
