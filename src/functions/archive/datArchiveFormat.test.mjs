import assert from "node:assert/strict";
import test from "node:test";
import iconv from "iconv-lite";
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
