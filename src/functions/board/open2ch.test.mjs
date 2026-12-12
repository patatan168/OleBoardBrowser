import assert from "node:assert/strict";
import test from "node:test";
import { createOpen2chPostRequest, getOpen2chBoardLocation } from "./open2ch.ts";

test("オープン2chの板・スレッド・DAT URLから板情報を取得する", () => {
  assert.deepEqual(getOpen2chBoardLocation("https://hayabusa.open2ch.net/livejupiter/"), {
    boardId: "livejupiter",
    boardUrl: "https://hayabusa.open2ch.net/livejupiter/",
  });
  assert.deepEqual(getOpen2chBoardLocation("https://hayabusa.open2ch.net/test/read.cgi/livejupiter/1234567890/"), {
    boardId: "livejupiter",
    boardUrl: "https://hayabusa.open2ch.net/livejupiter/",
    threadKey: "1234567890",
  });
  assert.deepEqual(getOpen2chBoardLocation("https://hayabusa.open2ch.net/livejupiter/dat/1234567890.dat"), {
    boardId: "livejupiter",
    boardUrl: "https://hayabusa.open2ch.net/livejupiter/",
    threadKey: "1234567890",
  });
});

test("オープン2chの包括メニューURLを単一板として誤認しない", () => {
  assert.equal(getOpen2chBoardLocation("https://menu.open2ch.net/bbsmenu.html"), null);
  assert.equal(getOpen2chBoardLocation("https://open2ch.net/bbsmenu.html"), null);
  assert.equal(getOpen2chBoardLocation("https://open2ch.net/bbsmenu.json"), null);
});

test("オープン2chの返信フォームにguidと標準フィールドを付ける", () => {
  assert.deepEqual(
    createOpen2chPostRequest(
      {
        boardUrl: "https://hayabusa.open2ch.net/livejupiter/",
        threadUrl: "https://hayabusa.open2ch.net/test/read.cgi/livejupiter/1234567890/",
        name: "名前",
        mail: "sage",
        message: "本文",
      },
      1234567890,
    ),
    {
      endpoint: "https://hayabusa.open2ch.net/test/bbs.cgi?guid=ON",
      referer: "https://hayabusa.open2ch.net/test/read.cgi/livejupiter/1234567890/",
      fields: {
        bbs: "livejupiter",
        FROM: "名前",
        mail: "sage",
        MESSAGE: "本文",
        key: "1234567890",
        submit: "書き込む",
        time: "1234567890",
      },
    },
  );
});

test("オープン2chでは異なるサーバー・板への誤投稿を拒否する", () => {
  assert.throws(
    () =>
      createOpen2chPostRequest({
        boardUrl: "https://hayabusa.open2ch.net/livejupiter/",
        threadUrl: "https://awabi.open2ch.net/test/read.cgi/news4plus/1234567890/",
        name: "",
        mail: "",
        message: "本文",
      }),
    /一致しません/u,
  );
});
