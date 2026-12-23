import assert from "node:assert/strict";
import test from "node:test";
import { DatTextDecoder } from "./datTextDecoder.ts";

function decodeChunk(bytes, forceLegacy, firstChunk) {
  if (!forceLegacy) {
    try {
      return { text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: !firstChunk }).decode(bytes), utf8: true };
    } catch {}
  }
  return { text: new TextDecoder("shift_jis").decode(bytes), utf8: false };
}

function verify(bytes, ends) {
  for (const chunkSize of [1, 3, 7, bytes.length]) {
    let decodedByteCount = 0;
    const decoder = new DatTextDecoder((segment, force, first) => {
      decodedByteCount += segment.length;
      return decodeChunk(segment, force, first);
    });
    let next = 0;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      decoder.append(bytes.subarray(offset, offset + chunkSize));
      while (next < ends.length && ends[next] <= Math.min(offset + chunkSize, bytes.length)) {
        assert.equal(decoder.decodeTo(ends[next]), decodeChunk(bytes.subarray(0, ends[next]), false, true).text);
        next += 1;
      }
    }
    const result = decoder.decodeTo(bytes.length, bytes);
    assert.equal(result, decodeChunk(bytes, false, true).text);
    assert.equal(decoder.detectedEncoding, decodeChunk(bytes, false, true).utf8 ? "UTF-8" : "Shift_JIS");
    const previousCount = decodedByteCount;
    assert.equal(decoder.decodeTo(bytes.length), result);
    assert.equal(decodedByteCount, previousCount);
  }
}

test("完全行だけ差分変換し、UTF-8 BOM・途中のBOM・絵文字・末尾の未完行を全文変換と一致させる", () => {
  const bytes = new TextEncoder().encode("\uFEFF先頭😀\r\n\uFEFF途中のBOM\n最後😀");
  verify(
    bytes,
    [...bytes].flatMap((b, i) => (b === 10 ? [i + 1] : [])),
  );
});

test("UTF-8判定が途中で不成立になった場合は先頭を再変換し、以降は旧来文字コードを維持する", () => {
  const bytes = new Uint8Array([
    ...new TextEncoder().encode("あ\n"),
    0x93,
    0xfa,
    0x96,
    0x7b,
    10,
    ...new TextEncoder().encode("あ\n"),
  ]);
  verify(bytes, [4, 9, 13]);
});

test("文字コードが変わらない通常のDATでは全バイトを1回だけ変換する", () => {
  const bytes = new TextEncoder().encode("本文\n".repeat(200));
  let count = 0;
  const decoder = new DatTextDecoder((part, force, first) => {
    count += part.length;
    return decodeChunk(part, force, first);
  });
  decoder.append(bytes);
  for (const end of [70, 140, 700, bytes.length]) decoder.decodeTo(end);
  assert.equal(count, bytes.length);
});

test("未受信範囲や後戻りする変換位置を拒否する", () => {
  const decoder = new DatTextDecoder(decodeChunk);
  decoder.append(new TextEncoder().encode("a\nb"));
  assert.throws(() => decoder.decodeTo(4), RangeError);
  assert.equal(decoder.decodeTo(2), "a\n");
  assert.throws(() => decoder.decodeTo(1), RangeError);
});

test("Shift_JIS固定ではESCを旧来文字として扱い、先頭BOMは従来の全文判定に渡す", () => {
  const decoder = new DatTextDecoder(
    (part) => decodeChunk(part, true, false),
    () => assert.fail("Shift_JISのESCでは全文変換しない"),
    false,
  );
  const bytes = Uint8Array.of(0x93, 0xfa, 10, 0x1b, 0x96, 0x7b, 10);
  decoder.append(bytes.subarray(0, 4));
  assert.equal(decoder.decodeTo(3), "日\n");
  decoder.append(bytes.subarray(4));
  assert.equal(decoder.decodeTo(7), "日\n\x1b本\n");
  const bom = new DatTextDecoder(
    decodeChunk,
    (part) => ({ text: new TextDecoder().decode(part), encoding: "UTF-8" }),
    false,
  );
  for (const byte of new TextEncoder().encode("\uFEFF日")) bom.append(Uint8Array.of(byte));
  assert.equal(bom.decodeTo(6), "日");
});
