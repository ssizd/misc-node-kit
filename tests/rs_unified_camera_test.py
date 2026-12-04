import importlib
import importlib.util
import json
from pathlib import Path
import sys
import types
from unittest.mock import patch


root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root.parents[1]))
package = types.ModuleType("_wildcard_rs_camera_test")
package.__path__ = [str(root)]
sys.modules[package.__name__] = package
module = importlib.import_module(package.__name__ + ".nodes_rs_unified_camera")

rs_root = root.parent / "ComfyUI_RS_MultiCharacter_Sampler"
rs_package = types.ModuleType("_original_rs_camera_test")
rs_package.__path__ = [str(rs_root)]
sys.modules[rs_package.__name__] = rs_package
camera = importlib.import_module(rs_package.__name__ + ".camera_control")
nodes = types.ModuleType("nodes")
nodes.NODE_CLASS_MAPPINGS = {"RSUnifiedCameraControl": camera.RSUnifiedCameraControl}

with patch.dict(sys.modules, {"nodes": nodes}):
    node = module.WildcardRSUnifiedCameraControl
    schema = node.INPUT_TYPES()
    original = camera.RSUnifiedCameraControl.INPUT_TYPES()
    assert "camera_settings" not in original["optional"], "Original RS must remain unmodified"
    assert schema["optional"]["camera_settings"][0] == "RS_CAMERA_SETTINGS"
    assert schema["required"]["camera_mode"][1]["default"] == "camera_and_lora"
    locale = json.loads((root / "locales/ko/nodeDefs.json").read_text(encoding="utf-8"))["WildcardRSUnifiedCameraControl"]
    assert locale["inputs"]["base_prompt"]["name"] == "\uacf5\ud1b5 \ud504\ub86c\ud504\ud2b8"
    assert locale["inputs"]["azimuth"]["name"] == "\uc88c\uc6b0 \uac01\ub3c4"
    for group in ("required", "optional"):
        for name, spec in original[group].items():
            converted = schema[group][name]
            if isinstance(spec[0], list):
                assert converted[0] == "COMBO" and converted[1]["options"] == spec[0]
            else:
                assert converted[0] == spec[0], (name, converted, spec)
            for key, value in (spec[1] if len(spec) > 1 else {}).items():
                assert converted[1][key] == value, (name, key)
    assert tuple(node.RETURN_TYPES) == camera.RSUnifiedCameraControl.RETURN_TYPES
    assert tuple(node.RETURN_NAMES) == camera.RSUnifiedCameraControl.RETURN_NAMES
    manual = dict(camera_mode="prompt_only", azimuth=65., elevation=22., distance=.72, roll=-8., lora_strength=.35)
    result = node.execute(camera_settings={"distance":.15, "azimuth":0.}, **manual)
    child = next(iter(result.expand.values()))
    assert child["class_type"] == "RSUnifiedCameraControl"
    assert child["inputs"] == {**manual, "distance":.15, "azimuth":0.}
    assert len(result.result) == 4
    assert manual["distance"] == .72
    unchanged = node.execute(camera_settings={}, **manual)
    assert next(iter(unchanged.expand.values()))["inputs"] == manual
    updated = node.execute(camera_settings={"distance":.15}, **{**manual, "azimuth":-75.})
    assert next(iter(updated.expand.values()))["inputs"]["azimuth"] == -75.
    for bad in ([], {"yaw":10}, {"roll":True}, {"distance":2}, {"strength":float("nan")}):
        try:
            node.execute(camera_settings=bad, **manual)
        except ValueError:
            pass
        else:
            raise AssertionError(f"Invalid settings accepted: {bad}")
    nodes.NODE_CLASS_MAPPINGS.clear()
    try:
        module.installed_camera()
    except RuntimeError:
        pass
    else:
        raise AssertionError("Missing RS dependency was not reported")

print("Wildcard RS camera: native schema, graph delegation, manual fallback and original RS isolation passed.")
