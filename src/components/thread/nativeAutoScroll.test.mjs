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
    [9, 120, 497.6],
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
    [7, 600, 288],
    [7, 0, 0],
    [7, 600, 348],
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

test("配置済みならJSの320msの遅れを吸収し、配置が変われば更新周期を待たずに縮める", () => {
  const commands = [];
  const driver = createNativeAutoScroll(
    (...args) => commands.push(args),
    () => 8,
  );
  let placed = 1000;
  const advance = (time, offset) => driver.advance(600, time, offset, 2000, 100, (end) => end <= placed);
  assert.equal(advance(0, 500), true);
  assert.equal(advance(50, 530), true);
  assert.deepEqual(commands, [[8, 600, 688]]);
  assert.ok(commands[0][2] > 400 + 600 * 0.37);
  assert.equal(advance(370, 722), true);
  placed = 810;
  assert.equal(advance(386, 732), true);
  assert.deepEqual(commands.slice(1), [
    [8, 600, 766],
    [8, 600, 704],
  ]);
  placed = 800;
  assert.equal(advance(402, 742), false);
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
  assert.deepEqual(commands[3], [4, 120, 157.6]);
  assert.equal(advance(5096, 110), true);
  assert.equal(advance(5120, 112), true);
  assert.equal(advance(5160, 116), true);
  assert.equal(commands.length, 4);
  assert.equal(advance(5200, 122), true);
  assert.deepEqual(commands[4], [4, 120, 256]);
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
  assert.deepEqual(commands.at(-1), [7, 600, 898]);
  assert.equal(advance(1516, 610), false);
  assert.equal(advance(2516, 1210), false);
  assert.equal(advance(3516, 1810), true);
  assert.equal(advance(3532, 1820), true);
  assert.equal(advance(3740, 1820), true);
  assert.equal(advance(3782, 1820), false);
  assert.equal(advance(4782, 2420), true);
  assert.deepEqual(commands.at(-1), [7, 600, 2708]);
});

test("JSが320ms止まり復帰時のRAFが通知を追い越しても、実測範囲で自走を継続する", () => {
  for (const speed of [20, 120, 360, 600]) {
    const commands = [];
    const driver = createNativeAutoScroll(
      (...args) => commands.push(args),
      () => 7,
    );
    const advance = (time, offset) => driver.advance(speed, time, offset, 2000, 0, () => true);
    assert.equal(advance(0, 0), true);
    assert.equal(advance(80, speed * 0.08), true);
    assert.ok(commands[0][2] > speed * 0.4);
    assert.equal(advance(400, speed * 0.08), true);
    assert.equal(commands.length, 1);
    assert.equal(advance(416, speed * 0.4), true);
    assert.equal(commands.length, 2);
    assert.equal(commands[1][1], speed);
    driver.finish();
    assert.deepEqual(commands.at(-1), [7, 0, 0]);
  }
});

test("復帰後も実位置が止まっていれば待機を繰り返さずJSへ戻す", () => {
  const commands = [];
  const driver = createNativeAutoScroll(
    (...args) => commands.push(args),
    () => 7,
  );
  const advance = (time, offset) => driver.advance(600, time, offset, 2000, 0, () => true);
  assert.equal(advance(0, 0), true);
  assert.equal(advance(50, 30), true);
  assert.equal(advance(370, 30), true);
  assert.equal(advance(386, 30), false);
  assert.deepEqual(commands.at(-1), [7, 0, 0]);
});

test("残りの配置済み領域が狭くなると長距離許可を240ms・120msへ縮め、末尾を越えない", () => {
  const commands = [];
  const driver = createNativeAutoScroll(
    (...args) => commands.push(args),
    () => 7,
  );
  const advance = (time, offset, end) => driver.advance(600, time, offset, end, 0, () => true);
  assert.equal(advance(0, 0, 1000), true);
  assert.equal(advance(16, 10, 210), true);
  assert.equal(advance(32, 20, 120), true);
  assert.equal(advance(48, 30, 102), false);
  assert.deepEqual(commands, [
    [7, 600, 288],
    [7, 600, 154],
    [7, 600, 92],
    [7, 0, 0],
  ]);
});

test("開始と速度変更は短い区間に限定し、走行中は次の更新直前に900ms遅れても余裕を残す", () => {
  for (const speed of [20, 120, 360, 600]) {
    const commands = [];
    const driver = createNativeAutoScroll(
      (...args) => commands.push(args),
      () => 9,
    );
    const advance = (ms, distance, nextSpeed = speed) =>
      driver.advance(nextSpeed, ms, distance + 40, 4000, 40, () => true);
    assert.equal(advance(0, 0), true);
    assert.equal(commands[0][2], speed * 0.48);
    assert.equal(advance(110, speed * 0.11), true);
    const limit = commands.at(-1)[2];
    assert.ok(limit > speed * 1.11);
    assert.equal(advance(200, speed * 0.2), true);
    assert.equal(advance(1100, speed * 0.2), true);
    assert.equal(commands.length, 2);
    assert.equal(advance(1116, speed * 1.1), true);
    assert.ok(commands.at(-1)[2] > limit);
    const changed = speed === 600 ? 20 : 600;
    assert.equal(advance(1132, speed * 1.1, changed), true);
    assert.ok(Math.abs(commands.at(-1)[2] - (speed * 1.1 + changed * 0.48)) < 1e-6);
    driver.finish();
    assert.deepEqual(commands.at(-1), [9, 0, 0]);
  }
});

test("走行中に配置済み領域が狭まると更新時刻の前でも移動を制限し、配置が消えたら止める", () => {
  const commands = [];
  const driver = createNativeAutoScroll(
    (...args) => commands.push(args),
    () => 7,
  );
  const advance = (time, offset, laidOutEnd) => driver.advance(600, time, offset, 2000, 0, (y) => y <= laidOutEnd);
  advance(0, 0, 1000);
  advance(100, 60, 1000);
  assert.deepEqual(commands.at(-1), [7, 600, 780]);
  advance(116, 70, 701);
  assert.deepEqual(commands.at(-1), [7, 600, 700]);
  advance(132, 80, 560);
  assert.deepEqual(commands.at(-1), [7, 600, 560]);
  assert.equal(advance(148, 90, 150), false);
  assert.deepEqual(commands.at(-1), [7, 0, 0]);
});
