/** 投稿案内でも本文と同じURL境界・省略スキーム補正を使い、前後の文字を保持する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

test("URL直後の日本語・絵文字をリンクへ含めず、既知ホストだけを補正して開く", async () => {
  const f = componentFixture(),
    opened = [];
  const { PostMessageText } = loadProjectModule(new URL("./PostMessageText.tsx", import.meta.url), {
    "react/jsx-runtime": f.jsx,
    "react-native": { Text: "Text", StyleSheet: { create: (v) => v } },
    "@/constants/theme": { LINK_COLORS: { dark: "#fff" } },
    "@/functions/common/openExternalUrl": { openExternalUrl: async (url) => opened.push(url) },
  });
  const message = "参照 https://example.test/a日本語 youtube.com/watch?v=abc😀 続き";
  const result = PostMessageText({ message, isDark: true });
  const links = f.nodes(result).filter((n) => n.props.accessibilityRole === "link");
  assert.deepEqual(
    links.map((n) => n.props.children),
    ["https://example.test/a", "youtube.com/watch?v=abc"],
  );
  for (const link of links) {
    assert.equal(Object.assign({}, ...link.props.style).textDecorationLine, "underline");
    await link.props.onPress();
  }
  assert.deepEqual(opened, ["https://example.test/a", "https://youtube.com/watch?v=abc"]);
  assert.equal(result.props.children.map((n) => (typeof n === "string" ? n : n.props.children)).join(""), message);
});
