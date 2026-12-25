// [OP-176] Finds query-schema keys a route validates and never reads.
//
// Used by query-params-read-after-parse.test.ts. It works on the TypeScript
// syntax tree, not on words: for every call `X.parse(...)`, `X.safeParse(...)`
// or `parseQueryParams(X, ...)` in a route, where `X` is a `...QuerySchema`
// imported from `@grc/shared`, it follows the parse result and records which
// properties are actually taken from it:
//
//   const { a, b } = X.parse(...)            -> a, b
//   const q = X.parse(...); q.a              -> a
//   const r = X.safeParse(...); r.data.a     -> a
//   const { a } = r.data                     -> a
//   const d = r.data; d.a                    -> a (followed once more)
//   X.parse(...).a                           -> a
//
// A parse result (or its `data`) that is handed on whole — as an argument,
// in a spread, returned, indexed dynamically, or destructured with a rest
// element — counts as reading every key: the guard cannot see what the
// receiver does with it, so it stays silent rather than guess. A parse call
// whose result is discarded reads nothing.
//
// Limits, stated so nobody relies on more: only schemas imported from
// `@grc/shared` are checked (schemas defined inside a route file are not),
// and only in route files that mention `searchParams`. Uses of a variable are
// matched by name inside the function that declares it, so a shadowing
// variable of the same name in a nested function also counts as a read.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

export function routeFiles(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) routeFiles(p, out);
    else if (e.name === "route.ts") out.push(p);
  }
  return out;
}

/** The object shape behind a schema, through pipes, defaults and effects. */
function shapeOf(schema: unknown): Record<string, unknown> | null {
  let cur = schema as
    | {
        shape?: Record<string, unknown>;
        _def?: { in?: unknown; innerType?: unknown; schema?: unknown };
      }
    | null
    | undefined;
  for (let i = 0; i < 5 && cur; i++) {
    if (cur.shape && typeof cur.shape === "object") return cur.shape;
    cur = (cur._def?.in ?? cur._def?.innerType ?? cur._def?.schema ?? null) as
      typeof cur | null;
  }
  return null;
}

type Reads = { all: boolean; keys: Set<string> };

function enclosingFunction(node: ts.Node): ts.Node {
  let cur: ts.Node | undefined = node.parent;
  while (cur) {
    if (ts.isFunctionLike(cur) || ts.isSourceFile(cur)) return cur;
    cur = cur.parent;
  }
  return node.getSourceFile();
}

function bindingKeys(pattern: ts.ObjectBindingPattern, reads: Reads): void {
  for (const el of pattern.elements) {
    if (el.dotDotDotToken) {
      reads.all = true;
      continue;
    }
    const prop = el.propertyName ?? el.name;
    if (ts.isIdentifier(prop) || ts.isStringLiteral(prop)) {
      reads.keys.add(prop.text);
    } else {
      reads.all = true;
    }
  }
}

/**
 * `node` evaluates to the parsed data object. Record what is read from it.
 * `depth` bounds how often an alias (`const d = r.data`) is followed.
 */
function readsOfValue(node: ts.Expression, reads: Reads, depth: number): void {
  const parent = node.parent;
  if (ts.isParenthesizedExpression(parent) || ts.isNonNullExpression(parent)) {
    readsOfValue(parent, reads, depth);
    return;
  }
  if (ts.isAsExpression(parent) || ts.isSatisfiesExpression(parent)) {
    readsOfValue(parent, reads, depth);
    return;
  }
  if (
    (ts.isPropertyAccessExpression(parent) ||
      ts.isPropertyAccessChain(parent)) &&
    parent.expression === node
  ) {
    reads.keys.add(parent.name.text);
    return;
  }
  if (ts.isVariableDeclaration(parent) && parent.initializer === node) {
    if (ts.isObjectBindingPattern(parent.name)) {
      bindingKeys(parent.name, reads);
      return;
    }
    if (ts.isIdentifier(parent.name) && depth > 0) {
      readsOfIdentifier(parent.name, "value", reads, depth - 1);
      return;
    }
  }
  if (ts.isExpressionStatement(parent)) return;
  // Handed on whole: argument, spread, return, element access, ...
  reads.all = true;
}

/**
 * Every use of the variable `decl` inside its function. `kind` says whether
 * the variable holds the data itself (`parse`) or a result with `.data`
 * (`safeParse`, `parseQueryParams`).
 */
function readsOfIdentifier(
  decl: ts.Identifier,
  kind: "value" | "result",
  reads: Reads,
  depth: number,
): void {
  const scope = enclosingFunction(decl);
  const visit = (n: ts.Node): void => {
    if (ts.isIdentifier(n) && n !== decl && n.text === decl.text) {
      const parent = n.parent;
      // A property NAME that happens to equal the variable name.
      if (
        (ts.isPropertyAccessExpression(parent) && parent.name === n) ||
        (ts.isPropertyAssignment(parent) && parent.name === n) ||
        (ts.isBindingElement(parent) && parent.propertyName === n)
      ) {
        return;
      }
      if (kind === "value") {
        readsOfValue(n, reads, depth);
      } else if (
        ts.isPropertyAccessExpression(parent) &&
        parent.expression === n
      ) {
        if (parent.name.text === "data") readsOfValue(parent, reads, depth);
        // `.success`, `.ok`, `.error` say nothing about the keys.
      } else if (
        ts.isVariableDeclaration(parent) &&
        ts.isObjectBindingPattern(parent.name)
      ) {
        for (const el of parent.name.elements) {
          const prop = el.propertyName ?? el.name;
          if (ts.isIdentifier(prop) && prop.text === "data") {
            if (ts.isObjectBindingPattern(el.name)) bindingKeys(el.name, reads);
            else reads.all = true;
          }
        }
      } else {
        reads.all = true;
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(scope);
}

function readsOfCall(call: ts.CallExpression, kind: "value" | "result"): Reads {
  const reads: Reads = { all: false, keys: new Set() };
  const parent = call.parent;
  if (ts.isVariableDeclaration(parent) && parent.initializer === call) {
    if (ts.isIdentifier(parent.name)) {
      readsOfIdentifier(parent.name, kind, reads, 2);
    } else if (ts.isObjectBindingPattern(parent.name)) {
      if (kind === "value") bindingKeys(parent.name, reads);
      else reads.all = true;
    } else {
      reads.all = true;
    }
    return reads;
  }
  if (kind === "value") readsOfValue(call, reads, 2);
  else reads.all = true;
  return reads;
}

/**
 * `<route relative to apiRoot> <schema>.<key>` for every key that is
 * validated and never read.
 */
export function unreadQueryKeys(
  apiRoot: string,
  schemas: Record<string, unknown>,
  files: string[] = routeFiles(apiRoot),
): string[] {
  const found: string[] = [];
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    if (!text.includes("searchParams")) continue;
    const sf = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    );
    const imported = new Set<string>();
    for (const st of sf.statements) {
      if (
        ts.isImportDeclaration(st) &&
        ts.isStringLiteral(st.moduleSpecifier) &&
        st.moduleSpecifier.text === "@grc/shared" &&
        st.importClause?.namedBindings &&
        ts.isNamedImports(st.importClause.namedBindings)
      ) {
        for (const el of st.importClause.namedBindings.elements) {
          if (/QuerySchema$/.test(el.name.text)) imported.add(el.name.text);
        }
      }
    }
    if (imported.size === 0) continue;

    const perSchema = new Map<string, Reads[]>();
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n)) {
        let name: string | null = null;
        let kind: "value" | "result" = "value";
        const callee = n.expression;
        if (
          ts.isPropertyAccessExpression(callee) &&
          ts.isIdentifier(callee.expression) &&
          imported.has(callee.expression.text) &&
          (callee.name.text === "parse" || callee.name.text === "safeParse")
        ) {
          name = callee.expression.text;
          kind = callee.name.text === "parse" ? "value" : "result";
        } else if (
          ts.isIdentifier(callee) &&
          callee.text === "parseQueryParams" &&
          n.arguments[0] &&
          ts.isIdentifier(n.arguments[0]) &&
          imported.has(n.arguments[0].text)
        ) {
          name = n.arguments[0].text;
          kind = "result";
        }
        if (name) {
          const list = perSchema.get(name) ?? [];
          list.push(readsOfCall(n, kind));
          perSchema.set(name, list);
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);

    for (const [name, list] of perSchema) {
      const shape = shapeOf(schemas[name]);
      if (!shape) continue;
      for (const key of Object.keys(shape)) {
        const read = list.some((r) => r.all || r.keys.has(key));
        if (!read) {
          found.push(
            `${path.relative(apiRoot, file).split(path.sep).join("/")} ${name}.${key}`,
          );
        }
      }
    }
  }
  return found.sort();
}
