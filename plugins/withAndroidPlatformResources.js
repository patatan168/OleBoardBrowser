/** Expoが生成したテーマをAndroidのAPI別に分け、任意のハードウェアを明示する。 */
const { mkdir } = require("node:fs/promises");
const path = require("node:path");
const { withAndroidManifest, withAndroidStyles, XML } = require("@expo/config-plugins");

/** Wi-Fiやカメラを搭載しない端末でも配布対象にする。権限の追加は行わない。 */
function setOptionalHardware(manifest) {
  manifest["uses-feature"] ??= [];
  const features = manifest["uses-feature"];
  for (const name of ["android.hardware.wifi", "android.hardware.camera"]) {
    const feature = features.find((item) => item.$["android:name"] === name);
    if (feature) feature.$["android:required"] = "false";
    else features.push({ $: { "android:name": name, "android:required": "false" } });
  }
}

/**
 * 起動画面のアイコン指定はAPI 33以降、システムバーの色指定はAPI 34以前だけに適用する。
 * @param styles Expoが生成した標準テーマ。API 33専用属性だけを元の定義から取り除く。
 * @returns リソース修飾子ごとに出力するテーマ。Androidはスタイル単位で選ぶため全項目を保持する。
 */
function splitAndroidStyles(styles) {
  const splash = styles.find((style) => style.$.name === "Theme.App.SplashScreen");
  const app = styles.find((style) => style.$.name === "AppTheme");
  if (!splash?.item || !app?.item) throw new Error("ExpoのAndroidテーマを特定できません");
  const splash33 = { ...splash };
  splash.item = splash.item.filter((item) => item.$.name !== "android:windowSplashScreenBehavior");
  const barColors = new Set(["android:statusBarColor", "android:navigationBarColor"]);
  const app35 = { ...app, item: app.item.filter((item) => !barColors.has(item.$.name)) };
  return { "values-v33": splash33, "values-v35": app35 };
}

/** Expo標準の起動テーマが生成された後に、バージョン別の設定を書き出す。 */
function withAndroidPlatformResources(config) {
  config = withAndroidManifest(config, (mod) => {
    setOptionalHardware(mod.modResults.manifest);
    return mod;
  });
  return withAndroidStyles(config, async (mod) => {
    const themes = splitAndroidStyles(mod.modResults.resources.style);
    if (!mod.modRequest.introspect) {
      for (const [qualifier, theme] of Object.entries(themes)) {
        const dir = path.join(mod.modRequest.platformProjectRoot, "app/src/main/res", qualifier);
        await mkdir(dir, { recursive: true });
        await XML.writeXMLAsync({ path: path.join(dir, "ole_themes.xml"), xml: { resources: { style: [theme] } } });
      }
    }
    return mod;
  });
}

module.exports = withAndroidPlatformResources;
module.exports.splitAndroidStyles = splitAndroidStyles;
module.exports.setOptionalHardware = setOptionalHardware;
