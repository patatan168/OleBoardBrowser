#!/usr/bin/env bash
# 通常の入力指紋検証・Releaseビルドを経て、別パッケージの実機検証APKを作る。
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ $# -ne 2 ]]; then
  echo "Usage: $0 <validation.application.id> <output.apk>" >&2
  exit 1
fi
mkdir -p "${root}/.expo/android-validation"
bash "${root}/scripts/build-android-apk.sh" "${root}/.expo/android-validation/base.apk"
python3 "${root}/scripts/device/build_validation.py" --package "$1" --output "$2"
