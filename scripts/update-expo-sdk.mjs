/** npmの正式版Expoと、その版が要求する直接依存を一度のインストールで解決する。 */
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const stable = /^\d+\.\d+\.\d+$/;

/**
 * プレビュー版の混入を避け、アプリが直接利用しているSDK管理パッケージだけを揃える。
 * @param manifest 更新対象のpackage.json。
 * @param version npmのlatestタグが指す正式版。
 * @param bundled 更新先SDKのbundledNativeModules.json。
 */
export function alignExpoDependencies(manifest, version, bundled) {
  if (!stable.test(version) || !bundled.react || !bundled["react-native"]) {
    throw new Error("Expoの正式版または対応するReact Nativeを確認できません。");
  }
  for (const section of [manifest.dependencies, manifest.devDependencies]) {
    for (const name of Object.keys(section ?? {})) {
      if (!Object.hasOwn(bundled, name)) continue;
      const range = bundled[name];
      if (!stable.test(range.replace(/^[~^]/, ""))) throw new Error(`${name} の安定版を確認できません: ${range}`);
      section[name] = range;
    }
  }
  manifest.dependencies.expo = version;
}

/** npmで配布されたSDKから対応表を読み、既存SDKのpeer依存を残さず更新する。 */
async function updateExpoSdk() {
  const current = JSON.parse(await readFile("package.json", "utf8"));
  const version = execFileSync("npm", ["view", "expo@latest", "version"], { encoding: "utf8" }).trim();
  if (!stable.test(version)) throw new Error(`Expo latestが正式版ではありません: ${version}`);
  console.log(`Expo ${current.dependencies.expo} → ${version}`);
  const directory = await mkdtemp(join(tmpdir(), "ole-expo-"));
  try {
    execFileSync("npm", ["pack", `expo@${version}`, "--ignore-scripts", "--pack-destination", directory, "--silent"]);
    const data = execFileSync(
      "tar",
      ["-xOf", join(directory, `expo-${version}.tgz`), "package/bundledNativeModules.json"],
      {
        encoding: "utf8",
      },
    );
    alignExpoDependencies(current, version, JSON.parse(data));
    await writeFile("package.json", `${JSON.stringify(current, null, 2)}\n`);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await updateExpoSdk();
