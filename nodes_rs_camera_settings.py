"""Convert one wildcard result into RS Unified Camera Control inputs."""

import json
import math
import re

from comfy_api.latest import io


CAMERA_FIELDS = {
    "azimuth": (0., -180., 180.),
    "elevation": (0., -90., 90.),
    "distance": (.5, 0., 1.),
    "roll": (0., -45., 45.),
    "strength": (1.2, 0., 5.),
    "lora_strength": (1., 0., 2.),
}


def split_camera_text(text):
    text = text.strip()
    prompt_parts = []
    if "__" in text:
        raise ValueError("__와카__는 Wildcard Text Processor에서 먼저 추출하세요.")
    if text.startswith("{"):
        pairs = json.loads(text, object_pairs_hook=list)
        if not isinstance(pairs, list) or any(not isinstance(p, tuple) or len(p) != 2 for p in pairs):
            raise ValueError("카메라 JSON은 설정 이름과 숫자로 된 객체여야 합니다.")
    elif "=" in text:
        pairs = []
        for part in re.split(r"[,;\n]+", text):
            if not part.strip():
                continue
            key, separator, value = part.partition("=")
            if not separator:
                prompt_parts.append(part.strip())
                continue
            pairs.append((key.strip(), value.strip()))
    else:
        values = [part.strip() for part in text.split(",")]
        numeric = all(re.fullmatch(r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?", value) for value in values)
        if numeric:
            if len(values) not in (4, 6):
                raise ValueError("숫자 형식은 azimuth, elevation, distance, roll 순서로 4개 또는 강도까지 6개를 입력하세요.")
            pairs = list(zip(CAMERA_FIELDS, values))
        else:
            pairs = []
            if text:
                prompt_parts.append(text)
    settings = {name: spec[0] for name, spec in CAMERA_FIELDS.items()}
    seen = set()
    for name, value in pairs:
        if name not in CAMERA_FIELDS:
            raise ValueError(f"알 수 없는 카메라 설정: {name}. 사용 가능: {', '.join(CAMERA_FIELDS)}")
        if name in seen:
            raise ValueError(f"카메라 설정이 중복되었습니다: {name}. 와카 전체 목록 대신 current_line 한 줄을 연결하세요.")
        seen.add(name)
        if isinstance(value, bool) or not isinstance(value, (str, int, float)):
            raise ValueError(f"카메라 {name}에는 숫자를 입력하세요.")
        number = float(value)
        _, low, high = CAMERA_FIELDS[name]
        if not math.isfinite(number) or not low <= number <= high:
            raise ValueError(f"카메라 {name} 범위: {low} ~ {high}")
        settings[name] = number
    overrides = {name: settings[name] for name in CAMERA_FIELDS if name in seen}
    return tuple(settings.values()), ", ".join(prompt_parts), overrides


def parse_camera_settings(text):
    return split_camera_text(text)[0]


class RSCameraSettingsFromText(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="RSCameraSettingsFromText",
            display_name="RS Camera Settings from Text",
            category="RS/Camera",
            description="prompt는 통합 카메라의 base_prompt에, camera_settings는 같은 이름 입력에 연결하세요. 텍스트에 쓴 값만 덮어쓰며 나머지는 통합 카메라의 수동·그림 설정을 유지합니다. 숫자 출력은 이전 연결용입니다. random_mode=off로 사용하세요.",
            inputs=[io.String.Input(
                "camera_text", multiline=True, dynamic_prompts=False,
                default="azimuth=90, elevation=30, distance=0.5, roll=0",
                tooltip="예: portrait, white background, distance=0.15. camera_settings 출력 사용 시 생략한 값은 통합 카메라에서 조절한 값을 따릅니다. 카메라 설정 없는 일반 프롬프트도 가능합니다.",
            )],
            outputs=[*[io.Float.Output(name) for name in CAMERA_FIELDS],
                     io.String.Output("prompt", tooltip="카메라 설정을 제거한 일반 프롬프트. 통합 카메라의 base_prompt에 연결하세요."),
                     io.Custom("RS_CAMERA_SETTINGS").Output("camera_settings", tooltip="텍스트에서 명시한 값만 포함합니다. 통합 카메라 camera_settings에 연결하고 기존 숫자선은 해제하세요.")],
        )

    @classmethod
    def execute(cls, camera_text):
        settings, prompt, overrides = split_camera_text(camera_text)
        return io.NodeOutput(*settings, prompt, overrides)


NODE_CLASS_MAPPINGS = {"RSCameraSettingsFromText": RSCameraSettingsFromText}
NODE_DISPLAY_NAME_MAPPINGS = {"RSCameraSettingsFromText": "RS Camera Settings from Text"}
