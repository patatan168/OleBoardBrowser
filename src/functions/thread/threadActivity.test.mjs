import assert from "node:assert/strict";
import test from "node:test";
import {
  createThreadActivityBins,
  getOrCreateThreadActivityBins,
  normalizeThreadActivityRates,
} from "./threadActivity.ts";

test("日時の重複・逆順・不正値を含んでも区間の投稿数と最古最新から速度を求める", () => {
  const dates = [
    "2026/09/07(月) 10:02:00",
    "不明",
    "2026/09/07(月) 10:00:00",
    "2026/09/07(月) 10:02:00",
    "2026/02/30(月) 10:00:00",
    "2026/09/07(月) 25:00:00",
    "2026/09/07(月) 10:01:00",
    "不明",
    ...Array(8).fill("2026/09/07(月) 10:02:00"),
    ...Array(7).fill("不明"),
    "2026/09/07(月) 10:00:00",
  ];
  const bins = createThreadActivityBins(dates.map((date, index) => ({ index: index + 1, date })));
  assert.deepEqual(
    bins.map((bin) => bin.postsPerMinute),
    [1.5, 8, 0],
  );
  assert.deepEqual(
    bins.map((bin) => bin.startResponseNumber),
    [1, 9, 17],
  );
  assert.deepEqual(
    bins.map((bin) => bin.intensity),
    normalizeThreadActivityRates([1.5, 8, 0]),
  );
});

test("検索結果を集計した後も、通常一覧への復帰では日付解析を繰り返さない", () => {
  let dateReads = 0;
  const items = Array.from({ length: 24 }, (_, index) => ({
    index: index + 1,
    get date() {
      dateReads += 1;
      return `2026/09/07(月) 10:00:${String(index).padStart(2, "0")}`;
    },
  }));
  const cache = new WeakMap();
  const normal = getOrCreateThreadActivityBins(cache, items);
  const filtered = items.filter((item) => item.index % 2 === 0);
  assert.deepEqual(getOrCreateThreadActivityBins(cache, filtered), createThreadActivityBins(filtered));
  const readsBeforeReturn = dateReads;
  assert.equal(getOrCreateThreadActivityBins(cache, items), normal);
  assert.equal(dateReads, readsBeforeReturn);
});

test("レス追加・日時変更・表示順変更は、新しい配列の内容から再集計する", () => {
  const items = Array.from({ length: 24 }, (_, index) => ({
    index: index + 1,
    date: `2026/09/07(月) 10:00:${String(index).padStart(2, "0")}`,
  }));
  const cache = new WeakMap();
  const normal = getOrCreateThreadActivityBins(cache, items);
  const appended = [...items, { index: 25, date: "2026/09/07(月) 10:01:00" }];
  const edited = items.map((item) => (item.index === 8 ? { ...item, date: "2026/09/07(月) 10:02:00" } : item));
  for (const changed of [appended, edited, [...items].reverse(), [], [{ index: 1, date: "不明" }]]) {
    const result = getOrCreateThreadActivityBins(cache, changed);
    assert.notEqual(result, normal);
    assert.deepEqual(result, createThreadActivityBins(changed));
  }
  assert.equal(getOrCreateThreadActivityBins(cache, items), normal);
});

test("高い勢いが続く場合も区間内の上下をグラフ幅へ展開する", () => {
  const intensities = normalizeThreadActivityRates([60, 210, 105, 140]);

  assert.ok(intensities[0] <= 0.05);
  assert.equal(intensities[1], 1);
  assert.ok(intensities[0] < intensities[2]);
  assert.ok(intensities[2] < intensities[3]);
  assert.ok(intensities[1] - intensities[0] >= 0.95);
});

test("小さな速度差は平常域としてグラフ中心付近へ抑える", () => {
  const intensities = normalizeThreadActivityRates([100, 110]);

  assert.ok(intensities[0] > 0.12);
  assert.ok(intensities[0] < intensities[1]);
  assert.equal(intensities[1], 0.14);
});

test("15%程度の速度差でも相対最大は従来どおり維持する", () => {
  assert.deepEqual(normalizeThreadActivityRates([100, 115]), [0.04, 1]);
});

test("中間域を圧縮し、ピークとの振幅差を大きくする", () => {
  const intensities = normalizeThreadActivityRates([60, 100, 140, 240]);

  assert.equal(intensities[0], 0.04);
  assert.ok(intensities[1] < 0.08);
  assert.ok(intensities[2] < 0.22);
  assert.equal(intensities[3], 1);
});

test("投稿のない区間はゼロ位置に残す", () => {
  assert.deepEqual(normalizeThreadActivityRates([0, 60, 120]), [0, 0.04, 1]);
});

test("速度を比較できる区間が1つだけでも相対最大を維持する", () => {
  assert.deepEqual(normalizeThreadActivityRates([0, 0.2, 0]), [0, 1, 0]);
});

test("段階的な速度差でも中間区間を低域寄りへ圧縮する", () => {
  const intensities = normalizeThreadActivityRates([10, 20, 30, 40]);

  assert.equal(intensities[0], 0.04);
  assert.ok(intensities[1] < 0.13);
  assert.ok(intensities[2] < 0.46);
  assert.equal(intensities[3], 1);
});

test("時間帯ごとの分秒集計は不正な分秒を除外し、時と日をまたいでも最古最新を保つ", () => {
  const dates = [
    "2026/09/07(月) 23:59:40",
    "2026/09/07(月) 23:59:30.01",
    "2026/09/07(月) 23:60:00",
    "2026/09/07(月) 23:59:60",
    "2026/09/07(月) 23:xx:30",
    "2026/09/08(火) 00:00:00",
    "2026/09/08(火) 00:00:30",
    "2026/09/08(火) 00:00:20",
  ];
  const [bin] = createThreadActivityBins(dates.map((date, index) => ({ date, index: index + 1 })));
  assert.equal(bin.postsPerMinute, 4);
});

test("時刻の重複と時間帯の往復を挟んでも区間ごとに全投稿を数える", () => {
  const times = ["10:00:00", "10:00:01", "10:00:01", "11:00:00", "10:00:00", "10:00:01", "11:00:00", "10:00:00"];
  const rows = [...times, ...times.toReversed()].map((time, index) => ({
    index: index + 1,
    date: `2026/09/07(月) ${time}`,
  }));
  assert.deepEqual(
    createThreadActivityBins(rows).map((bin) => bin.postsPerMinute),
    [7 / 60, 7 / 60],
  );
});
