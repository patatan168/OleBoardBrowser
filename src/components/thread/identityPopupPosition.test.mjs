/** 高さの異なる25・26の同時描画と、タップ元の探索量を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { IDENTITY_POPUP_INITIAL_RENDER_COUNT, resolveIdentityPopupPosition } from "./identityPopupPosition.ts";

test("26番を開く初回範囲に25番も含め、先頭の未描画スペーサーを作らない", () => {
  const items = [
    { index: 25, body: "短文" },
    { index: 26, body: "長文".repeat(1000) },
  ];
  assert.deepEqual(resolveIdentityPopupPosition(items, 26, 2), 1);
});
test("離れた番号でも索引からタップ元の位置を取得する", () => {
  const items = Array.from({ length: 1000 }, (_, i) => ({ index: 10 + i * 3 }));
  const p = resolveIdentityPopupPosition(items, items[900].index, 901);
  assert.equal(p, 900);
  assert.equal(IDENTITY_POPUP_INITIAL_RENDER_COUNT, 8);
});
test("出現順の索引があれば先頭走査せず1回の参照で見つける", () => {
  let reads = 0;
  const items = new Proxy(
    Array.from({ length: 100000 }, (_, i) => ({ index: i * 2 + 1 })),
    {
      get(target, key) {
        if (/^\d+$/.test(String(key))) reads++;
        return target[key];
      },
    },
  );
  assert.equal(resolveIdentityPopupPosition(items, 199999, 100000), 99999);
  assert.equal(reads, 1);
});
test("索引がなくても二分探索し、別グループの出現順や不在番号を扱う", () => {
  let reads = 0;
  const items = new Proxy(
    Array.from({ length: 100000 }, (_, i) => ({ index: i * 2 + 1 })),
    {
      get(target, key) {
        if (/^\d+$/.test(String(key))) reads++;
        return target[key];
      },
    },
  );
  assert.equal(resolveIdentityPopupPosition(items, 199999, 1), 99999);
  assert.ok(reads <= 19);
  assert.equal(resolveIdentityPopupPosition(items, 20), 0);
  assert.equal(resolveIdentityPopupPosition([], 26), 0);
  assert.equal(resolveIdentityPopupPosition(items), 0);
});
