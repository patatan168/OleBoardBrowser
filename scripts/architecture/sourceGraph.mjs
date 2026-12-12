/** 実行時importの循環と、データ処理から画面部品への逆依存をプラットフォーム別に検出する。 */
import path from "node:path";
import ts from "typescript";

const PLATFORMS = ["android", "ios", "web"];

/** 静的import・再export・文字列による遅延importを、同じモジュール参照として収集する。 */
function moduleReferences(code, fileName) {
  const ast = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true);
  const references = new Set();
  const visit = (node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    )
      references.add(node.moduleSpecifier.text);
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require")) &&
      node.arguments.length &&
      ts.isStringLiteral(node.arguments[0])
    )
      references.add(node.arguments[0].text);
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal))
      references.add(node.argument.literal.text);
    ts.forEachChild(node, visit);
  };
  visit(ast);
  return [...references];
}

/** TS・TSXの各拡張子でplatform→native→共通の順にローカル参照を解決する。 */
function resolveReference(name, parent, platform, files) {
  const base = name.startsWith("@/")
    ? `src/${name.slice(2)}`
    : name.startsWith(".")
      ? path.posix.normalize(path.posix.join(path.posix.dirname(parent), name))
      : null;
  if (!base) return null;
  const qualifiers = platform === "web" ? ["web", ""] : [platform, "native", ""];
  const endings = ["ts", "tsx"].flatMap((extension) => qualifiers.map((q) => `${q ? `.${q}` : ""}.${extension}`));
  return (
    [base, ...endings.map((suffix) => base + suffix), ...endings.map((suffix) => `${base}/index${suffix}`)].find(
      (candidate) => files.has(candidate),
    ) ?? null
  );
}

/** 循環を強連結成分ごとに返し、単なる共有依存や型だけの相互参照を循環と混同しない。 */
function findCycles(graph) {
  let sequence = 0;
  const ids = new Map(),
    low = new Map(),
    stack = [],
    active = new Set(),
    cycles = [];
  const visit = (file) => {
    ids.set(file, sequence);
    low.set(file, sequence++);
    stack.push(file);
    active.add(file);
    for (const dep of graph.get(file) ?? []) {
      if (!ids.has(dep)) {
        visit(dep);
        low.set(file, Math.min(low.get(file), low.get(dep)));
      } else if (active.has(dep)) low.set(file, Math.min(low.get(file), ids.get(dep)));
    }
    if (low.get(file) !== ids.get(file)) return;
    const group = [];
    let item;
    do {
      item = stack.pop();
      active.delete(item);
      group.push(item);
    } while (item !== file);
    if (group.length > 1 || graph.get(file)?.includes(file)) cycles.push(group.sort());
  };
  for (const file of graph.keys()) if (!ids.has(file)) visit(file);
  return cycles;
}

/** 対象platformで実行可能なファイルだけを入口にする。 */
function availableFor(file, platform) {
  const qualifier = file.match(/\.(android|ios|native|web)\.tsx?$/u)?.[1];
  return !qualifier || qualifier === platform || (qualifier === "native" && platform !== "web");
}

/**
 * srcからの相対パスとソースを受け取り、型を除いた循環と、型も含むレイヤー違反を返す。
 * 外部パッケージ・画像・JSON資産は対象外。型の検証と実際のプラットフォーム解決はビルドでも行う。
 */
export function analyzeSourceArchitecture(sources) {
  const files = new Map([...sources].map(([file, source]) => [file.replaceAll("\\", "/"), source]));
  const parsed = new Map(
    [...files].map(([file, source]) => {
      const runtime = ts.transpileModule(source, {
        fileName: file,
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.Preserve },
      }).outputText;
      return [file, { all: moduleReferences(source, file), runtime: moduleReferences(runtime, file) }];
    }),
  );
  return PLATFORMS.map((platform) => {
    const graph = new Map(),
      layerViolations = [];
    for (const [file, refs] of parsed) {
      if (!availableFor(file, platform)) continue;
      const resolve = (name) => resolveReference(name, file, platform, files);
      graph.set(file, refs.runtime.map(resolve).filter(Boolean));
      if (file.startsWith("src/functions/"))
        for (const target of refs.all.map(resolve).filter(Boolean)) {
          if (target.startsWith("src/components/") || target.startsWith("src/app/"))
            layerViolations.push({ from: file, to: target });
        }
    }
    return { platform, files: graph.size, cycles: findCycles(graph), layerViolations };
  });
}
