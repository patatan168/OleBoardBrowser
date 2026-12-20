#!/usr/bin/env bash

# 現在のExpo SDKを維持しながら、依存ライブラリを互換範囲内で更新して検証する。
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
  readonly inputs=(package.json package-lock.json plugins/androidLibraries.json 'assets/licenses/cronet-bundled-*.txt')
  if ! git diff --quiet -- "${inputs[@]}" ||
    ! git diff --cached --quiet -- "${inputs[@]}"; then
    echo "エラー: npm・Androidの依存定義またはCronetライセンスに未コミットの変更があります。" >&2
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

before_versions="$(library_versions)"

echo "EAS CLI最新版を確認します: ${eas_cli_package}"
mise exec -- npx --yes --min-release-age=0 "${eas_cli_package}" --version

echo "現在のExpo SDKメジャー内でExpo本体を更新します。"
mise exec -- npx --yes "${npm_check_updates_package}" --target minor --filter expo -u
mise exec -- npm install

echo "現在のExpo SDKが要求するバージョンへ依存関係を揃えます。"
CI=1 mise exec -- npx expo install --fix --npm

readonly expo_managed_packages="$({
  mise exec -- node -e '
    const bundled = require("./node_modules/expo/bundledNativeModules.json");
    console.log([...Object.keys(bundled), "expo", "typescript"].join(","));
  '
})"

echo "Expo管理外の固定ライブラリを同一メジャー内の最新版へ更新します。"
mise exec -- npx --yes "${npm_check_updates_package}" \
  --target minor \
  --reject "${expo_managed_packages}" \
  -u
mise exec -- npm install

echo "Expo管理ライブラリを再確認します。"
CI=1 mise exec -- npx expo install --fix --npm

echo "実インストール版をpackage.jsonへ完全固定します。"
mise exec -- node ./scripts/pinPackageVersions.mjs "${project_directory}"

echo "Androidの依存を同一メジャーの安定版または導入済みExpoの指定版に更新します。"
mise exec -- node ./scripts/update-android-libraries.mjs

echo "依存ライセンス一覧を更新します。"
mise exec -- npm run licenses:generate

echo "更新結果を検証します。"
CI=1 mise exec -- npx expo install --check
CI=1 mise exec -- npx --yes expo-doctor@latest
mise exec -- npx tsc --noEmit
after_versions="$(library_versions)"
if [[ "${before_versions}" == "${after_versions}" ]]; then
  echo "npm・Androidの依存バージョンに変更がないため、npm test を省略します。"
else
  mise exec -- npm test
fi

echo "Expo互換ライブラリの更新と検証が完了しました。"
