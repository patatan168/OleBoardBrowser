/** 検索語変更で全レスの検索文字列を作り直さず、更新・解除では正しく切り替わることを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

test("検索が有効な間の再描画では本文を再走査せず、更新したレスだけ読み直す", () => {
  const fixture = componentFixture();
  const { useResponseSearchTexts } = loadTypeScriptModule(new URL("./useResponseSearchTexts.ts", import.meta.url), {
    react: fixture.react,
  });
  const cache = { current: null };
  let reads = 0;
  const post = (hash, body) => ({
    hash,
    name: "Name",
    donguri: "Lv.1",
    wacchoi: "ab12-test",
    id: "ID",
    secondaryId: "SECOND",
    get body() {
      reads++;
      return body;
    },
  });
  const items = [post("one", "本文"), post("two", "Second")];
  const render = ({ items, active, regexMode = false }) => useResponseSearchTexts(items, active, regexMode, cache);
  const first = fixture.render(render, { items, active: true, query: "one" });
  assert.equal(first.get("one"), "name\nlv.1\nab12-test\nid\nsecond\n本文");
  assert.equal(reads, 2);
  assert.equal(fixture.render(render, { items, active: true, query: "two" }), first);
  assert.equal(reads, 2);
  const changed = [items[0], post("updated", "変更後")];
  const next = fixture.render(render, { items: changed, active: true });
  assert.equal(reads, 3);
  assert.equal(next.has("two"), false);
  assert.ok(next.get("updated").endsWith("変更後"));
  const regex = fixture.render(render, { items: changed, active: true, regexMode: true });
  assert.equal(regex.get("one"), "Name\nLv.1\nab12-test\nID\nSECOND\n本文");
  assert.equal(reads, 5);
  const plain = fixture.render(render, { items: changed, active: true });
  assert.equal(plain.get("one"), first.get("one"));
  assert.equal(reads, 7);
  const empty = fixture.render(render, { items: changed, active: false });
  assert.equal(empty.size, 0);
  assert.equal(cache.current, null);
  fixture.render(render, { items: changed, active: true });
  assert.equal(reads, 9);
});
