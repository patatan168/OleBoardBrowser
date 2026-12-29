/** DAT解析の協調中断とnative要求の開始・取消・終了を、実装を呼び出して確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import { getResponseDisplayName } from "../thread/responseIdentity.ts";

const line = "検証名<>sage<>2026/01/01(木) 12:00:00 ID:TEST<>検証本文<>検証タイトル\n";
function nativeFixture(
  platform = "android",
  result = JSON.stringify({ posts: [], nativeDurationMs: 1 }),
  { yieldDatControl, performance } = {},
) {
  const calls = [];
  let complete;
  const pending = new Promise((resolve) => {
    complete = resolve;
  });
  const native = {
    yieldDatControl,
    beginDatParse: (id) => calls.push(["begin", id]),
    cancelDatParse: (id) => calls.push(["cancel", id]),
    finishDatParse: (id) => calls.push(["finish", id]),
    parseDat: async (text, start, id) => {
      calls.push(["parse", id, text, start]);
      await pending;
      return result;
    },
  };
  const module = loadProjectModule(
    new URL("./parseDatNative.ts", import.meta.url),
    {
      "react-native": { Platform: { OS: platform } },
      "expo-modules-core": { requireOptionalNativeModule: () => native },
      "@/functions/thread/threadLayoutTrace": { traceThreadLayout: () => {} },
    },
    performance ? { performance } : {},
  );
  return { ...module, calls, complete };
}
test("native成功は開始と終了のIDを対応させ、元データと開始番号を渡す", async () => {
  const f = nativeFixture();
  const pending = f.parseDatNative(line, 5);
  f.complete();
  const result = await pending;
  assert.equal(result.posts.length, 0);
  assert.deepEqual(
    f.calls.map((c) => c[0]),
    ["begin", "parse", "finish"],
  );
  assert.equal(new Set(f.calls.map((c) => c[1])).size, 1);
  assert.equal(f.calls[1][2], line);
  assert.equal(f.calls[1][3], 5);
});

test("nativeのスキームなし判定と空のURL範囲でも、省略画像の候補と初期高さを復元する", async () => {
  const body = "i.imgur.com/abcde.jpg画像😀";
  const row = [1, "名前", "", "2026/11/14", "TEST", "", body, false, 10, "hash", "", "", null, []];
  const f = nativeFixture(
    "android",
    JSON.stringify({ posts: [row], initialLayoutHintSchemaVersion: 1, nativeDurationMs: 1 }),
  );
  const pending = f.parseDatNative(line);
  f.complete();
  const result = await pending;
  assert.equal(result.posts[0].bodyHasUrlScheme, true);
  assert.equal(result.posts[0].mediaLayoutHint, 2);
  const { parseDat } = loadProjectModule(new URL("./parseDat.ts", import.meta.url));
  const posts = await parseDat(`名前<><>2026/11/14 ID:TEST<>${body}<>題名\n`, 0, { includeInitialLayoutHints: true });
  assert.equal(posts[0].bodyHasUrlScheme, true);
  assert.equal(posts[0].mediaLayoutHint, 2);
});
test("native処理中の中断は同じIDを取消し、結果を採用せず終了する", async () => {
  const f = nativeFixture();
  const controller = new AbortController();
  const pending = f.parseDatNative(line, 0, controller.signal);
  controller.abort();
  f.complete();
  await assert.rejects(pending, { name: "AbortError" });
  assert.deepEqual(
    f.calls.map((c) => c[0]),
    ["begin", "parse", "cancel", "finish"],
  );
  assert.equal(new Set(f.calls.map((c) => c[1])).size, 1);
  controller.abort();
  assert.equal(f.calls.length, 4);
});
test("時間を超えたnative結果の復元は制御を返し、そこで中断されたレス列を公開しない", async () => {
  const controller = new AbortController();
  let clock = 0;
  let yields = 0;
  const row = [1, "名前", "", "2026/11/14", "TEST", "", "本文", false, 10, "hash", "", ""];
  const f = nativeFixture("android", JSON.stringify({ posts: Array(33).fill(row), nativeDurationMs: 1 }), {
    performance: { now: () => (clock += 10) },
    yieldDatControl: async () => {
      yields += 1;
      controller.abort();
    },
  });
  const pending = f.parseDatNative(line, 0, controller.signal);
  f.complete();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(yields, 1);
  assert.deepEqual(
    f.calls.map((call) => call[0]),
    ["begin", "parse", "cancel", "finish"],
  );
});
test("中断済みnative要求は開始せず、非対応OSと壊れた結果はfallbackを返す", async () => {
  const f = nativeFixture();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(f.parseDatNative(line, 0, controller.signal), { name: "AbortError" });
  assert.deepEqual(f.calls, []);
  assert.equal(await nativeFixture("web").parseDatNative(line), null);
  const broken = nativeFixture("android", "invalid JSON");
  const pending = broken.parseDatNative(line);
  broken.complete();
  assert.equal(await pending, null);
  assert.deepEqual(
    broken.calls.map((c) => c[0]),
    ["begin", "parse", "finish"],
  );
});
test("JS解析はバッチ間で制御を返し、中断後のレスを解析しない", async () => {
  const controller = new AbortController();
  let yields = 0;
  const cancellation = loadProjectModule(new URL("./datParseCancellation.ts", import.meta.url));
  const { parseDat } = loadProjectModule(new URL("./parseDat.ts", import.meta.url), {
    "@/functions/dat/datParseCancellation": {
      ...cancellation,
      yieldDatParseControl: async () => {
        yields++;
        controller.abort();
      },
    },
  });
  await assert.rejects(
    parseDat(line.repeat(10), 0, {
      signal: controller.signal,
      yieldEveryResponses: 2,
      includeExpensiveMetadata: false,
    }),
    { name: "AbortError" },
  );
  assert.equal(yields, 1);
  const posts = await parseDat(line, 7, { includeExpensiveMetadata: false });
  assert.equal(posts.length, 1);
  assert.equal(posts[0].index, 8);
  assert.equal(posts[0].body, "検証本文");
});

test("JSタイマーが進まない背景でも、指定した非同期経路で全文解析と中断を継続できる", async () => {
  const cancellation = loadProjectModule(new URL("./datParseCancellation.ts", import.meta.url));
  const { parseDat } = loadProjectModule(new URL("./parseDat.ts", import.meta.url), {
    "@/functions/dat/datParseCancellation": {
      ...cancellation,
      yieldDatParseControl: () => new Promise(() => {}),
    },
  });
  let yields = 0;
  const text = line.repeat(257);
  const controller = new AbortController();
  const parsed = await parseDat(text, 0, {
    signal: controller.signal,
    yieldControl: async () => {
      yields++;
    },
  });
  assert.deepEqual(parsed, await parseDat(text));
  assert.equal(yields, 2);
  await assert.rejects(
    parseDat(text, 0, {
      signal: controller.signal,
      yieldControl: async () => {
        controller.abort();
      },
    }),
    { name: "AbortError" },
  );
});

test("検索対象外を省いてもレス番号と中断用のバッチ境界を維持する", async () => {
  const { searchDatResponses } = loadProjectModule(new URL("./parseDat.ts", import.meta.url));
  const controller = new AbortController();
  const text = line.repeat(4);
  let yields = 0;
  const matching = await searchDatResponses(text, 7, {
    maxResults: 2,
    selectResponse: ({ index }) => index === 10,
    signal: controller.signal,
    yieldEveryResponses: 2,
    yieldControl: async () => {
      yields++;
    },
  });
  assert.deepEqual(
    Array.from(matching, (post) => post.index),
    [10],
  );
  assert.equal(Object.hasOwn(matching[0], "hash"), false);
  assert.equal(yields, 1);
  await assert.rejects(
    searchDatResponses(text, 7, {
      maxResults: 2,
      selectResponse: () => false,
      signal: controller.signal,
      yieldEveryResponses: 2,
      yieldControl: async () => controller.abort(),
    }),
    { name: "AbortError" },
  );
});

test("本文選別は変換済みの本文を受け取り、3形式のレス番号と識別子を保持する", async () => {
  const { parseDat, searchDatResponses } = loadProjectModule(new URL("./parseDat.ts", import.meta.url));
  const text = [
    line.trimEnd(),
    "装飾名<>sage<>2026/01/01 ID:STANDARD<> 前半<br>後半 &amp; <>題名",
    "31<>まちBBS<><>2026/01/01 ID:MACHI<> 前半<br>後半 &amp; ",
    "40<>したらば<><>2026/01/01<> 前半<br>後半 &amp; <><>SHITARABA",
  ].join("\n");
  const matches = (body) => body === "前半\n後半 &";
  const previous = (await parseDat(text, 7)).filter(({ body }) => matches(body));
  const controller = new AbortController();
  const selected = await searchDatResponses(text, 7, { maxResults: 3, selectBody: matches });
  assert.deepEqual(
    Array.from(selected, (post) => ({ ...post })),
    Array.from(previous, ({ index, name, body, date, id, secondaryId, wacchoi, donguri }) => ({
      index,
      name,
      body,
      date,
      id,
      secondaryId,
      wacchoi,
      donguri,
    })),
  );
  assert.deepEqual(
    Array.from(selected, ({ index, id }) => [index, id]),
    [
      [9, "STANDARD"],
      [31, "MACHI"],
      [40, "SHITARABA"],
    ],
  );
  await assert.rejects(
    searchDatResponses(text, 7, {
      maxResults: 3,
      selectBody: () => false,
      signal: controller.signal,
      yieldEveryResponses: 2,
      yieldControl: async () => controller.abort(),
    }),
    { name: "AbortError" },
  );
});

test("結果枠を埋めた行で止まり、後続行の照合も中断用の待機も行わない", async () => {
  const { searchDatResponses } = loadProjectModule(new URL("./parseDat.ts", import.meta.url));
  let calls = 0;
  const selected = await searchDatResponses(line.repeat(100), 0, {
    maxResults: 2,
    signal: new AbortController().signal,
    yieldEveryResponses: 2,
    selectResponse: () => {
      calls++;
      return true;
    },
    yieldControl: () => assert.fail("上限に達しても走査を続けた"),
  });
  assert.equal(calls, 2);
  assert.deepEqual(
    Array.from(selected, ({ index }) => index),
    [1, 2],
  );
});

test("識別子検索で一致した行だけ本文を整形し、除外行も中断の境界に数える", async () => {
  const formatted = [];
  const { searchDatResponses } = loadProjectModule(new URL("./parseDat.ts", import.meta.url), {
    "@/functions/dat/formatDatBody": {
      formatDatBody: (body) => {
        formatted.push(body);
        return body.trim();
      },
    },
  });
  const text = [line.trimEnd(), "31<>まちBBS<><>2026/01/01 ID:A<> 除外 ", "40<>したらば<><>日付<> 一致 <><>B"].join(
    "\n",
  );
  let yields = 0;
  const matches = await searchDatResponses(text, 0, {
    selectIdentity: ({ id }) => id === "B",
    maxResults: 1,
    signal: new AbortController().signal,
    yieldEveryResponses: 1,
    yieldControl: async () => {
      yields++;
    },
  });
  assert.deepEqual(formatted, [" 一致 "]);
  assert.deepEqual(
    Array.from(matches, ({ index, body }) => [index, body]),
    [[40, "一致"]],
  );
  assert.equal(yields, 2);
});

test("ぷにぷに板で名無しに付くステータスを省略し、投稿者が名前に書いた文字は残す", async () => {
  const { parseDat } = loadProjectModule(new URL("./parseDat.ts", import.meta.url));
  const raw = [
    "レタス </b>&#x1f425;<b> </b> (ﾐｯｷｰ abcd-efgh)<b> </b> (R)<b>",
    "レタス</b>【レベル:536】<b></b>【総カキコ数:28990】<b>",
    "レタス </b>☭<b></b>(ﾜｯﾁｮｲ abcd-efgh)<b>",
    "固定名 </b>&#128037;<b>",
    "レタス🐥",
    "レタス【レベル:536】",
  ];
  const posts = await parseDat(raw.map((name) => `${name}<><>date<>本文<>題`).join("\n"));
  assert.deepEqual(
    Array.from(posts, (post) => getResponseDisplayName(post, true, "レタス")),
    ["", "", "", "固定名 🐥", "レタス🐥", "レタス【レベル:536】"],
  );
  assert.equal(getResponseDisplayName(posts[0], false, "レタス"), "レタス 🐥  (R)");
  assert.equal(getResponseDisplayName(posts[0], true, null), "レタス 🐥  (R)");
  assert.equal(posts[0].wacchoi, "ﾐｯｷｰ abcd-efgh");
});

test("同じヘッダー幅を共有し、レス番号の桁数が変わったときは新しい幅に切り替える", async () => {
  const { parseDat } = loadProjectModule(new URL("./parseDat.ts", import.meta.url));
  const [eight, nine, ten] = await parseDat(line.repeat(3), 7, { includeInitialLayoutHints: true });
  assert.equal(eight.headerLayoutHint, nine.headerLayoutHint);
  assert.notEqual(nine.headerLayoutHint[0], ten.headerLayoutHint[0]);
});
