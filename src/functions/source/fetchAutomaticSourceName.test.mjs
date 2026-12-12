/** サイト全体の名前と、直接登録する板の名前を取得経路ごとに検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as boardUrl from "../board/boardUrl.ts";
import { decodeHtmlEntities } from "../common/decodeHtmlEntities.ts";

const categories = [{ name: "分類", boards: [{ name: "運営", url: "https://example.test/operate/" }] }];

/** 通信だけを差し替えて表示名の決定処理を実行する。 */
function load(fetchText, fetchBoards = async () => categories) {
  return loadTypeScriptModule(
    new URL("./fetchAutomaticSourceName.ts", import.meta.url),
    {
      "@/functions/board/boardUrl": boardUrl,
      "@/functions/board/fetchBoards": { fetchBoards },
      "@/functions/common/decodeHtmlEntities": { decodeHtmlEntities },
      "@/functions/common/fetchText": { fetchText },
    },
    { URL },
  );
}

test("運営板が一つだけでも、サイト全体のタイトルを登録名にする", async () => {
  const calls = [];
  const { fetchAutomaticSourceName } = load(async (url) => {
    calls.push(url);
    return "<!doctype html><html><head><title>おいも掲示板</title></head><body><a>運営</a></body></html>";
  });
  assert.equal(await fetchAutomaticSourceName("https://example.test/"), "おいも掲示板");
  assert.deepEqual(calls, ["https://example.test/"]);
});

for (const file of ["bbsmenu.json", "bbsmenu.html", "bbsmenu.htm"]) {
  test(`${file}を指定した場合も、同じディレクトリのサイトタイトルを使う`, async () => {
    const { fetchAutomaticSourceName } = load(async (url) => {
      assert.equal(url, "https://example.test/bbs/");
      return "<TITLE>\n おいも &amp; &#x1F360; 掲示板 \n</TITLE>";
    });
    assert.equal(await fetchAutomaticSourceName(`http://example.test/bbs/${file}?v=1#top`), "おいも & 🍠 掲示板");
  });
}

test("複数板を含む場合もカテゴリ名やホスト名よりサイトタイトルを優先する", async () => {
  const { fetchAutomaticSourceName } = load(
    async () => "<title>おいも掲示板</title>",
    async () => [...categories, { name: "雑談", boards: [{ name: "雑談板", url: "https://example.test/chat/" }] }],
  );
  assert.equal(await fetchAutomaticSourceName("https://example.test/"), "おいも掲示板");
});

for (const input of ["https://example.test/operate/", "http://example.test/operate?x=1#top"]) {
  test(`板URLの直接登録は正式な板名を維持する: ${input}`, async () => {
    const { fetchAutomaticSourceName } = load(
      async () => {
        assert.fail("板を直接登録するときは追加取得しない");
      },
      async () => [{ name: "分類", boards: [{ name: "運営", url: new URL("/operate/", input).href }] }],
    );
    assert.equal(await fetchAutomaticSourceName(input), "運営");
  });
}

for (const html of ["<html></html>", "<title> \n </title>"]) {
  test(`サイトタイトルがなければ運営板名を使わずホスト名に戻す: ${html}`, async () => {
    const { fetchAutomaticSourceName } = load(async () => html);
    assert.equal(await fetchAutomaticSourceName("https://www.example.test/"), "example.test");
  });
}

test("トップページの取得失敗でも、確認済みのメニューをホスト名で登録できる", async () => {
  const { fetchAutomaticSourceName } = load(async () => {
    throw new Error("HTTP 403");
  });
  assert.equal(await fetchAutomaticSourceName("https://example.test/"), "example.test");
});

test("メニュー取得に失敗した場合はタイトルだけで登録しない", async () => {
  const error = new Error("メニュー取得失敗");
  const { fetchAutomaticSourceName } = load(
    async () => assert.fail("メニューの確認前にトップページを取得しない"),
    async () => {
      throw error;
    },
  );
  await assert.rejects(fetchAutomaticSourceName("https://example.test/"), (caught) => caught === error);
});

test("取得中断をホスト名へのフォールバックで握りつぶさない", async () => {
  const controller = new AbortController();
  const error = new Error("中断");
  const { fetchAutomaticSourceName } = load(
    async (_url, signal) => {
      assert.equal(signal, controller.signal);
      controller.abort();
      throw error;
    },
    async (_url, signal) => {
      assert.equal(signal, controller.signal);
      return categories;
    },
  );
  await assert.rejects(
    fetchAutomaticSourceName("https://example.test/", controller.signal),
    (caught) => caught === error,
  );
});
