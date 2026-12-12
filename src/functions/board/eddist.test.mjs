import assert from "node:assert/strict";
import test from "node:test";
import {
  getEddgeTopBoard,
  getEddistBoardLocation,
  getEddistDatUrl,
  getEddistThreadLocation,
  getEddistThreadUrl,
} from "./eddist.ts";

test("エッヂのトップURLから公式板を取得する", () => {
  assert.deepEqual(getEddgeTopBoard("https://bbs.eddibb.cc/"), {
    name: "エッヂ",
    url: "https://bbs.eddibb.cc/liveedge/",
  });
  assert.equal(getEddgeTopBoard("https://example.com/"), null);
});

test("エッヂの板・正規スレッド・従来スレッドURLを同じ板へ正規化する", () => {
  const expected = {
    boardKey: "liveedge",
    boardUrl: "https://bbs.eddibb.cc/liveedge/",
  };
  assert.deepEqual(getEddistBoardLocation("https://bbs.eddibb.cc/liveedge/"), expected);
  assert.deepEqual(getEddistBoardLocation("https://bbs.eddibb.cc/liveedge/1786312345"), expected);
  assert.deepEqual(getEddistBoardLocation("https://bbs.eddibb.cc/test/read.cgi/liveedge/1786312345/"), expected);
});

test("エッヂの正規・従来・DAT URLを同じスレッドとして扱う", () => {
  const canonicalUrl = "https://bbs.eddibb.cc/liveedge/1786312345";
  const location = getEddistThreadLocation(canonicalUrl);
  assert.ok(location);
  assert.equal(getEddistThreadUrl(location, location.threadKey), canonicalUrl);
  assert.equal(getEddistDatUrl(canonicalUrl), "https://bbs.eddibb.cc/liveedge/dat/1786312345.dat");
  assert.equal(
    getEddistDatUrl("https://bbs.eddibb.cc/test/read.cgi/liveedge/1786312345/"),
    "https://bbs.eddibb.cc/liveedge/dat/1786312345.dat",
  );
  assert.equal(
    getEddistDatUrl("https://bbs.eddibb.cc/liveedge/dat/1786312345.dat"),
    "https://bbs.eddibb.cc/liveedge/dat/1786312345.dat",
  );
});

test("エッヂ以外の似たURLは専用判定へ入れない", () => {
  assert.equal(getEddistBoardLocation("https://example.com/liveedge/1786312345"), null);
  assert.equal(getEddistBoardLocation("https://bbs.eddibb.cc/experiment/1786312345"), null);
  assert.equal(getEddistThreadLocation("https://bbs.eddibb.cc/liveedge/not-a-thread"), null);
});
