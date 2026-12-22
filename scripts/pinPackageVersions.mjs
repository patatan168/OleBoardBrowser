import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const DEPENDENCY_SECTIONS = ["dependencies", "devDependencies", "optionalDependencies"];
const EXACT_VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/**
 * 直接依存をlockfileに記録された実インストール版へ完全固定する。
 *
 * @param {Record<string, unknown>} packageJson package.jsonの内容。
 * @param {Record<string, unknown>} packageLock package-lock.jsonの内容。
 * @returns {string[]} バージョン指定を変更したパッケージ名。
 */
export function pinPackageVersions(packageJson, packageLock) {
  const rootPackage = packageLock.packages?.[""];
  if (!rootPackage) {
    throw new Error("package-lock.jsonにルートパッケージがありません。");
  }

  const changedPackages = [];
  for (const section of DEPENDENCY_SECTIONS) {
    const dependencies = packageJson[section];
    if (!dependencies) {
      continue;
    }

    const lockedRootDependencies = rootPackage[section];
    if (!lockedRootDependencies) {
      throw new Error(`package-lock.jsonに${section}がありません。`);
    }

    for (const [packageName, currentVersion] of Object.entries(dependencies)) {
      const installedVersion = packageLock.packages?.[`node_modules/${packageName}`]?.version;
      if (!EXACT_VERSION_PATTERN.test(installedVersion ?? "")) {
        throw new Error(`${packageName}の実インストール版を特定できません。`);
      }

      if (currentVersion !== installedVersion) {
        dependencies[packageName] = installedVersion;
        changedPackages.push(packageName);
      }
      lockedRootDependencies[packageName] = installedVersion;
    }
  }

  return changedPackages;
}

/**
 * package.jsonとpackage-lock.jsonを読み、直接依存を完全固定して上書きする。
 *
 * @param {string} projectDirectory プロジェクトの絶対パス。
 * @returns {Promise<string[]>} バージョン指定を変更したパッケージ名。
 */
export async function pinPackageFiles(projectDirectory) {
  const packageJsonPath = `${projectDirectory}/package.json`;
  const packageLockPath = `${projectDirectory}/package-lock.json`;
  const packageJson = JSON.parse(await readFile(packageJsonPath, "utf8"));
  const packageLock = JSON.parse(await readFile(packageLockPath, "utf8"));
  const changedPackages = pinPackageVersions(packageJson, packageLock);

  const biomeVersion = packageJson.devDependencies?.["@biomejs/biome"];
  if (biomeVersion) {
    const path = `${projectDirectory}/biome.json`;
    const source = await readFile(path, "utf8");
    const schema = `https://biomejs.dev/schemas/${biomeVersion}/schema.json`;
    const updated = source.replace(/("\$schema"\s*:\s*)"[^"]*"/u, `$1"${schema}"`);
    if (JSON.parse(updated).$schema !== schema) {
      throw new Error("biome.jsonの$schemaを更新できません。");
    }
    if (updated !== source) await writeFile(path, updated);
  }

  await writeFile(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`);
  await writeFile(packageLockPath, `${JSON.stringify(packageLock, null, 2)}\n`);
  return changedPackages;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const projectDirectory = process.argv[2] ?? process.cwd();
  const changedPackages = await pinPackageFiles(projectDirectory);
  console.log(`直接依存を完全固定しました: ${changedPackages.length}件`);
}
