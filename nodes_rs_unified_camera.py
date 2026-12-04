"""Wildcard overrides around the installed, unmodified RS camera node."""

import math

from comfy_api.latest import io
from comfy_execution.graph_utils import GraphBuilder

from .nodes_rs_camera_settings import CAMERA_FIELDS


def installed_camera():
    import nodes

    camera = nodes.NODE_CLASS_MAPPINGS.get("RSUnifiedCameraControl")
    if camera is None:
        raise RuntimeError("RS MultiCharacter Sampler 패키지를 설치하고 ComfyUI를 재시작하세요.")
    return camera


class WildcardRSUnifiedCameraControl(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        camera = installed_camera()
        inputs = []
        widgets = {"FLOAT": io.Float, "INT": io.Int, "STRING": io.String, "BOOLEAN": io.Boolean}
        for group in ("required", "optional"):
            for name, spec in camera.INPUT_TYPES().get(group, {}).items():
                kind = spec[0]
                options = dict(spec[1]) if len(spec) > 1 else {}
                options["optional"] = group == "optional"
                if name == "camera_mode":
                    options["default"] = "camera_and_lora"
                if "forceInput" in options:
                    options["force_input"] = options.pop("forceInput")
                if isinstance(kind, list):
                    inputs.append(io.Combo.Input(name, options=kind, **options))
                elif kind in widgets:
                    inputs.append(widgets[kind].Input(name, **options))
                else:
                    inputs.append(io.Custom(kind).Input(name, **options))
        inputs.append(io.Custom("RS_CAMERA_SETTINGS").Input(
            "camera_settings", optional=True,
            tooltip="텍스트에서 명시한 값만 덮어씁니다. 생략한 값은 이 노드의 수동·그림 조절값을 사용합니다.",
        ))
        return io.Schema(
            node_id="WildcardRSUnifiedCameraControl",
            display_name="RS Unified Camera Control (Wildcard)",
            category="RS/Camera",
            description="RS 원본 파일 수정 없이 통합 카메라와 그림 편집기를 사용합니다. camera_settings를 연결하고 숫자 입력선은 해제하세요. random_mode=off로 사용합니다. RS MultiCharacter Sampler 설치가 필요합니다.",
            inputs=inputs,
            outputs=[io.Custom(kind).Output(display_name=name)
                     for kind, name in zip(camera.RETURN_TYPES, camera.RETURN_NAMES)],
            enable_expand=True,
        )

    @classmethod
    def execute(cls, camera_settings=None, **kwargs):
        if camera_settings is not None:
            if not isinstance(camera_settings, dict) or any(name not in CAMERA_FIELDS for name in camera_settings):
                raise ValueError("RS Camera Settings from Text의 camera_settings 출력을 연결하세요.")
            for name, value in camera_settings.items():
                _, low, high = CAMERA_FIELDS[name]
                if type(value) not in (int, float) or not math.isfinite(value) or not low <= value <= high:
                    raise ValueError(f"Camera {name}: use a finite number from {low} to {high}.")
            kwargs.update(camera_settings)
        graph = GraphBuilder()
        camera = graph.node("RSUnifiedCameraControl", id="camera", **kwargs)
        return io.NodeOutput(*(camera.out(i) for i in range(4)), expand=graph.finalize())


NODE_CLASS_MAPPINGS = {"WildcardRSUnifiedCameraControl": WildcardRSUnifiedCameraControl}
NODE_DISPLAY_NAME_MAPPINGS = {"WildcardRSUnifiedCameraControl": "RS Unified Camera Control (Wildcard)"}
