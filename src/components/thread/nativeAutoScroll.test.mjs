import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const { createNativeAutoScroll } = loadProjectModule(new URL("./nativeAutoScroll.ts", import.meta.url));

test("長い区間が未配置なら120ms分に制限し、60ms分進むまで命令を送り直さない", () => {
  const commands = [];
  const driver = createNativeAutoScroll(
    (...args) => commands.push(args),
    () => 9,
  );
  const advance = (time, offset, speed = 600) => driver.advance(speed, time, offset, 2000, 100, (end) => end <= 620);
  assert.equal(advance(0, 500), true);
  assert.equal(advance(16, 520), true);
  assert.deepEqual(commands, [[9, 600, 472]]);
  assert.equal(advance(32, 536), true);
  assert.equal(advance(48, 540, 120), true);
  assert.equal(advance(64, 550), false);
  assert.deepEqual(commands.slice(1), [
    [9, 600, 508],
    [9, 120, 468.8],
    [9, 0, 0],
  ]);
  driver.finish();
  assert.equal(commands.length, 4);
});

test("位置通知が止まればJSへ譲り、自走を終了すると再試行の待ち時間を解除する", () => {
  const commands = [];
  const driver = createNativeAutoScroll(
    (...args) => commands.push(args),
    () => 7,
  );
  const advance = (time, offset) => driver.advance(600, time, offset, 1000, 0, () => true);
  assert.equal(advance(10, 0), true);
  assert.equal(advance(270, 0), false);
  assert.equal(advance(300, 50), false);
  driver.finish();
  assert.equal(advance(310, 60), true);
  assert.equal(advance(350, 930), false);
  assert.deepEqual(commands, [
    [7, 600, 144],
    [7, 0, 0],
    [7, 600, 204],
    [7, 0, 0],
  ]);
});

test("旧APKや未接続の一覧ではネイティブ移動を始めない", () => {
  for (const drive of [undefined, () => assert.fail()]) {
    const driver = createNativeAutoScroll(drive, () => null);
    assert.equal(
      driver.advance(120, 0, 0, 1000, 0, () => true),
      false,
    );
  }
});

test("配置済みならJSの150msの遅れを吸収し、配置が変われば更新周期を待たずに縮める", () => {
  const commands = [];
  const driver = createNativeAutoScroll(
    (...args) => commands.push(args),
    () => 8,
  );
  let placed = 1000;
  const advance = (time, offset) => driver.advance(600, time, offset, 2000, 100, (end) => end <= placed);
  assert.equal(advance(0, 500), true);
  assert.equal(advance(50, 530), true);
  assert.deepEqual(commands, [[8, 600, 544]]);
  assert.ok(commands[0][2] > 400 + 600 * 0.2);
  assert.equal(advance(200, 620), true);
  placed = 710;
  assert.equal(advance(216, 630), true);
  assert.deepEqual(commands.slice(1), [
    [8, 600, 664],
    [8, 600, 602],
  ]);
  placed = 695;
  assert.equal(advance(232, 640), false);
  assert.deepEqual(commands.at(-1), [8, 0, 0]);
});

test("ダイアログ後の初回命令が無効でも同じ区間を再送し、通知が戻れば通常周期に戻る", () => {
  const commands = [];
  const driver = createNativeAutoScroll(
    (...args) => commands.push(args),
    () => 4,
  );
  const advance = (time, offset) => driver.advance(120, time, offset, 2000, 10, () => true);
  assert.equal(advance(0, 110), true);
  driver.finish();
  assert.equal(advance(5000, 110), true);
  assert.equal(advance(5064, 110), true);
  assert.equal(commands.length, 3);
  assert.equal(advance(5080, 110), true);
  assert.deepEqual(commands[3], [4, 120, 128.8]);
  assert.equal(advance(5096, 110), true);
  assert.equal(advance(5120, 112), true);
  assert.equal(advance(5160, 116), true);
  assert.equal(commands.length, 4);
  assert.equal(advance(5180, 119), true);
  assert.deepEqual(commands[4], [4, 120, 137.8]);
});

test("再送しても停止したらJSで進み、配置済みの現在位置から再試行する。連続失敗時は間隔を延ばす", () => {
  const commands = [];
  const driver = createNativeAutoScroll(
    (...args) => commands.push(args),
    () => 7,
  );
  const advance = (time, offset, ready = true) => driver.advance(600, time, offset, 8000, 0, () => ready);
  for (const time of [0, 80, 160, 240]) assert.equal(advance(time, 0), true);
  assert.equal(advance(250, 0), false);
  driver.stop();
  assert.equal(advance(1249, 590), false);
  assert.equal(advance(1250, 600, false), false);
  assert.equal(advance(1266, 610), true);
  assert.deepEqual(commands.at(-1), [7, 600, 754]);
  assert.equal(advance(1516, 610), false);
  assert.equal(advance(2516, 1210), false);
  assert.equal(advance(3516, 1810), true);
  assert.equal(advance(3532, 1820), true);
  assert.equal(advance(3782, 1820), false);
  assert.equal(advance(4782, 2420), true);
  assert.deepEqual(commands.at(-1), [7, 600, 2564]);
});
