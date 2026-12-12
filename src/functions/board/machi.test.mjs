import assert from "node:assert/strict";
import test from "node:test";
import {
  createMachiPostRequest,
  getMachiBoardLocation,
  getMachiOfflawUrl,
  getMachiThreadUrl,
  parseMachiSubjectLine,
} from "./machi.ts";

test("まちBBSの板・閲覧・offlaw URLを同じ板情報へ正規化する", () => {
  assert.deepEqual(getMachiBoardLocation("https://kanto.machi.to/kanto/"), {
    boardId: "kanto",
    origin: "https://machi.to",
    boardUrl: "https://machi.to/kanto/",
  });
  assert.deepEqual(getMachiBoardLocation("https://machi.to/bbs/read.cgi/kanto/1758681011/12-"), {
    boardId: "kanto",
    origin: "https://machi.to",
    boardUrl: "https://machi.to/kanto/",
    threadKey: "1758681011",
  });
  assert.deepEqual(getMachiBoardLocation("https://machi.to/bbs/offlaw.cgi/2/kanto/1758681011/20-"), {
    boardId: "kanto",
    origin: "https://machi.to",
    boardUrl: "https://machi.to/kanto/",
    threadKey: "1758681011",
  });
});

test("まちBBSの包括メニューURLを単一板として誤認しない", () => {
  assert.equal(getMachiBoardLocation("https://machi.to/bbsmenu.html"), null);
  assert.equal(getMachiBoardLocation("https://machi.to/bbsmenu.json"), null);
  assert.equal(getMachiBoardLocation("https://machi.to/sp/"), null);
});

test("まちBBSのsubject.txt形式を解析する", () => {
  assert.deepEqual(parseMachiSubjectLine("1758681011.cgi,関東のスレッド (42)"), {
    key: "1758681011",
    title: "関東のスレッド",
    responseCount: 42,
  });
  assert.equal(parseMachiSubjectLine("1758681011.dat<>非対応 (42)"), null);
});

test("まちBBSの閲覧URLをofflaw取得URLへ変換する", () => {
  const location = getMachiBoardLocation("https://machi.to/kanto/");
  assert.ok(location);
  const threadUrl = getMachiThreadUrl(location, "1758681011");
  assert.equal(threadUrl, "https://machi.to/bbs/read.cgi/kanto/1758681011/");
  assert.equal(getMachiOfflawUrl(threadUrl), "https://machi.to/bbs/offlaw.cgi/2/kanto/1758681011");
  assert.equal(getMachiOfflawUrl(threadUrl, "258-"), "https://machi.to/bbs/offlaw.cgi/2/kanto/1758681011/258-");
});

test("まちBBSの返信フォームを公式write.cgi形式で作る", () => {
  assert.deepEqual(
    createMachiPostRequest(
      {
        boardUrl: "https://machi.to/kanto/",
        threadUrl: "https://machi.to/bbs/read.cgi/kanto/1758681011/",
        name: "名前",
        mail: "sage",
        message: "本文",
      },
      1234567890,
    ),
    {
      endpoint: "https://machi.to/bbs/write.cgi",
      referer: "https://machi.to/bbs/read.cgi/kanto/1758681011/",
      fields: {
        BBS: "kanto",
        TIME: "1234567890",
        NAME: "名前",
        MAIL: "sage",
        MESSAGE: "本文",
        CC: "あ",
        submit: "書き込む",
        KEY: "1758681011",
      },
    },
  );
});

test("まちBBSの新規スレッドフォームを作り、異なる板への返信は拒否する", () => {
  const request = createMachiPostRequest(
    { boardUrl: "https://machi.to/kanto/", subject: "題名", name: "", mail: "", message: "本文" },
    1234567890,
  );
  assert.equal(request?.fields.SUBJECT, "題名");
  assert.equal(request?.fields.submit, "新規書き込み");
  assert.throws(
    () =>
      createMachiPostRequest({
        boardUrl: "https://machi.to/kanto/",
        threadUrl: "https://machi.to/bbs/read.cgi/tokyo/1758681011/",
        name: "",
        mail: "",
        message: "本文",
      }),
    /一致しません/u,
  );
});
