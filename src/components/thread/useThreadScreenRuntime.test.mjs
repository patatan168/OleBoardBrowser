/** 状態の所有場所を変えても、再描画・画面切替・別画面の状態を混同しないことを確認する。 */
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as search from "../../functions/common/searchQuery.ts";
import * as posted from "../../functions/thread/postedResponseEndSession.ts";
import * as gesture from "../../functions/thread/scrollGestureLifecycle.ts";
import * as recovery from "./pullUpFooterRecovery.ts";
import * as caches from "./threadPresentationLazyCache.ts";

const plain = (v) => JSON.parse(JSON.stringify(v));
const responseSearch = loadProjectModule(new URL("../../functions/thread/responseSearchMatcher.ts", import.meta.url));
function fixture(initial = {}) {
  const slots = [];
  let cursor = 0;
  const cleanups = new Map();
  const react = {
    useId: () => "screen",
    useEffect: (effect) => effect(),
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) {
        const cell = { value: typeof initial === "function" ? initial() : initial };
        cell.set = (v) => {
          cell.value = typeof v === "function" ? v(cell.value) : v;
        };
        slots[i] = cell;
      }
      return [slots[i].value, slots[i].set];
    },
    useRef(initial) {
      const i = cursor++;
      if (!slots[i]) slots[i] = { current: initial };
      return slots[i];
    },
    useMemo(create, deps) {
      const i = cursor++;
      if (!slots[i] || deps.some((d, k) => !Object.is(d, slots[i].deps[k]))) slots[i] = { value: create(), deps };
      return slots[i].value;
    },
  };
  const dependencies = {
    react,
    "react-native": {
      Dimensions: { get: () => ({ width: 360, height: 720, scale: 3, fontScale: 1 }) },
      Platform: { OS: "android" },
    },
    "./threadViewportMeasurementCache": { getCachedThreadViewportWidth: () => 0 },
    "@/components/theme/AppThemeProvider": { useAppTheme: () => ({ isDark: false }) },
    "@/functions/media/useDeferMediaPreviewsOnCellular": {
      useDeferMediaPreviewsOnCellular: (enabled, simulated) => Boolean(enabled && simulated),
    },
    "@/functions/board/boardDisplay": { getBoardUrlKey: (v) => v.replace(/\/$/, "") },
    "@/functions/board/fetchBoardDefaultName": { getCachedBoardDefaultName: () => undefined },
    "@/functions/common/runtimeMemoryCleanup": { registerRuntimeMemoryCleanup: (key, run) => cleanups.set(key, run) },
    "@/functions/common/searchQuery": search,
    "@/functions/thread/responseSearchMatcher": responseSearch,
    "@/functions/thread/postedResponseEndSession": posted,
    "@/functions/thread/scrollGestureLifecycle": gesture,
    "@/functions/thread/responseAliasStorage": { createResponseAliasMap: () => new Map() },
    "./useRenderedSearchQuery": { useRenderedSearchQuery: (q) => q },
    "./threadPresentationLazyCache": caches,
    "./pullUpFooterRecovery": recovery,
  };
  for (const name of readdirSync(new URL(".", import.meta.url)).filter((n) => /^useThread\w+State\.ts$/.test(n))) {
    dependencies[`./${name.slice(0, -3)}`] = loadTypeScriptModule(new URL(name, import.meta.url), dependencies);
  }
  const { useThreadScreenRuntime: createRuntime } = loadTypeScriptModule(
    new URL("./useThreadScreenRuntime.ts", import.meta.url),
    dependencies,
  );
  let props = {
    url: "test-runtime-a",
    boardUrl: "https://example.invalid/a/",
    title: "A",
    mediaSettings: {},
    interactionSettings: {},
    responseAliases: [],
    ...initial,
  };
  return {
    release() {
      for (const run of cleanups.values()) run();
    },
    render(patch = {}) {
      props = { ...props, ...patch };
      cursor = 0;
      return createRuntime(props);
    },
  };
}
test("検索語・OR・正規表現の照合を同じ検索状態から導く", () => {
  const f = fixture();
  let r = f.render();
  r.setQuery("Alpha beta");
  r.setSearchOrMode(true);
  r = f.render();
  assert.equal(r.rawSearchActive, true);
  assert.equal(r.normalizedSearchQuery, "alpha beta");
  assert.equal(r.searchMatcher.matches({ body: "alpha only" }, new WeakMap()), true);
  assert.deepEqual(plain(r.searchTerms), ["alpha", "beta"]);
  r.setSearchRegexMode(true);
  r.setQuery("[");
  r = f.render();
  assert.ok(r.searchRegexError);
  r.setQuery("");
  r = f.render();
  assert.equal(r.rawSearchActive, false);
  assert.deepEqual(plain(r.searchTerms), []);
});
test("表示領域や読込状態の更新では検索復帰アンカーとrefの同一性を保つ", () => {
  const f = fixture();
  const before = f.render();
  const anchor = { url: "test-runtime-a", offset: 420 };
  before.searchReturnPositionRef.current = anchor;
  before.searchAnchorRequestSequenceRef.current = 7;
  before.setViewportWidth(412);
  before.setViewportHeight(800);
  before.setLoading(false);
  before.setRefreshing(true);
  const after = f.render();
  assert.equal(after.searchReturnPositionRef, before.searchReturnPositionRef);
  assert.equal(after.searchReturnPositionRef.current, anchor);
  assert.equal(after.searchAnchorRequestSequenceRef.current, 7);
  assert.equal(after.viewportWidthRef.current, 412);
  assert.equal(after.listRef, before.listRef);
  assert.equal(after.setQuery, before.setQuery);
  assert.equal(after.refreshing, true);
});
test("投稿メニューとポップアップは検索・閲覧位置を変更しない", () => {
  const f = fixture();
  let r = f.render();
  r.setQuery("keep");
  r.scrollOffsetRef.current = 123;
  r.setPopupHistory([{ type: "tree", targets: [1], sourceResponseNumber: 2 }]);
  r.setComposerVisible(true);
  r = f.render();
  assert.equal(r.query, "keep");
  assert.equal(r.scrollOffsetRef.current, 123);
  assert.equal(r.popupState.sourceResponseNumber, 2);
  r.setPopupHistory([]);
  r = f.render();
  assert.equal(r.popupState, null);
  assert.equal(r.composerVisible, true);
});
test("スレッドURL切替では本文キャッシュと実測本文のURLを切り替え、最新のレスをrefへ同期する", () => {
  caches.clearThreadPresentationLazyCaches();
  const f = fixture();
  const before = f.render();
  before.bodyTokenCacheRef.current.entries.set("a", {});
  before.responseBodyLayoutsRef.current.layouts.set(1, {});
  const posts = [{ index: 1, body: "new" }];
  before.setparsedDat(posts);
  const after = f.render({ url: "test-runtime-b", boardUrl: "https://example.invalid/b/", title: "B" });
  assert.equal(after.urlRef.current, "test-runtime-b");
  assert.equal(after.boardUrlRef.current, "https://example.invalid/b/");
  assert.equal(after.titleRef.current, "B");
  assert.equal(after.parsedDatRef.current, posts);
  assert.equal(after.bodyTokenCacheRef, before.bodyTokenCacheRef);
  assert.equal(after.bodyTokenCacheRef.current.entries.size, 0);
  assert.equal(after.responseBodyLayoutsRef.current.url, "test-runtime-b");
  assert.equal(after.responseBodyLayoutsRef.current.layouts.size, 0);
});
test("別のスレッド画面の検索・ジェスチャー・投稿セッションは独立している", () => {
  const a = fixture().render(),
    b = fixture().render();
  a.searchReturnPositionRef.current = { offset: 1 };
  a.edgeNavigationBlockedRef.current = true;
  a.postedResponseEndSessionRef.current = { ...a.postedResponseEndSessionRef.current, nextSessionId: 9 };
  assert.equal(b.searchReturnPositionRef.current, null);
  assert.equal(b.edgeNavigationBlockedRef.current, false);
  assert.notEqual(a.postedResponseDispatchRef.current(), b.postedResponseDispatchRef.current());
  assert.equal(a.postedResponseDispatchRef.current().nextSessionId, 9);
});
test("初期ハイライトは空の検索欄で引き継ぎ、入力開始後は現在のモードを使う", () => {
  const f = fixture({ initialHighlightQuery: "^init", initialHighlightRegexMode: true });
  let r = f.render();
  assert.equal(r.activeSearchHighlightQuery, "^init");
  assert.equal(r.activeSearchRegexMode, true);
  r.setSearchRegexMode(false);
  r.setQuery("new");
  r = f.render();
  assert.equal(r.activeSearchHighlightQuery, "new");
  assert.equal(r.activeSearchRegexMode, false);
});

test("DATタイトルをヘッダー用の値とrefに反映し、URL切替では引き継がない", () => {
  const f = fixture({ title: "https://bbs.jpnkn.com/test/read.cgi/nijifunbbs/1765854797/" });
  let r = f.render();
  r.setDatTitleResolution({ url: r.url, title: "取得タイトル" });
  r = f.render();
  assert.equal(r.title, "取得タイトル");
  assert.equal(r.titleRef.current, "取得タイトル");
  r = f.render({ url: "another-thread", title: "別スレ" });
  assert.equal(r.title, "別スレ");
  assert.equal(r.titleRef.current, "別スレ");
});

test("開いたままの画面が保持する本文キャッシュを警告のたびに解放する", () => {
  const f = fixture();
  const runtime = f.render();
  const cache = caches.getThreadPresentationLazyCache(runtime.urlRef.current);
  const maps = [
    runtime.bodyTokenCacheRef.current.entries,
    runtime.mediaLinkCacheRef.current,
    cache.responseDisplays,
    cache.responseRenderModels,
  ];
  for (let round = 0; round < 2; round++) {
    for (const map of maps) map.set("hash", {});
    runtime.searchTextCacheRef.current = { regexMode: false, texts: new WeakMap() };
    f.release();
    assert.equal(runtime.searchTextCacheRef.current, null);
    for (const map of maps) assert.equal(map.size, 0);
  }
});

test("ツリーと通常の選択を別スレッドと再起動後の画面でも共有する", async () => {
  let saved = JSON.stringify({ autoScrollSpeed: 370 });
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
  const screen = fixture();
  let settings = await loadInteractionSettings();
  assert.equal(screen.render({ interactionSettings: settings }).treeMode, false);
  assert.equal(normalizeInteractionSettings({ threadTreeMode: "false" }).threadTreeMode, false);
  assert.equal(settings.simpleResponseDisplay, false);
  assert.equal(settings.threadFooterActions.includes("simple"), false);
  assert.equal(normalizeInteractionSettings({ simpleResponseDisplay: "true" }).simpleResponseDisplay, false);
  const threadFooterActions = ["tree", "simple", "compose"];
  for (const threadTreeMode of [true, false]) {
    await saveInteractionSettings({ ...settings, threadTreeMode, simpleResponseDisplay: true, threadFooterActions });
    settings = await loadInteractionSettings();
    assert.equal(settings.autoScrollSpeed, 370);
    assert.equal(settings.simpleResponseDisplay, true);
    assert.deepEqual([...settings.threadFooterActions], threadFooterActions);
    assert.equal(screen.render({ url: "thread-b", interactionSettings: settings }).treeMode, threadTreeMode);
    assert.equal(fixture({ url: "thread-a", interactionSettings: settings }).render().treeMode, threadTreeMode);
  }
});

test("フィルターのみでも検索中として既読位置を保護し、別の画面には選択を持ち越さない", () => {
  const f = fixture();
  f.render().setSearchFilters(["リンク"]);
  const selected = f.render();
  assert.equal(selected.rawSearchActiveRef.current, true);
  assert.equal(selected.renderedSearchActiveRef.current, true);
  assert.deepEqual(plain(selected.searchTerms), []);
  assert.deepEqual(plain(fixture().render().searchFilters), []);
  selected.setSearchFilters([]);
  const cleared = f.render();
  assert.equal(cleared.rawSearchActiveRef.current, false);
  assert.equal(cleared.renderedSearchActiveRef.current, false);
});

test("正規表現の空白は結果位置の識別と強調にも残し、空白だけの入力は解除する", () => {
  const f = fixture();
  const state = f.render();
  state.setSearchRegexMode(true);
  state.setQuery(" 猫 ");
  const active = f.render();
  assert.equal(active.activeSearchHighlightQuery, " 猫 ");
  assert.deepEqual(plain(active.searchTerms), [" 猫 "]);
  assert.equal(active.searchMatcher.matches({ body: "猫" }, new WeakMap()), false);
  active.setQuery(" ");
  const cleared = f.render();
  assert.equal(cleared.renderedSearchActive, false);
  assert.equal(cleared.activeSearchHighlightQuery, "");
});

test("全回線と携帯回線の設定は同じ取得保留を使い、解除後は携帯回線の選択に従う", () => {
  const f = fixture();
  for (const simulateCellularNetwork of [true, false]) {
    for (const deferThumbnailsOnCellular of [true, false]) {
      for (const alwaysDeferThumbnails of [true, false]) {
        const runtime = f.render({
          mediaSettings: { alwaysDeferThumbnails, deferThumbnailsOnCellular },
          interactionSettings: { developerMode: true, simulateCellularNetwork },
        });
        assert.equal(
          runtime.deferMediaPreviews,
          alwaysDeferThumbnails || (deferThumbnailsOnCellular && simulateCellularNetwork),
        );
      }
    }
  }
});
