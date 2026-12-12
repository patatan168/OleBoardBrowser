import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { addDatTransferMetadataInitialization } = require("./withAndroidDatTransferMetadata.js");

test("DAT転送情報の初期化はReact Native起動より前に一度だけ行う", () => {
  for (const language of ["kt", "java"]) {
    const suffix = language === "java" ? ";" : "";
    const source = `package com.example.app${suffix}\nclass MainApplication {\n  onCreate() {\n    super.onCreate()${suffix}\n    loadReactNative(this)${suffix}\n  }\n}\n`;
    const once = addDatTransferMetadataInitialization(source, language);
    assert.equal(addDatTransferMetadataInitialization(once, language), once);
    assert.ok(once.indexOf("DatTransferMetadata.install(this)") < once.indexOf("loadReactNative(this)"));
    assert.equal(once.match(/DatTransferMetadata\.install\(this\)/g).length, 1);
  }
});
