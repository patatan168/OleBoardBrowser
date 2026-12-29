/** Node.js公式の配布一覧とサポート期間から、ビルドを試す順にLTSを選ぶ。 */
import { pathToFileURL } from "node:url";
import semver from "semver";

/** 掲載順に依存せず、サポート中の各メジャーから正式なLTSの最新版だけを返す。 */
export function selectNodeLtsVersions(releases, schedule, today) {
  const latest = new Map();
  for (const { version, lts } of releases) {
    const match = /^v(\d+)\.\d+\.\d+$/.exec(version);
    if (!match || !lts) continue;
    const major = Number(match[1]);
    const period = schedule[`v${major}`];
    if (!period?.lts || !(period.lts <= today && today < period.end)) continue;
    const current = latest.get(major);
    if (!current || semver.gt(version, current)) latest.set(major, version);
  }
  if (!latest.size) throw new Error("サポート中のNode.js LTSを確認できません。");
  return [...latest.keys()].sort((a, b) => b - a).map((major) => latest.get(major).slice(1));
}

/** npmのlatestを上限に、メジャーごとの正式版と対応するNode.js LTSを組み合わせる。 */
export function toolchainCandidates(nodes, registry, installedNpm) {
  const latest = registry["dist-tags"].latest;
  if (!/^\d+\.\d+\.\d+$/.test(latest) || !registry.versions[latest]) {
    throw new Error("npm latestの正式版を確認できません。");
  }
  // npmが同一メジャー内の更新でも、ビルド失敗時は一つ前の系列を試せるようにする。
  const minimumMajor = Math.min(semver.major(installedNpm), semver.major(latest) - 1);
  const versions = Object.keys(registry.versions)
    .filter(
      (version) =>
        /^\d+\.\d+\.\d+$/.test(version) &&
        semver.lte(version, latest) &&
        semver.major(version) >= minimumMajor &&
        !registry.versions[version].deprecated,
    )
    .sort(semver.rcompare);
  const candidates = [];
  for (const major of new Set(versions.map((version) => semver.major(version)))) {
    for (const node of nodes) {
      const npm = versions.find(
        (version) =>
          semver.major(version) === major && semver.satisfies(node, registry.versions[version].engines?.node ?? "*"),
      );
      if (npm) candidates.push(`${node}:${npm}`);
    }
  }
  if (!candidates.length) throw new Error("Node.js LTSに対応するnpmを確認できません。");
  return candidates;
}

/** 取得失敗を空の候補一覧として扱わず、依存の書き換え前に停止する。 */
async function loadJson(url, headers) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
  return response.json();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [releases, schedule, registry] = await Promise.all([
    loadJson("https://nodejs.org/dist/index.json"),
    loadJson("https://raw.githubusercontent.com/nodejs/Release/main/schedule.json"),
    loadJson("https://registry.npmjs.org/npm", { Accept: "application/vnd.npm.install-v1+json" }),
  ]);
  const versions = selectNodeLtsVersions(releases, schedule, new Date().toISOString().slice(0, 10));
  console.log(toolchainCandidates(versions, registry, process.argv[2]).join(" "));
}
