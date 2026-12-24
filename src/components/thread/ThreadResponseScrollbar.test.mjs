/** スクロールバーだけで完結する集計と非同期分類の世代を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const markers = loadProjectModule(new URL("../../functions/thread/threadLinkMarkers.ts", import.meta.url));

/** 完了順を手動で決め、キャンセル後に結果が届く場合も再現する。 */
function fixture() {
  const f = componentFixture();
  const requests = [];
  const { ThreadResponseScrollbar } = loadProjectModule(new URL("./ThreadResponseScrollbar.tsx", import.meta.url), {
    react: f.react,
    "react/jsx-runtime": f.jsx,
    "./ThreadActivityScrollbar": { ThreadActivityScrollbar: "scrollbar" },
    "@/functions/dat/yieldDatNativeControl": {},
    "@/functions/thread/threadLayoutTrace": { traceThreadLayout() {} },
    "@/functions/settings/interactionSettings": {
      getScrollbarResponseHighlightLevels: () => [],
      resolveResponseHighlightLevel: () => null,
    },
    "@/functions/thread/threadLinkMarkers": {
      ...markers,
      createThreadLinkMarkers(_items, _boards, _visible, signal, _yieldControl, options) {
        return new Promise((resolve) => requests.push({ signal, resolve, options }));
      },
    },
  });
  const source = {
    classifyLinks: true,
    displayedDat: [1, 2].map((index) => ({
      index,
      hash: String(index),
      body: `https://example.org/${index}`,
      date: "",
    })),
    knownBoardUrlSet: new Set(),
    ngMatchesByIndex: new Map(),
    revealedNgIndexes: new Set(),
    responseReferenceCounts: new Map(),
    highlightLevels: [],
  };
  const ref = { current: null };
  return {
    ref,
    source,
    requests,
    render: (patch = {}) =>
      f.render(ThreadResponseScrollbar, { source: { ...source, ...patch }, positionKey: "thread", ref }).props,
    unmount: () => f.render(() => null, {}),
  };
}
const marker = { listIndex: 1, position: 1, kind: "link", responseKey: "2:2" };

test("検索では分類済みの位置だけを更新し、解除後は通常一覧の集計と丸印を再利用する", async () => {
  const { render, requests, source, ref } = fixture();
  const initial = render();
  assert.equal(initial.ref, ref);
  const result = [marker];
  requests[0].resolve(result);
  await Promise.resolve();
  assert.equal(render().linkMarkers, result);
  const subset = render({ displayedDat: source.displayedDat.slice(1) });
  assert.equal(subset.linkMarkers[0].position, 0);
  assert.equal(render().activityBins, initial.activityBins);
  assert.equal(render().linkMarkers, result);
  assert.equal(requests.length, 1);
});

test("NGの変更後に届いた古い分類は無視し、無効化とアンマウントで中断する", async () => {
  const { render, requests, unmount } = fixture();
  render();
  const ngMatchesByIndex = new Map([[2, { displayMode: "tap-to-reveal" }]]);
  render({ ngMatchesByIndex });
  assert.ok(requests[0].signal.aborted);
  requests[1].resolve([]);
  await Promise.resolve();
  requests[0].resolve([marker]);
  await Promise.resolve();
  assert.equal(render({ ngMatchesByIndex }).linkMarkers.length, 0);
  render();
  render({ classifyLinks: false });
  assert.ok(requests[2].signal.aborted);
  render();
  unmount();
  assert.ok(requests[3].signal.aborted);
});

test("追加分の途中結果を表示しても分類をやり直さず、絞り込み後は古い通知を無視する", async () => {
  const { source, render, requests } = fixture();
  render({ displayedDat: source.displayedDat.slice(0, 1) });
  requests[0].resolve([]);
  await Promise.resolve();
  render();
  const partial = [marker];
  requests[1].options.onPartial(partial);
  assert.equal(render().linkMarkers, partial);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].signal.aborted, false);
  const subset = { displayedDat: source.displayedDat.slice(1) };
  render(subset);
  assert.equal(requests.length, 3);
  assert.ok(requests[1].signal.aborted);
  const result = [{ ...marker, listIndex: 0, position: 0 }];
  requests[2].resolve(result);
  await Promise.resolve();
  requests[1].options.onPartial([]);
  assert.equal(render(subset).linkMarkers, result);
});
