#!/usr/bin/env bash

# 最新の安定版Expo SDKに合わせて、依存ライブラリを互換範囲内で更新して検証する。
# Usage: ./scripts/update-expo-libraries.sh [--allow-dirty]

set -euo pipefail

readonly script_directory="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
readonly project_directory="$(CDPATH= cd -- "${script_directory}/.." && pwd)"
readonly eas_cli_package="${EAS_CLI_PACKAGE:-eas-cli@latest}"
readonly npm_check_updates_package="${NPM_CHECK_UPDATES_PACKAGE:-npm-check-updates@latest}"
readonly allow_dirty="${1:-}"

if [[ -n "${allow_dirty}" && "${allow_dirty}" != "--allow-dirty" ]]; then
  echo "Usage: $0 [--allow-dirty]" >&2
  exit 2
fi

if ! command -v mise >/dev/null 2>&1; then
  echo "エラー: miseが見つかりません。" >&2
  exit 1
fi

if [[ ! -f "${project_directory}/package.json" || ! -f "${project_directory}/package-lock.json" ]]; then
  echo "エラー: package.jsonまたはpackage-lock.jsonが見つかりません。" >&2
  exit 1
fi

cd "${project_directory}"

if [[ "${allow_dirty}" != "--allow-dirty" ]] && command -v git >/dev/null 2>&1; then
  readonly inputs=(mise.toml package.json package-lock.json biome.json plugins/androidLibraries.json 'assets/licenses/*.txt' 'modules/image-safety/runtime/*.aar')
  if ! git diff --quiet -- "${inputs[@]}" ||
    ! git diff --cached --quiet -- "${inputs[@]}"; then
    echo "エラー: mise.toml、npm・Androidの依存定義、Biome設定またはライセンスに未コミットの変更があります。" >&2
    echo "変更を確認・保存してから再実行するか、意図的に重ねる場合は --allow-dirty を指定してください。" >&2
    exit 1
  fi
fi

# Expoの再調整で元に戻る更新や、lockfileの整形だけの差分を除く。
library_versions() {
  mise exec -- node -e '
    const { packages } = require("./package-lock.json");
    const android = require("./plugins/androidLibraries.json");
    const npm = Object.keys(packages).filter(Boolean).sort().map(path => [path, packages[path].version]);
    const native = Object.entries({ ...android, ...android.expo }).filter(([key]) => key !== "expo").sort();
    console.log(JSON.stringify([npm, native]));
  '
}

# 呼び出し元の一時指定ではなく、プロジェクトの固定版と比較する。
unset MISE_NODE_VERSION MISE_NPM_VERSION
before_versions="$(library_versions)"
before_node="$(mise exec -- node -p 'process.versions.node')"
# miseがNode.js同梱のnpmを直接選ぶ場合があるため、npmとnpxはmiseのPATHからenvで解決する。
before_npm="$(mise exec -- env npm --version)"
versions="$(mise exec -- node ./scripts/toolchainVersions.mjs "${before_npm}")"
read -r -a candidates <<< "${versions}"

# 子プロセスも候補版で動かし、mise.tomlはすべての検証が通るまで変更しない。
select_toolchain() {
  export MISE_NODE_VERSION="${1%:*}" MISE_NPM_VERSION="${1#*:}"
  echo "Node.js LTS ${MISE_NODE_VERSION} / npm ${MISE_NPM_VERSION} を使用します。"
  mise install "node@${MISE_NODE_VERSION}"
  mise install "npm@${MISE_NPM_VERSION}"
  if [[ "$(mise exec -- node -p 'process.versions.node')" != "${MISE_NODE_VERSION}" ||
        "$(mise exec -- env npm --version)" != "${MISE_NPM_VERSION}" ]]; then
    echo "エラー: Node.jsまたはnpmの切り替えに失敗しました。" >&2
    exit 1
  fi
}

toolchain_changed() {
  [[ "${before_node}" != "${MISE_NODE_VERSION}" || "${before_npm}" != "${MISE_NPM_VERSION}" ]]
}

select_toolchain "${candidates[0]}"

echo "EAS CLI最新版を確認します: ${eas_cli_package}"
mise exec -- env npx --yes --min-release-age=0 "${eas_cli_package}" --version

echo "最新の安定版Expo SDKと対応するライブラリを更新します。"
mise exec -- node ./scripts/update-expo-sdk.mjs
mise exec -- env npm install

echo "現在のExpo SDKが要求するバージョンへ依存関係を揃えます。"
CI=1 mise exec -- env npx expo install --fix --npm

readonly expo_managed_packages="$({
  mise exec -- node -e '
    const bundled = require("./node_modules/expo/bundledNativeModules.json");
    console.log([...Object.keys(bundled), "expo", "typescript"].join(","));
  '
})"

echo "Expo管理外の固定ライブラリを同一メジャー内の最新版へ更新します。"
mise exec -- env npx --yes "${npm_check_updates_package}" \
  --target minor \
  --reject "${expo_managed_packages}" \
  -u
mise exec -- env npm install

echo "Expo管理ライブラリを再確認します。"
CI=1 mise exec -- env npx expo install --fix --npm

echo "実インストール版をpackage.jsonへ完全固定します。"
mise exec -- node ./scripts/pinPackageVersions.mjs "${project_directory}"

echo "Androidの依存を同一メジャーの安定版または導入済みExpoの指定版に更新します。"
mise exec -- node ./scripts/update-android-libraries.mjs

echo "依存ライセンス一覧を更新します。"
mise exec -- env npm run licenses:generate

after_versions="$(library_versions)"
if toolchain_changed || [[ "${before_versions}" != "${after_versions}" ]]; then
  build_directory="$(mktemp -d)"
  trap 'rm -rf -- "${build_directory}"' EXIT
  for index in "${!candidates[@]}"; do
    if (( index > 0 )); then
      select_toolchain "${candidates[index]}"
      # 同じ依存版で、切り替えたNode.jsとの互換性とインストール処理を再確認する。
      mise exec -- env npm ci
    fi
    echo "Node.js ${MISE_NODE_VERSION} / npm ${MISE_NPM_VERSION} でAndroid向けバンドルを検証します。"
    if CI=1 mise exec -- env npx expo export --platform android --max-workers 3 --output-dir "${build_directory}/${index}"; then
      break
    else
      status=$?
      if (( status >= 128 || index + 1 == ${#candidates[@]} )); then
        echo "エラー: ビルドを完了できませんでした。mise.tomlは変更していません。" >&2
        exit "${status}"
      fi
      echo "ビルドに失敗しました。次のNode.jsとnpmの組み合わせで再試行します。" >&2
    fi
  done
fi

echo "更新結果を検証します。"
CI=1 mise exec -- env npx expo install --check
CI=1 mise exec -- env npx --yes expo-doctor@latest
mise exec -- env npx tsc --noEmit
if ! toolchain_changed && [[ "${before_versions}" == "${after_versions}" ]]; then
  echo "Node.js・npm・Androidの依存バージョンに変更がないため、npm test を省略します。"
else
  mise exec -- env npm test
fi

if toolchain_changed; then
  mise use --pin "node@${MISE_NODE_VERSION}" "npm@${MISE_NPM_VERSION}"
  echo "Node.js ${before_node} → ${MISE_NODE_VERSION} / npm ${before_npm} → ${MISE_NPM_VERSION}"
fi
echo "Expo互換ライブラリの更新と検証が完了しました。"
