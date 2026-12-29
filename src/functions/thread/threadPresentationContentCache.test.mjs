import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import {
  hasSameThreadIdentityResponseSequence,
  hasSameThreadPresentationResponseSequence,
  hasThreadIdentityResponsePrefix,
} from "./threadPresentationContentCache.ts";

test("派生モデルは同じレス番号と内容ハッシュの列だけ再利用する", () => {
  const cached = [
    { date: "2026/08/19 12:00:00.00", hash: "first", index: 1 },
    { date: "2026/08/19 12:01:00.00", hash: "second", index: 2 },
  ];

  assert.equal(
    hasSameThreadPresentationResponseSequence(
      cached,
      cached.map((item) => ({ ...item })),
    ),
    true,
  );
  assert.equal(
    hasSameThreadPresentationResponseSequence(cached, [cached[0], { ...cached[1], hash: "updated" }]),
    false,
  );
  assert.equal(hasSameThreadPresentationResponseSequence(cached, [cached[0], { ...cached[1], index: 3 }]), false);
  assert.equal(
    hasSameThreadPresentationResponseSequence(cached, [cached[0], { ...cached[1], date: "2026/08/19 12:01:00.01" }]),
    false,
  );
  assert.equal(hasSameThreadPresentationResponseSequence(cached, [cached[0]]), false);
});

test("軽量解析から本文メタデータが補完された場合は派生モデルを再生成する", () => {
  const lightweight = [{ date: "2026/08/19 12:00:00.00", hash: "first", index: 1 }];
  const enriched = [{ ...lightweight[0], anchorTargets: null, negativeWarningTargets: null }];

  assert.equal(hasSameThreadPresentationResponseSequence(lightweight, enriched), false);
  assert.equal(hasSameThreadPresentationResponseSequence(enriched, enriched), true);
  assert.equal(hasSameThreadIdentityResponseSequence(lightweight, enriched), true);
});

test("識別子索引は同じレス列への末尾追加だけを差分更新できる", () => {
  const cached = [
    { date: "2026/08/19 12:00:00.00", hash: "first", index: 1 },
    { date: "2026/08/19 12:01:00.00", hash: "second", index: 2 },
  ];
  const appended = [...cached, { date: "2026/08/19 12:02:00.00", hash: "third", index: 3 }];

  assert.equal(hasThreadIdentityResponsePrefix(cached, appended), true);
  assert.equal(hasThreadIdentityResponsePrefix(cached, [cached[0], { ...cached[1], hash: "changed" }]), false);
  assert.equal(hasThreadIdentityResponsePrefix(cached, cached), false);
});

test("読み込み中は空の集計を返し、再表示時には同一スレッドの集計を引き継ぐ", () => {
  const { getOrCreateThreadPresentationContentModels: get } = loadProjectModule(
    new URL("./threadPresentationContentModels.ts", import.meta.url),
  );
  const posts = [{ index: 1, hash: "a", name: "名前", id: "A", date: "2026/12/01", body: "本文", anchorTargets: null }];
  const before = get("test", posts, null, 10);
  assert.equal(get("test", [], null, 10).responseIdentityIndex.ids.size, 0);
  assert.equal(get("test", posts, null, 10), before);
  assert.notEqual(get("test", posts, null, 5), before);
});
