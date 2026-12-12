/** モジュール全体を実行し、OS・React等の外部境界だけをテスト用依存へ差し替える。 */
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

export function loadTypeScriptModule(url, dependencies, globals = {}) {
  const { outputText } = ts.transpileModule(readFileSync(url, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    fileName: url.pathname,
  });
  const exports = {};
  runInNewContext(
    outputText,
    {
      exports,
      require(name) {
        if (!(name in dependencies)) throw new Error(`未指定の外部依存: ${name}`);
        return dependencies[name];
      },
      ...globals,
    },
    { filename: url.pathname },
  );
  return exports;
}
