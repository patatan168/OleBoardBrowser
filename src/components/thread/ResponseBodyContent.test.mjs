/** 最適化された長文で、初期描画より後に確定した返信先を使ってタップできることを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { transformFileSync } from "@babel/core";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { getPlainResponseBodyText } from "../../functions/thread/responseBodyPlainText.ts";
import * as style from "./responseBodyStyle.ts";

/** 通常のTypeScript変換だけでは配列の自動メモ化が起きないため、アプリと同じコンパイラを通す。 */
function loadCompiledBody(f) {
  const { code } = transformFileSync(fileURLToPath(new URL("./ResponseBodyContent.tsx", import.meta.url)), {
    configFile: false,
    babelrc: false,
    plugins: [
      "babel-plugin-react-compiler",
      ["@babel/plugin-transform-typescript", { isTSX: true, allExtensions: true }],
      ["@babel/plugin-transform-react-jsx", { runtime: "automatic" }],
      "@babel/plugin-transform-modules-commonjs",
    ],
  });
  const modules = {
    react: { ...f.react, memo: (component) => component, use: () => null },
    "react/compiler-runtime": {
      c: (size) => f.react.useMemo(() => Array(size).fill(Symbol.for("react.memo_cache_sentinel")), []),
    },
    "react/jsx-runtime": f.jsx,
    "react-native": { Platform: { OS: "android" }, PixelRatio: { get: () => 2 }, StyleSheet: { create: (s) => s } },
    "@/functions/thread/responseBodyPlainText": { getPlainResponseBodyText },
    "@/functions/thread/responseBodyLayoutWidth": { getResponseBodyLayoutWidth: (width) => width },
    "./ConfiguredLongPressText": { ConfiguredLongPressText: "Text" },
    "./ThreadScreen.styles": { threadScreenStyles: {} },
    "./responseBodyStyle": style,
  };
  const exports = {};
  runInNewContext(code, { exports, require: (name) => modules[name] ?? {} });
  return exports.ResponseBodyContent;
}

test("分割済み本文は返信の確定・変更・解除に追従し、同じ条件の追加描画では要素を再利用する", () => {
  const f = componentFixture();
  const Body = loadCompiledBody(f);
  const props = {
    item: { index: 1 },
    interactionSettings: {},
    renderTheme: {},
    asciiArtEnabled: false,
    responseBodyWidth: 320,
    searchQuery: "",
    bodyTokenChunks: ["前半", "後半"].map((text) => [{ type: "text", text }]),
  };
  const render = (openTapTargets) => f.render(Body, { ...props, openTapTargets }).props.renderChunks;
  const initial = render(undefined);
  const first = initial(1);
  assert.equal(first[0].props.onPress, undefined);
  assert.equal(initial(2)[0], first[0]);
  const calls = [];
  for (const target of [1, 2]) {
    const chunks = render(() => calls.push(target))(2);
    for (const chunk of chunks) chunk.props.onPress({ stopPropagation() {} });
  }
  assert.deepEqual(calls, [1, 1, 2, 2]);
  for (const chunk of render(undefined)(2)) assert.equal(chunk.props.onPress, undefined);
});
