// Finds HTML built from unescaped values, for html_safety.test.ts. It uses the TypeScript
// type checker, so it can tell a number or a fixed set of CSS class names (safe) from free
// text (unsafe).
//
// Two counts per file, each capped by html_raw_baseline.json:
//   raw         `${...}` values inside an untagged HTML template literal (any template whose
//               text contains a tag, plus templates nested inside one) that are not provably
//               safe. Helpers that return strings are followed: their own templates are
//               scanned, and calling one inside markup counts unless it returns SafeHtml.
//   assignments innerHTML / outerHTML / insertAdjacentHTML writes that do not go through
//               setHtml(el, html`...`). Every write counts, fixed strings included, so a
//               plain grep for innerHTML/outerHTML writes in src/ (minus setHtml itself in
//               html_util.ts) matches this total. Clear an element with el.replaceChildren().
//
// To refresh the baseline after converting sites (counts may only go down):
//   node --import ./tests/unit/register.mjs tests/unit/html_raw_scan.ts --write
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

export interface FileCounts {
  raw: string[];
  assignments: string[];
}

/** Calls whose result is escaped text or a number. */
const SAFE_CALLS = new Set([
  'escapeHtml',
  'escapeXml',
  'esc',
  'escAttr',
  'escapeAttr',
  'fmtNum',
  'Number',
  'parseInt',
  'parseFloat',
  'encodeURIComponent',
  'rawHtml',
  'html',
  // Number and date formatting: digits, signs, separators and month names only.
  'toFixed',
  'toPrecision',
  'toExponential',
  'toISOString',
]);

const HTML_TEXT = /<[a-zA-Z!/]/;

function unwrap(e: ts.Expression): ts.Expression {
  while (
    ts.isParenthesizedExpression(e) ||
    ts.isAsExpression(e) ||
    ts.isNonNullExpression(e) ||
    ts.isSatisfiesExpression(e)
  ) {
    e = e.expression;
  }
  return e;
}

function templateText(t: ts.TemplateExpression | ts.NoSubstitutionTemplateLiteral): string {
  if (ts.isNoSubstitutionTemplateLiteral(t)) return t.text;
  return t.head.text + t.templateSpans.map((s) => s.literal.text).join('');
}

function isTagged(t: ts.Node): boolean {
  return ts.isTaggedTemplateExpression(t.parent);
}

/** True when every value of `type` is a number, boolean, nullish, SafeHtml or a markup-free string literal. */
function typeIsSafe(checker: ts.TypeChecker, type: ts.Type): boolean {
  if (type.isUnion()) return type.types.every((t) => typeIsSafe(checker, t));
  const f = type.flags;
  if (
    f &
    (ts.TypeFlags.NumberLike |
      ts.TypeFlags.BooleanLike |
      ts.TypeFlags.BigIntLike |
      ts.TypeFlags.Undefined |
      ts.TypeFlags.Null |
      ts.TypeFlags.Void |
      ts.TypeFlags.Never)
  ) {
    return true;
  }
  if (type.isStringLiteral()) return !/[<>&"'`]/.test(type.value);
  if (f & ts.TypeFlags.EnumLiteral) return true;
  const sym = type.getSymbol();
  return sym?.getName() === 'SafeHtml';
}

class Scanner {
  readonly raw: string[] = [];
  private readonly seen = new Set<ts.Node>();
  private readonly checker: ts.TypeChecker;
  private readonly sf: ts.SourceFile;

  constructor(checker: ts.TypeChecker, sf: ts.SourceFile) {
    this.checker = checker;
    this.sf = sf;
  }

  private show(e: ts.Node): string {
    return e.getText(this.sf).replace(/\s+/g, ' ').slice(0, 100);
  }

  /** Scans an untagged template in an HTML context. */
  scanTemplate(t: ts.TemplateExpression | ts.NoSubstitutionTemplateLiteral): void {
    if (this.seen.has(t)) return;
    this.seen.add(t);
    if (ts.isNoSubstitutionTemplateLiteral(t)) return;
    for (const span of t.templateSpans) {
      if (!this.isSafe(span.expression)) this.raw.push(this.show(span.expression));
    }
  }

  /** True when `expr`, placed in markup, cannot inject markup. Nested templates are queued. */
  isSafe(expr: ts.Expression): boolean {
    const e = unwrap(expr);
    if (ts.isTemplateExpression(e) || ts.isNoSubstitutionTemplateLiteral(e)) {
      if (e.getSourceFile() === this.sf && this.args.size === 0) {
        this.scanTemplate(e);
        return true;
      }
      // HTML-looking templates are counted where they are written. Any other one (in another
      // module, or reached while following a call with bound arguments) must be safe here.
      if (ts.isNoSubstitutionTemplateLiteral(e) || HTML_TEXT.test(templateText(e))) return true;
      return e.templateSpans.every((sp) => this.isSafe(sp.expression));
    }
    if (ts.isTaggedTemplateExpression(e)) {
      return ts.isIdentifier(e.tag) && e.tag.text === 'html';
    }
    // Literals are written in the code, not taken from data.
    if (ts.isStringLiteral(e)) return true;
    if (ts.isNumericLiteral(e)) return true;
    if (ts.isConditionalExpression(e)) {
      const a = this.isSafe(e.whenTrue);
      const b = this.isSafe(e.whenFalse);
      return a && b;
    }
    if (
      ts.isBinaryExpression(e) &&
      [
        ts.SyntaxKind.BarBarToken,
        ts.SyntaxKind.QuestionQuestionToken,
        ts.SyntaxKind.AmpersandAmpersandToken,
        ts.SyntaxKind.PlusToken,
      ].includes(e.operatorToken.kind)
    ) {
      const a = this.isSafe(e.left);
      const b = this.isSafe(e.right);
      return a && b;
    }
    // A const is as safe as its initializer; templates in it are scanned where they are written.
    if (ts.isIdentifier(e)) {
      // A parameter of a function being followed is as safe as the argument passed to it.
      const decl = this.declarationOf(e);
      if (decl && ts.isParameter(decl) && this.args.has(decl)) return this.args.get(decl)!();
      const init = this.constInitializer(e);
      if (init && this.enter(init)) {
        try {
          return this.isSafe(init);
        } finally {
          this.active.delete(init);
        }
      }
    }
    if (ts.isCallExpression(e)) {
      const callee = unwrap(e.expression);
      // A call to a function in this codebase is as safe as every value it returns.
      const fnReturns = this.functionReturns(callee);
      if (fnReturns) {
        const fn = fnReturns.fn;
        if (this.active.has(fn)) return true; // recursion: the other returns decide
        this.active.add(fn);
        const params = (fn as ts.SignatureDeclaration).parameters;
        const bound: ts.ParameterDeclaration[] = [];
        params.forEach((pd, i) => {
          const arg = e.arguments[i];
          if (!arg || pd.dotDotDotToken || !ts.isIdentifier(pd.name)) return;
          const self = this;
          this.args.set(pd, () => self.isSafe(arg));
          bound.push(pd);
        });
        try {
          if (fnReturns.results.map((r) => this.isSafe(r)).every(Boolean)) return true;
        } finally {
          this.active.delete(fn);
          for (const pd of bound) this.args.delete(pd);
        }
      }
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.text
          : '';
      if (SAFE_CALLS.has(name)) return true;
      if (ts.isPropertyAccessExpression(callee) && /^Math$/.test(callee.expression.getText())) return true;
      // `xs.join(sep)` over an array of safe values (numbers, SafeHtml, fixed strings).
      if (name === 'join' && ts.isPropertyAccessExpression(callee)) {
        const arr = this.checker.getTypeAtLocation(callee.expression);
        const elem = this.checker.isArrayType(arr) ? this.checker.getTypeArguments(arr as ts.TypeReference)[0] : undefined;
        if (elem && typeIsSafe(this.checker, elem) && e.arguments.every((a) => this.isSafe(a))) return true;
      }
      // `.map(cb).join(sep)` is safe when every value cb returns is safe.
      if (name === 'join' && ts.isPropertyAccessExpression(callee)) {
        const inner = unwrap(callee.expression);
        if (ts.isCallExpression(inner)) {
          const ic = unwrap(inner.expression);
          if (ts.isPropertyAccessExpression(ic) && ic.name.text === 'map' && inner.arguments[0]) {
            const results = this.returnedExpressions(inner.arguments[0]);
            if (results) {
              const all = results.map((r) => this.isSafe(r));
              const sepOk = e.arguments.every((a) => this.isSafe(a));
              return all.every(Boolean) && sepOk;
            }
          }
        }
      }
    }
    return typeIsSafe(this.checker, this.checker.getTypeAtLocation(e));
  }

  private readonly active = new Set<ts.Node>();
  /** Parameters bound to the call arguments while a called function's returns are checked. */
  private readonly args = new Map<ts.ParameterDeclaration, () => boolean>();

  private enter(n: ts.Node): boolean {
    if (this.active.has(n)) return false;
    this.active.add(n);
    return true;
  }

  private declarationOf(id: ts.Expression): ts.Declaration | undefined {
    let sym = this.checker.getSymbolAtLocation(id);
    if (sym && sym.flags & ts.SymbolFlags.Alias) sym = this.checker.getAliasedSymbol(sym);
    return sym?.valueDeclaration;
  }

  /** The initializer of a `const` the identifier names, if it has one. */
  private constInitializer(id: ts.Identifier): ts.Expression | undefined {
    const d = this.declarationOf(id);
    if (!d || !ts.isVariableDeclaration(d) || !d.initializer) return undefined;
    if (!(ts.getCombinedNodeFlags(d) & ts.NodeFlags.Const)) return undefined;
    if (!ts.isIdentifier(d.name)) return undefined;
    return d.initializer;
  }

  /** The values a named function returns (declaration or const arrow), or null. */
  private functionReturns(callee: ts.Expression): { fn: ts.Node; results: ts.Expression[] } | null {
    if (!ts.isIdentifier(callee)) return null;
    const d = this.declarationOf(callee);
    if (!d) return null;
    let fn: ts.Node | undefined;
    if (ts.isFunctionDeclaration(d) && d.body) fn = d;
    else if (ts.isVariableDeclaration(d) && d.initializer && ts.getCombinedNodeFlags(d) & ts.NodeFlags.Const) {
      const init = unwrap(d.initializer);
      if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) fn = init;
    }
    if (!fn) return null;
    const results = this.returnedExpressions(fn as ts.FunctionLikeDeclaration as ts.Expression, true);
    if (!results || results.length === 0) return null;
    return { fn, results };
  }

  /** The expressions a callback returns, or null when it is not an inline function. */
  private returnedExpressions(fn: ts.Expression, allowDeclaration = false): ts.Expression[] | null {
    const f = unwrap(fn) as ts.Node;
    const isFn =
      ts.isArrowFunction(f) || ts.isFunctionExpression(f) || (allowDeclaration && ts.isFunctionDeclaration(f));
    if (!isFn || !f.body) return null;
    if (!ts.isBlock(f.body)) return [f.body];
    const out: ts.Expression[] = [];
    const visit = (n: ts.Node): void => {
      if (ts.isFunctionLike(n)) return;
      if (ts.isReturnStatement(n) && n.expression) out.push(n.expression);
      ts.forEachChild(n, visit);
    };
    ts.forEachChild(f.body, visit);
    return out;
  }
}

function isMarkupSink(n: ts.Node): ts.Expression | null {
  if (
    ts.isBinaryExpression(n) &&
    (n.operatorToken.kind === ts.SyntaxKind.EqualsToken ||
      n.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken) &&
    ts.isPropertyAccessExpression(n.left) &&
    (n.left.name.text === 'innerHTML' || n.left.name.text === 'outerHTML')
  ) {
    return n.right;
  }
  if (
    ts.isCallExpression(n) &&
    ts.isPropertyAccessExpression(n.expression) &&
    n.expression.name.text === 'insertAdjacentHTML' &&
    n.arguments[1]
  ) {
    return n.arguments[1];
  }
  return null;
}

function scanFile(checker: ts.TypeChecker, sf: ts.SourceFile): FileCounts {
  const scanner = new Scanner(checker, sf);
  const assignments: string[] = [];
  const visit = (n: ts.Node): void => {
    if ((ts.isTemplateExpression(n) || ts.isNoSubstitutionTemplateLiteral(n)) && !isTagged(n)) {
      if (HTML_TEXT.test(templateText(n))) scanner.scanTemplate(n);
    }
    if (isMarkupSink(n)) {
      assignments.push(n.getText(sf).replace(/\s+/g, ' ').slice(0, 100));
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return { raw: scanner.raw, assignments };
}

const programs = new Map<string, { files: string[]; program: ts.Program }>();

/** One type-checked program over every module in `srcDir`, shared by the scans below. */
function sourceProgram(srcDir: string): { files: string[]; program: ts.Program } {
  let p = programs.get(srcDir);
  if (!p) {
    const files = readdirSync(srcDir)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts'))
      .map((f) => join(srcDir, f));
    const program = ts.createProgram(files, {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      allowImportingTsExtensions: true,
    });
    p = { files, program };
    programs.set(srcDir, p);
  }
  return p;
}

/** Scans every module in `srcDir` (html_util.ts, which implements setHtml, is skipped). */
export function scanSources(srcDir: string): Map<string, FileCounts> {
  const { files, program } = sourceProgram(srcDir);
  const checker = program.getTypeChecker();
  const out = new Map<string, FileCounts>();
  for (const file of files) {
    const name = file.slice(srcDir.length + 1);
    if (name === 'html_util.ts') continue;
    const sf = program.getSourceFile(file);
    if (sf) out.set(name, scanFile(checker, sf));
  }
  return out;
}

/**
 * html`` drops `true`/`false` (so `${cond && html`...`}` works), which silently empties an
 * attribute such as aria-pressed="${on}". Lists boolean values placed inside an attribute value.
 */
export function booleanAttributeValues(srcDir: string): string[] {
  const { files, program } = sourceProgram(srcDir);
  const checker = program.getTypeChecker();
  const out: string[] = [];
  for (const file of files) {
    const sf = program.getSourceFile(file)!;
    const visit = (n: ts.Node): void => {
      if (ts.isTaggedTemplateExpression(n) && ts.isIdentifier(n.tag) && n.tag.text === 'html' && ts.isTemplateExpression(n.template)) {
        let before = n.template.head.text;
        for (const span of n.template.templateSpans) {
          if (/=\s*["'][^"']*$/.test(before)) {
            const type = checker.getTypeAtLocation(span.expression);
            const flags = type.flags;
            const isBool =
              flags & ts.TypeFlags.BooleanLike ||
              (type.isUnion() && type.types.every((t) => t.flags & (ts.TypeFlags.BooleanLike | ts.TypeFlags.Undefined | ts.TypeFlags.Null)));
            if (isBool) {
              const { line } = sf.getLineAndCharacterOfPosition(span.expression.getStart(sf));
              out.push(`${file.slice(srcDir.length + 1)}:${line + 1} ${span.expression.getText(sf).slice(0, 80)}`);
            }
          }
          before = span.literal.text;
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return out;
}

/** Scans one snippet of TypeScript (for the scanner's own tests). */
export function scanSnippet(code: string): FileCounts {
  const name = '/snippet.ts';
  const host = ts.createCompilerHost({ strict: true, noEmit: true, lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'] });
  const orig = host.getSourceFile.bind(host);
  host.getSourceFile = (f, lang) =>
    f === name ? ts.createSourceFile(f, code, lang, true) : orig(f, lang);
  host.fileExists = ((orig2) => (f: string) => f === name || orig2(f))(host.fileExists.bind(host));
  const program = ts.createProgram([name], { strict: true, noEmit: true, lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'] }, host);
  return scanFile(program.getTypeChecker(), program.getSourceFile(name)!);
}

if (process.argv.includes('--write')) {
  const results = scanSources(join(import.meta.dirname, '../../src'));
  const raw: Record<string, number> = {};
  const assignments: Record<string, number> = {};
  for (const [f, c] of [...results.entries()].sort()) {
    if (c.raw.length) raw[f] = c.raw.length;
    if (c.assignments.length) assignments[f] = c.assignments.length;
  }
  writeFileSync(
    join(import.meta.dirname, 'html_raw_baseline.json'),
    JSON.stringify({ raw, assignments }, null, 2) + '\n'
  );
  const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
  console.log(`raw interpolations: ${sum(raw)} in ${Object.keys(raw).length} files`);
  console.log(`raw innerHTML writes: ${sum(assignments)} in ${Object.keys(assignments).length} files`);
}
