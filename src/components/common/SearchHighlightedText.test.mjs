/** 検索語の解析再利用と、強調位置・Unicode・件数上限・キャッシュ解放を実装入口から検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import { getSearchQueryTerms } from "../../functions/common/searchQuery.ts";
import { createBodyWordMarkers } from "../../functions/thread/bodyWordMarkers.ts";

function fixture() {
  let parses = 0;
  let cleanup;
  const module = loadProjectModule(new URL("./SearchHighlightedText.tsx", import.meta.url), {
    react: { memo: (component) => component },
    "react-native": { Platform: { OS: "android" }, Text: "Text" },
    "react/jsx-runtime": { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    "@/functions/common/searchQuery": {
      getSearchQueryTerms: (query) => {
        parses++;
        return getSearchQueryTerms(query);
      },
    },
    "@/functions/common/runtimeMemoryCleanup": {
      registerRuntimeMemoryCleanup: (_key, run) => {
        cleanup = run;
      },
    },
  });
  return {
    render: (text, query, options = {}) =>
      module.SearchHighlightedText({ text, query, backgroundColor: "yellow", ...options }),
    parses: () => parses,
    clear: () => cleanup(),
  };
}

const plain = (parts) => parts.map((part) => (typeof part === "string" ? part : part.props.children)).join("");
const matches = (parts) =>
  Array.from(parts)
    .filter((part) => typeof part !== "string")
    .map((part) => part.props.children);

test("大量の別本文へ同じ検索条件を適用しても検索語は一度だけ解析する", () => {
  const f = fixture();
  for (let index = 0; index < 4000; index++) {
    const text = `本文 ${index} APPLE orange`;
    const parts = f.render(text, "apple orange");
    assert.equal(plain(parts), text);
    assert.deepEqual(matches(parts), ["APPLE", "orange"]);
  }
  assert.equal(f.parses(), 1);
});

test("引用句・長い語の優先・記号・結合文字・絵文字で元の文字と位置を維持する", () => {
  const f = fixture();
  const text = "😀 New York abcd ab a+b か\u3099 末尾";
  const parts = f.render(text, '"New York" ab abcd a+b か\u3099 😀');
  assert.equal(plain(parts), text);
  assert.deepEqual(matches(parts), ["😀", "New York", "abcd", "ab", "a+b", "か\u3099"]);
});

test("条件変更とメモリ解放で古い検索結果を破棄する", () => {
  const f = fixture();
  assert.deepEqual(matches(f.render("Apple orange", "apple")), ["Apple"]);
  assert.deepEqual(matches(f.render("Apple orange", "orange")), ["orange"]);
  assert.deepEqual(matches(f.render("Apple orange", "A.*e", { regexMode: true })), ["Apple orange"]);
  assert.deepEqual(matches(f.render("Apple orange", "[", { regexMode: true })), []);
  f.clear();
  assert.deepEqual(matches(f.render("Apple orange", "apple")), ["Apple"]);
  assert.equal(f.parses(), 3);
});

test("空一致と不正な正規表現は本文を失わず、強調上限後も末尾を残す", () => {
  const f = fixture();
  for (const query of ["(?=a)", "[", "^$", "(?:)"]) {
    const parts = f.render("a😀a", query, { regexMode: true });
    assert.equal(plain(parts), "a😀a");
    assert.deepEqual(matches(parts), []);
  }
  assert.deepEqual(matches(f.render("😀a", "(?=😀)|a", { regexMode: true })), ["a"]);
  const text = `${"a ".repeat(100)}末尾`;
  const parts = f.render(text, "a");
  assert.equal(matches(parts).length, 32);
  assert.equal(plain(parts), text);
});

test("本文から明示したマーカーだけを表示し、重なる検索色と設定変更を反映する", () => {
  const f = fixture();
  const text = "😀 Apple orange";
  const markers = createBodyWordMarkers(["apple"], "pink");
  assert.equal(f.render(text, ""), text);
  const marked = f.render(text, "", { markers });
  assert.equal(plain(marked), text);
  assert.deepEqual(matches(marked), ["Apple"]);
  assert.equal(marked.find((part) => typeof part !== "string").props.style.backgroundColor, "pink");
  const combined = f.render(text, "pp", { markers });
  assert.equal(plain(combined), text);
  assert.deepEqual(
    Array.from(combined)
      .filter((part) => typeof part !== "string")
      .map((part) => [part.props.children, part.props.style.backgroundColor]),
    [
      ["A", "pink"],
      ["pp", "yellow"],
      ["le", "pink"],
    ],
  );
  const changed = createBodyWordMarkers(["orange"], "blue");
  assert.deepEqual(matches(f.render(text, "pp", { markers: changed })), ["pp", "orange"]);
  assert.deepEqual(matches(f.render(text, "pp", { markers: null })), ["pp"]);
});

test("正規表現の前後の空白は照合と同じ範囲を強調する", () => {
  const { render } = fixture();
  const parts = render("猫 猫 猫", " 猫 ", { regexMode: true });
  assert.deepEqual(matches(parts), [" 猫 "]);
  assert.equal(plain(parts), "猫 猫 猫");
});
