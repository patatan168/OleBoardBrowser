import assert from "node:assert/strict";
import test from "node:test";
import iconv from "iconv-lite";
import { formatDatBody } from "../dat/formatDatBody.ts";
import {
  decodeImportedDat,
  encodeDatText,
  getFirstArchiveDatLine,
  validateAndCountDatResponses,
} from "./datArchiveFormat.ts";

test("UTF-8とShift_JISとしたらばEUC-JPのDATを判別して往復できる", () => {
  const utf8 = "名無しさん<>sage<>2026/08/10 ID:test<>本文<>UTF-8スレ\n";
  assert.deepEqual(decodeImportedDat(new TextEncoder().encode(utf8)), { datText: utf8, encoding: "UTF-8" });

  const shiftJis = "774<>sage<>2026/08/10 ID:test<>日本語本文<>通常スレ\n";
  const shiftJisDecoded = decodeImportedDat(new Uint8Array(iconv.encode(shiftJis, "Shift_JIS")));
  assert.equal(shiftJisDecoded.encoding, "Shift_JIS");
  assert.equal(shiftJisDecoded.datText, shiftJis);
  assert.equal(iconv.decode(Buffer.from(encodeDatText(shiftJis, "Shift_JIS")), "Shift_JIS"), shiftJis);

  const shitaraba = "\r\n\n1<>名無しさん<>sage<>2026/08/10<>本文<>したらばスレ<>abc\n";
  const bytes = iconv.encode(`x${shitaraba}y`, "EUC-JP");
  const shitarabaDecoded = decodeImportedDat(bytes.subarray(1, -1));
  assert.equal(shitarabaDecoded.encoding, "EUC-JP");
  assert.equal(shitarabaDecoded.datText, shitaraba);
});

test("対応DATのレス数を数え、DATでないテキストを拒否する", () => {
  assert.equal(validateAndCountDatResponses("name<>mail<>date<>body<>title\nname<>mail<>date<>body<>\n"), 2);
  assert.equal(validateAndCountDatResponses("1<>name<>mail<>date<>body<>title<>id\n"), 1);
  assert.throws(() => validateAndCountDatResponses("plain text"), /対応しているDAT形式/u);
});

test("LFとCRLFを扱い、レス数ではUnicodeの空白行を無視する", () => {
  const first = "name<>mail<>date<>body<>title";
  const dat = `\r\n\n${first}\r\n\t　\uFEFF\r\nname<>mail<>date<>body<>`;
  assert.equal(getFirstArchiveDatLine(dat), first);
  assert.equal(validateAndCountDatResponses(dat), 2);
  assert.equal(getFirstArchiveDatLine(`\r\n　\n${first}`), "　");
  assert.equal(validateAndCountDatResponses(`\r\n　\n${first}`), 1);
  assert.throws(() => validateAndCountDatResponses("\r\n　\t\uFEFF"), /レスを含む/u);
});

test("擬似DATの書き出しから本文表示まで、記号・異体字・結合絵文字を復元する", () => {
  const message = "日本語 ☯️ ☯ ?☯ ♥️ 1️⃣ 🧑🏽‍💻 🇯🇵 葛󠄀 ¥ ‾";
  for (const encoding of ["Shift_JIS", "EUC-JP", "ISO-2022-JP", "UTF-8"]) {
    const shitaraba = encoding === "EUC-JP";
    const row = shitaraba ? `1<>名前<>sage<>日付<>${message}<>題<>ID\n` : `名前<>sage<>日付<>${message}<>題\n`;
    const decoded = decodeImportedDat(encodeDatText(row, encoding));
    assert.equal(decoded.encoding, encoding);
    assert.equal(formatDatBody(decoded.datText.split("<>")[shitaraba ? 4 : 3]), message);
  }
});

test("通常5項目のEUC-JPとJISを取り込み、曖昧なバイトは指定したコードで開ける", () => {
  const dat = "名無しさん<>sage<>日付<>日本語の掲示板です<>題名\n";
  for (const encoding of ["EUC-JP", "ISO-2022-JP"]) {
    const bytes = encodeDatText(dat, encoding);
    assert.deepEqual(decodeImportedDat(bytes), { datText: dat, encoding });
    assert.equal(new TextDecoder(encoding).decode(bytes), dat);
  }
  const ambiguous = Buffer.concat([
    Buffer.from("name<>mail<>date<>"),
    Buffer.from([0xc2, 0xa1]),
    Buffer.from("<>title\n"),
  ]);
  for (const [encoding, expected] of [
    ["Shift_JIS", "ﾂ｡"],
    ["EUC-JP", "臓"],
    ["UTF-8", "¡"],
  ]) {
    assert.equal(decodeImportedDat(ambiguous, encoding).datText.split("<>")[3], expected);
  }
});

test("ISO-2022-JPのJIS X 0208全割当とローマ字・ASCIIの境界が往復する", async () => {
  const { JIS0208_ROWS } = await import("../common/jis0208.ts");
  const { decodeIso2022Jp, encodeIso2022Jp } = await import("../common/iso2022jp.ts");
  const all = JIS0208_ROWS.join("").replaceAll("�", "");
  assert.equal(all.length, 6879);
  const mixed = `\\~日本¥‾${all}\\~`;
  assert.equal(decodeIso2022Jp(encodeIso2022Jp(mixed)), mixed);
  assert.equal(decodeIso2022Jp(Uint8Array.of(0x1b, 0x28, 0x49, 0x31, 0x1b, 0x28, 0x42, 0x41)), "ｱA");
  assert.equal(decodeIso2022Jp(Uint8Array.of(0x1b, 0x24, 0x42, 0x24)), "�");
});
