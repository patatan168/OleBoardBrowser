/** レス順とリンク種別の優先順位を、実際のURL分類で検証する。 */

import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as bbsThreadLocation from "../board/bbsThreadLocation.ts";
import * as eddist from "../board/eddist.ts";
import * as machi from "../board/machi.ts";
import * as mediaUrl from "../media/mediaUrl.ts";
import * as httpUrl from "../url/httpUrl.ts";

const responseUrl = loadTypeScriptModule(
  new URL("./responseUrl.ts", import.meta.url),
  {
    "@/functions/board/bbsThreadLocation": bbsThreadLocation,
    "@/functions/board/eddist": eddist,
    "@/functions/board/machi": machi,
    "@/functions/media/mediaUrl": mediaUrl,
    "@/functions/url/httpUrl": httpUrl,
  },
  { URL },
);
const markerModuleUrl = new URL("./threadLinkMarkers.ts", import.meta.url);
const markerDependencies = {
  "../media/mediaUrl.ts": mediaUrl,
  "../url/httpUrl.ts": httpUrl,
  "./responseUrl.ts": responseUrl,
};
const {
  createThreadLinkMarkers,
  createThreadLinkMarkerVisibility,
  getVisibleThreadLinkMarkers,
  hasSameThreadLinkMarkerRequest,
  projectThreadLinkMarkers,
} = loadTypeScriptModule(markerModuleUrl, markerDependencies, {
  performance,
  setTimeout,
});
const knownBoardUrls = new Set();
const threadUrl = "https://example.org/test/read.cgi/news/123/";

/** テストのレス列を、同じスレッドの表示条件にする。 */
function createRequest(items, options = {}) {
  return { threadUrl, items, knownBoardUrls, isContentVisible: () => true, ...options };
}

test("補完済みのレスを再利用し、本文・NG・並び順・板URL集合の変更では丸印を作り直す", () => {
  const items = [
    { index: 1, body: "https://example.org/photo.jpg" },
    { index: 2, body: "https://x.com/user/status/123" },
  ];
  const previous = createRequest(items);
  assert.equal(
    hasSameThreadLinkMarkerRequest(previous, {
      ...previous,
      items: items.map((item) => ({ ...item, anchorTargets: [3] })),
    }),
    true,
  );
  assert.equal(
    hasSameThreadLinkMarkerRequest(previous, { ...previous, isContentVisible: ({ index }) => index === 1 }),
    false,
  );
  assert.equal(hasSameThreadLinkMarkerRequest(previous, { ...previous, items: items.toReversed() }), false);
  assert.equal(
    hasSameThreadLinkMarkerRequest(previous, { ...previous, items: [items[0], { ...items[1], body: "更新済み" }] }),
    false,
  );
  assert.equal(hasSameThreadLinkMarkerRequest(previous, { ...previous, knownBoardUrls: new Set() }), false);
  assert.equal(hasSameThreadLinkMarkerRequest(previous, { ...previous, threadUrl: `${threadUrl}2` }), false);
  assert.equal(
    hasSameThreadLinkMarkerRequest(previous, { ...previous, items: [{ ...items[0], hash: "changed" }, items[1]] }),
    false,
  );
});

test("新着の分類を待つ間も既存の丸印を新しいレス件数に合わせて描ける", async () => {
  const image = { index: 1, hash: "image", body: "https://example.org/photo.png" };
  const x = { index: 2, hash: "x", body: "https://x.com/user/status/123" };
  const previous = createRequest([image, x]);
  const markers = await createThreadLinkMarkers(previous.items, knownBoardUrls, previous.isContentVisible);
  const next = createRequest([{ ...image }, { ...x }, { index: 3, body: "https://youtu.be/abc" }]);
  const pending = getVisibleThreadLinkMarkers({ request: previous, markers }, next);
  assert.deepEqual(
    Array.from(pending, ({ responseKey }) => responseKey),
    ["1:image", "2:x"],
  );

  const visible = (request, classifiedMarkers) =>
    Array.from(getVisibleThreadLinkMarkers({ request, markers: classifiedMarkers }, next), ({ position, kind }) => [
      position,
      kind,
    ]);
  assert.deepEqual(visible(previous, markers), [
    [0, "media"],
    [0.5, "x"],
  ]);
  assert.deepEqual(visible(next, await createThreadLinkMarkers(next.items, knownBoardUrls, next.isContentVisible)), [
    [0, "media"],
    [0.5, "x"],
    [1, "youtube"],
  ]);
});

test("再分類中は現行のレス順とNGを反映し、別スレッドの丸印を引き継がない", async () => {
  const image = { index: 1, body: "https://example.org/photo.png" };
  const edited = { index: 2, body: "https://youtu.be/abc" };
  const hidden = { index: 3, body: "https://x.com/user/status/123" };
  const filteredOut = { index: 4, body: "https://example.org/removed" };
  const article = { index: 5, body: "https://example.org/article" };
  const request = createRequest([image, edited, hidden, filteredOut, article]);
  const markers = await createThreadLinkMarkers(request.items, knownBoardUrls, request.isContentVisible);
  const result = { request, markers };
  const next = createRequest([article, hidden, { ...edited, body: "削除済み" }, image], {
    isContentVisible: (item) => item !== hidden,
  });

  assert.strictEqual(getVisibleThreadLinkMarkers(result, createRequest(request.items)), markers);
  assert.deepEqual(
    Array.from(getVisibleThreadLinkMarkers(result, next), ({ position, kind }) => [position, kind]),
    [
      [0, "other"],
      [1, "media"],
    ],
  );
  assert.equal(getVisibleThreadLinkMarkers(result, { ...next, threadUrl: `${threadUrl}2` }), undefined);
  assert.equal(getVisibleThreadLinkMarkers(result, { ...next, knownBoardUrls: new Set() }), undefined);
  assert.equal(getVisibleThreadLinkMarkers(result, null), undefined);
});

test("本文のURLの順序に関係なく、レスごとに最優先のリンクを1つだけ表示する", async () => {
  const normal = "https://example.org/article";
  const image = "ttps://pbs.twimg.com/media/Example?format=jpg";
  const youtube = "youtu.be/dQw4w9WgXcQ";
  const x = "https://mobile.x.com/user/status/123";
  const responses = [
    { index: 1, body: `${normal}（${image}）${youtube} ${x} ${x}` },
    { index: 2, body: `${normal} ${image} ${youtube}` },
    { index: 3, body: `${normal} ${image}` },
    { index: 4, body: "https://example.org/movie.mp4" },
    { index: 5, body: "URLなし >>1" },
    { index: 6, body: "https://:123" },
    { index: 7, body: `${normal} https://example.org/movie.mp4` },
  ];
  assert.deepEqual(
    Array.from(await createThreadLinkMarkers(responses, knownBoardUrls, () => true), ({ kind }) => kind),
    ["x", "youtube", "media", "media", "other"],
  );
});

test("長い本文では空白で独立したXだけを先に確定し、紛らわしいURLは通常の優先順で判定する", async () => {
  const checkedUrls = [];
  const { createThreadLinkMarkers: createMarkers } = loadTypeScriptModule(
    markerModuleUrl,
    {
      ...markerDependencies,
      "./responseUrl.ts": {
        ...responseUrl,
        classifyResponseLinkMarkerUrl: (url, ...args) => {
          checkedUrls.push(url);
          return responseUrl.classifyResponseLinkMarkerUrl(url, ...args);
        },
      },
    },
    { performance, setTimeout },
  );
  const prefix = "https://example.org/ordinary ".repeat(12);
  const x = "ttps://www.mobile.x.com:443/status/123";
  const items = [{ index: 1, body: `${prefix} ${x}😀続き` }];
  const [marker] = await createMarkers(items, knownBoardUrls, () => true);
  assert.equal(marker.kind, "x");
  assert.deepEqual(checkedUrls, [x]);

  checkedUrls.length = 0;
  const [plainMarker] = await createMarkers([{ index: 1, body: prefix }], knownBoardUrls, () => true);
  assert.equal(plainMarker.kind, "other");
  assert.deepEqual(checkedUrls, ["https://example.org/ordinary"]);

  const youtube = "https://youtu.be/abc";
  const bodies = [
    `https://example.org/?next=https://x.com/status/123 ${youtube}`,
    `https://x.com:65536/status/123 ${youtube}`,
    `https://x.com@other.example/status/123 ${youtube}`,
    `https://%78.com/status/123 ${youtube}`,
    `通常文https://x.com/status/123 ${youtube}`,
    "https://pbs.twimg.com/media/photo?format=jpg",
  ];
  const fallback = bodies.map((body, index) => ({ index: index + 1, body: prefix + body }));
  const markers = await createMarkers(fallback, knownBoardUrls, () => true);
  assert.deepEqual(
    Array.from(markers, ({ kind }) => kind),
    ["youtube", "youtube", "youtube", "x", "x", "media"],
  );
});

test("表示順を座標に使い、NGで未展開のレスは位置だけ残す", async () => {
  const image = { index: 9, body: "https://example.org/photo.png" };
  const hidden = { index: 1, body: "https://twitter.com/user/status/456" };
  const article = { index: 4, body: "https://example.org/article" };
  const items = [image, hidden, { index: 2, body: "本文", bodyHasUrlScheme: false }, article];
  const markers = async (responses, isVisible = () => true) =>
    Array.from(await createThreadLinkMarkers(responses, knownBoardUrls, isVisible), ({ position, kind }) => [
      position,
      kind,
    ]);

  assert.deepEqual(await markers(items, (item) => item !== hidden), [
    [0, "media"],
    [1, "other"],
  ]);
  assert.deepEqual(await markers(items), [
    [0, "media"],
    [1 / 3, "x"],
    [1, "other"],
  ]);
  assert.deepEqual(await markers([article, image]), [
    [0, "other"],
    [1, "media"],
  ]);
});

test("画像の後でもURL正規化が必要なXとYouTubeを優先する", async () => {
  const image = "https://example.org/photo.jpg";
  const responses = [
    { index: 1, body: `${image} https://example.org/x.com https://not-social.test:443/x` },
    { index: 2, body: `${image} https://user:pass@%78.com/status/123` },
    { index: 3, body: `${image} https://ＹＯＵＴＵ．ＢＥ/abc` },
    { index: 4, body: `${image} //mobile.x.com/status/456` },
    { index: 5, body: `${image} https://%78%2e%63%6f%6d/status/789` },
    { index: 6, body: `${image} ttps:///ｘ．ｃｏｍ/status/789` },
    { index: 7, body: `${image} https://example.org/path)https://%78%2ecom/status/789` },
    { index: 8, body: `${image}（YOUTU.BE）` },
  ];
  assert.deepEqual(
    Array.from(await createThreadLinkMarkers(responses, knownBoardUrls, () => true), ({ kind }) => kind),
    ["media", "x", "youtube", "x", "x", "x", "x", "youtube"],
  );
});

test("画像より強い候補が本文に残らない場合は後続URLを分類しない", async () => {
  const checkedUrls = [];
  const { createThreadLinkMarkers: createMarkers } = loadTypeScriptModule(
    markerModuleUrl,
    {
      ...markerDependencies,
      "./responseUrl.ts": {
        ...responseUrl,
        classifyResponseLinkMarkerUrl: (url, ...args) => {
          checkedUrls.push(url);
          return responseUrl.classifyResponseLinkMarkerUrl(url, ...args);
        },
      },
    },
    { performance, setTimeout },
  );
  const image = "https://example.org/photo.jpg";
  const link = "https://example.org:443/docs?part=2";
  const [marker] = await createMarkers([{ index: 1, body: `${image} 説明 ${link}` }], knownBoardUrls, () => true);
  assert.equal(marker.kind, "media");
  assert.deepEqual(checkedUrls, [image]);
});

test("画像の高さヒントが古い場合も、本文から丸印を判定する", async () => {
  const boards = responseUrl.createKnownBoardUrlSet(["https://example.org/news/"]);
  const items = [
    { index: 1, body: "https://example.org/news/ https://example.org/movie.mp4" },
    { index: 2, body: "https://:123" },
    { index: 3, body: "https://example.org/news/ https://example.org/photo.jpg" },
    { index: 4, body: "https://example.org/photo.jpg https://%78.com/status/123" },
  ].map((item) => ({ ...item, mediaLayoutHint: mediaUrl.MEDIA_LAYOUT_IMAGE }));
  const markers = await createThreadLinkMarkers(items, boards, () => true);
  assert.deepEqual(
    Array.from(markers, ({ position, kind }) => [position, kind]),
    [
      [0, "board"],
      [2 / 3, "board"],
      [1, "x"],
    ],
  );
});

test("既知の板へのリンクは本文と同じ種別を使い、板一覧が変われば判定し直す", async () => {
  const url = "https://example.org/news/";
  const items = [{ index: 1, body: url }];
  const boards = responseUrl.createKnownBoardUrlSet([url]);
  for (const [knownBoards, expected] of [
    [knownBoardUrls, "other"],
    [boards, "board"],
  ]) {
    const link = responseUrl.classifyResponseUrl(url, knownBoards);
    const [marker] = await createThreadLinkMarkers(items, knownBoards, () => true);
    assert.equal(marker.kind, expected);
    assert.equal(marker.kind, link.kind);
  }
});

test("大幅な更新では分類途中に丸印を一度だけ公開し、後方の再利用分も保つ", async () => {
  let clock = 0;
  let yieldCount = 0;
  let resumeFirstBatch;
  const firstBatch = new Promise((resolve) => {
    resumeFirstBatch = resolve;
  });
  const { createThreadLinkMarkers: createMarkers } = loadTypeScriptModule(markerModuleUrl, markerDependencies, {
    performance: { now: () => (clock += 10) },
  });
  const items = [
    { index: 1, hash: "youtube", body: "https://youtu.be/abc" },
    { index: 2, body: "https://example.org/photo.png" },
    { index: 3, hash: "x", body: "https://x.com/user/status/123" },
    { index: 4, body: "https://example.org/last" },
  ];
  const reused = { responseKey: "4:other", listIndex: 3, position: 1, kind: "other" };
  const visibilityChecks = [];
  const partialResults = [];
  const pending = createMarkers(
    items,
    knownBoardUrls,
    (item) => {
      visibilityChecks.push(item.index);
      return item.index !== 2;
    },
    undefined,
    () => (++yieldCount === 1 ? firstBatch : Promise.resolve()),
    { reusableMarkers: [reused], onPartial: (markers) => partialResults.push(markers) },
  );

  const first = { responseKey: "1:youtube", listIndex: 0, position: 0, kind: "youtube" };
  assert.deepEqual(
    Array.from(partialResults[0], (marker) => ({ ...marker })),
    [first, reused],
  );
  resumeFirstBatch();
  const final = await pending;
  assert.equal(yieldCount, 2);
  assert.deepEqual(
    Array.from(final, (marker) => ({ ...marker })),
    [first, { responseKey: "3:x", listIndex: 2, position: 2 / 3, kind: "x" }, reused],
  );
  assert.equal(partialResults.length, 1);
  assert.deepEqual(
    Array.from(partialResults[0], (marker) => ({ ...marker })),
    [first, reused],
  );
  assert.deepEqual(visibilityChecks, [1, 2, 3]);
});

test("表示条件が変わったら、バッチ境界で旧一覧の分類を中止する", async () => {
  let clock = 0;
  let resume;
  const { createThreadLinkMarkers: createMarkers } = loadTypeScriptModule(markerModuleUrl, markerDependencies, {
    performance: { now: () => (clock += 10) },
    setTimeout: (callback) => {
      resume = callback;
    },
  });
  const items = [
    { index: 1, body: "https://example.org/photo.png" },
    { index: 2, body: "https://example.org/movie.mp4" },
  ];
  const visited = [];
  const controller = new AbortController();
  const pending = createMarkers(
    items,
    knownBoardUrls,
    (item) => {
      visited.push(item.index);
      return true;
    },
    controller.signal,
  );
  controller.abort();
  resume();
  assert.equal(await pending, null);
  assert.deepEqual(visited, [1]);
});

test("リンクの表示判定はその世代のNGと個別の再表示だけを参照する", () => {
  const matches = new Map([[2, { displayMode: "tap-to-reveal" }]]);
  const before = createThreadLinkMarkerVisibility(matches, new Set());
  const after = createThreadLinkMarkerVisibility(matches, new Set([2]));
  assert.equal(before({ index: 1 }), true);
  assert.equal(after({ index: 2 }), true);
  assert.equal(before({ index: 2 }), false);
});

test("分類済みの部分列はリンクのない行も含めて位置を付け替え、解除時に元の丸印を返す", async () => {
  const items = [
    { index: 1, body: "https://example.org/photo.jpg" },
    { index: 3, body: "本文" },
    { index: 4, body: "https://x.com/user/status/123" },
    { index: 6, body: "https://example.org/test" },
  ];
  const request = createRequest(items);
  const markers = await createThreadLinkMarkers(items, knownBoardUrls, request.isContentVisible);
  const result = { request, markers };
  for (const subset of [[], [items[1]], [items[2]], items.slice(1), [items[0], items[3]]]) {
    const projected = projectThreadLinkMarkers(result, { ...request, items: subset });
    assert.deepEqual(
      Array.from(projected),
      Array.from(await createThreadLinkMarkers(subset, knownBoardUrls, request.isContentVisible)),
    );
  }
  assert.strictEqual(projectThreadLinkMarkers(result, { ...request }), markers);
  assert.equal(projectThreadLinkMarkers({ ...result, partial: true }, request), undefined);
  for (const change of [
    { items: items.toReversed() },
    { items: [{ ...items[0], body: "新着" }] },
    { isContentVisible: () => false },
    { knownBoardUrls: new Set() },
    { threadUrl: `${threadUrl}2` },
  ])
    assert.equal(projectThreadLinkMarkers(result, { ...request, ...change }), undefined);
});

test("掲示板の丸印は長文や画像判定済みのレスでもX・YouTube・画像より優先する", async () => {
  const board = "https://example.org/news/";
  const mixed = "https://example.org/a.jpg https://x.com/status/1 https://youtu.be/abc";
  for (const url of [board, threadUrl, "ttps://example.org/news/dat/123.dat"]) {
    const boards = url === board ? responseUrl.createKnownBoardUrlSet([board]) : new Set();
    const items = [`${mixed} ${url}`, `${url} ${mixed}`, `${"本文".repeat(80)} ${mixed} ${url}`].map((body, index) => ({
      body,
      index,
      mediaLayoutHint: mediaUrl.MEDIA_LAYOUT_IMAGE,
    }));
    const markers = await createThreadLinkMarkers(items, boards, () => true);
    assert.deepEqual(
      Array.from(markers, ({ kind }) => kind),
      ["board", "board", "board"],
    );
  }
});

test("板一覧があってもXに続く通常URLの精密解析を省き、正規化が必要な板は取りこぼさない", async () => {
  const boards = responseUrl.createKnownBoardUrlSet(["https://bbs.example.test/news/", "https://example.test/"]);
  for (const target of [
    "https://bbs.example.test/news",
    "ttps://BBS.example.test/news/?id=1",
    "http://bbs.example.test/news#x",
    "https://bbs.example.test:443/news/",
    "https://bbs.example.test/x/../news/",
    "https://%62bs.example.test/news/",
    "https://example.test",
    "https://remote.test/test/read.cgi/news/123/",
  ]) {
    const body = `https://x.com/user/status/1 https://media.test/path.jpg ${target}`;
    const items = [body, `${"本文".repeat(80)} ${body}`].map((body, index) => ({ body, index }));
    const markers = await createThreadLinkMarkers(items, boards, () => true);
    assert.deepEqual(
      Array.from(markers, ({ kind }) => kind),
      ["board", "board"],
      target,
    );
  }
});

test("追記に新しいリンクがなければ表示中の配列を返し、丸の再描画を省く", async () => {
  const items = [
    { index: 1, hash: "a", body: "https://example.org/1" },
    { index: 2, hash: "b", body: "本文" },
  ];
  const reusableMarkers = await createThreadLinkMarkers(items, knownBoardUrls, () => true);
  const reuse = { reusableMarkers, onPartial: () => assert.fail("途中通知は不要") };
  const appended = [...items, { index: 3, hash: "c", body: "新着", bodyHasUrlScheme: false }];
  assert.equal(
    await createThreadLinkMarkers(appended, knownBoardUrls, () => true, undefined, undefined, reuse),
    reusableMarkers,
  );
  const extra = [...appended, { index: 4, hash: "d", body: "https://x.com/test" }];
  const updated = await createThreadLinkMarkers(extra, knownBoardUrls, () => true, undefined, undefined, reuse);
  assert.equal(reusableMarkers.length, 1);
  assert.equal(updated.length, 2);
  assert.equal(updated[0], reusableMarkers[0]);
  assert.equal(updated[1].kind, "x");
});

test("URLなしの追記でも既存レスのNG変更や並べ替え、未確定のURLは再分類する", async () => {
  const items = [1, 2].map((index) => ({ index, body: `https://example.org/${index}` }));
  const request = createRequest(items);
  const markers = await createThreadLinkMarkers(items, knownBoardUrls, request.isContentVisible);
  const result = { request, markers };
  const text = { index: 3, body: "追加", bodyHasUrlScheme: false };
  const appended = [...items, text];
  const projected = projectThreadLinkMarkers(result, createRequest(appended));
  assert.deepEqual(projected, await createThreadLinkMarkers(appended, knownBoardUrls, request.isContentVisible));
  assert.equal(
    projectThreadLinkMarkers(result, createRequest(appended, { isContentVisible: (item) => item.index !== 1 })),
    undefined,
  );
  assert.equal(projectThreadLinkMarkers(result, createRequest([...items.toReversed(), text])), undefined);
  assert.equal(
    projectThreadLinkMarkers(result, createRequest([...items, { index: 3, body: "https://example.org" }])),
    undefined,
  );
});

test("追記した同文リンクは位置とキーを更新し、既存のNG変更も反映する", async () => {
  const link = { index: 1, hash: "a", body: "https://example.org/photo.jpg" };
  const request = createRequest([link]);
  const markers = await createThreadLinkMarkers(request.items, knownBoardUrls, request.isContentVisible);
  const result = { request, markers };
  const items = [{ ...link }, { ...link, index: 2, hash: "b" }];
  for (const isContentVisible of [() => true, (item) => item.index === 2]) {
    const next = createRequest(items, { isContentVisible });
    assert.deepEqual(
      Array.from(getVisibleThreadLinkMarkers(result, next)),
      Array.from(await createThreadLinkMarkers(items, knownBoardUrls, isContentVisible)),
    );
  }
});
