/** Android独自の依存は安定版を選び、Expoと共有する依存は導入済みSDKに揃える。 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const google = "https://dl.google.com/dl/android/maven2";
const central = "https://repo.maven.apache.org/maven2";
const stable = /^\d+\.\d+\.\d+$/;

/** Maven座標から配布元を特定し、壊れた固定値を更新前に拒否する。 */
function artifact(coordinate) {
  const [group, name, version, extra] = coordinate.split(":");
  if (!group || !name || !stable.test(version) || extra !== undefined) {
    throw new Error(`不正なAndroid依存です: ${coordinate}`);
  }
  const base = group.startsWith("androidx.") || group === "org.chromium.net" ? google : central;
  return { name, version, url: `${base}/${group.replaceAll(".", "/")}/${name}` };
}

/** 取得先が分かるエラーを返し、不完全な取得ではファイルを更新しない。 */
async function download(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
  return response;
}

/** Mavenの掲載順や最新のプレビュー版に影響されず、同一メジャー内で上げる。 */
export function selectVersion(current, xml) {
  const versions = [...xml.matchAll(/<version>\s*(\d+\.\d+\.\d+)\s*<\/version>/g)].map((match) => match[1]);
  if (!versions.length || !xml.includes("</metadata>")) throw new Error("Mavenの安定版一覧が取得できません。");
  const major = current.split(".")[0];
  return versions.reduce(
    (best, version) =>
      version.startsWith(`${major}.`) && version.localeCompare(best, "en", { numeric: true }) > 0 ? version : best,
    current,
  );
}

/** Expoの通信処理と画像処理をテストでも同じ依存で動かす。定義形式が変わった場合は停止する。 */
export async function expoLibraries(root) {
  const modules = join(root, "node_modules");
  const gradle = await readFile(join(modules, "expo/android/build.gradle"), "utf8");
  const dependencies = [...gradle.matchAll(/^\s*implementation\s+['"]([^'"]+)['"]/gm)].map((match) => match[1]);
  const { version } = JSON.parse(await readFile(join(modules, "expo-image/package.json"), "utf8"));
  const path = `expo-image/local-maven-repo/expo/modules/image/expo.modules.image/${version}/expo.modules.image-${version}.module`;
  const { variants } = JSON.parse(await readFile(join(modules, path), "utf8"));
  for (const { dependencies: entries = [] } of variants) {
    for (const entry of entries) dependencies.push(`${entry.group}:${entry.module}:${entry.version?.requires}`);
  }
  /** 異なる版が混在する場合に、先頭だけを採用しない。 */
  function resolve(id) {
    const matches = new Set(dependencies.filter((value) => value.startsWith(`${id}:`)));
    if (matches.size !== 1) throw new Error(`Expoの依存を一意に特定できません: ${id}`);
    const [value] = matches;
    artifact(value);
    return value;
  }
  return {
    okio: resolve("com.squareup.okio:okio"),
    zstd: resolve("com.squareup.zstd:zstd-kmp-okio"),
    brotli: resolve("org.brotli:dec"),
    animationVersion: artifact(resolve("com.github.penfeizhou.android.animation:glide-plugin")).version,
    glide: resolve("com.github.bumptech.glide:glide"),
    glideOkHttp: resolve("com.github.bumptech.glide:okhttp3-integration"),
    okHttpVersion: artifact(resolve("com.squareup.okhttp3:okhttp")).version,
  };
}

/** 新版のCronet AARを配布元のSHA-256と照合し、その版の同梱ライセンスだけを取り出す。 */
async function cronetLicense(coordinate, get) {
  const { name, version, url } = artifact(coordinate);
  const aar = `${url}/${version}/${name}-${version}.aar`;
  const [binary, checksum] = await Promise.all([get(aar), get(`${aar}.sha256`)]);
  const bytes = Buffer.from(await binary.arrayBuffer());
  if (createHash("sha256").update(bytes).digest("hex") !== (await checksum.text()).trim()) {
    throw new Error(`CronetのSHA-256が一致しません: ${aar}`);
  }
  const temp = await mkdtemp(join(tmpdir(), "ole-cronet-"));
  try {
    const archive = join(temp, "cronet.aar");
    await writeFile(archive, bytes);
    const text = execFileSync("unzip", ["-p", archive, "third_party_licenses.txt"], { maxBuffer: 8 * 1024 * 1024 });
    if (!text.toString().trim()) throw new Error("Cronetのライセンスが空です。");
    return text;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

/** タグや配布形式が変わり、許諾本文を確認できないときは更新を止める。 */
async function licenseText(get, url, expected) {
  const text = (await (await get(url)).text()).replace(/\r\n/g, "\n").trimEnd();
  if (!expected.test(text) || text.length < 1000) throw new Error(`ライセンスを確認できません: ${url}`);
  return text;
}

/** デコーダーのPOMからlibavifの版とコミットを特定して配布用の告知を取得する。 */
async function avifLicense(version, get) {
  const pom = `${central}/com/github/penfeizhou/android/animation/avif/${version}/avif-${version}.pom`;
  const xml = await (await get(pom)).text();
  const match = xml.match(
    /<groupId>org\.aomedia\.avif\.android<\/groupId>\s*<artifactId>avif<\/artifactId>\s*<version>(\d+\.\d+\.\d+\.([a-f0-9]{7,40}))<\/version>/,
  );
  if (!match) throw new Error(`libavifの版を特定できません: ${pom}`);
  const url = `https://raw.githubusercontent.com/AOMediaCodec/libavif/${match[2]}/LICENSE`;
  return `libavif Android ${match[1]}\n${url}\n\n${await licenseText(get, url, /Redistribution and use/)}`;
}

/** Androidで使う版のタグから許諾本文と同梱ソフトウェアの告知をまとめて取得する。 */
export async function imageLibraryLicense(name, version, get = download) {
  const github = "https://raw.githubusercontent.com";
  const runtime = `${github}/microsoft/onnxruntime/v${version}`;
  const texts = await Promise.all(
    name === "onnxruntime-android"
      ? [
          licenseText(get, `${runtime}/LICENSE`, /MIT License/i),
          licenseText(get, `${runtime}/ThirdPartyNotices.txt`, /THIRD PARTY SOFTWARE NOTICES/i),
        ]
      : [
          licenseText(get, `${github}/penfeizhou/APNG4Android/v${version}/LICENSE`, /Apache License/i),
          avifLicense(version, get),
        ],
  );
  return `${texts.join("\n\n")}\n`;
}

/** 固定版の変更時だけ、配布用の告知と同じタグから画像判定用 AAR を作成する。 */
function buildImageRuntime(root, version) {
  execFileSync(
    "mise",
    ["exec", "python@3.11", "--", "python", "scripts/build_image_runtime.py", "--version", version],
    {
      cwd: root,
      stdio: "inherit",
    },
  );
}

/** 全候補の解決が成功してから、ライセンスと固定版を保存する。 */
export async function updateAndroidLibraries(root, get = download, buildRuntime = buildImageRuntime) {
  const file = join(root, "plugins/androidLibraries.json");
  const current = JSON.parse(await readFile(file, "utf8"));
  const { expo, ...independent } = current;
  const next = { ...independent, expo: await expoLibraries(root) };
  await Promise.all(
    Object.entries(independent).map(async ([key, coordinate]) => {
      const { version, url } = artifact(coordinate);
      const xml = await (await get(`${url}/maven-metadata.xml`)).text();
      next[key] = coordinate.slice(0, -version.length) + selectVersion(version, xml);
    }),
  );
  const previous = { ...independent, ...expo };
  for (const [key, value] of Object.entries({ ...next, ...next.expo })) {
    if (key !== "expo") console.log(`${key}: ${previous[key] === value ? value : `${previous[key]} → ${value}`}`);
  }
  if (JSON.stringify(current) === JSON.stringify(next)) return;
  const changes = [
    ["cronet-bundled", artifact(current.cronet).version, artifact(next.cronet).version],
    ["onnxruntime-android", artifact(current.onnxRuntime).version, artifact(next.onnxRuntime).version],
    ["apng4android", expo.animationVersion, next.expo.animationVersion],
  ].filter(([, before, after]) => before !== after);
  const licenses = await Promise.all(
    changes.map(async ([name, before, after]) => ({
      oldPath: before && join(root, `assets/licenses/${name}-${before}.txt`),
      path: join(root, `assets/licenses/${name}-${after}.txt`),
      text:
        name === "cronet-bundled" ? await cronetLicense(next.cronet, get) : await imageLibraryLicense(name, after, get),
    })),
  );
  const created = [];
  const runtime = changes.find(([name]) => name === "onnxruntime-android");
  const archive = (version) => join(root, "modules/image-safety/runtime", `onnxruntime-image-${version}.aar`);
  try {
    for (const { path, text } of licenses) {
      await writeFile(path, text, { flag: "wx" });
      created.push(path);
    }
    if (runtime) {
      const [, , version] = runtime;
      const output = archive(version);
      if (await stat(output, { throwIfNoEntry: false })) throw new Error(`更新先の AAR が既にあります: ${output}`);
      created.push(output);
      await buildRuntime(root, version);
      const info = await stat(output);
      if (!info.isFile() || !info.size) throw new Error("画像判定用 AAR が空です。");
    }
    await writeFile(`${file}.tmp`, `${JSON.stringify(next, null, 2)}\n`);
    await rename(`${file}.tmp`, file);
  } catch (error) {
    await Promise.all(created.map((path) => rm(path, { force: true })));
    throw error;
  }
  if (runtime) await rm(archive(runtime[1]), { force: true });
  for (const { oldPath } of licenses) if (oldPath) await rm(oldPath, { force: true });
}

if (import.meta.main) await updateAndroidLibraries(join(import.meta.dirname, ".."));
