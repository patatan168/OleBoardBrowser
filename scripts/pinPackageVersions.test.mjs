import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { pinPackageFiles, pinPackageVersions } from "./pinPackageVersions.mjs";

const EXACT_VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

test("package.jsonの直接依存はすべて完全固定されている", async () => {
  const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const directDependencies = {
    ...packageJson.dependencies,
    ...packageJson.devDependencies,
    ...packageJson.optionalDependencies,
  };

  for (const [packageName, version] of Object.entries(directDependencies)) {
    assert.match(version, EXACT_VERSION_PATTERN, `${packageName}が完全固定されていません。`);
  }
});

test("dependenciesとdevDependenciesを実インストール版へ完全固定する", () => {
  const packageJson = {
    dependencies: { expo: "~57.0.14" },
    devDependencies: { typescript: "~6.0.3" },
  };
  const packageLock = {
    packages: {
      "": {
        dependencies: { expo: "~57.0.14" },
        devDependencies: { typescript: "~6.0.3" },
      },
      "node_modules/expo": { version: "57.0.14" },
      "node_modules/typescript": { version: "6.0.3" },
    },
  };

  assert.deepEqual(pinPackageVersions(packageJson, packageLock), ["expo", "typescript"]);
  assert.equal(packageJson.dependencies.expo, "57.0.14");
  assert.equal(packageJson.devDependencies.typescript, "6.0.3");
  assert.equal(packageLock.packages[""].dependencies.expo, "57.0.14");
  assert.equal(packageLock.packages[""].devDependencies.typescript, "6.0.3");
});

test("実インストール版を特定できない依存は固定しない", () => {
  const packageJson = { dependencies: { example: "file:../example" } };
  const packageLock = {
    packages: {
      "": { dependencies: { example: "file:../example" } },
      "node_modules/example": { version: "local" },
    },
  };

  assert.throws(() => pinPackageVersions(packageJson, packageLock), /exampleの実インストール版を特定できません/);
});

test("Biomeの固定時にlockfileの版で$schemaだけを更新する", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "biome-sync-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const manifest = { devDependencies: { "@biomejs/biome": "^2.6.11" } };
  const packages = { "": manifest, "node_modules/@biomejs/biome": { version: "2.6.12" } };
  await writeFile(join(root, "package.json"), JSON.stringify(manifest));
  await writeFile(join(root, "package-lock.json"), JSON.stringify({ packages }));
  const path = join(root, "biome.json");
  const source = '{"$schema": "https://biomejs.dev/schemas/2.6.11/schema.json", "formatter": { "enabled": true }}';
  await writeFile(path, source);
  await pinPackageFiles(root);
  assert.equal(await readFile(path, "utf8"), source.replace("2.6.11", "2.6.12"));
});
