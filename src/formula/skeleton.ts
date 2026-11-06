import { parse } from "@shaderfrog/glsl-parser";

import { FRAGMENT_HEADER } from "../glsl";
import type { AssignRow, BlockRow, ParseOutcome, ProbeSite, Row, Skeleton } from "./model";
import { TexPrinter, UNKNOWN, isTypeName, nameTex, postfixChain, type Node, type TexEnv } from "./tex";

const PARSE_OPTIONS = { quiet: true, includeLocation: true, stage: "fragment" } as const;

/** 版本上标：浅灰，暗色和亮色主题上都看得清（KaTeX 的颜色不能写 CSS 变量） */
const VERSION_COLOR = "#888888";

/** 这一级能探针的类型。float 用色图，vec3 直接当颜色 */
const PROBE_TYPES = new Set(["float", "vec3"]);

/** 预处理指令：换行续接的算同一条 */
const DIRECTIVE = /^[ \t]*#(?:[^\n\\]|\\[\s\S])*/gm;

/** 着色器头部的 uniform，加上 GLSL 自带的片段着色器变量 */
function builtinVariables(): Map<string, string> {
  const vars = new Map<string, string>([
    ["gl_FragCoord", "vec4"],
    ["gl_FrontFacing", "bool"],
    ["gl_PointCoord", "vec2"],
    ["gl_FragDepth", "float"],
  ]);
  for (const m of FRAGMENT_HEADER.matchAll(/^(?:uniform|in|out)\s+(\w+)\s+(\w+)(\[\d+\])?;/gm)) {
    vars.set(m[2], m[3] ? `${m[1]}[]` : m[1]);
  }
  return vars;
}

const start = (node: Node): number => node.location.start.offset;
/** 节点的 location.end 把后面的空白和注释也算进去了，语句的结束要用分号的开头算 */
const semiEnd = (statement: Node): number => start(statement.semi) + 1;

/**
 * 解析器只认顶层的预处理指令，写在函数里的 #if 整份都解析不了，而且 #define 也不需要它展开。
 * 所以先把所有指令换成等长的空格（保持位置不变），#define 和 #if 块的范围这里自己记。
 */
function blankDirectives(source: string): { text: string; macros: Map<string, string>; conditionals: [number, number][] } {
  const macros = new Map<string, string>();
  const conditionals: [number, number][] = [];
  const open: number[] = [];
  const text = source.replace(DIRECTIVE, (line: string, offset: number) => {
    const m = /^\s*#\s*(\w+)\s*([\s\S]*)$/.exec(line);
    if (m?.[1] === "if" || m?.[1] === "ifdef" || m?.[1] === "ifndef") open.push(offset);
    else if (m?.[1] === "endif") {
      const from = open.pop();
      if (from !== undefined) conditionals.push([from, offset]);
    } else if (m?.[1] === "define") {
      // 带参数的宏不记：调用处的类型不知道
      const def = /^(\w+)(\(?)([\s\S]*)$/.exec(m[2]);
      if (def && !def[2]) {
        macros.set(def[1], def[3].replace(/\\\r?\n/g, " ").replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "").trim());
      }
    }
    return line.replace(/[^\r\n]/g, " ");
  });
  return { text, macros, conditionals };
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

const isStepOperator = (op: unknown) => op === "++" || op === "--";

/** a.x++ 的 ++ 在后缀链的最后；返回运算符和被加的东西（a.x），不是 i++ 这种写法时返回 null */
function postfixStep(node: Node): { op: string; target: Node } | null {
  if (node.type !== "postfix") return null;
  const { base, suffixes } = postfixChain(node);
  const op = suffixes[suffixes.length - 1].literal;
  if (!isStepOperator(op)) return null;
  const target = suffixes.slice(0, -1).reduce((expression, postfix) => ({ type: "postfix", expression, postfix }), base);
  return { op, target };
}

interface Context {
  depth: number;
  inLoop: boolean;
  /** 语句是不带花括号的 if / else 分支 */
  braceless: boolean;
}

/** 一行公式：版本上标要等全部走完才知道，所以先记下怎么拼 */
type PendingRow = { row: AssignRow; build: (sup: string) => string } | { row: BlockRow; build?: undefined };

class SkeletonBuilder implements TexEnv {
  readonly functions = new Map<string, { ret: string; params: string[] }[]>();
  readonly structs = new Map<string, Map<string, string>>();
  private readonly scopes: Map<string, string>[] = [builtinVariables(), new Map()];
  private readonly printer = new TexPrinter(this);
  private readonly pending: PendingRow[] = [];
  private readonly macroTypes = new Map<string, string>();
  private outParamOk = false;

  constructor(
    private readonly text: string,
    private readonly macros: Map<string, string>,
    private readonly conditionals: [number, number][],
  ) {}

  // ------------------------------------------------------------ 类型环境

  typeName(name: string): string {
    const body = this.macros.get(name);
    return body && isTypeName(body) ? body : name;
  }

  lookup(name: string): string | undefined {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const type = this.scopes[i].get(name);
      if (type) return type;
    }
    return this.macroType(name);
  }

  /** 宏的类型：把宏的内容当表达式解析一次。不是表达式的（比如一段语句）就是不知道 */
  private macroType(name: string): string | undefined {
    const body = this.macros.get(name);
    if (body === undefined) return undefined;
    const known = this.macroTypes.get(name);
    if (known) return known;
    this.macroTypes.set(name, UNKNOWN); // 宏里写到自己时不会死循环
    let type = UNKNOWN;
    try {
      const ast = parse(`void _m(){_x=${body};}`, { quiet: true });
      type = this.printer.expr((ast.program[0] as Node).body.statements[0].expression.right).type;
    } catch {
      // 保持 UNKNOWN
    }
    this.macroTypes.set(name, type);
    return type;
  }

  private declare(name: string, type: string): void {
    this.scopes[this.scopes.length - 1].set(name, type);
  }

  private registerType(spec: Node): void {
    const s = spec.specifier;
    if (s.type !== "struct" || !s.typeName) return;
    const fields = new Map<string, string>();
    for (const member of s.declarations ?? []) {
      const declarator = member.declaration;
      const type = this.printer.specifierType(declarator.specified_type.specifier);
      for (const q of declarator.declarations ?? []) {
        fields.set(q.identifier.identifier, q.quantifier?.length ? `${type}[]` : type);
      }
    }
    this.structs.set(s.typeName.identifier, fields);
  }

  private registerFunction(proto: Node): void {
    const name: string = proto.header.name.identifier;
    const params = (proto.parameters ?? []).map((p: Node) => this.printer.specifierType(p.specifier));
    const list = this.functions.get(name) ?? [];
    list.push({ ret: this.printer.specifierType(proto.header.returnType.specifier), params });
    this.functions.set(name, list);
  }

  private collectGlobals(program: Node[]): void {
    for (const node of program) {
      if (node.type === "function") this.registerFunction(node.prototype);
      else if (node.type === "declaration_statement") {
        const d = node.declaration;
        if (d.type === "function_prototype") this.registerFunction(d);
        else if (d.type === "declarator_list") {
          this.registerType(d.specified_type.specifier);
          const type = this.printer.specifierType(d.specified_type.specifier);
          for (const one of d.declarations ?? []) {
            this.declare(one.identifier.identifier, one.quantifier?.length ? `${type}[]` : type);
          }
        }
      }
    }
  }

  // ------------------------------------------------------------ 一行公式

  private pushBlock(text: string, depth: number, unfolded = false): void {
    this.pending.push({ row: { kind: "block", text, depth, unfolded } });
  }

  private pushAssign(
    name: string,
    range: [number, number],
    context: Context,
    site: ProbeSite | null,
    build: (sup: string) => string,
  ): void {
    const type = this.lookup(name) ?? UNKNOWN;
    const probeable = PROBE_TYPES.has(type);
    const blocked = probeable ? this.blockedReason(range[0], context, site) : null;
    this.pending.push({
      build,
      row: {
        kind: "assign",
        id: 0,
        name,
        version: 0,
        versions: 0,
        tex: "",
        from: range[0],
        to: range[1],
        depth: context.depth,
        probeable,
        site: probeable && !blocked ? site : null,
        blocked,
      },
    });
  }

  private blockedReason(from: number, context: Context, site: ProbeSite | null): string | null {
    if (context.inLoop) return "循环里的变量下一版支持";
    if (!site) return "这条赋值写在条件表达式里，探针不支持";
    if (this.conditionals.some(([a, b]) => a <= from && from <= b)) return "写在 #if 块里，可能根本没编译，探针不支持";
    if (!this.outParamOk) return "mainImage 的第一个参数不是 vec4，探针不知道写到哪里";
    return null;
  }

  /** 赋值的左边：col、col.x、a[i]。sup 是版本上标，写在变量名上 */
  private left(node: Node): { name: string; build: (sup: string) => string } {
    const subs: string[] = [];
    let base = node;
    while (base.type === "group" || base.type === "postfix") {
      if (base.type === "postfix") {
        const chain = postfixChain(base);
        subs.unshift(...chain.suffixes.map((suffix) => this.printer.subscriptOf(suffix)));
        base = chain.base;
      } else base = base.expression;
    }
    if (base.type !== "identifier") {
      const text = this.printer.raw(node).tex;
      return { name: this.text.slice(start(node), node.location.end.offset).trim(), build: () => text };
    }
    const head = nameTex(base.identifier);
    return {
      name: base.identifier,
      build: (sup) => subs.reduce((acc, sub, i) => `${i === 0 ? acc : `{${acc}}`}_{${sub}}`, `${head}${sup}`),
    };
  }

  private assignment(node: Node, range: [number, number], context: Context, site: ProbeSite | null): void {
    const op: string = node.operator.literal;
    const { name, build } = this.left(node.left);
    if (op === "=") {
      const rhs = this.printer.expr(node.right).tex;
      this.pushAssign(name, range, context, site, (sup) => `${build(sup)} = ${rhs}`);
    } else {
      const rhs = this.printer.binary(op.slice(0, -1), node.left, node.right).tex;
      this.pushAssign(name, range, context, site, (sup) => `${build(sup)} \\leftarrow ${rhs}`);
    }
  }

  /** i++ / --i：和 i += 1 一样 */
  private step(target: Node, op: string, range: [number, number], context: Context, site: ProbeSite | null): void {
    const { name, build } = this.left(target);
    const one = { type: "int_constant", token: "1" };
    const rhs = this.printer.binary(op === "++" ? "+" : "-", target, one).tex;
    this.pushAssign(name, range, context, site, (sup) => `${build(sup)} \\leftarrow ${rhs}`);
  }

  /** 在表达式里找赋值。右边先算，所以 x = y = 0 是 y 一行在前，x 一行在后 */
  private collect(node: Node, context: Context, site: ProbeSite | null, range?: [number, number]): void {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) this.collect(item, context, site);
      return;
    }
    if (node.type === "group") {
      this.collect(node.expression, context, site, range);
      return;
    }
    if (node.type === "assignment") {
      this.collect(node.right, context, site);
      this.assignment(node, range ?? this.ownRange(node), context, site);
      return;
    }
    const postfix = postfixStep(node);
    if (postfix) {
      this.step(postfix.target, postfix.op, range ?? this.ownRange(node), context, site);
      return;
    }
    if (node.type === "unary" && isStepOperator(node.operator.literal)) {
      this.step(node.expression, node.operator.literal, range ?? this.ownRange(node), context, site);
      return;
    }
    for (const key of Object.keys(node)) {
      if (key !== "location" && key !== "whitespace") this.collect(node[key], context, site);
    }
  }

  /** 赋值节点自己的范围，去掉 location.end 带上的空白和注释 */
  private ownRange(node: Node): [number, number] {
    const from = start(node);
    const raw = this.text.slice(from, node.location.end.offset);
    return [from, from + raw.trimEnd().length];
  }

  private declarators(list: Node, range: [number, number], context: Context, site: ProbeSite | null): void {
    this.registerType(list.specified_type.specifier);
    const type = this.printer.specifierType(list.specified_type.specifier);
    const count = list.declarations.length;
    list.declarations.forEach((d: Node, i: number) => {
      const name: string = d.identifier.identifier;
      const declared = d.quantifier?.length ? `${type}[]` : type;
      if (!d.initializer) {
        this.declare(name, declared);
        return;
      }
      this.collect(d.initializer, context, site);
      const rhs = this.printer.expr(d.initializer).tex;
      // 变量的作用域从初值后面开始：float x = x; 右边的 x 是外面那个
      this.declare(name, declared);
      // 光标停在类型名或分号上也算这条声明：第一个从语句开头算，最后一个算到分号
      const from = i === 0 ? range[0] : start(d);
      const to = i === count - 1 ? range[1] : this.ownRange(d)[1];
      this.pushAssign(name, [from, to], context, site, (sup) => `${nameTex(name)}${sup} = ${rhs}`);
    });
  }

  // ------------------------------------------------------------ 语句

  private block(statements: Node[], context: Context): void {
    this.scopes.push(new Map());
    for (const statement of statements) this.statement(statement, context);
    this.scopes.pop();
  }

  /** if / 循环的分支：有花括号时就是一个块；没有时也开一层作用域 */
  private branch(body: Node, context: Context): void {
    if (body.type === "compound_statement") this.block(body.statements, { ...context, braceless: false });
    else this.block([body], { ...context, braceless: true });
  }

  /** 普通语句的探针插入点；不带花括号的分支要包一层 */
  private site(statement: Node, context: Context): ProbeSite {
    return { at: semiEnd(statement), wrapFrom: context.braceless ? start(statement) : null };
  }

  private statement(node: Node, context: Context): void {
    switch (node.type) {
      case "compound_statement":
        this.block(node.statements, { ...context, braceless: false });
        return;
      case "declaration_statement":
        if (node.declaration.type === "declarator_list") {
          this.declarators(node.declaration, [start(node), semiEnd(node)], context, this.site(node, context));
        }
        return;
      case "expression_statement":
        if (node.expression) this.collect(node.expression, context, this.site(node, context), [start(node), semiEnd(node)]);
        return;
      case "if_statement":
        this.ifStatement(node, context, "if");
        return;
      case "for_statement":
        this.forStatement(node, context);
        return;
      case "while_statement":
        this.collect(node.condition, { ...context, inLoop: true }, null);
        this.pushBlock(`while ${this.headText(node)}`, context.depth, true);
        this.branch(node.body, { ...context, depth: context.depth + 1, inLoop: true });
        return;
      case "do_statement":
        this.pushBlock(`do … while ${this.headText(node)}`, context.depth, true);
        this.branch(node.body, { ...context, depth: context.depth + 1, inLoop: true });
        this.collect(node.expression, { ...context, inLoop: true }, null);
        return;
      case "switch_statement":
        this.switchStatement(node, context);
        return;
      case "return_statement":
        this.collect(node.expression, context, null);
        return;
      default:
        return;
    }
  }

  /** ( ... ) 这一段源码 */
  private headText(node: Node): string {
    return oneLine(this.text.slice(start(node.lp), start(node.rp) + 1));
  }

  private ifStatement(node: Node, context: Context, keyword: string): void {
    this.collect(node.condition, context, null);
    this.pushBlock(`${keyword} ${this.headText(node)}`, context.depth);
    const inner = { ...context, depth: context.depth + 1 };
    this.branch(node.body, inner);
    const other = node.else?.[1];
    if (!other) return;
    if (other.type === "if_statement") this.ifStatement(other, context, "else if");
    else {
      this.pushBlock("else", context.depth);
      this.branch(other, inner);
    }
  }

  private forStatement(node: Node, context: Context): void {
    this.pushBlock(`for ${this.headText(node)}`, context.depth, true);
    const inner: Context = { depth: context.depth + 1, inLoop: true, braceless: false };
    this.scopes.push(new Map());
    const initEnd = start(node.initSemi) + 1;
    if (node.init?.type === "declarator_list") this.declarators(node.init, [start(node.init), initEnd], inner, null);
    else if (node.init) this.collect(node.init, inner, null, [start(node.init), initEnd]);
    this.collect(node.condition, inner, null);
    this.branch(node.body, inner);
    this.collect(node.operation, inner, null);
    this.scopes.pop();
  }

  private switchStatement(node: Node, context: Context): void {
    this.collect(node.expression, context, null);
    this.pushBlock(`switch ${this.headText(node)}`, context.depth);
    this.scopes.push(new Map());
    for (const item of node.cases ?? []) {
      const label = item.type === "default_case" ? "default:" : `case ${oneLine(this.text.slice(start(item.test), start(item.colon)))}:`;
      this.pushBlock(label, context.depth + 1);
      for (const statement of item.statements ?? []) {
        this.statement(statement, { ...context, depth: context.depth + 2, braceless: false });
      }
    }
    this.scopes.pop();
  }

  // ------------------------------------------------------------ 整个 mainImage

  build(program: Node[]): Skeleton | null {
    this.collectGlobals(program);
    const main = program.find((n) => n.type === "function" && n.prototype.header.name.identifier === "mainImage");
    if (!main) return null;

    const params: Node[] = main.prototype.parameters ?? [];
    const out = params[0];
    const outParam: string = out?.identifier?.identifier ?? "";
    this.outParamOk = !!outParam && this.printer.specifierType(out.specifier) === "vec4";

    this.scopes.push(new Map());
    for (const p of params) {
      if (p.identifier) this.declare(p.identifier.identifier, this.printer.specifierType(p.specifier));
    }
    for (const statement of main.body.statements) {
      this.statement(statement, { depth: 0, inLoop: false, braceless: false });
    }
    this.scopes.pop();

    return { rows: this.finish(), mainFrom: start(main), outParam };
  }

  /** 走完了：数版本、拼公式，去掉下面一条赋值都没有的结构行 */
  private finish(): Row[] {
    const totals = new Map<string, number>();
    for (const { row } of this.pending) {
      if (row.kind === "assign") totals.set(row.name, (totals.get(row.name) ?? 0) + 1);
    }
    const seen = new Map<string, number>();
    let id = 0;
    for (const entry of this.pending) {
      if (entry.row.kind !== "assign") continue;
      const row = entry.row;
      row.id = ++id;
      row.version = (seen.get(row.name) ?? 0) + 1;
      row.versions = totals.get(row.name)!;
      seen.set(row.name, row.version);
      const sup = row.versions > 1 ? `^{\\textcolor{${VERSION_COLOR}}{(${row.version})}}` : "";
      row.tex = entry.build!(sup);
    }
    const kept: Row[] = [];
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const row = this.pending[i].row;
      const next = kept[0];
      const hasContent = next && (next.depth > row.depth || (next.depth === row.depth && next.kind === "block" && next.text.startsWith("else")));
      if (row.kind === "assign" || hasContent) kept.unshift(row);
    }
    return kept;
  }
}

/** 解析一份着色器，生成 mainImage 的骨架。任何失败都不抛异常，由调用方沿用上一次的结果 */
export function buildSkeleton(source: string): ParseOutcome {
  const { text, macros, conditionals } = blankDirectives(source);
  // 只有注释和空白：解析器会报错，但这不算写错了
  if (!text.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "").trim()) return { ok: true, skeleton: null };
  let ast;
  try {
    ast = parse(text, PARSE_OPTIONS);
  } catch (err) {
    const e = err as { message?: string; location?: { start: { line: number; column: number } } };
    return {
      ok: false,
      line: e.location?.start.line ?? 0,
      column: e.location?.start.column ?? 0,
      message: String(e.message ?? err).split("\n")[0].replace(/^Error:\s*/, ""),
    };
  }
  try {
    return { ok: true, skeleton: new SkeletonBuilder(text, macros, conditionals).build(ast.program as Node[]) };
  } catch (err) {
    return { ok: false, line: 0, column: 0, message: `公式生成出错：${String(err)}` };
  }
}
