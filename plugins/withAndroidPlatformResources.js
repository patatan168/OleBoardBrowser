/** Expoが生成したテーマをAndroidのAPI別に分け、任意のハードウェアを明示する。 */
const { copyFile, mkdir } = require("node:fs/promises");
const path = require("node:path");
const { withAndroidManifest, withAndroidStyles, withAppBuildGradle, XML } = require("@expo/config-plugins");

/** モデルを共有メモリへ直接読み込めるように、APK での ORT 圧縮を省く。 */
function storeOrtAssets(contents) {
  const rule = 'android.androidResources.noCompress.add("ort")';
  return contents.includes(rule) ? contents : `${contents}\n${rule}\n`;
}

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
  // TextInputの標準下線は透明でもAndroidが描画する。アプリ側で背景を指定するので、
  // Expo標準の下線だけを外し、独自テーマが設定した背景には触れない。
  const editBackground = app.item.find((item) => item.$.name === "android:editTextBackground");
  if (editBackground?._ === "@drawable/rn_edit_text_material") editBackground._ = "@drawable/ole_edit_text";
  const splash33 = { ...splash };
  splash.item = splash.item.filter((item) => item.$.name !== "android:windowSplashScreenBehavior");
  const barColors = new Set(["android:statusBarColor", "android:navigationBarColor"]);
  const app35 = { ...app, item: app.item.filter((item) => !barColors.has(item.$.name)) };
  return { "values-v33": splash33, "values-v35": app35 };
}

/** Expo標準の起動テーマが生成された後に、バージョン別の設定を書き出す。 */
function withAndroidPlatformResources(config) {
  config = withAppBuildGradle(config, (mod) => {
    mod.modResults.contents = storeOrtAssets(mod.modResults.contents);
    return mod;
  });
  config = withAndroidManifest(config, (mod) => {
    setOptionalHardware(mod.modResults.manifest);
    return mod;
  });
  return withAndroidStyles(config, async (mod) => {
    const themes = splitAndroidStyles(mod.modResults.resources.style);
    if (!mod.modRequest.introspect) {
      const res = path.join(mod.modRequest.platformProjectRoot, "app/src/main/res");
      if (themes["values-v35"].item.some((item) => item._ === "@drawable/ole_edit_text")) {
        await mkdir(path.join(res, "drawable"), { recursive: true });
        await copyFile(path.join(__dirname, "ole_edit_text.xml"), path.join(res, "drawable/ole_edit_text.xml"));
      }
      for (const [qualifier, theme] of Object.entries(themes)) {
        const dir = path.join(res, qualifier);
        await mkdir(dir, { recursive: true });
        await XML.writeXMLAsync({ path: path.join(dir, "ole_themes.xml"), xml: { resources: { style: [theme] } } });
      }
    }
    return mod;
  });
}

module.exports = withAndroidPlatformResources;
module.exports.storeOrtAssets = storeOrtAssets;
module.exports.splitAndroidStyles = splitAndroidStyles;
module.exports.setOptionalHardware = setOptionalHardware;
