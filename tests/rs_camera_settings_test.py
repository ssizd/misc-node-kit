import importlib.util
from pathlib import Path
import sys


root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root.parents[1]))
spec = importlib.util.spec_from_file_location("rs_camera_settings_test_module", root / "nodes_rs_camera_settings.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
parse = module.parse_camera_settings

assert parse("azimuth=90, elevation=30, distance=0.5, roll=-10") == (90., 30., .5, -10., 1.2, 1.)
assert parse("-90, -30, .75, 10") == (-90., -30., .75, 10., 1.2, 1.)
assert parse("180,90,1,45,5,2") == (180., 90., 1., 45., 5., 2.)
assert parse("-180,-90,0,-45,0,0") == (-180., -90., 0., -45., 0., 0.)
assert parse('{"azimuth":-90,"lora_strength":0.8}') == (-90., 0., .5, 0., 1.2, .8)
assert parse("elevation=30; roll=10\nstrength=0.9") == (0., 30., .5, 10., .9, 1.)
for invalid in (
    "__camera__", "0,0,.5", "azimuth=181", "elevation=-91",
    "distance=1.1", "roll=46", "strength=5.1", "lora_strength=-1", "yaw=10",
    "azimuth=0, azimuth=90", "azimuth=0\nazimuth=90", "roll=nan", "roll=inf",
    '{"roll":true}', '{"roll":null}', '{"roll":[]}', '{"roll":0,"roll":1}',
    '{bad}', "azimuth=90 elevation=30", "portrait, yaw=10", "portrait, distance=2",
):
    try:
        parse(invalid)
    except (ValueError, TypeError):
        pass
    else:
        raise AssertionError(f"Invalid settings accepted: {invalid}")

node = module.RSCameraSettingsFromText
assert node.execute("90,30,.5,0").result == (90., 30., .5, 0., 1.2, 1., "", {"azimuth":90., "elevation":30., "distance":.5, "roll":0.})
mixed = "neutral expression, portrait, face focus, centered face, close-up, white background, azimuth=0, elevation=0, distance=0.15, roll=0"
assert node.execute(mixed).result[:7] == (0., 0., .15, 0., 1.2, 1., "neutral expression, portrait, face focus, centered face, close-up, white background")
assert module.split_camera_text("azimuth=90, portrait, elevation=30, white background")[1] == "portrait, white background"
assert module.split_camera_text("(portrait:1.2), white background, roll=10")[1] == "(portrait:1.2), white background"
assert module.split_camera_text("portrait, azimuth=90, , elevation=30, ")[1] == "portrait"
assert module.split_camera_text('{"roll":10}') == ((0., 0., .5, 10., 1.2, 1.), "", {"roll":10.})
assert node.execute("portrait, white background").result[-2:] == ("portrait, white background", {})
assert node.execute("portrait, distance=0.15").result[-2:] == ("portrait", {"distance":.15})
assert node.execute("").result[-2:] == ("", {})
assert node.execute("{}").result[-1] == {}
assert node.execute("azimuth=0").result[-1] == {"azimuth":0.}
assert [o.id for o in node.define_schema().outputs] == [*module.CAMERA_FIELDS, "prompt", "camera_settings"]
assert node.INPUT_TYPES()["required"]["camera_text"][0] == "STRING"
assert tuple(node.RETURN_TYPES) == ("FLOAT",) * 6 + ("STRING", "RS_CAMERA_SETTINGS")
assert module.NODE_CLASS_MAPPINGS["RSCameraSettingsFromText"] is node
print("RS camera settings parser and V3 schema checks passed.")
