import assert from "node:assert/strict";
import test from "node:test";
import { getThreadResponseFingerprint } from "../common/getThreadResponseHash.ts";
import { createResponseHeaderLayoutHint } from "../common/responseTextMetrics.ts";
import { calculateAsciiArtLayout } from "./asciiArtLayoutCore.ts";
import {
  estimateInitialResponseBodyHeight,
  estimateInitialResponseChromeHeight,
  estimateInitialResponseChromeHeightFromHint,
  estimateResponseBodyHeight,
  estimateResponseBodyLineCount,
  estimateResponseBodyLineCountFromHint,
  estimateResponseChromeHeight,
  estimateResponseHeaderLineCount,
  estimateResponseHeaderLineCountFromHint,
} from "./responseHeightEstimate.ts";
import { getTextarAdvanceRatio } from "./textarAdvance.ts";

test("全レスの初期本文高は半角URLを実表示と同じ幅で概算する", () => {
  assert.equal(estimateInitialResponseBodyHeight(`${"あ".repeat(20)}\n短文`, 150, 15, 23, 4), 73);
  assert.equal(
    estimateInitialResponseBodyHeight("https://example.com/very/long/path", 150),
    estimateResponseBodyHeight("https://example.com/very/long/path", 150, false),
  );
});

test("ハッシュ走査時の行幅から本文再走査と同じ行数を算出する", () => {
  const bodies = [
    "",
    "短文",
    `${"あ".repeat(20)}\n短文`,
    "1行目\n\n3行目\n",
    `か\u3099${"あ".repeat(9)}😀`,
    "https://example.com/very/long/path",
  ];
  for (const body of bodies) {
    const hint = getThreadResponseFingerprint("prefix", body).bodyLayoutHint;
    for (const contentWidth of [150, 342, 600]) {
      assert.equal(
        estimateResponseBodyLineCountFromHint(hint, contentWidth),
        estimateResponseBodyLineCount(body, contentWidth, false),
      );
    }
  }
});

test("全レスの初期ヘッダー高は半角メタ情報を実表示と同じ幅で概算する", () => {
  const header = {
    index: 4000,
    referenceCount: 75,
    name: "名無しの太陽＠転載禁止",
    donguri: "",
    wacchoi: "ﾜｯﾁｮｲW 0c6a-hoAH",
    secondaryId: "",
    date: "2026/08/19(水) 05:13:05.67",
    id: "0KpVMdcN",
    treeParent: null,
  };
  assert.equal(estimateInitialResponseChromeHeight(header, 342), estimateResponseChromeHeight(header, 342));
  assert.equal(estimateInitialResponseChromeHeight(header, 600), 45);
});

test("解析済みヘッダー幅は従来走査と同じ折り返し・外枠高になる", () => {
  const headers = [
    {
      index: 1,
      referenceCount: 0,
      name: "",
      donguri: "",
      wacchoi: "",
      secondaryId: "",
      date: "date",
      id: "",
      treeParent: null,
    },
    {
      index: 4000,
      referenceCount: 75,
      name: "か\u3099😀ｶﾅ\t",
      donguri: "警備員[Lv.288][UR武][UR防][木]",
      wacchoi: "ﾜｯﾁｮｲW 0c6a-hoAH",
      secondaryId: "a70e005",
      date: "2026/08/19(水) 05:13:05.67",
      id: "0KpVMdcN",
      treeParent: 345,
      idOccurrence: { ordinal: 12, total: 120 },
      secondaryIdOccurrence: { ordinal: 2, total: 9 },
      wacchoiOccurrence: { ordinal: 3, total: 18 },
    },
  ];

  for (const header of headers) {
    const hint = createResponseHeaderLayoutHint(header);
    for (const contentWidth of [1, 150, 342, 600]) {
      for (const fontSize of [8, 12, 20]) {
        assert.equal(
          estimateResponseHeaderLineCountFromHint(header, hint, contentWidth, fontSize),
          estimateResponseHeaderLineCount(header, contentWidth, fontSize),
        );
        assert.equal(
          estimateResponseHeaderLineCount({ ...header, headerLayoutHint: hint }, contentWidth, fontSize),
          estimateResponseHeaderLineCount(header, contentWidth, fontSize),
        );
      }
    }
  }
});

test("初期一覧専用の幅ヒント経路は出現順なしの従来外枠高と一致する", () => {
  const header = {
    index: 1937,
    referenceCount: 14,
    name: "名無しの太陽＠転載禁止",
    donguri: "警備員[Lv.5]",
    wacchoi: "ﾜｯﾁｮｲ 83b5-38a9",
    secondaryId: "a70e005",
    date: "2026/08/25(火) 12:34:56.78",
    id: "abc123",
    treeParent: 120,
  };
  const hint = createResponseHeaderLayoutHint(header);

  assert.equal(
    estimateInitialResponseChromeHeightFromHint(
      header,
      hint,
      header.referenceCount,
      header.treeParent,
      342,
      14,
      20,
      28,
    ),
    estimateInitialResponseChromeHeight(header, 342, 14, 20, 28),
  );
});

test("出現順付きヘッダーは、ブロック全体が収まる場合は2行へ詰める", () => {
  const header = {
    index: 316,
    referenceCount: 0,
    name: "名無しさん@転載禁止 (0)",
    donguri: "",
    wacchoi: "ﾜｯﾁｮｲ-p jS0K-k6DT",
    secondaryId: "1815d71",
    date: "2026/09/02 12:52:28.8",
    id: "xwrLp7K7",
    treeParent: null,
    idOccurrence: { ordinal: 4, total: 5 },
    secondaryIdOccurrence: { ordinal: 4, total: 5 },
    wacchoiOccurrence: { ordinal: 4, total: 5 },
  };
  const hint = createResponseHeaderLayoutHint(header);

  assert.equal(estimateResponseHeaderLineCount(header, 318), 2);
  assert.equal(estimateResponseChromeHeight(header, 318), 65);
  assert.equal(estimateInitialResponseChromeHeight(header, 318), 65);
  assert.equal(
    estimateInitialResponseChromeHeightFromHint(
      header,
      hint,
      0,
      null,
      318,
      undefined,
      undefined,
      undefined,
      header.idOccurrence,
      header.secondaryIdOccurrence,
      header.wacchoiOccurrence,
    ),
    65,
  );
});

test("件数の桁が増えてブロックが長くなった場合は、初期高とヒント経路にも次の行を加える", () => {
  const header = {
    index: 1,
    referenceCount: 0,
    name: "名無し",
    donguri: "",
    wacchoi: "ﾜｯﾁｮｲ 1234-abcd",
    secondaryId: "",
    date: "2026/11/17 12:34:56",
    id: "AbCdEfgh",
    treeParent: null,
    wacchoiOccurrence: { ordinal: 1, total: 3 },
    idOccurrence: { ordinal: 1, total: 3 },
  };
  const updated = {
    ...header,
    wacchoiOccurrence: { ordinal: 100, total: 120 },
    idOccurrence: { ordinal: 100, total: 120 },
  };
  const hint = createResponseHeaderLayoutHint(header);
  assert.equal(estimateResponseHeaderLineCount(header, 130), 4);
  assert.equal(estimateResponseHeaderLineCount(updated, 130), 5);
  assert.equal(estimateResponseHeaderLineCountFromHint(updated, hint, 130), 5);
  assert.equal(
    estimateInitialResponseChromeHeight(updated, 130) - estimateInitialResponseChromeHeight(header, 130),
    20,
  );
});

test("長文レスの明示改行を12行で打ち切らずすべて高さへ反映する", () => {
  const body = Array.from({ length: 55 }, (_, index) => `行${index + 1}`).join("\n");
  assert.equal(estimateResponseBodyLineCount(body, 360, false), 55);
});

test("長い日本語行と半角URLを本文幅に応じて折り返す", () => {
  assert.equal(estimateResponseBodyLineCount("あ".repeat(50), 150, false), 5);
  assert.equal(estimateResponseBodyLineCount("https://example.com/".repeat(2), 165, false), 2);
});

test("結合文字とサロゲートペアを1文字幅として重複計上しない", () => {
  assert.equal(estimateResponseBodyLineCount(`か\u3099${"あ".repeat(9)}`, 150, false), 1);
  assert.equal(estimateResponseBodyLineCount(`${"😀".repeat(10)}\u0301`, 150, false), 1);
  assert.equal(estimateResponseBodyLineCount(`${"😀".repeat(11)}\u0301`, 150, false), 2);
});

test("大規模な長文でも半角・全角・結合文字の幅を維持する", () => {
  const repeatedLine = `あ${"a".repeat(2)}😀か\u3099`;
  const body = Array.from({ length: 1_000 }, () => repeatedLine).join("\n");

  assert.equal(estimateResponseBodyLineCount(body, 150, false), 1_000);
});

test("空行と末尾改行を本文行数へ維持する", () => {
  assert.equal(estimateResponseBodyLineCount("1行目\n\n3行目\n", 360, false), 4);
  assert.equal(estimateResponseBodyLineCount("1行目\n\n3行目\n", 360, true), 4);
});

test("AA表示は横幅へ縮小されるため明示改行だけを数える", () => {
  const body = `${"＿".repeat(80)}\n${"￣".repeat(80)}\n${"─".repeat(80)}`;
  assert.equal(estimateResponseBodyLineCount(body, 150, true), 3);
  assert.equal(estimateResponseBodyHeight(body, 150, true, 11), 37);
});

test("通常レスは従来の23px行高で本文上余白を含める", () => {
  assert.equal(estimateResponseBodyHeight("1行目\n2行目", 360, false), 50);
});

test("通常レスの文字サイズ、行高、本文上余白を高さ見積りへ反映する", () => {
  assert.equal(estimateResponseBodyLineCount("あ".repeat(20), 100, false, 20), 4);
  assert.equal(estimateResponseBodyHeight("1行目\n2行目", 360, false, undefined, 18, 28, 7), 63);
});

test("博物館スレ周辺相当の横長AAはTextar縮小後の行高で初期高を抑える", () => {
  const body = Array.from({ length: 30 }, () => "─".repeat(80)).join("\n");
  const { lineHeight } = calculateAsciiArtLayout(body, 320, getTextarAdvanceRatio);
  const estimatedHeight = estimateResponseBodyHeight(body, 320, true, lineHeight);

  assert.ok(lineHeight < 23);
  assert.equal(estimatedHeight, 4 + lineHeight * 30);
  assert.ok(estimatedHeight < 4 + 23 * 30);
});

const museumHeader = {
  index: 345,
  referenceCount: 0,
  name: "名無しの太陽＠転載禁止",
  donguri: "",
  wacchoi: "",
  secondaryId: "",
  date: "2026/07/20(月) 04:42:57.68",
  id: "WoDufJjf",
  treeParent: null,
  idOccurrence: { ordinal: 1, total: 1 },
};

test("博物館スレ相当の長いヘッダーは端末幅で2行分を初期高へ反映する", () => {
  assert.equal(estimateResponseHeaderLineCount(museumHeader, 342), 2);
  assert.equal(estimateResponseChromeHeight(museumHeader, 342), 65);
});

test("同じヘッダーでも十分な横幅があれば1行として見積もる", () => {
  assert.equal(estimateResponseHeaderLineCount(museumHeader, 600), 1);
  assert.equal(estimateResponseChromeHeight(museumHeader, 600), 45);
});

test("ヘッダーの文字サイズと行高を折り返しと外枠高へ反映する", () => {
  assert.ok(estimateResponseHeaderLineCount(museumHeader, 300, 20) > 2);
  assert.ok(estimateResponseChromeHeight(museumHeader, 342, 10, 20, 28) > 65);
});

test("レス内の上下余白を外枠の高さ見積りへ反映する", () => {
  assert.equal(estimateResponseChromeHeight(museumHeader, 600, 6), 37);
  assert.equal(estimateResponseChromeHeight(museumHeader, 600, 14), 53);
});

test("名無し省略と登録名の上書きは解析済みヒントと直接推定で同じ高さになる", () => {
  const original = {
    index: 1234,
    name: "とても長い板固有の名無しさん@転載禁止 (0)",
    date: "2026/09/09(水) 12:34:56.78",
    id: "AbCdEfgh0",
    secondaryId: "XYZ123",
    donguri: "Lv.10",
    wacchoi: "1234-abcd",
    referenceCount: 12,
    treeParent: 23,
    idOccurrence: { ordinal: 3, total: 8 },
  };
  const hint = createResponseHeaderLayoutHint(original);
  for (const displayName of [undefined, "", "［登録名］ ", "［登録名］ 名無しさん"]) {
    const header = { ...original, displayName };
    for (const width of [180, 260, 360, 520]) {
      for (const font of [10, 12, 18, 24]) {
        const direct = estimateInitialResponseChromeHeight(header, width, 10, font, 26);
        assert.equal(
          estimateInitialResponseChromeHeight({ ...header, headerLayoutHint: hint }, width, 10, font, 26),
          direct,
        );
        assert.equal(
          estimateInitialResponseChromeHeightFromHint(
            original,
            hint,
            12,
            23,
            width,
            10,
            font,
            26,
            original.idOccurrence,
            undefined,
            undefined,
            displayName,
          ),
          direct,
        );
      }
    }
  }
  assert.ok(
    estimateResponseHeaderLineCount({ ...original, displayName: "" }, 180) <
      estimateResponseHeaderLineCount(original, 180),
  );
});
