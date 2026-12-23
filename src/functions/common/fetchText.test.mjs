import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import iconv from "iconv-lite";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const { decodeBoardText, decodeTextBuffer, getLegacyTextEncoding } = loadProjectModule(
  new URL("./fetchText.ts", import.meta.url),
  {
    "expo/fetch": {},
    "expo-modules-core": {},
    "iconv-lite": iconv,
    "react-native": { Platform: { OS: "web" } },
  },
);

test("UTF-8のBOMを優先し、旧来文字コードでは指定したバイト範囲だけを変換する", () => {
  assert.equal(decodeTextBuffer(Uint8Array.of(0xef, 0xbb, 0xbf, 0xff)), "�");
  assert.equal(decodeTextBuffer(new TextEncoder().encode("本文😀").buffer), "本文😀");
  const acrossFcBoundary = Uint8Array.of(0x81, 0xfc, 0xfc, 0x40, 0xfc, 0xfc, 0x8b, 0xfc, 0xfc, 0x40);
  assert.equal(decodeTextBuffer(acrossFcBoundary), "◯髜屈髜");
  for (const encoding of ["Shift_JIS", "EUC-JP"]) {
    const bytes = iconv.encode("x掲示板y", encoding);
    assert.equal(decodeTextBuffer(bytes.subarray(1, -1), encoding), "掲示板");
  }
});

test("Shift_JISの擬似スレッドを受信経路で復号し、絵文字表示指定と元の疑問符を区別する", async () => {
  const bytes = readFileSync(new URL("../dat/fixtures/shift-jis-emoji.dat", import.meta.url));
  const { parseDat } = loadProjectModule(new URL("../dat/parseDat.ts", import.meta.url));
  const posts = await parseDat(decodeTextBuffer(bytes));
  assert.deepEqual(
    Array.from(posts, (post) => post.body),
    [
      "絵文字指定 ☯️",
      "文字表示 ☯ / 疑問符を含む本文 ?☯",
      "セミコロン省略 ☯️",
      "合成絵文字 1️⃣ / 🧑🏽‍💻",
      "記号 ¥ ‾ / 文字境界 ◯髜",
    ],
  );
});

test("明示されたcharset・BOM・JIS指示列を、UTF-8としても妥当なバイトより優先する", () => {
  for (const [label, expected] of [
    ["EUC-JP", "臓"],
    ["Windows-31J", "ﾂ｡"],
    ["utf8", "¡"],
  ]) {
    assert.equal(
      decodeTextBuffer(
        Uint8Array.of(0xc2, 0xa1),
        getLegacyTextEncoding("https://example.test/", `text/plain; Charset="${label}"`),
      ),
      expected,
    );
  }
  const jis = Buffer.from("1b2442467c4b5c1b28421b284a5c7e1b28425c7e", "hex");
  assert.equal(decodeTextBuffer(jis), "日本¥‾\\~");
  assert.equal(decodeTextBuffer(Uint8Array.of(0xef, 0xbb, 0xbf, 0xc2, 0xa1), "Shift_JIS"), "¡");
});

test("subject.txtの指定文字コードを同じ板の投稿にだけ引き継ぐ", async () => {
  const boardPost = await import("../board/boardPostEncoding.ts");
  const { fetchText } = loadProjectModule(
    new URL("./fetchText.ts", import.meta.url),
    {
      "../board/boardPostEncoding.ts": boardPost,
      "expo/fetch": {},
      "expo-modules-core": {},
      "iconv-lite": iconv,
      "react-native": { Platform: { OS: "web" } },
      "@/functions/common/waitForResponse": { waitForResponse: async (create) => create() },
    },
    {
      fetch: async () =>
        new Response(Buffer.from("1b2442467c4b5c1b2842", "hex"), {
          headers: { "content-type": "text/plain; charset=ISO-2022-JP" },
        }),
    },
  );
  assert.equal(await fetchText("https://reader.example/a/subject.txt"), "日本");
  assert.equal(boardPost.getBoardPostEncoding(new URL("https://reader.example/a/")), "ISO-2022-JP");
  assert.equal(boardPost.getBoardPostEncoding(new URL("https://reader.example/b/")), "Shift_JIS");
});

test("本文から得た判定結果を再利用し、ASCIIだけのDATは次の差分で再判定する", async () => {
  const { canRememberEncoding } = await import("./boardEncoding.ts");
  for (const [hex, hint, text, encoding, remember] of [
    ["", "auto", "", "UTF-8", false],
    ["4142", "auto", "AB", "UTF-8", false],
    ["4142", "UTF-8", "AB", "UTF-8", true],
    ["efbbbf41", "auto", "A", "UTF-8", true],
    ["efbbbfefbbbf41", "EUC-JP", "\uFEFFA", "UTF-8", true],
    ["efbfbd", "auto", "�", "UTF-8", true],
    ["93fa967b", "auto", "日本", "Shift_JIS", true],
    ["1b2442467c4b5c1b2842", "auto", "日本", "ISO-2022-JP", true],
  ]) {
    const bytes = Buffer.from(hex, "hex");
    const result = decodeBoardText(bytes, hint);
    assert.equal(result.text, text);
    assert.equal(result.encoding, encoding);
    assert.equal(canRememberEncoding(bytes, hint, result.encoding, result.text), remember);
  }
});

test("分割受信したJIS指示列とBOMで途中表示から全文変換へ切り替え、確定した文字コードを返す", () => {
  const { createDatTextDecoder } = loadProjectModule(new URL("./fetchText.ts", import.meta.url), {
    "expo/fetch": {},
    "expo-modules-core": {
      requireOptionalNativeModule: () => ({
        decodeDatChunk: (bytes) => ({ text: new TextDecoder().decode(bytes), utf8: true }),
      }),
    },
    "iconv-lite": iconv,
    "react-native": { Platform: { OS: "android" } },
  });
  for (const [hex, hint, text, encoding] of [
    ["610a1b2442467c4b5c1b2842", "auto", "a\n日本", "ISO-2022-JP"],
    ["efbbbf4142", "Shift_JIS", "AB", "UTF-8"],
  ]) {
    const bytes = Buffer.from(hex, "hex");
    const decoder = createDatTextDecoder(hint);
    for (let i = 0; i < bytes.length; i++) {
      decoder.append(bytes.subarray(i, i + 1));
      if (bytes[i] === 10) assert.equal(decoder.decodeTo(i + 1), "a\n");
    }
    assert.equal(decoder.decodeTo(bytes.length, bytes), text);
    assert.equal(decoder.detectedEncoding, encoding);
  }
});

/** Androidの厳密なUTF-8判定と旧来文字コードへの切り替えを模擬する。 */
function createAndroidUtf8Fixture(onDecode = () => {}) {
  return loadProjectModule(new URL("./fetchText.ts", import.meta.url), {
    "expo/fetch": {},
    "expo-modules-core": {
      requireOptionalNativeModule: () => ({
        decodeDatChunk(bytes, encoding, forceLegacy, firstChunk) {
          onDecode();
          assert.equal(encoding, "Shift_JIS");
          assert.equal(forceLegacy, false);
          assert.equal(firstChunk, false);
          try {
            return { text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes), utf8: true };
          } catch {
            return { text: "旧来文字コード", utf8: false };
          }
        },
      }),
    },
    "iconv-lite": iconv,
    "react-native": { Platform: { OS: "android" } },
  });
}

test("Androidの長い明示UTF-8はBOMを一つだけ取り、不正列はBufferの置換規則を維持する", () => {
  let calls = 0;
  const android = createAndroidUtf8Fixture(() => calls++);
  const body = "本文😀".repeat(1024);
  const bom = Buffer.from(`\uFEFF\uFEFF${body}`);
  assert.equal(android.decodeBoardText(bom, "auto").text, `\uFEFF${body}`);
  const invalid = Buffer.concat([Buffer.from(body), Buffer.from([0xff, 0x80])]);
  assert.equal(android.decodeBoardText(invalid, "UTF-8").text, invalid.toString("utf8"));
  assert.equal(calls, 2);
});

test("AndroidのUTF-8差分変換は途中行のBOMと不正列を含めて全文変換と一致する", () => {
  const android = createAndroidUtf8Fixture();
  const line = Buffer.from(`\uFEFF${"😀本文".repeat(500)}\n`);
  const invalid = Buffer.concat([line.subarray(0, -1), Buffer.from([0xfe, 0x0a])]);
  const bytes = Buffer.concat([line, line, invalid]);
  const decoder = android.createDatTextDecoder("UTF-8");
  let offset = 0;
  for (const part of [line, line, invalid]) {
    decoder.append(part.subarray(0, 2));
    decoder.append(part.subarray(2));
    offset += part.length;
    assert.equal(decoder.decodeTo(offset), android.decodeBoardText(bytes.subarray(0, offset), "UTF-8").text);
  }
  assert.equal(decoder.detectedEncoding, "UTF-8");
});
