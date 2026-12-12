import { readFile } from "node:fs/promises";
import { createThreadLayoutAudit } from "../src/functions/thread/threadLayoutAudit.ts";

// JSONLまたはadb logcatを集計する。例: mise exec -- node scripts/analyze-thread-layout.mjs /tmp/layout.log
const path = process.argv[2];
if (!path) throw new Error("計測ログのファイルパスを指定してください");
const audit = createThreadLayoutAudit();
let eventCount = 0;
for (const line of (await readFile(path, "utf8")).split("\n")) {
  const marker = "[THREAD_LAYOUT_TRACE] ";
  const json = line.includes(marker) ? line.slice(line.indexOf(marker) + marker.length) : line;
  if (!json.trimStart().startsWith("{")) continue;
  try {
    const { event, ...fields } = JSON.parse(json);
    if (typeof event !== "string") continue;
    audit.record(event, fields);
    eventCount += 1;
  } catch {
    // 末尾の未完行や計測以外のlogcat行は取り込まない。
  }
}
const report = audit.snapshot();
console.log(JSON.stringify({ eventCount, ...report }, null, 2));
const latest = report.models.at(-1);
// 2は不一致あり、3は直近条件の照合が未完了。未測定を成功扱いしない。
if (report.models.some((model) => model.currentMismatchCount > 0)) process.exitCode = 2;
else if (!latest || latest.checkedCount === 0 || latest.uncheckedCount > 0 || latest.truncated) process.exitCode = 3;
