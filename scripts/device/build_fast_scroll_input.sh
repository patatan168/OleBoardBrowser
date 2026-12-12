#!/usr/bin/env bash
# 検証用入力ツールをローカルでDEXへ変換する。端末の画面には触れない。
set -euo pipefail
task_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
task_sdk_root="${ANDROID_HOME:-${HOME}/Android/Sdk}"
task_output="${task_root}/.expo/device-input-helper"
mkdir -p "${task_output}/classes" "${task_output}/dex"
javac -source 17 -target 17 -cp "${task_sdk_root}/platforms/android-36/android.jar" -d "${task_output}/classes" "${task_root}/scripts/device/FastScrollInput.java"
"${task_sdk_root}/build-tools/36.0.0/d8" --lib "${task_sdk_root}/platforms/android-36/android.jar" --min-api 26 --output "${task_output}/dex" "${task_output}/classes/FastScrollInput.class"
