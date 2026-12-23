import assert from "node:assert/strict";
import test from "node:test";
import { extractNgIdentityPatternsFromBody } from "../ng/ngIdentityImport.ts";
import { splitResponseTextByKnownWacchois } from "./responseBodyIdentity.ts";
import {
  appendResponseIdentityIndex,
  createResponseIdentityIndex,
  getResponseDisplayName,
  getResponseIdKey,
  getResponsesByIdentity,
  isBoardDefaultResponseName,
} from "./responseIdentity.ts";

function createResponse(index, name) {
  return {
    index,
    name,
    mail: "",
    body: "",
    date: "2026/08/18(火)",
    id: "",
    secondaryId: "",
    hash: String(index),
    wacchoi: "",
    donguri: "",
  };
}

test("投稿日時の空白表記が違っても同じ日をまとめ、日付が変わればIDを分ける", () => {
  const dates = ["\uFEFF2026/08/18(火)\t19:00", "2026/08/18(火)\u300019:01", "2026/08/19(水) 00:00"];
  const rows = dates.map((date, index) => ({
    ...createResponse(index + 1, "検証名"),
    date,
    id: "X",
    secondaryId: "Y",
  }));
  const index = createResponseIdentityIndex(rows, null);
  for (const [kind, id] of [
    ["id", "X"],
    ["secondaryId", "Y"],
  ]) {
    assert.deepEqual(getResponsesByIdentity(index, kind, getResponseIdKey(dates[0], id)), rows.slice(0, 2));
    assert.deepEqual(getResponsesByIdentity(index, kind, getResponseIdKey(dates[2], id)), rows.slice(2));
  }
});

test("説明付き一覧から有効なワッチョイだけを出現順に抽出する", () => {
  const body =
    "1724-aXiJ 346d-aXiJ 24- 996a-S2tD 爆ガイ fb67-TKWx 426d-SVvs 捏造連投スクリプト " +
    "383b-nQYx とーじろーアンチ 1794-lKgO ふたばガイジ 846a-apsg 朝6時（ホロガイ） " +
    "dde0-gTwX cae0-3pUp 徘徊爺（ホロガイ） b769-YNZn 嫌韓ハゲ 17d4-tpJk 虚言癖 &#x20;";

  assert.deepEqual(extractNgIdentityPatternsFromBody(body), {
    wacchoi: [
      "1724-aXiJ",
      "346d-aXiJ",
      "996a-S2tD",
      "fb67-TKWx",
      "426d-SVvs",
      "383b-nQYx",
      "1794-lKgO",
      "846a-apsg",
      "dde0-gTwX",
      "cae0-3pUp",
      "b769-YNZn",
      "17d4-tpJk",
    ],
    id: [],
  });
});

test("ID付き表記を抽出し、同じ識別子の重複と説明文を除外する", () => {
  const body = "ID:AbCdEf12 荒らし ID：xyZ/12+. メモ RawId999 EnglishWord 1724-aXiJ 1724-aXiJ ID:AbCdEf12";

  assert.deepEqual(extractNgIdentityPatternsFromBody(body, ["RawId999", "notFound"]), {
    wacchoi: ["1724-aXiJ"],
    id: ["AbCdEf12", "xyZ/12+", "RawId999"],
  });
});

test("長い英数字や不完全な断片を識別子として扱わない", () => {
  assert.deepEqual(extractNgIdentityPatternsFromBody("24- ID:abc abcdefgh 12345-abcd x1724-aXiJy"), {
    wacchoi: [],
    id: [],
  });
});

test("板設定の名無し名を除外し、それ以外の同名レスだけを集計する", () => {
  const items = [
    createResponse(1, "名無しさん"),
    createResponse(2, "コテハン"),
    createResponse(3, "名無しさん"),
    createResponse(4, "コテハン"),
  ];

  const index = createResponseIdentityIndex(items, "名無しさん");

  assert.deepEqual(getResponsesByIdentity(index, "name", "名無しさん"), []);
  assert.deepEqual(
    getResponsesByIdentity(index, "name", "コテハン").map((item) => item.index),
    [2, 4],
  );
});

test("名無し名の取得中は名前を集計しない", () => {
  const index = createResponseIdentityIndex(
    [createResponse(1, "名無しさん"), createResponse(2, "コテハン")],
    undefined,
  );

  assert.equal(index.names.size, 0);
});

test("サーバー付与の回線表示を除いた名前で索引化する", () => {
  const items = [
    { ...createResponse(1, "固定(庭)"), nameIndexName: "固定" },
    { ...createResponse(2, "固定(東京都)"), nameIndexName: "固定" },
  ];

  const index = createResponseIdentityIndex(items, "名無しさん");

  assert.deepEqual(
    getResponsesByIdentity(index, "name", "固定").map((item) => item.index),
    [1, 2],
  );
  assert.equal(items[0].name, "固定(庭)");
});

test("回線表示を除くと板の名無し名になるレスは名前索引に載せない", () => {
  const index = createResponseIdentityIndex(
    [
      { ...createResponse(1, "名無しさん (0)"), nameIndexName: "名無しさん" },
      { ...createResponse(2, "(0)"), nameIndexName: "" },
    ],
    "名無しさん",
  );

  assert.equal(index.names.size, 0);
});

test("旧キャッシュで索引用名がなくても転載禁止と回線区分付きの名無し名を除外する", () => {
  const item = createResponse(1, "名無しさん@転載禁止 (0)");

  assert.equal(isBoardDefaultResponseName(item, "名無しさん"), true);
  assert.equal(createResponseIdentityIndex([item], "名無しさん").names.size, 0);
  assert.equal(isBoardDefaultResponseName(createResponse(2, "名無しさん固定@転載禁止 (0)"), "名無しさん"), false);
});

test("板の名無し名を文字どおり比較し、正しい転載禁止表記と回線区分だけを認識する", () => {
  const defaultName = "名無し.+(仮)";
  assert.equal(isBoardDefaultResponseName(createResponse(1, " 名無し.+(仮)＠転載禁止 (0)(庭) "), defaultName), true);
  assert.equal(isBoardDefaultResponseName(createResponse(2, "名無しABC仮＠転載禁止 (0)"), defaultName), false);
  assert.equal(isBoardDefaultResponseName(createResponse(3, "名無し.+(仮)@転載禁止 (庭)追記"), defaultName), false);
});

test("末尾追加の識別子索引は全件再生成と一致し、元の索引を変更しない", () => {
  const initial = [
    { ...createResponse(1, "コテハン"), id: "same", secondaryId: "sub", wacchoi: "ﾜｯﾁｮｲ A" },
    { ...createResponse(2, "別名"), id: "other" },
  ];
  const appended = [
    { ...createResponse(3, "コテハン"), id: "same", secondaryId: "sub", wacchoi: "ﾜｯﾁｮｲ A" },
    { ...createResponse(4, "新規名"), id: "new" },
  ];
  const previous = createResponseIdentityIndex(initial, "名無しさん");
  const extended = appendResponseIdentityIndex(previous, appended, "名無しさん");
  const rebuilt = createResponseIdentityIndex([...initial, ...appended], "名無しさん");

  assert.deepEqual(extended, rebuilt);
  assert.equal(previous.nameOccurrences.get(1)?.total, 1);
  assert.equal(extended.nameOccurrences.get(1)?.total, 2);
});

test("本文中ではスレッドに実在するワッチョイだけを抽出する", () => {
  const segments = splitResponseTextByKnownWacchois(
    "参照 (ﾜｯﾁｮｲW 0c6a-hoAH) と unknown 1234-abcd",
    new Set(["ﾜｯﾁｮｲW 0c6a-hoAH"]),
  );

  assert.deepEqual(segments, [
    { text: "参照 (" },
    { text: "ﾜｯﾁｮｲW 0c6a-hoAH", wacchoi: "ﾜｯﾁｮｲW 0c6a-hoAH" },
    { text: ") と unknown 1234-abcd" },
  ]);
});

test("本文中のワッチョイは短い部分一致より完全な長い値を優先する", () => {
  const segments = splitResponseTextByKnownWacchois("ﾜｯﾁｮｲW 0c6a-hoAH", new Set(["0c6a-hoAH", "ﾜｯﾁｮｲW 0c6a-hoAH"]));

  assert.deepEqual(segments, [{ text: "ﾜｯﾁｮｲW 0c6a-hoAH", wacchoi: "ﾜｯﾁｮｲW 0c6a-hoAH" }]);
});

test("名無しの省略は設定ONかつ板の名無し名が既知の場合だけ適用する", () => {
  const anonymous = createResponse(1, "名無しさん");
  for (const unknown of [undefined, null, ""]) {
    assert.equal(getResponseDisplayName(anonymous, true, unknown), "名無しさん");
  }
  assert.equal(getResponseDisplayName(anonymous, false, "名無しさん"), "名無しさん");
  assert.equal(getResponseDisplayName(anonymous, true, "名無しさん"), "");
  for (const name of ["固定(庭)", "名無しさん ◆trip", "別の名無し"]) {
    assert.equal(getResponseDisplayName(createResponse(2, name), true, "名無しさん"), name);
  }
  assert.equal(getResponseDisplayName(createResponse(3, "名無しさん@転載禁止 (0)"), true, "名無しさん"), "");
  assert.equal(
    getResponseDisplayName({ ...anonymous, name: "名無しさん(庭)", nameIndexName: "名無しさん" }, true, "名無しさん"),
    "",
  );
  assert.equal(getResponseDisplayName(createResponse(4, ""), true, null), "名無しさん");
});

test("同日のIDを再利用しても日付の接頭辞が同じ別日や先頭空白を取り違えない", () => {
  const dates = ["", " 2026/1/1 10:00", "2026/1/1 11:00", "2026/1/10 12:00", "2026/1/10\t13:00", "2026/1/1"];
  const rows = dates.map((date, i) => ({ ...createResponse(i + 1, "名前"), date, id: "a" }));
  const result = createResponseIdentityIndex(rows, null);
  for (const row of rows) {
    assert.equal(result.idOccurrences.get(row.index).key, getResponseIdKey(row.date, row.id));
  }
});
