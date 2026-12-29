import assert from "node:assert/strict";
import test from "node:test";
import {
  appendEncodedStoredPostRows,
  encodeStoredPostRows,
  normalizeStoredPostRows,
  normalizeStoredPosts,
} from "./threadParsedCache.ts";

const createPost = (index) => ({
  anchorTargets: index === 2 ? [1] : null,
  body: `本文${index}`,
  bodyHasUrlScheme: false,
  bodyLayoutHint: index === 2 ? [200, 0] : 300,
  date: "2026/08/19 12:00:00",
  donguri: "",
  headerLayoutHint: [55, 500, 0, 0, 0, 935, 220],
  hash: `hash-${index}`,
  id: `id-${index}`,
  index,
  mail: "",
  mediaLayoutHint: 0,
  name: "名無しさん",
  negativeWarningTargets: null,
  secondaryId: "",
  wacchoi: "",
});

test("現形式の解析済みレス配列を再利用する", () => {
  const posts = [createPost(1), createPost(2)];

  assert.equal(normalizeStoredPosts(posts), posts);
});

test("一部でも破損した解析済みレス配列は全体を再利用しない", () => {
  assert.equal(normalizeStoredPosts([{ ...createPost(1), body: undefined }]), undefined);
  assert.equal(normalizeStoredPosts([{ ...createPost(1), anchorTargets: [0] }]), undefined);
  assert.equal(normalizeStoredPosts([{ ...createPost(1), bodyHasUrlScheme: "false" }]), undefined);
  assert.equal(normalizeStoredPosts([{ ...createPost(1), bodyLayoutHint: [100, -1] }]), undefined);
  assert.equal(normalizeStoredPosts([{ ...createPost(1), headerLayoutHint: [100] }]), undefined);
  assert.equal(normalizeStoredPosts([{ ...createPost(1), mediaLayoutHint: 3 }]), undefined);
  assert.equal(normalizeStoredPosts({}), undefined);
});

test("v2の14要素行は新しい高さヒントなしで復元する", () => {
  const post = createPost(1);
  const legacyRows = [
    [1, "名無しさん", "", "本文1", "2026/08/19 12:00:00", "id-1", "", "hash-1", "", "", 0, 300, null, null],
  ];
  const restored = normalizeStoredPostRows(legacyRows, 2);
  const { headerLayoutHint: _headerLayoutHint, mediaLayoutHint: _mediaLayoutHint, ...legacyPost } = post;

  assert.deepEqual(restored, [legacyPost]);
});

test("固定順配列へ圧縮しても省略値とnullを区別して復元する", () => {
  const posts = [
    { ...createPost(1), name: "名無しさん (0)", nameIndexName: "名無しさん" },
    { ...createPost(2), anchorTargets: undefined, bodyHasUrlScheme: undefined },
  ];
  const restored = normalizeStoredPostRows(encodeStoredPostRows(posts));

  assert.deepEqual(restored?.[0], posts[0]);
  assert.equal(restored?.[1]?.anchorTargets, undefined);
  assert.equal(restored?.[1]?.bodyHasUrlScheme, undefined);
  assert.equal(restored?.[1]?.negativeWarningTargets, null);
});

test("高さヒントschemaが違うv3行はヒントだけを捨てて本文キャッシュを再利用する", () => {
  const row = encodeStoredPostRows([createPost(1)])[0];
  const restored = normalizeStoredPostRows([row.slice(0, 16)], 3, false);

  assert.equal(restored?.[0]?.headerLayoutHint, undefined);
  assert.equal(restored?.[0]?.mediaLayoutHint, undefined);
  assert.equal(restored?.[0]?.body, "本文1");
});

test("v3のnull高さヒントは未集計として復元する", () => {
  const row = encodeStoredPostRows([createPost(1)])[0];
  const restored = normalizeStoredPostRows([[...row.slice(0, 14), null, null]], 3);

  assert.equal(restored?.[0]?.headerLayoutHint, undefined);
  assert.equal(restored?.[0]?.mediaLayoutHint, undefined);
});

test("保存済み行を再直列化せず追加行だけを連結できる", () => {
  const storedPosts = [createPost(1), createPost(2)];
  const appendedPosts = [createPost(3)];
  const serialized = JSON.stringify({
    formatVersion: 4,
    initialLayoutHintSchemaVersion: 1,
    rows: encodeStoredPostRows(storedPosts),
  });
  const appended = appendEncodedStoredPostRows(serialized, storedPosts.length, appendedPosts);

  assert.ok(appended);
  const parsed = JSON.parse(appended);
  assert.deepEqual(normalizeStoredPostRows(parsed.rows), [...storedPosts, ...appendedPosts]);
});

test("破損した固定順配列は復元しない", () => {
  const rows = encodeStoredPostRows([createPost(1)]);

  assert.equal(normalizeStoredPostRows(rows, 2), undefined);
  assert.equal(normalizeStoredPostRows([rows[0].slice(0, 14)], 3), undefined);
  assert.equal(normalizeStoredPostRows([rows[0].slice(0, 16)], 4), undefined);
  assert.equal(normalizeStoredPostRows([[...rows[0].slice(0, 13)]]), undefined);
  assert.equal(normalizeStoredPostRows([[...rows[0].slice(0, 10), 2, ...rows[0].slice(11)]]), undefined);
  assert.equal(normalizeStoredPostRows([[...rows[0].slice(0, 12), [0], rows[0][13]]]), undefined);
  assert.equal(normalizeStoredPostRows([[...rows[0].slice(0, 14), [1], rows[0][15]]]), undefined);
  assert.equal(normalizeStoredPostRows([[...rows[0].slice(0, 16), 3]]), undefined);
});

test("復元時は一致するヘッダー幅だけを共有し、旧ヒントは復活させない", () => {
  const rows = encodeStoredPostRows([1, 2, 3].map(createPost));
  rows[2][14][6]++;
  const posts = normalizeStoredPostRows(rows);
  assert.equal(posts[0].headerLayoutHint, posts[1].headerLayoutHint);
  assert.notEqual(posts[1].headerLayoutHint, posts[2].headerLayoutHint);
  assert.equal(normalizeStoredPostRows(rows, 4, false)[1].headerLayoutHint, undefined);
});
