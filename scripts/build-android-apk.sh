#!/usr/bin/env bash

# Expo EASを使い、署名済みAndroid Release成果物をローカル生成する。
# Usage: ./scripts/build-android-apk.sh [出力APKパス]
# AABはbuild-android-aab.shからORE_ANDROID_ARTIFACT_TYPE=aabを指定して生成する。

set -euo pipefail

readonly script_directory="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
readonly project_directory="$(CDPATH= cd -- "${script_directory}/.." && pwd)"
readonly react_native_versions_file="${project_directory}/node_modules/react-native/gradle/libs.versions.toml"
readonly build_cache_directory="${project_directory}/.expo/android-release-build-cache"
readonly build_cache_working_directory="${build_cache_directory}/working"
readonly build_cache_project_directory="${build_cache_working_directory}/build"
readonly build_cache_fingerprint_file="${build_cache_directory}/native-input.sha256"
readonly artifact_type="${ORE_ANDROID_ARTIFACT_TYPE:-apk}"
readonly bundletool_version="1.18.3"
readonly bundletool_sha256="a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29"
readonly bundletool_directory="${project_directory}/.expo/bundletool"
readonly bundletool_jar="${bundletool_directory}/bundletool-all-${bundletool_version}.jar"
readonly bundletool_url="https://github.com/google/bundletool/releases/download/${bundletool_version}/bundletool-all-${bundletool_version}.jar"

case "${artifact_type}" in
  apk)
    readonly artifact_label="APK"
    readonly gradle_task=":app:assembleRelease"
    if [[ -n "${ORE_ANDROID_ABI_APK_DIRECTORY:-}" ]]; then
      readonly build_profile="preview-abi"
      readonly gradle_artifact_relative_path="android/app/build/outputs/apk/release/app-universal-release.apk"
    else
      readonly build_profile="preview"
      readonly gradle_artifact_relative_path="android/app/build/outputs/apk/release/app-release.apk"
    fi
    readonly default_output_artifact="ole-board-browser.apk"
    ;;
  aab)
    readonly artifact_label="AAB"
    readonly build_profile="production"
    readonly gradle_task=":app:bundleRelease"
    readonly gradle_artifact_relative_path="android/app/build/outputs/bundle/release/app-release.aab"
    readonly default_output_artifact="ole-board-browser.aab"
    ;;
  *)
    echo "エラー: ORE_ANDROID_ARTIFACT_TYPEはapkまたはaabを指定してください。" >&2
    exit 1
    ;;
esac

if [[ ! -f "${react_native_versions_file}" ]]; then
  echo "エラー: React NativeのAndroidバージョン定義が見つかりません。npm installを先に実行してください。" >&2
  exit 1
fi

# Expo SDKに対応するReact Nativeの定義を読み、SDK更新時も同じツールチェーンへ自動追従する。
read_react_native_android_version() {
  local -r key="$1"
  sed -nE "s/^${key}[[:space:]]*=[[:space:]]*\"([^\"]+)\".*$/\1/p" "${react_native_versions_file}" | sed -n '1p'
}

readonly android_platform_version="$(read_react_native_android_version compileSdk)"
readonly android_build_tools_version="$(read_react_native_android_version buildTools)"
readonly android_ndk_version="$(read_react_native_android_version ndkVersion)"

if [[ -z "${android_platform_version}" || -z "${android_build_tools_version}" || -z "${android_ndk_version}" ]]; then
  echo "エラー: React NativeのAndroidツールチェーンバージョンを取得できません。" >&2
  exit 1
fi

# EAS CLIは最新安定版を利用し、必要な場合だけ環境変数で明示版を指定できる。
readonly eas_cli_package="${EAS_CLI_PACKAGE:-eas-cli@latest}"
readonly -a eas_cli_command=(mise exec -- npx --yes --min-release-age=0 "${eas_cli_package}")

readonly requested_output_artifact="${1:-${default_output_artifact}}"
if [[ "${requested_output_artifact}" = /* ]]; then
  readonly output_artifact="${requested_output_artifact}"
else
  readonly output_artifact="${project_directory}/${requested_output_artifact}"
fi

if ! command -v mise >/dev/null 2>&1; then
  echo "エラー: miseが見つかりません。" >&2
  exit 1
fi

readonly node_executable="$(mise which node)"
readonly node_binary_directory="$(dirname -- "${node_executable}")"

if [[ -n "${ANDROID_HOME:-}" ]]; then
  readonly android_sdk_directory="${ANDROID_HOME}"
elif [[ -n "${HOME:-}" ]]; then
  readonly android_sdk_directory="${HOME}/Android/Sdk"
else
  echo "エラー: ANDROID_HOMEをAndroid SDKの場所へ設定してください。" >&2
  exit 1
fi

readonly android_build_tools_directory="${android_sdk_directory}/build-tools/${android_build_tools_version}"
readonly android_ndk_directory="${android_sdk_directory}/ndk/${android_ndk_version}"

# API 37以降はSDKのディレクトリ名にマイナーバージョンも含まれる。
platform_package="${android_platform_version}"
if [[ "${platform_package}" =~ ^[0-9]+$ ]] && (( platform_package >= 37 )); then
  platform_package+=".0"
fi

required_paths=(
  "${android_sdk_directory}/platform-tools/adb"
  "${android_sdk_directory}/platforms/android-${platform_package}/android.jar"
  "${android_ndk_directory}/source.properties"
)

if [[ "${artifact_type}" == "apk" ]]; then
  required_paths+=(
    "${android_build_tools_directory}/apksigner"
    "${android_build_tools_directory}/aapt"
  )
fi

for required_path in "${required_paths[@]}"; do
  if [[ ! -e "${required_path}" ]]; then
    echo "エラー: Android SDKコンポーネントが不足しています: ${required_path}" >&2
    exit 1
  fi
done

if [[ ! -d "$(dirname -- "${output_artifact}")" ]]; then
  echo "エラー: ${artifact_label}出力先のディレクトリが存在しません: $(dirname -- "${output_artifact}")" >&2
  exit 1
fi

if [[ "${artifact_type}" == "aab" ]]; then
  for required_command in curl jarsigner java sha256sum unzip; do
    if ! command -v "${required_command}" >/dev/null 2>&1; then
      echo "エラー: AAB検証に必要なコマンドが見つかりません: ${required_command}" >&2
      exit 1
    fi
  done
fi

# Google公式の固定版bundletoolを検証済みハッシュでキャッシュする。
prepare_bundletool() {
  mkdir -p "${bundletool_directory}"
  if [[ -f "${bundletool_jar}" ]] \
    && printf '%s  %s\n' "${bundletool_sha256}" "${bundletool_jar}" | sha256sum --check --status; then
    return
  fi

  local temporary_jar
  temporary_jar="$(mktemp "${bundletool_directory}/bundletool.XXXXXX.jar")"
  if ! curl --fail --location --retry 3 --output "${temporary_jar}" "${bundletool_url}"; then
    rm -f -- "${temporary_jar}"
    echo "エラー: bundletool ${bundletool_version}を取得できません。" >&2
    exit 1
  fi
  if ! printf '%s  %s\n' "${bundletool_sha256}" "${temporary_jar}" | sha256sum --check --status; then
    rm -f -- "${temporary_jar}"
    echo "エラー: bundletool ${bundletool_version}のSHA-256が一致しません。" >&2
    exit 1
  fi
  mv -- "${temporary_jar}" "${bundletool_jar}"
}

export ANDROID_HOME="${android_sdk_directory}"
export ANDROID_NDK_HOME="${android_ndk_directory}"
export NODE_ENV="production"
# 初回のネイティブコンパイルでも、KotlinのMetaspace不足を避ける。
# 呼び出し元が明示したJVM設定は優先し、EAS初回ビルドにも並列数の上限を渡す。
if [[ "${GRADLE_OPTS:-}" != *"-Dorg.gradle.jvmargs="* ]]; then
  export GRADLE_OPTS="${GRADLE_OPTS:-} -Dorg.gradle.jvmargs=\"-Xmx4096m -XX:MaxMetaspaceSize=2048m\""
fi
export GRADLE_OPTS="${GRADLE_OPTS:-} -Dorg.gradle.workers.max=${ORE_ANDROID_BUILD_MAX_WORKERS:-2}"
# キャッシュ側のmise.tomlは信頼判定の対象にせず、現在のプロジェクトで解決したNode.jsを直接使う。
export PATH="${node_binary_directory}:${android_sdk_directory}/platform-tools:${android_sdk_directory}/cmdline-tools/latest/bin:${PATH}"

cd "${project_directory}"

# EASが生成するAndroidプロジェクトの再生成が必要な入力をまとめる。
# Kotlin・TypeScript・画像などの通常ソースはキャッシュ側へ同期し、Gradleに差分判定させる。
calculate_native_input_fingerprint() {
  local native_trace_enabled=0
  if [[ "${EXPO_PUBLIC_THREAD_LAYOUT_TRACE:-}" == "1" ]]; then
    native_trace_enabled=1
  fi
  local -a native_input_files=(
    "${project_directory}/app.json"
    "${project_directory}/eas.json"
    "${project_directory}/package.json"
    "${project_directory}/package-lock.json"
    "${project_directory}/src/constants/mediaCachePolicy.json"
  )
  while IFS= read -r -d '' native_input_file; do
    native_input_files+=("${native_input_file}")
  done < <(
    find "${project_directory}/plugins" "${project_directory}/modules" \
      -type f \
      \( -name 'expo-module.config.json' -o -name 'build.gradle' -o -name 'build.gradle.kts' -o -path '*/plugins/*' \) \
      -print0 2>/dev/null
  )

  printf '%s\0' "${native_input_files[@]}" \
    | sort -z \
    | xargs -0 sha256sum \
    | { cat; printf '\nprofile=%s\nthread_layout_trace=%s\n' "${build_profile}" "${native_trace_enabled}"; } \
    | sha256sum \
    | cut -d ' ' -f 1
}

# EASが用意した署名設定と生成済みAndroidプロジェクトを残し、現在のソースだけを同期する。
sync_project_into_build_cache() {
  rsync -a --delete \
    --exclude '/.expo/' \
    --exclude '/.git/' \
    --exclude '/android/' \
    --exclude '/ios/' \
    --exclude '/node_modules/' \
    --exclude '/credentials.json' \
    --exclude '/keystore-*' \
    --exclude '*.apk' \
    --exclude '*.aab' \
    --exclude '*-mapping.txt' \
    --exclude '/modules/*/android/.cxx/' \
    --exclude '/modules/*/android/.gradle/' \
    --exclude '/modules/*/android/build/' \
    "${project_directory}/" "${build_cache_project_directory}/"
}

# 4 ABIを含むAPKが生成されていることを、成果物の検証前に保証する。
verify_full_react_native_architectures() {
  local -r gradle_properties="${build_cache_project_directory}/android/gradle.properties"
  local -r expected_architectures='armeabi-v7a,arm64-v8a,x86,x86_64'
  if ! grep -Fqx "reactNativeArchitectures=${expected_architectures}" "${gradle_properties}"; then
    echo "エラー: Androidビルド対象が4 ABIではありません: ${gradle_properties}" >&2
    exit 1
  fi
}

# EASの一時ディレクトリを移動しても署名鍵を見失わないよう、キャッシュ内の現在位置へ直す。
normalize_cached_keystore_path() {
  local -r credentials_file="${build_cache_project_directory}/credentials.json"
  local -a keystore_files=()
  while IFS= read -r -d '' keystore_file; do
    keystore_files+=("${keystore_file}")
  done < <(find "${build_cache_project_directory}" -maxdepth 1 -type f -name 'keystore-*' -print0)
  if [[ ! -f "${credentials_file}" || "${#keystore_files[@]}" -ne 1 ]]; then
    echo "エラー: キャッシュ内のAndroid署名情報を一意に特定できません。" >&2
    exit 1
  fi
  chmod 600 "${credentials_file}" "${keystore_files[0]}"
  "${node_executable}" -e '
    const fs = require("node:fs");
    const [credentialsFile, keystoreFile] = process.argv.slice(1);
    const credentials = JSON.parse(fs.readFileSync(credentialsFile, "utf8"));
    credentials.android.keystore.keystorePath = keystoreFile;
    fs.writeFileSync(credentialsFile, `${JSON.stringify(credentials)}\n`);
  ' "${credentials_file}" "${keystore_files[0]}"
}

build_with_cached_android_project() {
  echo "生成済みAndroidプロジェクトを再利用してRelease ${artifact_label}をビルドします。"
  sync_project_into_build_cache
  verify_full_react_native_architectures
  normalize_cached_keystore_path
  (
    cd "${build_cache_project_directory}/android"
    local -a gradle_arguments=(
      # 環境変数だけの変更でも、同梱するJSバンドルを現在の入力で作り直す。
      :app:createBundleReleaseJsAndAssets
      --rerun
      "${gradle_task}"
      --build-cache
      --no-daemon
      --max-workers="${ORE_ANDROID_BUILD_MAX_WORKERS:-2}"
    )
    if [[ "${artifact_type}" == "aab" ]]; then
      gradle_arguments+=("-Pandroid.enableMinifyInReleaseBuilds=true")
    elif [[ "${build_profile}" == "preview-abi" ]]; then
      gradle_arguments+=(--init-script "../scripts/android-abi-apks.init.gradle")
    fi
    EAS_BUILD_WORKINGDIR="${build_cache_project_directory}" ./gradlew "${gradle_arguments[@]}"
  )
  cp "${build_cache_project_directory}/${gradle_artifact_relative_path}" "${output_artifact}"
}

build_with_fresh_eas_project() {
  if [[ "${build_cache_working_directory}" != "${project_directory}/.expo/android-release-build-cache/working" ]]; then
    echo "エラー: ビルドキャッシュの削除対象が想定外です。" >&2
    exit 1
  fi
  # 再生成失敗時に、古い入力ハッシュで途中生成のAndroidを再利用させない。
  rm -f -- "${build_cache_fingerprint_file}"
  rm -rf -- "${build_cache_working_directory}"
  echo "EASローカル${artifact_label}ビルドを開始し、次回用のAndroid中間生成物を保存します。"
  local gradle_options="${GRADLE_OPTS:-}"
  if [[ "${artifact_type}" == "aab" ]]; then
    gradle_options="${gradle_options} -Dorg.gradle.project.android.enableMinifyInReleaseBuilds=true"
  fi
  # EASのビルドメタデータは40桁のGitハッシュのみ受け付ける。
  # SHA-256リポジトリではチェックアウト済みのソースを使い、任意のGit情報を省く。
  if [[ "$(git -C "${project_directory}" rev-parse --show-object-format 2>/dev/null)" == sha256 ]]; then
    local -x EAS_NO_VCS=1
  fi
  EAS_LOCAL_BUILD_SKIP_CLEANUP=1 \
    EAS_LOCAL_BUILD_WORKINGDIR="${build_cache_working_directory}" \
    GRADLE_OPTS="${gradle_options}" \
    "${eas_cli_command[@]}" build \
      --platform android \
      --profile "${build_profile}" \
      --local \
      --non-interactive \
      --output "${output_artifact}"
}

# 同じGradle実行で生成したABI別APKの署名と対象ABIを検証し、配布先へコピーする。
verify_and_copy_abi_apks() {
  local -r destination="$1"
  local -r release_directory="${build_cache_project_directory}/android/app/build/outputs/apk/release"
  local -r apksigner="${android_build_tools_directory}/apksigner"
  local -r aapt="${android_build_tools_directory}/aapt"
  local abi apk certificate reference_certificate native_code
  reference_certificate="$("${apksigner}" verify --print-certs "${output_artifact}" | sed -n '/certificate SHA-256 digest:/p')"
  [[ -n "${reference_certificate}" ]]
  mkdir -p -- "${destination}"
  for abi in arm64-v8a armeabi-v7a x86_64 x86; do
    apk="${release_directory}/app-${abi}-release.apk"
    certificate="$("${apksigner}" verify --print-certs "${apk}" | sed -n '/certificate SHA-256 digest:/p')"
    native_code="$("${aapt}" dump badging "${apk}" | sed -n '/^native-code:/p')"
    if [[ "${certificate}" != "${reference_certificate}" || "${native_code}" != "native-code: '${abi}'" ]]; then
      echo "エラー: ${abi}のAPKの署名またはABIが一致しません。" >&2
      return 1
    fi
    "${node_executable}" "${project_directory}/scripts/verify-image-runtime.mjs" "${apk}" "${abi}"
    cp -- "${apk}" "${destination}/ole-board-browser-${abi}.apk"
  done
}

# mapping.txtの存在でR8実行を確認し、Play Consoleや障害解析で使えるよう成果物の隣へ保存する。
verify_and_copy_r8_mapping() {
  local -r mapping_file="${build_cache_project_directory}/android/app/build/outputs/mapping/release/mapping.txt"
  local mapping_output
  if [[ ! -s "${mapping_file}" ]]; then
    echo "エラー: R8のmapping.txtが生成されていません。" >&2
    exit 1
  fi
  if [[ "${output_artifact}" == *.aab ]]; then
    mapping_output="${output_artifact%.aab}-mapping.txt"
  else
    mapping_output="${output_artifact}-mapping.txt"
  fi
  cp "${mapping_file}" "${mapping_output}"
  echo "R8 mappingを保存しました: ${mapping_output}"
}

# Play提出前にAAB構造とRelease識別子、危険なManifest属性を検証する。
verify_aab_with_bundletool() {
  local manifest_file
  local expected_package expected_version_name expected_version_code
  local bundletool_validation_output
  local -a release_identity=()
  local -a blocked_permissions=()
  manifest_file="$(mktemp "${build_cache_directory}/manifest.XXXXXX.xml")"
  mapfile -t release_identity < <(
    "${node_executable}" -e '
      const config = require(process.argv[1]).expo;
      console.log(config.android.package, config.version, config.android.versionCode);
    ' "${project_directory}/app.json"
  )
  read -r expected_package expected_version_name expected_version_code <<<"${release_identity[0]}"
  mapfile -t blocked_permissions < <(
    "${node_executable}" -e '
      const config = require(process.argv[1]).expo;
      for (const permission of config.android.blockedPermissions ?? []) console.log(permission);
    ' "${project_directory}/app.json"
  )

  if ! bundletool_validation_output="$(java -jar "${bundletool_jar}" validate --bundle="${output_artifact}" 2>&1)"; then
    printf '%s\n' "${bundletool_validation_output}" >&2
    rm -f -- "${manifest_file}"
    echo "エラー: bundletoolによるAAB検証に失敗しました。" >&2
    exit 1
  fi
  echo "bundletool ${bundletool_version}: AAB構造を検証しました。"
  java -jar "${bundletool_jar}" dump manifest --bundle="${output_artifact}" > "${manifest_file}"
  for expected_attribute in \
    "package=\"${expected_package}\"" \
    "android:versionName=\"${expected_version_name}\"" \
    "android:versionCode=\"${expected_version_code}\""; do
    if ! grep -Fq "${expected_attribute}" "${manifest_file}"; then
      rm -f -- "${manifest_file}"
      echo "エラー: AAB ManifestのRelease識別子が一致しません: ${expected_attribute}" >&2
      exit 1
    fi
  done
  if grep -Fq 'android:debuggable="true"' "${manifest_file}"; then
    rm -f -- "${manifest_file}"
    echo "エラー: Play提出用AABがdebuggable=trueです。" >&2
    exit 1
  fi
  for blocked_permission in "${blocked_permissions[@]}"; do
    if grep -Fq "android:name=\"${blocked_permission}\"" "${manifest_file}"; then
      rm -f -- "${manifest_file}"
      echo "エラー: 除外対象の権限がAABへ混入しています: ${blocked_permission}" >&2
      exit 1
    fi
  done
  rm -f -- "${manifest_file}"
  echo "AAB Manifest: package=${expected_package}, versionName=${expected_version_name}, versionCode=${expected_version_code}"
}

# AAB・mapping.txt・使用ツールの対応関係を機械可読なJSONへ保存する。
write_aab_build_info() {
  local mapping_output="${output_artifact%.aab}-mapping.txt"
  local build_info_output="${output_artifact%.aab}-build-info.json"
  local artifact_sha256 mapping_sha256
  artifact_sha256="$(sha256sum "${output_artifact}" | cut -d ' ' -f 1)"
  mapping_sha256="$(sha256sum "${mapping_output}" | cut -d ' ' -f 1)"
  "${node_executable}" -e '
    const fs = require("node:fs");
    const path = require("node:path");
    const [configPath, artifactPath, artifactHash, mappingPath, mappingHash, bundletoolVersion, easPackage, outputPath] =
      process.argv.slice(1);
    const config = require(configPath).expo;
    const buildInfo = {
      packageName: config.android.package,
      versionName: config.version,
      versionCode: config.android.versionCode,
      artifact: path.basename(artifactPath),
      artifactSha256: artifactHash,
      r8Mapping: path.basename(mappingPath),
      r8MappingSha256: mappingHash,
      bundletoolVersion,
      easCliPackage: easPackage,
    };
    fs.writeFileSync(outputPath, `${JSON.stringify(buildInfo, null, 2)}\n`);
  ' "${project_directory}/app.json" "${output_artifact}" "${artifact_sha256}" \
    "${mapping_output}" "${mapping_sha256}" "${bundletool_version}" "${eas_cli_package}" "${build_info_output}"
  echo "AABビルド情報を保存しました: ${build_info_output}"
}

"${node_executable}" "${project_directory}/scripts/generate-media-cache-policy.mjs" --check

"${node_executable}" "${project_directory}/scripts/verify-image-runtime.mjs"

if ! "${eas_cli_command[@]}" whoami >/dev/null 2>&1; then
  echo "エラー: EASへログインしていません。次のコマンドを実行してください。" >&2
  echo "mise exec -- npx --yes --min-release-age=0 ${eas_cli_package} login --no-browser" >&2
  exit 1
fi

echo "EAS CLI: ${eas_cli_package}"
echo "Android: Platform ${android_platform_version}, Build Tools ${android_build_tools_version}, NDK ${android_ndk_version}"

mkdir -p "${build_cache_directory}"
exec 9>"${build_cache_directory}/build.lock"
flock 9

readonly current_native_input_fingerprint="$(calculate_native_input_fingerprint)"
cached_native_input_fingerprint=""
if [[ -f "${build_cache_fingerprint_file}" ]]; then
  cached_native_input_fingerprint="$(<"${build_cache_fingerprint_file}")"
fi

if [[ "${ORE_ANDROID_BUILD_CACHE:-1}" == "1" \
  && -x "${build_cache_project_directory}/android/gradlew" \
  && "${cached_native_input_fingerprint}" == "${current_native_input_fingerprint}" ]]; then
  build_with_cached_android_project
else
  build_with_fresh_eas_project
  verify_full_react_native_architectures
  printf '%s\n' "${current_native_input_fingerprint}" > "${build_cache_fingerprint_file}"
fi

python3 "${project_directory}/scripts/device/standalone_manifest.py" \
  "${build_cache_project_directory}/android/app/src/main/AndroidManifest.xml"

if [[ "${artifact_type}" == "apk" ]]; then
  "${android_build_tools_directory}/apksigner" verify --verbose "${output_artifact}"
  "${android_build_tools_directory}/aapt" dump badging "${output_artifact}" | sed -n '1p'
  "${node_executable}" "${project_directory}/scripts/verify-image-runtime.mjs" "${output_artifact}"
  if [[ -n "${ORE_ANDROID_ABI_APK_DIRECTORY:-}" ]]; then
    verify_and_copy_abi_apks "${ORE_ANDROID_ABI_APK_DIRECTORY}"
  fi
else
  prepare_bundletool
  unzip -tq "${output_artifact}"
  readonly jarsigner_output="$(LC_ALL=C jarsigner -verify "${output_artifact}" 2>&1)"
  printf '%s\n' "${jarsigner_output}"
  if [[ "${jarsigner_output}" != *"jar verified."* ]]; then
    echo "エラー: AABの署名を確認できません。" >&2
    exit 1
  fi
  verify_and_copy_r8_mapping
  verify_aab_with_bundletool
  "${node_executable}" "${project_directory}/scripts/verify-image-runtime.mjs" "${output_artifact}"
  write_aab_build_info
fi
sha256sum "${output_artifact}"
echo "${artifact_label}を生成しました: ${output_artifact}"
