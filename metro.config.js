/** Expoの既定設定に、開発サーバーの監視範囲とモジュール解決を設定する。 */
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

module.exports = (() => {
  const config = getDefaultConfig(__dirname);
  const expoDirectory = path.join(config.projectRoot, ".expo").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Expoの静的描画用モジュールを残し、検証ビルドなどの生成物を除外する。
  config.resolver.blockList = [
    ...config.resolver.blockList,
    new RegExp(`^${expoDirectory}[/\\\\](?!static-tmp(?:[/\\\\]|$))`),
    // Expoのネイティブ配布物（XCFrameworkやデバッグシンボル）はJSバンドルに不要。
    /[/\\]node_modules[/\\]expo-[^/\\]+[/\\]prebuilds(?:[/\\]|$)/,
    // ローカル・依存モジュールのAndroid生成物は、ディレクトリ自体から監視対象外にする。
    /[/\\](?:modules|node_modules)[/\\](?:@[^/\\]+[/\\])?[^/\\]+[/\\]android[/\\](?:build|\.gradle|\.cxx)(?:[/\\]|$)/,
  ];
  config.resolver.extraNodeModules = {
    ...config.resolver.extraNodeModules,
    buffer: require.resolve("buffer/"),
  };
  return config;
})();
