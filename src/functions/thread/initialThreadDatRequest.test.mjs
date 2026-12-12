import assert from "node:assert/strict";
import test from "node:test";
import { startInitialThreadDatRequest } from "./initialThreadDatRequest.ts";
import { runThreadDatUpdateExclusive as exclusive } from "./threadDatUpdateCoordinator.ts";

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));

test("画面接続前に一度だけ取得を開始し、最初と最新の途中本文を引き継ぐ", async () => {
  let count = 0;
  let notify;
  const download = deferred();
  const request = startInitialThreadDatRequest("initial-one", exclusive, (_signal, preview) => {
    count += 1;
    notify = preview;
    return download.promise;
  });
  assert.equal(count, 1);
  notify("first");
  notify("middle");
  notify("latest");
  const seen = [];
  const signal = new AbortController().signal;
  const claim = request.claim(signal, (text) => seen.push(text));
  assert.deepEqual(seen, ["first", "latest"]);
  assert.equal(
    request.claim(signal, () => {}),
    null,
  );
  const used = claim.run(async () => {
    assert.equal(await claim.result, "full");
    return 42;
  });
  notify("after-claim");
  download.resolve("full");
  assert.equal(await used, 42);
  assert.equal(count, 1);
  assert.deepEqual(seen, ["first", "latest", "after-claim"]);
  await assert.rejects(claim.run(async () => 0));
});

test("画面から途中通知を保留し、描画後の新しい通知と全文を受け取る", async () => {
  let notify;
  const download = deferred();
  const request = startInitialThreadDatRequest("initial-stop-previews", exclusive, (_signal, preview) => {
    notify = preview;
    return download.promise;
  });
  notify("first");
  notify("latest");
  const seen = [];
  let rendered = false;
  const canResume = () => rendered;
  const claim = request.claim(new AbortController().signal, (text) => {
    seen.push(text);
    return text === "first" ? canResume : undefined;
  });
  assert.equal(notify("before-render"), canResume);
  assert.deepEqual(seen, ["first"]);
  rendered = true;
  assert.equal(notify("after-render"), undefined);
  assert.deepEqual(seen, ["first", "after-render"]);
  download.resolve("full");
  assert.equal(await claim.run(async () => claim.result), "full");
});

test("引き継ぎ前とキャッシュ保存完了前は、同じURLの後続更新を開始しない", async () => {
  const saved = deferred();
  const request = startInitialThreadDatRequest("initial-lock", exclusive, async () => "body");
  let nextStarted = false;
  const next = exclusive("initial-lock", "foreground", async () => {
    nextStarted = true;
  });
  await tick();
  assert.equal(nextStarted, false);
  const claim = request.claim(new AbortController().signal, () => {});
  await claim.run(async (_signal, holdUntil) => {
    holdUntil(saved.promise);
    return claim.result;
  });
  assert.equal(nextStarted, false);
  saved.resolve();
  await next;
  assert.equal(nextStarted, true);
});

test("既存のバックグラウンド取得を中断し、その終了後に開始する", async () => {
  const stopped = deferred();
  let began = false;
  const background = exclusive("initial-bg", "background", async (signal) => {
    signal.addEventListener("abort", () => stopped.resolve());
    await stopped.promise;
  });
  const request = startInitialThreadDatRequest("initial-bg", exclusive, async () => {
    began = true;
    return 1;
  });
  assert.equal(began, false);
  const claim = request.claim(new AbortController().signal, () => {});
  assert.equal(await claim.run(async () => claim.result), 1);
  await background;
  assert.equal(began, true);
});

test("画面が開かないまま中断されても取得と排他権を解放する", async () => {
  let aborted = false;
  const request = startInitialThreadDatRequest(
    "initial-cancel",
    exclusive,
    (signal) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => {
          aborted = true;
          reject(new Error("aborted"));
        });
      }),
  );
  request.cancel();
  request.cancel();
  await exclusive("initial-cancel", "foreground", async () => {});
  assert.equal(aborted, true);
  assert.equal(
    request.claim(new AbortController().signal, () => {}),
    null,
  );
});

test("画面接続後のSignal中断を取得へ伝える", async () => {
  const owner = new AbortController();
  const request = startInitialThreadDatRequest(
    "initial-owner",
    exclusive,
    (signal) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(new Error("owner aborted")));
      }),
  );
  const claim = request.claim(owner.signal, () => {});
  const consumed = claim.run(async () => claim.result);
  owner.abort();
  await assert.rejects(consumed, /owner aborted/);
  await exclusive("initial-owner", "foreground", async () => {});
});

test("キュー待機中に中断した取得は通信を始めず、後続更新を妨げない", async () => {
  const gate = deferred();
  let starts = 0;
  const active = exclusive("initial-queued", "foreground", () => gate.promise);
  const request = startInitialThreadDatRequest("initial-queued", exclusive, async () => {
    starts += 1;
  });
  request.cancel();
  gate.resolve();
  await active;
  await exclusive("initial-queued", "foreground", async () => {});
  assert.equal(starts, 0);
});

test("画面接続の期限切れで未使用の取得を回収する", async () => {
  let aborted = false;
  const request = startInitialThreadDatRequest(
    "initial-timeout",
    exclusive,
    (signal) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => {
          aborted = true;
          reject(new Error("expired"));
        });
      }),
    5,
  );
  await exclusive("initial-timeout", "foreground", async () => {});
  assert.equal(aborted, true);
  assert.equal(
    request.claim(new AbortController().signal, () => {}),
    null,
  );
});

test("先行取得が失敗しても画面に同じ失敗を返し、二重に取り直さない", async () => {
  let starts = 0;
  const request = startInitialThreadDatRequest("initial-error", exclusive, async () => {
    starts += 1;
    throw new Error("network");
  });
  await tick();
  const claim = request.claim(new AbortController().signal, () => {});
  await assert.rejects(
    claim.run(async () => claim.result),
    /network/,
  );
  assert.equal(starts, 1);
  await exclusive("initial-error", "foreground", async () => {});
});

test("引き継ぎ後にキュー内で中断しても、取得の失敗は画面側で処理できる", async () => {
  const gate = deferred();
  const active = exclusive("initial-claimed-queued", "foreground", () => gate.promise);
  const owner = new AbortController();
  let starts = 0;
  const request = startInitialThreadDatRequest("initial-claimed-queued", exclusive, async () => {
    starts += 1;
    return 1;
  });
  const claim = request.claim(owner.signal, () => {});
  const consumed = claim.run(async () => {
    try {
      return await claim.result;
    } catch {
      return null;
    }
  });
  owner.abort();
  gate.resolve();
  await active;
  assert.equal(await consumed, null);
  assert.equal(starts, 0);
});

test("中断済みの画面へ引き渡そうとした取得は待ち時間を残さない", async () => {
  const owner = new AbortController();
  owner.abort();
  const request = startInitialThreadDatRequest("initial-preaborted", exclusive, async () => "unused");
  assert.equal(
    request.claim(owner.signal, () => {}),
    null,
  );
  await exclusive("initial-preaborted", "foreground", async () => {});
});

test("取得開始が同期例外でも、画面側のエラー処理へ引き渡す", async () => {
  const request = startInitialThreadDatRequest("initial-sync-error", exclusive, () => {
    throw new Error("sync failure");
  });
  const claim = request.claim(new AbortController().signal, () => {});
  assert.equal(
    await claim.run(async () => {
      try {
        return await claim.result;
      } catch {
        return null;
      }
    }),
    null,
  );
});
