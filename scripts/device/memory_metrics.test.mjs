/** Pythonの実機計測パーサーをNodeの共通テスト起動から実行する。 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const python = (source) =>
  spawnSync("python3", ["-c", source], {
    cwd: fileURLToPath(new URL("./", import.meta.url)),
    encoding: "utf8",
    timeout: 10_000,
  });
const prelude = `from memory_metrics import parse_meminfo, summarize_samples
sample = '''
 Native Heap 111 222 333 0 555 666 777 888
 Java Heap: 12 99
 Native Heap: 23 99
 Graphics: 34 99
 TOTAL PSS: 45 TOTAL RSS: 56 TOTAL SWAP PSS: 0
 Views: 67 ViewRootImpl: 3
'''
`;
function check(source) {
  const result = python(prelude + source);
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stdout + result.stderr);
}
test("メモリのsummaryとnative割当を別項目として読み取る", () =>
  check(`
x = parse_meminfo(sample)
assert x == dict(pss_kib=45, rss_kib=56, java_kib=12, native_kib=23, graphics_kib=34, views=67, native_heap_size_kib=666, native_heap_alloc_kib=777, native_heap_free_kib=888), x
`));
test("プロセスがない出力や欠落値をメモリ0として扱わない", () =>
  check(`
for value in ['No process found', sample.replace('Graphics: 34 99', '')]:
 try: parse_meminfo(value)
 except ValueError: pass
 else: raise AssertionError('missing metrics accepted')
`));
test("同じ画面状態の標本だけで後半の増加傾向を計算する", () =>
  check(`
rows = [dict(pid='1', phase=phase, seconds=i*60+offset, pss_kib=value, views=1) for i in range(6) for phase,offset,value in [('closed',0,100+i*10),('viewer',1,1000)]]
s = summarize_samples(rows)['phases']
assert s['closed']['last_half_slope_kib_per_minute'] == 10
assert s['viewer']['last_half_slope_kib_per_minute'] == 0
assert s['closed']['last_half_median_kib'] == 140
`));
test("再起動でPIDが変わった標本や時刻逆転を同じ推移へ混ぜない", () =>
  check(`
a = dict(pid='1',phase='closed',seconds=1,pss_kib=100,views=1)
for rows in [[], [a,dict(a,pid='2',seconds=2)], [a,dict(a,seconds=0)]]:
 try: summarize_samples(rows)
 except ValueError: pass
 else: raise AssertionError('invalid series accepted')
assert summarize_samples([a])['phases']['closed']['last_half_slope_kib_per_minute'] is None
`));
