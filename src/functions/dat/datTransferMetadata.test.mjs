import assert from "node:assert/strict";
import test from "node:test";
import { readDatTransferMetadata } from "./datTransferMetadata.ts";

test("転送情報は現在のネイティブプロセスが付けた識別子に一致する場合だけ使う", () => {
  const headers = new Headers({
    "x-ole-dat-transfer-token": "current-process",
    "x-ole-dat-transfer-encoding": " GZip ",
    "x-ole-dat-transfer-length": "1234",
  });
  assert.deepEqual(readDatTransferMetadata(headers, "current-process"), {
    contentEncoding: "gzip",
    contentLength: 1234,
    fromCache: false,
  });
  assert.equal(readDatTransferMetadata(headers, undefined), null);
  assert.equal(readDatTransferMetadata(headers, "previous-process"), null);
  headers.delete("x-ole-dat-transfer-encoding");
  assert.equal(readDatTransferMetadata(headers, "current-process"), null);
});

test("HTTPキャッシュの本文は転送中の本文と区別する", () => {
  const headers = new Headers({
    "x-ole-dat-transfer-token": "current",
    "x-ole-dat-transfer-encoding": "gzip",
    "x-ole-dat-transfer-length": "0",
    "x-ole-dat-transfer-cache": "1",
  });
  assert.deepEqual(readDatTransferMetadata(headers, "current"), {
    contentEncoding: "gzip",
    contentLength: 0,
    fromCache: true,
  });
});

test("転送サイズが不明・不正でも圧縮方式は使い、危険な数値をサイズとみなさない", () => {
  for (const length of [null, "", "-1", "1.5", "9007199254740992", "Infinity"]) {
    const headers = new Headers({ "x-ole-dat-transfer-token": "current", "x-ole-dat-transfer-encoding": "identity" });
    if (length !== null) headers.set("x-ole-dat-transfer-length", length);
    assert.deepEqual(readDatTransferMetadata(headers, "current"), {
      contentEncoding: "identity",
      contentLength: null,
      fromCache: false,
    });
  }
});
