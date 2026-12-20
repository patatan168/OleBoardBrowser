#!/usr/bin/env bash
# 生成済みAndroidとソースを照合し、指定端末で画面を開かずCronet通信を検証する。
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ $# -ne 1 ]]; then
  echo "Usage: $0 <ADB serial>" >&2
  exit 1
fi
android_project="${root}/.expo/android-release-build-cache/working/build/android"
if [[ ! -x "${android_project}/gradlew" ]]; then
  echo "先に npm run build:android:local でAndroidプロジェクトを生成してください。" >&2
  exit 1
fi
cmp "${root}/plugins/androidLibraries.json" "${android_project}/../plugins/androidLibraries.json"
diff -qr --exclude=build --exclude=.gradle --exclude=.cxx \
  "${root}/modules/legacy-text-decoder" "${android_project}/../modules/legacy-text-decoder"
export ANDROID_SERIAL="$1"
export ANDROID_HOME="${ANDROID_HOME:-${HOME}/Android/Sdk}"
export NODE_ENV=production
export EAS_BUILD_WORKINGDIR="${android_project}/.."
cd "${android_project}"
./gradlew :legacy-text-decoder:connectedDebugAndroidTest --no-daemon --max-workers=2
