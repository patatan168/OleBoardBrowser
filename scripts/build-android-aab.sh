#!/usr/bin/env bash

# R8と既定のProGuardルールを適用した署名済みAndroid App Bundleを生成する。
# Usage: ./scripts/build-android-aab.sh [出力AABパス]

set -euo pipefail

readonly script_directory="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

ORE_ANDROID_ARTIFACT_TYPE=aab exec "${script_directory}/build-android-apk.sh" "$@"
