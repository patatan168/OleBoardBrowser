import assert from "node:assert/strict";
import test from "node:test";
import {
  assignResponseActionFlick,
  DEFAULT_RESPONSE_ACTION_FLICK_MAPPING,
  getResponseActionFlickPalettePosition,
  getResponseActionFlickPointer,
  normalizeResponseActionFlickMapping,
  resolveResponseActionFlickDirection,
  resolveResponseActionFlickDirectionAtPalettePosition,
  resolveResponseActionFlickDirectionAtPosition,
} from "./responseActionFlick.ts";

test("ResponderとGesture Handlerの座標を同じ形式で扱う", () => {
  assert.deepEqual(getResponseActionFlickPointer({ pageX: 120, pageY: 340 }), { pageX: 120, pageY: 340 });
  assert.deepEqual(getResponseActionFlickPointer({ nativeEvent: { pageX: 56, pageY: 78 } }), {
    pageX: 56,
    pageY: 78,
  });
});

test("既定配置は上AA・左NG・右返信・下その他にする", () => {
  assert.deepEqual(DEFAULT_RESPONSE_ACTION_FLICK_MAPPING, {
    up: "asciiArt",
    left: "ng",
    right: "reply",
    down: "more",
  });
});

test("画面端でパレットが移動しても実表示ボタンの座標を判定する", () => {
  assert.equal(resolveResponseActionFlickDirectionAtPosition(154, 46, 10, 120, 400, 800, 32), "up");
  assert.equal(resolveResponseActionFlickDirectionAtPosition(10, 46, 10, 120, 400, 800, 32), null);
  assert.equal(resolveResponseActionFlickDirectionAtPosition(246, 754, 390, 790, 400, 800, 32), "down");
});

test("画面端へ収めたパレットの実表示座標から下方向ボタンを判定する", () => {
  const position = getResponseActionFlickPalettePosition(390, 790, 400, 800);
  assert.deepEqual(position, { left: 100, top: 568 });
  assert.equal(resolveResponseActionFlickDirectionAtPalettePosition(246, 754, position.left, position.top, 32), "down");
});

test("不正な保存値だけ既定の方向操作へ戻す", () => {
  assert.deepEqual(normalizeResponseActionFlickMapping({ up: "copy", left: "invalid" }), {
    up: "copy",
    left: "ng",
    right: "reply",
    down: "more",
  });
});

test("既に使われている操作を選ぶと二つの方向を交換する", () => {
  assert.deepEqual(assignResponseActionFlick(DEFAULT_RESPONSE_ACTION_FLICK_MAPPING, "up", "reply"), {
    up: "reply",
    left: "ng",
    right: "asciiArt",
    down: "more",
  });
});

test("実際の上下左右ボタン領域だけを方向として判定する", () => {
  assert.equal(resolveResponseActionFlickDirection(0, -40, 32), "up");
  assert.equal(resolveResponseActionFlickDirection(-50, 10, 32), "left");
  assert.equal(resolveResponseActionFlickDirection(50, 10, 32), "right");
  assert.equal(resolveResponseActionFlickDirection(0, 40, 32), "down");
  assert.equal(resolveResponseActionFlickDirection(20, 20, 32), null);
  assert.equal(resolveResponseActionFlickDirection(60, 60, 32), null);
  assert.equal(resolveResponseActionFlickDirection(-60, -60, 32), null);
  assert.equal(resolveResponseActionFlickDirection(0, -140, 32), null);
  assert.equal(resolveResponseActionFlickDirection(160, 0, 32), null);
});
