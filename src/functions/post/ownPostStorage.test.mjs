/** DATの更新を繰り返した場合の自分レス保存と同時操作を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as queues from "../common/serialTaskQueue.ts";
import * as matcher from "./ownPostMatcher.ts";

function fixture() {
  const url = "https://example.test/thread/";
  const hashKey = `own-post-hashes-v2:${encodeURIComponent(url)}`;
  const candidatePrefix = "candidates:";
  const candidateKey = candidatePrefix + encodeURIComponent(url);
  const hashes = new Map([[hashKey, '["existing"]']]);
  const candidates = new Map();
  const writes = [];
  const api = loadTypeScriptModule(new URL("./ownPostStorage.ts", import.meta.url), {
    "@react-native-async-storage/async-storage": {
      getItem: async (key) => hashes.get(key) ?? null,
      setItem: async (key, value) => {
        writes.push(key);
        hashes.set(key, value);
      },
      removeItem: async (key) => {
        writes.push(key);
        hashes.delete(key);
      },
    },
    "./ownPostMatcher": matcher,
    "../common/serialTaskQueue.ts": queues,
    "./privatePostStorage": {
      OWN_POST_CANDIDATES_PREFIX: candidatePrefix,
      loadPrivatePostValue: async (key) => candidates.get(key) ?? null,
      savePrivatePostValue: async (key, value) => {
        writes.push(key);
        candidates.set(key, value);
      },
      deletePrivatePostValue: async (key) => {
        writes.push(key);
        candidates.delete(key);
      },
    },
  });
  return { api, candidateKey, candidates, hashKey, hashes, url, writes };
}

test("変更のない自分レス照合では確定値も暗号化対象も書き直さない", async () => {
  const { api, candidateKey, candidates, url, writes } = fixture();
  const now = Date.now();
  candidates.set(
    candidateKey,
    JSON.stringify([
      { name: "", mail: "", body: "pending", baselineResponseCount: 1, startedAt: now, completedAt: now },
    ]),
  );
  assert.deepEqual([...(await api.resolveOwnPostHashes(url, []))], ["existing"]);
  assert.deepEqual(writes, []);
});

test("期限切れだけを削除し、競合する同一スレッドの手動登録を取りこぼさない", async () => {
  const { api, candidateKey, candidates, hashKey, url, writes } = fixture();
  candidates.set(
    candidateKey,
    JSON.stringify([{ name: "", mail: "", body: "expired", baselineResponseCount: 1, startedAt: 1, completedAt: 1 }]),
  );
  const resolve = api.resolveOwnPostHashes(url, []);
  const mark = api.setOwnPostMarked(` ${url} `, "new", true);
  assert.deepEqual([...(await resolve)], ["existing"]);
  assert.deepEqual([...(await mark)], ["existing", "new"]);
  assert.deepEqual(writes, [candidateKey, hashKey]);
});
