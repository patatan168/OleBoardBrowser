const { withMainApplication } = require("@expo/config-plugins");
const { mergeContents } = require("@expo/config-plugins/build/utils/generateCode");

/** 標準React Native通信へ、Expoの展開前のDAT転送情報の取得を起動時に組み込む。 */
function addDatTransferMetadataInitialization(source, language) {
  const java = language === "java";
  if (!java && language !== "kt" && language !== "kotlin") {
    throw new Error(`未対応のMainApplication言語です: ${language}`);
  }
  const imports = mergeContents({
    src: source,
    newSrc: `import expo.modules.legacytextdecoder.DatTransferMetadata${java ? ";" : ""}`,
    tag: "ole-dat-transfer-metadata-import",
    anchor: /^package\s+.+$/,
    offset: 1,
    comment: "//",
  }).contents;
  return mergeContents({
    src: imports,
    newSrc: `    DatTransferMetadata.install(this)${java ? ";" : ""}`,
    tag: "ole-dat-transfer-metadata-install",
    anchor: java ? /^\s*super\.onCreate\(\);\s*$/ : /^\s*super\.onCreate\(\)\s*$/,
    offset: 1,
    comment: "//",
  }).contents;
}

/** DATの圧縮転送サイズを本文展開後にも参照できるAndroid起動処理を生成する。 */
function withAndroidDatTransferMetadata(config) {
  return withMainApplication(config, (modConfig) => {
    modConfig.modResults.contents = addDatTransferMetadataInitialization(
      modConfig.modResults.contents,
      modConfig.modResults.language,
    );
    return modConfig;
  });
}

module.exports = withAndroidDatTransferMetadata;
module.exports.addDatTransferMetadataInitialization = addDatTransferMetadataInitialization;
