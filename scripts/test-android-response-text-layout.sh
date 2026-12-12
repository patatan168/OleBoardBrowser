#!/usr/bin/env bash
# 指定端末で画面を開かず、末尾絵文字の行高を実際のAndroid/RNで検証する。
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
serial="${1:?使い方: mise exec -- bash scripts/test-android-response-text-layout.sh ADB_SERIAL [ANDROID_PROJECT]}"
android_project="${2:-${root}/.expo/android-release-build-cache/working/build/android}"
output="${root}/.expo/android-response-text-layout"
if [[ ! -x "${android_project}/gradlew" ]]; then
  echo "生成済みAndroidプロジェクトのgradlewが見つかりません: ${android_project}" >&2
  exit 1
fi
mkdir -p "${output}"
export ANDROID_HOME="${ANDROID_HOME:-${HOME}/Android/Sdk}"
"${android_project}/gradlew" -p "${root}/scripts/fixtures/android-response-text-layout" \
  --project-cache-dir "${output}/gradle-cache" "-PoleRepositoryRoot=${root}" -Pandroid.useAndroidX=true \
  assembleRelease --offline --no-daemon --max-workers=2
adb -s "${serial}" install -r "${output}/build/outputs/apk/release/ResponseTextLayoutProbe-release.apk"
trap 'adb -s "${serial}" uninstall dev.ole.responsetextlayoutprobe >/dev/null 2>&1 || true' EXIT
adb -s "${serial}" shell am instrument -w dev.ole.responsetextlayoutprobe/.ResponseTextLayoutProbe | tee "${output}/instrumentation.log"
rg -q '^response text layout: PASS' "${output}/instrumentation.log"
