import assert from "node:assert/strict";
import test from "node:test";
import { createShitarabaPostRequest } from "../board/shitaraba.ts";

test("したらばの既存スレッド投稿をEUC-JPフォーム用フィールドへ変換する", () => {
  assert.deepEqual(
    createShitarabaPostRequest(
      {
        boardUrl: "https://jbbs.shitaraba.net/anime/11133/",
        threadUrl: "https://jbbs.shitaraba.net/bbs/read.cgi/anime/11133/1720314130/",
        name: "名前",
        mail: "sage",
        message: "本文",
      },
      1_786_327_039,
    ),
    {
      endpoint: "https://jbbs.shitaraba.net/bbs/write.cgi/anime/11133/1720314130/",
      referer: "https://jbbs.shitaraba.net/bbs/read.cgi/anime/11133/1720314130/",
      fields: {
        DIR: "anime",
        BBS: "11133",
        TIME: "1786327039",
        NAME: "名前",
        MAIL: "sage",
        MESSAGE: "本文",
        submit: "書き込む",
        KEY: "1720314130",
      },
    },
  );
});

test("したらばの新規スレッド投稿ではnewとSUBJECTを使う", () => {
  const request = createShitarabaPostRequest(
    {
      boardUrl: "https://jbbs.shitaraba.net/anime/11133/",
      subject: "新しいスレッド",
      name: "",
      mail: "",
      message: "本文",
    },
    1_786_327_039,
  );
  assert.equal(request?.endpoint, "https://jbbs.shitaraba.net/bbs/write.cgi/anime/11133/new/");
  assert.equal(request?.fields.SUBJECT, "新しいスレッド");
  assert.equal(request?.fields.KEY, undefined);
});

test("別板のスレッドURLへ誤投稿しない", () => {
  assert.throws(
    () =>
      createShitarabaPostRequest({
        boardUrl: "https://jbbs.shitaraba.net/anime/11133/",
        threadUrl: "https://jbbs.shitaraba.net/anime/99999/1720314130/",
        name: "",
        mail: "",
        message: "本文",
      }),
    /板とスレッドURLが一致しません/u,
  );
});
