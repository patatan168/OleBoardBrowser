import assert from "node:assert/strict";
import test from "node:test";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  clearThreadReadPositions,
  deleteThreadReadPosition,
  loadThreadReadPosition,
  parseStoredThreadReadPosition,
  resolveInitialReadLogicalOffset,
  resolveResponseRelativeReadOffset,
  resolveThreadReadRestoreIndex,
  resolveThreadReadRestoreTarget,
  saveThreadReadPosition,
} from "./threadReadPosition.ts";

const position = {
  responseNumber: 80,
  firstVisibleResponseNumber: 75,
  offsetWithinResponse: 42,
  offsetIsResponseRelative: true,
  readBoundaryViewportOffset: 600,
  scrollOffset: 5_000,
  viewportWidth: 360,
  atEnd: false,
  responseCount: 100,
};

test("閲覧位置は履歴削除と同じ個別・全件単位で消え、進行中の古い読込も復活しない", async () => {
  const storedValues = new Map();
  const originalMethods = {
    getAllKeys: AsyncStorage.getAllKeys,
    getItem: AsyncStorage.getItem,
    multiRemove: AsyncStorage.multiRemove,
    removeItem: AsyncStorage.removeItem,
    setItem: AsyncStorage.setItem,
  };
  Object.assign(AsyncStorage, {
    getAllKeys: async () => [...storedValues.keys()],
    getItem: async (key) => storedValues.get(key) ?? null,
    multiRemove: async (keys) => {
      for (const key of keys) storedValues.delete(key);
    },
    removeItem: async (key) => {
      storedValues.delete(key);
    },
    setItem: async (key, value) => {
      storedValues.set(key, value);
    },
  });

  try {
    const individualUrl = "https://example.test/thread/individual/";
    await saveThreadReadPosition(individualUrl, position);
    await deleteThreadReadPosition(individualUrl);
    assert.equal(await loadThreadReadPosition(individualUrl), null);

    const firstUrl = "https://example.test/thread/first/";
    const secondUrl = "https://example.test/thread/second/";
    await saveThreadReadPosition(firstUrl, position);
    await saveThreadReadPosition(secondUrl, { ...position, responseNumber: 81 });
    await clearThreadReadPositions();
    assert.equal(await loadThreadReadPosition(firstUrl), null);
    assert.equal(await loadThreadReadPosition(secondUrl), null);

    const racingUrl = "https://example.test/thread/racing/";
    let finishOldRead;
    AsyncStorage.getItem = () => new Promise((resolve) => (finishOldRead = resolve));
    const oldRead = loadThreadReadPosition(racingUrl);
    await new Promise((resolve) => setImmediate(resolve));
    const deletion = deleteThreadReadPosition(racingUrl);
    finishOldRead(JSON.stringify(position));
    assert.equal(await oldRead, null);
    await deletion;
  } finally {
    Object.assign(AsyncStorage, originalMethods);
  }
});

test("現行形式の閲覧位置だけを読み込む", () => {
  assert.deepEqual(parseStoredThreadReadPosition(JSON.stringify(position)), position);
  for (const viewMode of ["tree", "normal"]) {
    assert.deepEqual(parseStoredThreadReadPosition(JSON.stringify({ ...position, viewMode })), position);
  }
});

test("書き込み・削除の失敗後は端末値を読み直し、古い失敗で後続の保存位置を失わない", async (t) => {
  const url = "https://example.test/thread/failed-mutation/";
  let stored = JSON.stringify(position);
  const latest = { ...position, responseNumber: 87 };
  let rejectSave;
  const blockedSave = new Promise((_, reject) => {
    rejectSave = reject;
  });
  const originalMethods = {
    getItem: AsyncStorage.getItem,
    setItem: AsyncStorage.setItem,
    multiRemove: AsyncStorage.multiRemove,
  };
  t.after(() => Object.assign(AsyncStorage, originalMethods));
  const write = t.mock.fn(async (_, value) => {
    if (value !== JSON.stringify(latest)) await blockedSave;
    stored = value;
  });
  Object.assign(AsyncStorage, {
    getItem: async () => stored,
    setItem: write,
    multiRemove: async () => {
      throw Error("delete failed");
    },
  });

  const firstFailure = saveThreadReadPosition(url, { ...position, responseNumber: 81 });
  const secondFailure = saveThreadReadPosition(url, { ...position, responseNumber: 82 });
  const newSave = saveThreadReadPosition(url, latest);
  rejectSave(Error("write failed"));
  await assert.rejects(firstFailure, /write failed/);
  await assert.rejects(secondFailure, /write failed/);
  assert.deepEqual(await loadThreadReadPosition(url), latest);
  await newSave;
  assert.equal(write.mock.callCount(), 3);

  await assert.rejects(saveThreadReadPosition(url, { ...position, responseNumber: 90 }), /write failed/);
  assert.deepEqual(await loadThreadReadPosition(url), latest);
  await assert.rejects(deleteThreadReadPosition(url), /delete failed/);
  assert.deepEqual(await loadThreadReadPosition(url), latest);
});

test("旧ビルドの数値形式と旧オブジェクト形式は読み込まない", () => {
  assert.equal(parseStoredThreadReadPosition("80"), null);
  assert.equal(
    parseStoredThreadReadPosition(
      JSON.stringify({
        ...position,
        offsetIsResponseRelative: false,
        atEnd: null,
        responseCount: null,
      }),
    ),
    null,
  );
});

test("同じ表示幅ではレス内位置と既読境界の画面内相対位置を復元する", () => {
  assert.deepEqual(resolveThreadReadRestoreTarget(position, 100, 360), {
    offsetWithinResponse: 42,
    readBoundaryResponseNumber: 81,
    readBoundaryViewportOffset: 600,
    responseNumber: 75,
    viewPosition: 0,
  });
});

test("表示幅が変わった場合は細かい位置を適用しない", () => {
  assert.deepEqual(resolveThreadReadRestoreTarget(position, 100, 400), {
    offsetWithinResponse: 0,
    readBoundaryResponseNumber: null,
    readBoundaryViewportOffset: null,
    responseNumber: 75,
    viewPosition: 0,
  });
});

test("既読境界の相対位置から現在モデルの初期offsetを待機なしで求める", () => {
  assert.equal(resolveInitialReadLogicalOffset(1_000, 42, 2_000, 958), 1_042);
  assert.equal(resolveInitialReadLogicalOffset(1_000, 42, 2_100, 958), 1_142);
  assert.equal(resolveInitialReadLogicalOffset(1_000, 42, null, null), 1_042);
});

test("ここまで読んだが付いた項目は境界の実測高を除いてレス内位置を保存する", () => {
  assert.equal(resolveResponseRelativeReadOffset(72, 81, 81, 32), 40);
  assert.equal(resolveResponseRelativeReadOffset(20, 81, 81, 32), 0);
  assert.equal(resolveResponseRelativeReadOffset(72, 80, 81, 32), 72);
});

test("境界の高さが未実測なら誤ったレス内位置を保存しない", () => {
  assert.equal(resolveResponseRelativeReadOffset(72, 81, 81, null), null);
});

test("不正な既読境界アンカーは保存レス内位置へ縮退する", () => {
  assert.equal(resolveInitialReadLogicalOffset(1_000, 42, 900, 100), 1_042);
  assert.equal(resolveInitialReadLogicalOffset(1_000, 42, 2_000, Number.NaN), 1_042);
});

test("既読境界アンカーは保存レスより前や境界以後へは移動しない", () => {
  assert.equal(resolveInitialReadLogicalOffset(1_000, 42, 2_000, 2_000), 1_000);
  assert.equal(resolveInitialReadLogicalOffset(1_000, 42, 2_000, -100), 1_999.5);
});

test("既読境界のない保存値はレス内位置へ直接戻す", () => {
  assert.deepEqual(resolveThreadReadRestoreTarget({ ...position, readBoundaryViewportOffset: null }, 100, 360), {
    offsetWithinResponse: 42,
    readBoundaryResponseNumber: null,
    readBoundaryViewportOffset: null,
    responseNumber: 75,
    viewPosition: 0,
  });
});

test("ツリーの表示順が変わっても保存レス番号の現在位置を返す", () => {
  const before = [{ index: 1 }, { index: 75 }, { index: 90 }, { index: 80 }];
  const after = [{ index: 1 }, { index: 90 }, { index: 80 }, { index: 75 }];
  assert.equal(resolveThreadReadRestoreIndex(before, 75, 0), 1);
  assert.equal(resolveThreadReadRestoreIndex(after, 75, 0), 3);
});

test("末尾復帰はツリー並びにかかわらず現在の表示末尾を返す", () => {
  assert.equal(resolveThreadReadRestoreIndex([{ index: 1 }, { index: 90 }, { index: 20 }], 90, 1), 2);
});

test("末尾で閉じた後に新着がなければ現在の末尾へ戻す", () => {
  assert.deepEqual(resolveThreadReadRestoreTarget({ ...position, responseNumber: 100, atEnd: true }, 100, 360), {
    offsetWithinResponse: 0,
    readBoundaryResponseNumber: null,
    readBoundaryViewportOffset: null,
    responseNumber: 100,
    viewPosition: 1,
  });
});

test("保存時より古いキャッシュを先に表示しても取得済み範囲の末尾へ戻す", () => {
  assert.deepEqual(resolveThreadReadRestoreTarget({ ...position, responseNumber: 100, atEnd: true }, 90, 360), {
    offsetWithinResponse: 0,
    readBoundaryResponseNumber: null,
    readBoundaryViewportOffset: null,
    responseNumber: 90,
    viewPosition: 1,
  });
});

test("ツリー表示で末尾のレス番号が最新でなくても末尾へ戻す", () => {
  assert.deepEqual(resolveThreadReadRestoreTarget({ ...position, atEnd: true }, 100, 360), {
    offsetWithinResponse: 0,
    readBoundaryResponseNumber: null,
    readBoundaryViewportOffset: null,
    responseNumber: 80,
    viewPosition: 1,
  });
});

test("最新レスが見えていても末尾で閉じていなければレス内位置を保つ", () => {
  assert.deepEqual(
    resolveThreadReadRestoreTarget(
      { ...position, responseNumber: 100, firstVisibleResponseNumber: 100, offsetWithinResponse: 120 },
      100,
      360,
    ),
    {
      offsetWithinResponse: 120,
      readBoundaryResponseNumber: null,
      readBoundaryViewportOffset: null,
      responseNumber: 100,
      viewPosition: 0,
    },
  );
});

test("末尾で閉じた後に新着があれば保存時の位置へ戻す", () => {
  assert.deepEqual(
    resolveThreadReadRestoreTarget(
      { ...position, responseNumber: 100, firstVisibleResponseNumber: 98, atEnd: true },
      101,
      360,
    ),
    {
      offsetWithinResponse: 42,
      readBoundaryResponseNumber: 101,
      readBoundaryViewportOffset: 600,
      responseNumber: 98,
      viewPosition: 0,
    },
  );
});

test("Androidの絶対座標の丸め位相が変わっても既読線の画面内ピクセル位置を保つ", () => {
  const pixelRatio = 2.625;
  const savedScrollOffset = 1234 / pixelRatio;
  const savedReferenceY = 2345.4 / pixelRatio;
  const viewportOffset = savedReferenceY - savedScrollOffset;
  const nextReferenceY = 4000.8 / pixelRatio;
  const expectedPixels = Math.round(savedReferenceY * pixelRatio) - Math.round(savedScrollOffset * pixelRatio);
  const legacyOffset = resolveInitialReadLogicalOffset(0, 0, nextReferenceY, viewportOffset);
  assert.equal(Math.round(nextReferenceY * pixelRatio) - Math.round(legacyOffset * pixelRatio), expectedPixels + 1);
  const restoredOffset = resolveInitialReadLogicalOffset(0, 0, nextReferenceY, viewportOffset, {
    pixelRatio,
    savedScrollOffset,
  });
  assert.equal(Math.round(nextReferenceY * pixelRatio) - Math.round(restoredOffset * pixelRatio), expectedPixels);
});
