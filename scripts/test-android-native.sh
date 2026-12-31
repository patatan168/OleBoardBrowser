#!/usr/bin/env bash
# 現行ソースと一致する生成済みAndroidプロジェクトでKotlinテストを実行する。
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
android_project="${1:-${root}/.expo/android-release-build-cache/working/build/android}"
if [[ ! -x "${android_project}/gradlew" ]]; then
  echo "先に npm run build:android:local でAndroidプロジェクトを生成してください。" >&2
  exit 1
fi
cmp "${root}/plugins/androidLibraries.json" "${android_project}/../plugins/androidLibraries.json"
# テスト対象を追加するときはここに列挙する。同じ一覧からソース照合とGradleタスクを組み立てる。
modules=(legacy-text-decoder android-scroll-placeholder android-animated-image image-safety)
gradle_tasks=()
for module in "${modules[@]}"; do
  diff -qr --exclude=build --exclude=.gradle --exclude=.cxx \
    "${root}/modules/${module}" "${android_project}/../modules/${module}"
  gradle_tasks+=(":${module}:testReleaseUnitTest")
done
android_project="$(cd "${android_project}" && pwd)"
export EAS_BUILD_WORKINGDIR="${android_project}/.."
export NODE_ENV=production
export ANDROID_HOME="${ANDROID_HOME:-${HOME}/Android/Sdk}"
cd "${android_project}"
./gradlew "${gradle_tasks[@]}" --no-daemon --max-workers=2
