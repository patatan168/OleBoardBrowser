import assert from "node:assert/strict";
import test from "node:test";
import { extendDatPreviewTargets, getDatPreviewTargetIndex, scanDatPreviewBoundaries } from "./datPreviewBoundaries.ts";

test("先行表示の初回境界を制限し、解析済みの後続境界を選べる", () => {
  const state = { newlineCount: 1_968, endOffsets: [64, 256, 512, 1_024, 1_536] };
  assert.equal(getDatPreviewTargetIndex(state, 0, 4), 3);
  assert.equal(getDatPreviewTargetIndex(state, 4, 4), 4);
  assert.ok(getDatPreviewTargetIndex({ newlineCount: 63, endOffsets: [] }, 0, 4) < 0);
});

test("1024行以降も受信分割に依存せず完全行の境界を保持する", () => {
  const bytes = new TextEncoder().encode(`${"本文あ😀\r\n".repeat(1_968)}未完の行`);
  const expectedEnds = [...bytes].flatMap((byte, index) => (byte === 10 ? [index + 1] : []));
  for (const chunkSize of [1, 7, 16_384, bytes.length]) {
    const state = { newlineCount: 0, endOffsets: [] };
    const targets = [64, 256, 512, 1_024];
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      const chunk = bytes.subarray(offset, offset + chunkSize);
      extendDatPreviewTargets(targets, state.newlineCount + chunk.length);
      scanDatPreviewBoundaries(state, chunk, offset + chunk.length, targets);
    }
    assert.equal(state.newlineCount, 1_968);
    assert.deepEqual(
      state.endOffsets,
      [64, 256, 512, 1_024, 1_536].map((count) => expectedEnds[count - 1]),
    );
    const previewEnd = state.endOffsets.at(-1);
    const decoder = new TextDecoder("utf-8", { fatal: true });
    assert.equal(
      decoder.decode(bytes.subarray(0, previewEnd)) + decoder.decode(bytes.subarray(previewEnd)),
      decoder.decode(bytes),
    );
  }
});

test("巨大な受信chunkでも先行解析の境界数は比例して増えない", () => {
  const targets = [64, 256, 512, 1_024];
  extendDatPreviewTargets(targets, 1_000_000);
  assert.deepEqual(targets.slice(0, 7), [64, 256, 512, 1_024, 1_536, 2_304, 3_456]);
  assert.ok(targets.at(-1) >= 1_000_000);
  assert.ok(targets.length < 32);
  const copy = [...targets];
  extendDatPreviewTargets(targets, 500);
  assert.deepEqual(targets, copy);
});

test("UTF-8やCRLFの途中でchunkが分割されても同じ完全行境界を得る", () => {
  const bytes = new TextEncoder().encode("あ\r\n本文\n\n末尾");
  const expected = [...bytes].flatMap((byte, index) => (byte === 10 ? [index + 1] : []));
  for (let chunkSize = 1; chunkSize <= bytes.length; chunkSize += 1) {
    const state = { newlineCount: 0, endOffsets: [] };
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      const chunk = bytes.subarray(offset, offset + chunkSize);
      scanDatPreviewBoundaries(state, chunk, offset + chunk.length, [1, 2, 3]);
    }
    assert.deepEqual(state, { newlineCount: 3, endOffsets: expected });
  }
});

test("一度に複数の表示境界へ到達しても指定された境界だけを順番に保持する", () => {
  const bytes = new TextEncoder().encode("a\nb\nc\nd\ne\n");
  const state = { newlineCount: 0, endOffsets: [] };
  scanDatPreviewBoundaries(state, bytes, bytes.length, [2, 4]);
  scanDatPreviewBoundaries(state, new Uint8Array(), bytes.length, [2, 4]);
  assert.deepEqual(state, { newlineCount: 5, endOffsets: [4, 8] });
});
