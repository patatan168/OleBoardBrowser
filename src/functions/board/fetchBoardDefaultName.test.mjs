/** 板設定の再取得中も、再表示の最初から確定済み名無し名を使えることを検証する。 */

import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import { getBoardUrlKey } from "./boardDisplay.ts";
import { parseBoardSettingValue } from "./boardSetting.ts";
import { normalizeHttpBoardUrl } from "./boardUrl.ts";

/** HTTPとReactの境界を差し替え、取得・キャッシュと画面の初期状態を実行する。 */
function fixture(fetchText = async () => "BBS_NONAME_NAME=名無しさん") {
  const api = loadProjectModule(
    new URL("./fetchBoardDefaultName.ts", import.meta.url),
    {
      "@/functions/board/boardDisplay": { getBoardUrlKey },
      "@/functions/board/boardSetting": { parseBoardSettingValue },
      "@/functions/board/boardUrl": { normalizeHttpBoardUrl },
      "@/functions/board/shitaraba": { getShitarabaBoardLocation: () => null },
      "@/functions/common/decodeHtmlEntities": { decodeHtmlEntities: (text) => text },
      "@/functions/common/fetchText": { fetchText },
    },
    { URL },
  );
  const { useThreadContentState } = loadTypeScriptModule(
    new URL("../../components/thread/useThreadContentState.ts", import.meta.url),
    {
      react: {
        useId: () => "screen",
        useEffect() {},
        useMemo: (create) => create(),
        useRef: (current) => ({ current }),
        useState: (initial) => [typeof initial === "function" ? initial() : initial, () => {}],
      },
      "@/functions/board/boardDisplay": { getBoardUrlKey },
      "@/functions/board/fetchBoardDefaultName": api,
      "@/functions/common/runtimeMemoryCleanup": { registerRuntimeMemoryCleanup() {} },
      "@/functions/thread/responseAliasStorage": { createResponseAliasMap: () => new Map() },
      "./threadPresentationLazyCache": {
        clearThreadPresentationLazyCaches() {},
        getThreadPresentationLazyCache: () => ({}),
      },
    },
  );
  return {
    api,
    open: (boardUrl, offline = false) =>
      useThreadContentState({ url: "thread", boardUrl, title: "test", responseAliases: [] }, offline),
  };
}

test("同じ板のスレを20回開き直しても名無し名を未取得へ戻さない", async () => {
  const { api, open } = fixture();
  const board = "https://example.test/board/";
  assert.equal(open(board).boardDefaultName, undefined);
  await api.fetchBoardDefaultName(board);
  for (let cycle = 0; cycle < 20; cycle += 1) {
    assert.equal(open(board).boardDefaultName, "名無しさん");
  }
  assert.equal(open("http://example.test/board").boardDefaultName, undefined);
  assert.equal(open("https://example.test/other/").boardDefaultName, undefined);
  assert.equal(open(board, true).boardDefaultName, null);
});

test("設定なしの確定値と未取得を区別し、再取得で変わった名前を反映する", async () => {
  let text = "BBS_TITLE=板";
  const { api, open } = fixture(async () => text);
  const board = "https://example.test/board/";
  await api.fetchBoardDefaultName(board);
  assert.equal(open(board).boardDefaultName, null);
  text = "BBS_NONAME_NAME=新しい名無し";
  await api.fetchBoardDefaultName(board);
  assert.equal(open(board).boardDefaultName, "新しい名無し");
});

test("取得失敗やキャンセル後の応答で確定済みの名前を消さない", async () => {
  let fail = false;
  let controller;
  const { api, open } = fixture(async () => {
    if (fail) throw new Error("offline");
    if (controller) {
      controller.abort();
      return "BBS_NONAME_NAME=中断後";
    }
    return "BBS_NONAME_NAME=名無しさん";
  });
  const board = "https://example.test/board/";
  await api.fetchBoardDefaultName(board);
  fail = true;
  await assert.rejects(api.fetchBoardDefaultName(board), /offline/);
  assert.equal(open(board).boardDefaultName, "名無しさん");
  fail = false;
  controller = new AbortController();
  await api.fetchBoardDefaultName(board, controller.signal);
  assert.equal(open(board).boardDefaultName, "名無しさん");
});

test("多数の板を開いても保持する名無し名は64板まで", async () => {
  const { api, open } = fixture();
  for (let index = 0; index < 65; index += 1) await api.fetchBoardDefaultName(`https://example.test/${index}/`);
  assert.equal(open("https://example.test/0/").boardDefaultName, undefined);
  assert.equal(open("https://example.test/1/").boardDefaultName, "名無しさん");
  assert.equal(open("https://example.test/64/").boardDefaultName, "名無しさん");
});

test("同じ板への遅い応答は新しく確定した名無し名や設定なしを上書きしない", async () => {
  for (const name of ["新しい名無し", null]) {
    let resolveOld;
    const { api } = fixture(() =>
      resolveOld
        ? Promise.resolve(name ? `BBS_NONAME_NAME=${name}` : "BBS_TITLE=板")
        : new Promise((resolve) => {
            resolveOld = resolve;
          }),
    );
    const board = "https://example.test/board/";
    const old = api.fetchBoardDefaultName(board);
    await api.fetchBoardDefaultName(board);
    resolveOld("BBS_NONAME_NAME=古い名無し");
    assert.equal(await old, "古い名無し");
    assert.equal(api.getCachedBoardDefaultName(board), name);
  }
});
