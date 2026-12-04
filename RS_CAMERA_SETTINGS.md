# RS 통합 카메라 컨트롤을 와카로 설정하기

ComfyUI를 재시작한 뒤 `RS Camera Settings from Text`와 `RS Unified Camera Control (Wildcard)`를 검색한다. 두 노드는 모두 이 wildcard 패키지에 포함된다.

원래 `ComfyUI_RS_MultiCharacter_Sampler` 패키지는 정상 설치되어 있어야 한다. 카메라 처리·LoRA·그림 편집기를 재사용하므로 RS 파일을 수정하거나 수정본을 옮길 필요가 없다. 이전에 추가했던 RS 원본의 camera_settings 입력과 해당 테스트 변경은 되돌렸다.

새 노드는 기본 모드가 `camera_and_lora`라 생성 즉시 전체 각도·거리·기울기 항목과 그림 편집기가 표시된다. RS 원본의 한국어·일본어·중국어 번역도 이 패키지에 포함했다. 기존 저장 노드의 `merged_lora_only` 선택은 유지되므로 해당 노드는 모드를 직접 변경하거나 새로 추가한다. ComfyUI 재시작 후 페이지도 새로고침해야 반영된다.

## 연결

`Wildcard File Loader.current_line` → `RS Camera Settings from Text.camera_text` → `RS Unified Camera Control (Wildcard)`.

권장 연결은 파서의 마지막 `camera_settings` 출력 → Wildcard 통합 카메라의 `camera_settings` 입력이다. 숫자 출력 6개는 연결하지 않는다. 기존 RS 통합 카메라를 쓰던 워크플로에서는 Wildcard 버전을 새로 추가하고 모델·파이프·프롬프트 연결 및 수동 설정을 옮긴다. 기존 원본 RS 노드에는 camera_settings 입력이 없다.

텍스트에 쓴 항목만 실행 시 덮어쓴다. `portrait, distance=0.15`는 거리만 0.15로 바꾸고 각도·기울기·강도는 통합 카메라에서 조절한 값을 쓴다. `portrait, white background`처럼 카메라 설정이 전혀 없으면 모든 수동 카메라 값을 유지한다. `azimuth=0`처럼 0을 명시하면 실제로 0으로 덮어쓴다. 생략 항목에 이전 와카 설정을 누적하지 않는다.

다른 PC로 확장 기능을 옮길 때는 `wildcard_image_iterator` 폴더를 복사한다. 그 PC에도 일반 RS 패키지가 설치되어 있어야 한다. 그림 편집기를 재사용할 수 있는 호환 RS 버전이 필요하며, 현재 설치본으로 확인했다. 슬롯이 안 보이면 ComfyUI를 재시작하고 페이지를 새로고침한다.

일반 프롬프트를 함께 쓴 경우 `prompt` 출력을 통합 카메라의 `base_prompt`(공통 프롬프트)에 연결한다. 기존 숫자 6개와 prompt의 출력 순서는 유지되며 camera_settings는 8번째에 추가했다. 설정만 입력하면 `prompt`는 빈 문자열이므로 기존 장면 문장을 유지하려면 prompt 출력은 연결하지 않는다.

```text
neutral expression, portrait, face focus, centered face, close-up, white background, azimuth=0, elevation=0, distance=0.15, roll=0
```

위 입력은 일반 프롬프트 `neutral expression, portrait, face focus, centered face, close-up, white background`와 숫자 설정 `0, 0, 0.15, 0`으로 분리된다. 설정은 일반 태그 앞·뒤·중간에 쓸 수 있고 쉼표로 구분한다. 알 수 없는 `이름=값`, 중복 키, 범위 밖 숫자는 오류로 표시한다.

통합 카메라 설정:

- 학습된 카메라와 LoRA를 사용할 때: `camera_mode=camera_and_lora`, MODEL 연결.
- 프롬프트 방식만 사용할 때: `camera_mode=prompt_only`.
- `random_mode=off`: 통합 노드 자체 랜덤 기능이 텍스트 각도를 덮어쓰지 않게 한다.
- `enabled=true`. `merged_lora_only` 모드는 원래 각도를 적용하지 않는다.
- `building_pipe`, `base_prompt`, `layout_sync`, LoRA 종류와 모델 출력 연결은 기존 통합 노드에서 설정한다. 통합 노드의 MODEL 출력을 샘플러 MODEL에 연결한다.

## 와카 작성

`examples/rs_camera_settings.txt`를 `wildcard_paths.json`에 설정된 와카 폴더에 복사하고 File Loader에서 선택한다. 기본 예시는 혼합 프롬프트를 포함해 8개 구도를 한 줄씩 담고 있다. 새 목록이 안 보이면 노드 정의/페이지를 새로고침한다.

```text
azimuth=90, elevation=30, distance=0.5, roll=0
azimuth=-90, elevation=-30, distance=0.75, roll=10, strength=1.2, lora_strength=0.8
```

숫자만 쓸 수도 있다. 순서는 `azimuth, elevation, distance, roll`이며 강도까지 쓰면 6개다.

```text
90, 30, 0.5, 0
```

JSON 객체도 지원한다. 자연어 구도 태그를 각도로 추측 변환하지 않는다. `__파일명__`은 Wildcard Text Processor에서 먼저 확장해 연결한다. camera_settings 연결에서는 생략값을 통합 카메라에서 가져온다. 아래 기본값은 이전 숫자 출력선을 사용하는 경우에만 해당한다.

| 설정 | 범위 | 생략 기본값 |
|---|---|---|
| azimuth | -180 ~ 180 | 0 |
| elevation | -90 ~ 90 | 0 |
| distance | 0 ~ 1 | 0.5 |
| roll | -45 ~ 45 | 0 |
| strength | 0 ~ 5 | 1.2 |
| lora_strength | 0 ~ 2 | 1 |

File Loader는 `wildcard_list` 전체가 아닌 `current_line`을 연결한다. `mode=sequential`에서 seed를 0, 1, 2로 바꾸면 순회한다. 동일 seed·입력은 실행 캐시가 재사용될 수 있다.

## 반복 생성에서 구도가 같을 때

통합 카메라의 `random_mode=off` 상태에서는 camera random_seed만 바꿔도 각도는 변하지 않는다. 실제 와카 줄에 있는 각도를 확인한다. 같은 카메라 값이 여러 줄 이어져 있으면 프롬프트가 바뀌어도 같은 구도로 생성할 수 있다.

현재 얼굴 와카 `얼굴다각도_RS.txt`는 24개 표정과 7개 각도를 엇갈려 순환한다. 바로 다음 줄마다 표정과 각도가 모두 바뀌며, 168줄 동안 각 표정·각도 조합이 한 번씩 나온다. `얼굴다각도_RS_angle_cycle.txt`도 같은 순서로 동기화되어 있다. Act 로더를 `sequential`로 두고 기존 증가 카운터를 사용한다.

## 연결 예제

`examples/rs_camera_settings_workflow.json`은 모델 없이 실행하는 혼합 입력 → 통합 카메라 → Preview Any 예제다. `camera_settings`와 `prompt → base_prompt`만 연결하고 통합 카메라의 수동 조절을 유지한다. `portrait, distance=0.15`와 `prompt_only`로 저장되어 있다. 실제 워크플로에서는 카메라를 `camera_and_lora`로 변경하고 MODEL과 캐릭터 파이프를 연결한다. 새 노드의 `camera_text`에 와카 출력을 연결하면 된다.

수정하지 않은 RS 원본과 새 Wildcard 노드 조합으로 생략값 유지·일부 덮어쓰기·수동값 변경 후 재실행을 로컬 API에서 검증했다. 실제 브라우저에서 방향 프리셋 90도·3D 오비트 전환·복사/붙여넣기·메뉴 복제·저장·페이지 재로드 후 값 보존을 확인했고 저장 JSON도 검사했다. 실제 모델의 카메라 품질과 LoRA 가중치 로딩은 검증하지 않았다. 전체 검사에는 기존 image_folder_simple_test.py 실패 1건이 남아 있다.
