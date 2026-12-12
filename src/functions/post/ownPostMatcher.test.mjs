/** 投稿候補とDATの照合を、曖昧な投稿や候補がない場合も含めて検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { matchOwnPostCandidates, normalizeOwnPostCandidate } from "./ownPostMatcher.ts";

const postedAt = Date.UTC(2026, 10, 23, 3);
const candidate = {
  name: "",
  mail: "sage",
  body: "投稿本文",
  baselineResponseCount: 1,
  startedAt: postedAt - 1_000,
  completedAt: postedAt + 1_000,
};

/** 候補と同時刻に投稿された最小のDATレスを作る。 */
function response(index, overrides = {}) {
  return {
    index,
    hash: String(index),
    date: "2026/11/23(月) 12:00:00.12",
    name: "名無しさん",
    mail: "sage",
    body: "投稿本文",
    id: "???",
    secondaryId: "",
    wacchoi: "",
    ...overrides,
  };
}

test("照合待ちがない場合はDATレスを走査しない", () => {
  const posts = [];
  posts.map = () => assert.fail("候補がなくてもレスを走査した");
  const result = matchOwnPostCandidates(posts, new Set(["known"]), []);
  assert.deepEqual(result, { hashes: new Set(["known"]), remaining: [] });
});

test("投稿後の同文レスをメールで絞り、投稿前のレスを除外する", () => {
  const normalized = normalizeOwnPostCandidate({ ...candidate, body: " 投稿本文\r\n " });
  const result = matchOwnPostCandidates([response(1), response(2, { mail: "" }), response(3)], new Set(), [normalized]);
  assert.deepEqual([...result.hashes], ["3"]);
  assert.deepEqual(result.remaining, []);
});

test("同文の候補とレスが一対一対応できる場合だけまとめて確定する", () => {
  const posts = [response(2), response(3)];
  const undecided = matchOwnPostCandidates(posts, new Set(), [candidate]);
  assert.equal(undecided.hashes.size, 0);
  assert.deepEqual(undecided.remaining, [candidate]);
  const decided = matchOwnPostCandidates(posts, new Set(), [candidate, { ...candidate }]);
  assert.deepEqual([...decided.hashes], ["2", "3"]);
  assert.deepEqual(decided.remaining, []);
});

test("本文が変わったレスは既知IDで照合し、匿名IDだけでは確定しない", () => {
  const posts = [
    response(1, { hash: "known", secondaryId: "SIDE" }),
    response(2, { body: "別本文" }),
    response(3, { body: "別本文", secondaryId: "SIDE" }),
  ];
  const result = matchOwnPostCandidates(posts, new Set(["known"]), [candidate]);
  assert.deepEqual([...result.hashes], ["known", "3"]);
});
