/** プロジェクト内の依存は実装をたどり、指定したOS・通信境界だけを置換して実行する。 */
import * as buffer from "node:buffer";
import { existsSync } from "node:fs";
import { loadTypeScriptModule } from "./loadTypeScriptModule.mjs";

/** 1回の呼び出し内でモジュール状態を共有する、独立した実行環境を作る。 */
export function loadProjectModule(entry, overrides = {}, globals = {}) {
  overrides = { buffer, ...overrides };
  const root = new URL("../../src/", import.meta.url);
  const cache = new Map();
  const resolve = (name, parent) => {
    const base = name.startsWith("@/")
      ? new URL(name.slice(2), root)
      : name.startsWith(".")
        ? new URL(name, parent)
        : null;
    if (!base) return null;
    return [base, new URL(`${base.href}.ts`), new URL(`${base.href}.tsx`)].find((url) => existsSync(url));
  };
  const load = (url) => {
    if (cache.has(url.href)) return cache.get(url.href);
    const dependencies = new Proxy(
      {},
      {
        has: (_, name) => Object.hasOwn(overrides, name) || resolve(name, url) !== null,
        get: (_, name) => (Object.hasOwn(overrides, name) ? overrides[name] : load(resolve(name, url))),
      },
    );
    const module = loadTypeScriptModule(url, dependencies, {
      URL,
      TextEncoder,
      TextDecoder,
      Uint8Array,
      ArrayBuffer,
      AbortController,
      DOMException,
      performance,
      setTimeout,
      clearTimeout,
      ...globals,
    });
    cache.set(url.href, module);
    return module;
  };
  return load(entry);
}
