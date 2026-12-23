/** 操作設定を実行し、保存・正規化・範囲制限を外部から確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "./helpers/loadProjectModule.mjs";

function fixture() {
  const stored = new Map();
  const module = loadProjectModule(new URL("../src/functions/settings/interactionSettings.ts", import.meta.url), {
    "@react-native-async-storage/async-storage": {
      getItem: async (key) => stored.get(key) ?? null,
      setItem: async (key, value) => {
        stored.set(key, value);
      },
    },
  });
  return { ...module, stored };
}
test("未保存の操作設定を読み、変更を保存して別の読込で復元する", async () => {
  const f = fixture();
  const defaults = await f.loadInteractionSettings();
  assert.deepEqual(JSON.parse(JSON.stringify(defaults)), JSON.parse(JSON.stringify(f.DEFAULT_INTERACTION_SETTINGS)));
  assert.equal(defaults.historySwipeDistance, 44);
  await f.saveInteractionSettings({
    ...defaults,
    responseBodyFontSize: 21,
    footerDisplayMode: "icon",
    historySwipeDistance: 28,
  });
  const restored = await f.loadInteractionSettings();
  assert.equal(restored.responseBodyFontSize, 21);
  assert.equal(restored.footerDisplayMode, "icon");
  assert.equal(restored.historySwipeDistance, 28);
  assert.equal(f.stored.size, 1);
});
for (const [field, min, max] of [
  ["responseBodyFontSize", 11, 24],
  ["responseBodyLineHeight", 15, 40],
  ["responseHeaderFontSize", 9, 20],
  ["responseHeaderLineHeight", 12, 34],
  ["responseBodyTopMargin", 0, 16],
  ["responseHorizontalPadding", 4, 28],
  ["responseVerticalPadding", 2, 24],
  ["pullUpRefreshDistance", 64, 160],
  ["historySwipeDistance", 24, 120],
]) {
  test(`${field}は保存入力を許可範囲へ収める`, () => {
    const f = fixture();
    const base = f.DEFAULT_INTERACTION_SETTINGS;
    assert.equal(f.normalizeInteractionSettings({ ...base, [field]: -100 })[field], min);
    assert.equal(f.normalizeInteractionSettings({ ...base, [field]: 999 })[field], max);
    assert.equal(f.normalizeInteractionSettings({ ...base, [field]: null })[field], base[field]);
  });
}
test("フッターの重複・不正項目を除き、投稿操作を必須として残す", () => {
  const f = fixture();
  const normalized = f.normalizeInteractionSettings({
    ...f.DEFAULT_INTERACTION_SETTINGS,
    composerFooterActions: ["image", "image", "invalid", "uploadHistory"],
    threadFooterActions: ["refresh", "refresh", "unknown", "tree", "latest", "compose"],
  });
  assert.equal(new Set(normalized.composerFooterActions).size, normalized.composerFooterActions.length);
  assert.ok(normalized.composerFooterActions.includes("submit"));
  assert.equal(normalized.composerFooterActions.includes("invalid"), false);
  assert.deepEqual(Array.from(normalized.threadFooterActions), ["refresh", "tree", "latest", "compose"]);
});
test("開発者モードを外すと疑似回線と診断設定を通常利用へ持ち越さない", () => {
  const f = fixture();
  const normalized = f.normalizeInteractionSettings({
    ...f.DEFAULT_INTERACTION_SETTINGS,
    developerMode: false,
    simulateCellularNetwork: true,
    threadLayoutTraceEnabled: true,
  });
  assert.equal(normalized.simulateCellularNetwork, false);
  assert.equal(normalized.threadLayoutTraceEnabled, false);
});
test("1レスの返信先の初期上限は10、最小は5で、解除しても選択値を保存する", async () => {
  const f = fixture();
  const old = f.normalizeInteractionSettings({ autoScrollSpeed: 70 });
  assert.equal(old.anchorTargetLimitEnabled, true);
  assert.equal(old.anchorTargetLimit, 10);
  assert.equal(f.normalizeInteractionSettings({ anchorTargetLimit: 1 }).anchorTargetLimit, 5);
  await f.saveInteractionSettings({ ...old, anchorTargetLimitEnabled: false, anchorTargetLimit: 17 });
  const restored = await f.loadInteractionSettings();
  assert.equal(restored.anchorTargetLimitEnabled, false);
  assert.equal(restored.anchorTargetLimit, 17);
});
