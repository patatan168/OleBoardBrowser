import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(scriptDirectory, "..");
const lockfilePath = join(projectRoot, "package-lock.json");
const outputPath = join(projectRoot, "src/constants/thirdPartyLicenses.ts");
const androidEmoji2LicensePath = join(projectRoot, "assets/licenses/androidx-emoji2-bundled-template.txt");
const textarLightLicensePath = join(projectRoot, "assets/licenses/textar-light-IPA-font-license-1.0.txt");
const biomeCliPath = join(projectRoot, "node_modules/@biomejs/biome/bin/biome");
const checksOnly = process.argv.includes("--check");
const licenseFilePattern = /^(licen[cs]e|copying|notice)(\.|$)/i;

/** npmのrepository指定を、画面から開けるHTTPS URLへ正規化する。 */
function normalizeRepository(repository) {
  const rawUrl = typeof repository === "string" ? repository : repository?.url;
  if (!rawUrl) return undefined;
  let url = rawUrl.trim().replace(/^git\+/, "");
  if (/^[\w.-]+\/[\w.-]+$/.test(url)) url = `https://github.com/${url}`;
  url = url.replace(/^git@github\.com:/, "https://github.com/");
  url = url.replace(/^ssh:\/\/git@github\.com\//, "https://github.com/");
  url = url.replace(/^git:\/\/github\.com\//, "https://github.com/");
  return url.replace(/\.git$/, "");
}

/** package-lock内の配置パスから、末尾のパッケージ名を取得する。 */
function derivePackageName(packagePath) {
  return packagePath.slice(packagePath.lastIndexOf("node_modules/") + "node_modules/".length);
}

/** パッケージに同梱されたライセンス・NOTICE文書を連結して返す。 */
function readLicenseText(packagePath) {
  if (!existsSync(packagePath)) return undefined;
  const licenseFiles = readdirSync(packagePath)
    .filter((fileName) => licenseFilePattern.test(fileName))
    .sort();
  if (licenseFiles.length === 0) return undefined;
  return licenseFiles
    .map((fileName) => {
      const text = readFileSync(join(packagePath, fileName), "utf8").replace(/\r\n/g, "\n").trim();
      return licenseFiles.length === 1 ? text : `${fileName}\n\n${text}`;
    })
    .join("\n\n---\n\n");
}

/** package-lock外でAndroidビルドへ追加する依存関係の表示情報を返す。 */
function createManualLicensePackages() {
  const libraries = JSON.parse(readFileSync(join(projectRoot, "plugins/androidLibraries.json"), "utf8"));
  const modelAssets = join(projectRoot, "modules/image-safety/android/src/main/assets");
  const modelTexts = ["NOTICE", "LICENSE", "LICENSE-APACHE-SwiftFormer"].map((file) =>
    readFileSync(join(modelAssets, `image-safety-${file}`), "utf8").trim(),
  );
  const runtime = libraries.onnxRuntime.split(":")[2];
  const animation = libraries.expo.animationVersion;
  const emojiVersion = libraries.emoji2.split(":")[2];
  const cronetVersion = libraries.cronet.split(":")[2];
  return [
    {
      name: "AndroidX Emoji2 Bundled / Noto Color Emoji Compat",
      version: emojiVersion,
      license: "Apache-2.0 AND OFL-1.1 AND Unicode-3.0",
      repositoryUrl: `https://developer.android.com/jetpack/androidx/releases/emoji2#${emojiVersion}`,
      ownLicenseText: readFileSync(androidEmoji2LicensePath, "utf8")
        .replace("{version}", emojiVersion)
        .replace(/\r\n/g, "\n")
        .trim(),
    },
    {
      name: "Cronet Bundled",
      version: cronetVersion,
      license: "Chromium and bundled third-party licenses",
      repositoryUrl: "https://chromium.googlesource.com/chromium/src",
      ownLicenseText: readFileSync(join(projectRoot, `assets/licenses/cronet-bundled-${cronetVersion}.txt`), "utf8")
        .replace(/\r\n/g, "\n")
        .trim(),
    },
    {
      name: "Image Safety Classifier XS",
      version: "2b336257 (Ole Board Browser modified)",
      license: "MIT AND Apache-2.0",
      repositoryUrl:
        "https://huggingface.co/OwenElliott/image-safety-classifier-xs/tree/2b33625727f94d117e9896bec2521d8fa030caa2",
      ownLicenseText: modelTexts.join("\n\n"),
    },
    {
      name: "ONNX Runtime Android",
      version: runtime,
      license: "MIT and third-party notices",
      repositoryUrl: `https://github.com/microsoft/onnxruntime/tree/v${runtime}`,
      ownLicenseText: readFileSync(
        join(projectRoot, `assets/licenses/onnxruntime-android-${runtime}.txt`),
        "utf8",
      ).trim(),
    },
    {
      name: "APNG4Android (GIF, WebP, APNG, AVIF)",
      version: animation,
      license: "Apache-2.0 and libavif notices",
      repositoryUrl: `https://github.com/penfeizhou/APNG4Android/tree/v${animation}`,
      ownLicenseText: readFileSync(join(projectRoot, `assets/licenses/apng4android-${animation}.txt`), "utf8").trim(),
    },
    {
      name: "Textar Light",
      version: "0.2-light",
      license: "IPA Font License Agreement v1.0",
      repositoryUrl: "https://github.com/marmooo/textar-light",
      ownLicenseText: readFileSync(textarLightLicensePath, "utf8").replace(/\r\n/g, "\n").trim(),
    },
  ];
}

/** 依存パッケージから表示用ライセンス一覧と重複排除した本文を生成する。 */
function createLicenseCatalog() {
  const lockfile = JSON.parse(readFileSync(lockfilePath, "utf8"));
  const packages = [
    ...Object.entries(lockfile.packages ?? {}).flatMap(([relativePath, metadata]) => {
      if (!relativePath.startsWith("node_modules/") || metadata.dev === true) return [];
      const absolutePath = join(projectRoot, relativePath);
      const manifestPath = join(absolutePath, "package.json");
      const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : {};
      const license = metadata.license ?? manifest.license ?? "ライセンス情報なし";
      return [
        {
          name: manifest.name ?? derivePackageName(relativePath),
          version: metadata.version ?? manifest.version ?? "不明",
          license: typeof license === "string" ? license : JSON.stringify(license),
          repositoryUrl: normalizeRepository(manifest.repository),
          repositoryKey: normalizeRepository(manifest.repository)?.toLocaleLowerCase(),
          ownLicenseText: readLicenseText(absolutePath),
        },
      ];
    }),
    ...createManualLicensePackages(),
  ];

  const uniquePackages = new Map();
  for (const item of packages) {
    const key = `${item.name}@${item.version}`;
    const current = uniquePackages.get(key);
    if (!current || (!current.ownLicenseText && item.ownLicenseText)) uniquePackages.set(key, item);
  }

  const licenseTextByRepository = new Map();
  for (const item of uniquePackages.values()) {
    if (item.repositoryKey && item.ownLicenseText && !licenseTextByRepository.has(item.repositoryKey)) {
      licenseTextByRepository.set(item.repositoryKey, item.ownLicenseText);
    }
  }

  const textKeyByContent = new Map();
  const licenseTexts = {};
  const entries = [...uniquePackages.values()]
    .map((item) => {
      const licenseText = item.ownLicenseText ?? licenseTextByRepository.get(item.repositoryKey);
      let licenseTextKey;
      if (licenseText) {
        licenseTextKey = textKeyByContent.get(licenseText);
        if (!licenseTextKey) {
          licenseTextKey = `license-${textKeyByContent.size + 1}`;
          textKeyByContent.set(licenseText, licenseTextKey);
          licenseTexts[licenseTextKey] = licenseText;
        }
      }
      return {
        name: item.name,
        version: item.version,
        license: item.license,
        ...(licenseTextKey ? { licenseTextKey } : {}),
        ...(item.repositoryUrl ? { repositoryUrl: item.repositoryUrl } : {}),
      };
    })
    .sort((left, right) =>
      `${left.name}@${left.version}`.localeCompare(`${right.name}@${right.version}`, "en", { sensitivity: "base" }),
    );

  return { entries, licenseTexts };
}

/** 生成内容をTypeScript定数として直列化する。 */
function serializeCatalog(catalog) {
  return `/* このファイルは scripts/generate-third-party-licenses.mjs で生成されます。直接編集しないでください。 */

/** アプリ内でオフライン表示するリポジトリのLICENSE本文。 */
export const APP_LICENSE_TEXT = ${JSON.stringify(readFileSync(join(projectRoot, "LICENSE"), "utf8"))};

/** 第三者パッケージ1件分の表示用ライセンス情報。 */
export type ThirdPartyLicenseEntry = {
  name: string;
  version: string;
  license: string;
  licenseTextKey?: string;
  repositoryUrl?: string;
};

/** 本番依存として記録された第三者パッケージのライセンス情報。 */
export const THIRD_PARTY_LICENSES: readonly ThirdPartyLicenseEntry[] = ${JSON.stringify(catalog.entries, null, 2)};

/** パッケージ間で重複排除したライセンス・NOTICE本文。 */
export const THIRD_PARTY_LICENSE_TEXTS: Readonly<Record<string, string>> = ${JSON.stringify(catalog.licenseTexts, null, 2)};
`;
}

/** 出力先のBiome設定で標準入力を整形し、Gitルート外の一時ファイル走査を避ける。 */
function formatGeneratedSource(source) {
  const result = spawnSync(process.execPath, [biomeCliPath, "format", `--stdin-file-path=${outputPath}`], {
    cwd: projectRoot,
    input: source,
    encoding: "utf8",
    maxBuffer: Math.max(1024 * 1024, Buffer.byteLength(source, "utf8") * 2),
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(result.stderr || "生成したライセンス一覧を整形できませんでした");
  }
  return result.stdout;
}

const generatedSource = formatGeneratedSource(serializeCatalog(createLicenseCatalog()));
if (checksOnly) {
  if (!existsSync(outputPath) || readFileSync(outputPath, "utf8") !== generatedSource) {
    console.error("第三者ライセンス一覧が依存関係と一致しません。npm run licenses:generateを実行してください。");
    process.exitCode = 1;
  }
} else {
  writeFileSync(outputPath, generatedSource);
  console.log(`第三者ライセンス一覧を生成しました: ${outputPath}`);
}
