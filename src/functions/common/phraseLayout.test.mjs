import assert from "node:assert/strict";
import test from "node:test";
import {
  createPhraseSlice,
  formatPhraseTitle,
  hasShortTail,
  layoutPhraseLabel,
  splitDisplayPhrases,
  titlePrefixEnd,
} from "./phraseLayout.ts";

test("端末の単語分割の有無にかかわらず助詞・送り仮名を直前へ寄せる", () => {
  for (const dictionary of [undefined, null]) {
    for (const term of ["末尾へ", "先頭へ", "読む", "東京まで", "ニュースを", "スレッドで", "板から"]) {
      assert.deepEqual(splitDisplayPhrases(term, dictionary), [term]);
    }
    assert.deepEqual(splitDisplayPhrases("スポーツニュース", dictionary), ["スポーツ", "ニュース"]);
    assert.deepEqual(splitDisplayPhrases("スポーツニュースと", dictionary), ["スポーツ", "ニュースと"]);
    assert.deepEqual(splitDisplayPhrases("自動スクロールで読む", dictionary), ["自動", "スクロールで", "読む"]);
  }
});

test("フッターの幅で一行と語単位の二行を切り替え、末尾が短ければ縮める", () => {
  assert.deepEqual(layoutPhraseLabel("スポーツニュース", 44, 11, "button"), {
    text: "スポーツ\nニュース",
    fontSize: 11,
  });
  assert.deepEqual(layoutPhraseLabel("自動スクロール", 77, 11, "button"), { text: "自動スクロール", fontSize: 11 });
  assert.deepEqual(layoutPhraseLabel("自動スクロール", 51, 11, "button"), { text: "自動\nスクロール", fontSize: 10 });
  assert.deepEqual(layoutPhraseLabel("末尾へ", 30, 11, "button"), { text: "末尾へ", fontSize: 10 });
  assert.deepEqual(layoutPhraseLabel("スレッド更新", 89, 16, "button"), { text: "スレッド更新", fontSize: 14 });
  assert.deepEqual(layoutPhraseLabel("ツリー表示", 51, 11, "button"), { text: "ツリー表示", fontSize: 10 });
});

test("掲示板・板名は末尾2文字までを1行に収め、幅に余裕があれば原寸に戻す", () => {
  assert.equal(layoutPhraseLabel("スレッド一覧", 76, 15).fontSize, 12);
  assert.equal(layoutPhraseLabel("スレッド一覧", 90, 15).fontSize, 15);
  assert.equal(layoutPhraseLabel("自動スクロール", 85, 15).fontSize, 15);
  assert.deepEqual(layoutPhraseLabel("自動スクロール", 85, 15, "thread"), { text: "自動スクロール", fontSize: 12 });
  assert.equal(hasShortTail(formatPhraseTitle("表示")), true);
  assert.equal(hasShortTail(formatPhraseTitle("表示へ")), false);
  const title = formatPhraseTitle("😀のニュース一覧");
  assert.equal(title.slice(titlePrefixEnd(title)).replaceAll("\u2060", ""), "一覧");
});

test("検索の断片が単語をまたいでも改行制御を維持し、絵文字の結合は変更しない", () => {
  const title = "👩‍💻の自動スクロールで読む";
  const slice = createPhraseSlice(title);
  const cut = title.indexOf("クロ");
  assert.equal(slice(title.slice(0, cut), 0) + slice(title.slice(cut), cut), formatPhraseTitle(title));
  assert.ok(formatPhraseTitle(title).includes("👩‍💻"));
  assert.equal(formatPhraseTitle(title).replaceAll("\u2060", ""), title);
});

test("スレッド名の末尾2文字に補助平面の文字があっても分断しない", () => {
  const title = "記事😀\u2060𠮷  ";
  assert.equal(title.slice(0, titlePrefixEnd(title)), "記事");
});
