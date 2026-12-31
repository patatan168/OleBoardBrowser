/** 疑似フレームを送り、画面密度ごとの移動幅と平均速度を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

/** フックの開始済み状態から1秒間の移動先を記録する。 */
function simulate(density, fps, speed, os = "android", delayFrames = 0, jitter = () => 0) {
  let frame;
  const offsets = [];
  const { useThreadAutoScroll: runHook } = loadProjectModule(
    new URL("./useThreadAutoScroll.ts", import.meta.url),
    {
      react: {
        useState: (value) => [value === null ? "thread" : value, () => {}],
        useEffect: (run) => run(),
        useEffectEvent: (run) => run,
      },
      "react-native": {
        AppState: { currentState: "active", addEventListener: () => ({}) },
        Platform: { OS: os },
        PixelRatio: { get: () => density },
      },
    },
    {
      requestAnimationFrame: (callback) => {
        frame = callback;
        return 1;
      },
    },
  );
  const list = {
    getResponseScrollPosition: () => ({ offset: offsets.at(-1 - delayFrames) ?? 0, endOffset: 10000 }),
    scrollToOffset({ offset, continuous }) {
      assert.equal(continuous, true);
      offsets.push(offset);
    },
  };
  runHook({ scope: "thread", speed, treeMode: true, available: true, listRef: { current: list } });
  for (let i = 0; i <= fps; i++) frame((1000 * i) / fps + jitter(i));
  return offsets;
}

test("3倍密度の低速時は1dpをまとめて送らず、毎フレーム1物理ピクセル進む", () => {
  const offsets = simulate(3, 60, 20);
  assert.equal(offsets.length, 60);
  for (const [index, offset] of offsets.entries()) assert.ok(Math.abs(offset * 3 - index - 1) < 1e-6);
});

test("120Hzで端数を持ち越し、初期速度と上限速度の1秒間の移動量を保つ", () => {
  for (const speed of [120, 600]) {
    const offsets = simulate(2.625, 120, speed);
    assert.equal(offsets.length, 120);
    assert.ok(Math.abs(offsets.at(-1) - speed) <= 0.5 / 2.625);
  }
});

test("Webでは高密度画面でも整数のCSSピクセルで低速移動する", () => {
  const offsets = simulate(3, 60, 20, "web");
  assert.deepEqual(
    offsets,
    Array.from({ length: 20 }, (_, index) => index + 1),
  );
});

test("速度のない旧設定には120を補い、選んだ速度を操作設定から再読込できる", async () => {
  let saved = JSON.stringify({ threadScrollbarEnabled: false });
  const { loadInteractionSettings, saveInteractionSettings, normalizeInteractionSettings } = loadProjectModule(
    new URL("../../functions/settings/interactionSettings.ts", import.meta.url),
    {
      "@react-native-async-storage/async-storage": {
        getItem: async () => saved,
        setItem: async (_, value) => {
          saved = value;
        },
      },
    },
  );
  const initial = await loadInteractionSettings();
  assert.equal(initial.autoScrollSpeed, 120);
  assert.equal(initial.autoScrollRefreshIntervalSeconds, 15);
  for (const seconds of [5, 37, 300]) {
    await saveInteractionSettings({ ...initial, autoScrollRefreshIntervalSeconds: seconds });
    assert.equal((await loadInteractionSettings()).autoScrollRefreshIntervalSeconds, seconds);
  }
  for (const [value, expected] of [
    [-1, 5],
    [301, 300],
    [18.6, 19],
    [null, 15],
    [NaN, 15],
  ]) {
    assert.equal(
      normalizeInteractionSettings({ autoScrollRefreshIntervalSeconds: value }).autoScrollRefreshIntervalSeconds,
      expected,
    );
  }
  for (const speed of [20, 370, 600]) {
    await saveInteractionSettings({ ...initial, autoScrollSpeed: speed });
    const loaded = await loadInteractionSettings();
    assert.equal(loaded.autoScrollSpeed, speed);
    assert.equal(loaded.threadScrollbarEnabled, false);
  }
  assert.equal(normalizeInteractionSettings({ autoScrollSpeed: 924 }).autoScrollSpeed, 600);
  assert.equal(normalizeInteractionSettings({ autoScrollSpeed: 0 }).autoScrollSpeed, 20);
});

test("Androidから2フレーム古い位置が届いても直前の指示から連続して進む", () => {
  const offsets = simulate(1, 60, 120, "android", 2);
  assert.deepEqual(
    offsets,
    Array.from({ length: 60 }, (_, index) => (index + 1) * 2),
  );
});

test("AndroidでJSの実行が交互に8ms遅れても、移動量のばらつきを抑え平均速度を保つ", () => {
  for (const speed of [120, 600]) {
    const offsets = simulate(2, 60, speed, "android", 2, (index) =>
      index >= 10 && index < 40 && index % 2 === 0 ? 8 : 0,
    );
    const steps = offsets.map((offset, index) => 2 * (offset - (offsets[index - 1] ?? 0)));
    assert.equal(steps.length, 60);
    assert.ok(steps.every((step) => Math.abs(step - speed / 30) <= 2));
    assert.ok(Math.abs(offsets.at(-1) - speed) <= 0.25);
  }
});

test("長い停止で遅れた分を一度に進めず、50msを超えた時間は持ち越さない", () => {
  const offsets = simulate(2, 60, 600, "android", 0, (i) => (i >= 5 ? 500 : 0));
  const steps = offsets.map((offset, i) => offset - (offsets[i - 1] ?? 0));
  assert.ok(Math.max(...steps) <= 14.5);
  assert.equal(offsets.at(-1), 620);
});

test("最高速で交互に7msの遅れが入っても60Hz・120Hzで理想の移動幅から1px以内に収める", () => {
  for (const fps of [60, 120]) {
    const offsets = simulate(2, fps, 600, "android", 2, (i) => (i >= 8 && i < fps - 12 && i % 2 === 0 ? 7 : 0));
    const ideal = 1200 / fps;
    assert.equal(offsets.length, fps);
    for (const [i, offset] of offsets.entries()) {
      const step = (offset - (offsets[i - 1] ?? 0)) * 2;
      assert.ok(Math.abs(step - ideal) <= 1, `${fps}Hzの${i}フレーム目が${step}px進んだ`);
    }
    assert.equal(offsets.at(-1), 600);
  }
});

test("Androidで開始直後に処理が止まっても後続のフレームに遅れを引き継がない", () => {
  for (const speed of [120, 600]) {
    const offsets = simulate(2, 60, speed, "android", 0, (i) => (i > 0 ? 75 : 0));
    assert.deepEqual(offsets, simulate(2, 60, speed));
  }
});

test("Androidで30Hzが続く場合は最初の1回だけ移動幅を抑える", () => {
  const offsets = simulate(2, 30, 600);
  assert.equal(offsets[0], 10);
  assert.equal(offsets.at(-1), 590);
});

test("Androidで6msの遅れが交互に続いても端数の往復で1pxずつ加減速しない", () => {
  for (const fps of [60, 120]) {
    const offsets = simulate(2, fps, 600, "android", 2, (i) => (i >= 8 && i % 2 === 0 ? 6 : 0));
    assert.equal(offsets.length, fps);
    for (let i = 36; i < fps; i++) assert.equal(offsets[i] - offsets[i - 1], 600 / fps);
  }
});

test("Androidで整数にならない移動幅でも累積誤差を0.75物理px以内に保つ", () => {
  for (const fps of [60, 90, 120, 144]) {
    for (const speed of [120, 370, 600]) {
      const density = 2.625;
      const offsets = simulate(density, fps, speed);
      assert.equal(offsets.length, fps);
      offsets.forEach((offset, i) => {
        const error = Math.abs(offset - (speed * (i + 1)) / fps) * density;
        assert.ok(error <= 0.750001, `${fps}Hz・速度${speed}の${i + 1}回目で${error}pxずれた`);
      });
    }
  }
});

test("初期速度以下は端数が半ピクセルを超えた時点で従来どおり丸める", () => {
  for (const speed of [90, 120]) {
    const offsets = simulate(2.625, 60, speed);
    assert.equal(offsets.length, 60);
    for (const [i, offset] of offsets.entries()) {
      assert.ok(Math.abs(offset - (speed * (i + 1)) / 60) * 2.625 <= 0.500001);
    }
  }
});

test("Androidの自走中はJSから重ねて移動せず、位置確認後に引き継いで離脱時に停止する", () => {
  let frame;
  let cleanup;
  let onAppState;
  let stops = 0;
  let native = true;
  let offset = 100;
  const { useThreadAutoScroll } = loadProjectModule(
    new URL("./useThreadAutoScroll.ts", import.meta.url),
    {
      react: {
        useState: (value) => [value === null ? "thread" : value, () => {}],
        useEffect: (run) => {
          cleanup = run();
        },
        useEffectEvent: (run) => run,
      },
      "react-native": {
        AppState: {
          currentState: "active",
          addEventListener: (_, listener) => {
            onAppState = listener;
            return { remove() {} };
          },
        },
        Platform: { OS: "android" },
        PixelRatio: { get: () => 2 },
      },
    },
    {
      requestAnimationFrame: (callback) => {
        frame = callback;
        return 1;
      },
      cancelAnimationFrame: () => {
        frame = null;
      },
    },
  );
  const list = {
    getResponseScrollPosition: () => ({ offset, endOffset: 2000 }),
    advanceNativeAutoScroll: () => native,
    finishAutoScroll: () => {
      stops++;
    },
    scrollToOffset: (params) => {
      offset = params.offset;
    },
  };
  useThreadAutoScroll({ scope: "thread", speed: 600, treeMode: true, available: true, listRef: { current: list } });
  frame(0);
  frame(20);
  assert.equal(offset, 100);
  offset = 170;
  native = false;
  frame(170);
  frame(190);
  assert.equal(offset, 182);
  native = true;
  frame(210);
  onAppState("background");
  assert.equal(stops, 1);
  assert.equal(frame, null);
  onAppState("active");
  frame(999);
  cleanup();
  assert.equal(stops, 2);
  assert.equal(frame, null);
});

test("検索変更で停止し、0件からの復帰や元の条件への変更では再開しない", () => {
  let frame;
  let offset = 900;
  let activeScope = "画像";
  let stops = 0;
  const effects = [];
  let cursor = 0;
  const { useThreadAutoScroll: runHook } = loadProjectModule(
    new URL("./useThreadAutoScroll.ts", import.meta.url),
    {
      react: {
        useState: (value) =>
          value === null
            ? [
                activeScope,
                (next) => {
                  activeScope = next;
                },
              ]
            : [value, () => {}],
        useEffectEvent: (run) => run,
        useEffect(run, deps) {
          const index = cursor++;
          const last = effects[index];
          if (last && deps.every((value, i) => value === last.deps[i])) return;
          last?.cleanup?.();
          effects[index] = { deps, cleanup: run() };
        },
      },
      "react-native": {
        AppState: { currentState: "active", addEventListener: () => ({ remove() {} }) },
        Platform: { OS: "web" },
        PixelRatio: { get: () => 1 },
      },
    },
    {
      requestAnimationFrame: (callback) => {
        frame = callback;
        return 1;
      },
      cancelAnimationFrame: () => {
        frame = null;
      },
    },
  );
  const listRef = {
    current: {
      getResponseScrollPosition: () => ({ offset, endOffset: 2000 }),
      scrollToOffset: (params) => {
        offset = params.offset;
      },
      finishAutoScroll() {
        stops++;
      },
    },
  };
  function render(scope, paused = false) {
    cursor = 0;
    return runHook({ scope, speed: 100, available: true, listRef, paused });
  }
  render("画像");
  frame(0);
  frame(20);
  assert.equal(offset, 902);
  assert.equal(render("画像", true).enabled, true);
  assert.equal(render("画像").enabled, true);
  frame(40);
  frame(60);
  assert.equal(offset, 904);
  assert.equal(render("写真").enabled, false);
  assert.equal(stops, 2);
  assert.equal(frame, null);
  assert.equal(render("画像").enabled, false);
  assert.equal(render("該当なし", true).enabled, false);
  const result = render("写真");
  assert.equal(result.enabled, false);
  assert.equal(frame, null);
  result.setActiveScope("写真");
  offset = 0;
  assert.equal(render("写真").enabled, true);
  frame(80);
  frame(100);
  assert.equal(offset, 2);
  assert.equal(render("該当なし", true).enabled, false);
  assert.equal(render("写真").enabled, false);
  assert.equal(frame, null);
});

test("制御を切り替えた後の移動量は端数・平滑化・停止時間を引き継がない", async () => {
  const { createAutoScrollMotion } = await import("../../functions/thread/autoScrollMotion.ts");
  const motion = createAutoScrollMotion(true, 3);
  motion.advance(0, 120);
  motion.advance(18, 120);
  motion.advance(52, 120);
  motion.reset();
  const initial = createAutoScrollMotion(true, 3);
  for (const time of [5000, 5016, 5032, 5050]) {
    assert.equal(motion.advance(time, 120), initial.advance(time, 120));
  }
});

test("末尾では指定秒数ごとに取得し、移動・バックグラウンド・オフライン中は取得しない", () => {
  for (const seconds of [5, 15, 37, 300]) {
    let frame,
      timer,
      now = 0,
      change,
      cleanup,
      refreshes = 0,
      endOffset = 0;
    const { useThreadAutoScroll: runHook } = loadProjectModule(
      new URL("./useThreadAutoScroll.ts", import.meta.url),
      {
        react: {
          useState: (value) => [value === null ? "thread" : value, () => {}],
          useEffect: (run) => {
            cleanup = run();
          },
          useEffectEvent: (fn) => fn,
        },
        "react-native": {
          Platform: { OS: "web" },
          AppState: {
            currentState: "active",
            addEventListener: (_, fn) => {
              change = fn;
              return { remove() {} };
            },
          },
        },
      },
      {
        performance: { now: () => now },
        requestAnimationFrame: (fn) => {
          frame = fn;
          return 1;
        },
        cancelAnimationFrame: () => {
          frame = null;
        },
        setTimeout: (fn) => {
          timer = fn;
          return 2;
        },
        clearTimeout: () => {
          timer = null;
        },
      },
    );
    const options = {
      scope: "thread",
      speed: 120,
      refreshIntervalSeconds: seconds,
      available: true,
      canRefresh: true,
      refresh: async () => {
        refreshes++;
      },
      listRef: { current: { getResponseScrollPosition: () => ({ offset: 0, endOffset }) } },
    };
    runHook(options);
    frame(0);
    now = seconds * 1000 - 1;
    timer();
    assert.equal(refreshes, 0);
    now++;
    timer();
    assert.equal(refreshes, 1);
    now += seconds * 1000;
    timer();
    assert.equal(refreshes, 2);
    endOffset = 100;
    now += seconds * 1000;
    timer();
    assert.equal(refreshes, 2);
    change("background");
    assert.equal(frame, null);
    endOffset = 0;
    change("active");
    frame(now);
    now += seconds * 1000 - 1;
    timer();
    assert.equal(refreshes, 2);
    change("background");
    assert.equal(timer, null);
    cleanup();
    runHook({ ...options, canRefresh: false });
    frame(now);
    now += seconds * 1000;
    timer();
    assert.equal(refreshes, 2);
    cleanup();
  }
});
