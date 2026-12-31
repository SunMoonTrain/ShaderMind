import { generate, parse } from "@shaderfrog/glsl-parser";

import { entryOf, FRAGMENT_HEADER, SURFACE_HEADER, type Entry } from "../glsl";
import type { AssignRow, BlockRow, ParseOutcome, ProbeSite, Row, Skeleton } from "./model";
import { TexPrinter, UNKNOWN, isTypeName, nameTex, postfixChain, type Node, type TexEnv } from "./tex";

const PARSE_OPTIONS = { quiet: true, includeLocation: true, stage: "fragment" } as const;

/** 版本上标：浅灰，暗色和亮色主题上都看得清（KaTeX 的颜色不能写 CSS 变量） */
const VERSION_COLOR = "#888888";
export const versionSup = (version: number | string) => `^{\\textcolor{${VERSION_COLOR}}{(${version})}}`;

/** 能展开成分段函数的 if 最多几条语句 */
const PIECEWISE_MAX_STATEMENTS = 3;

/** 能探针的类型：都能画成一张图。vec3、vec4 直接当颜色（vec4 只看 rgb） */
const PROBE_TYPES = new Set(["float", "vec2", "vec3", "vec4"]);
export const isProbeType = (type: string) => PROBE_TYPES.has(type);

/** 预处理指令：换行续接的算同一条 */
const DIRECTIVE = /^[ \t]*#(?:[^\n\\]|\\[\s\S])*/gm;

/** 着色器头部：模型模式多两个 uniform */
const headerOf = (entry: Entry) => (entry === "mainSurface" ? FRAGMENT_HEADER + SURFACE_HEADER : FRAGMENT_HEADER);

/** 着色器头部的 uniform，加上 GLSL 自带的片段着色器变量 */
export function builtinVariables(entry: Entry): Map<string, string> {
  const vars = new Map<string, string>([
    ["gl_FragCoord", "vec4"],
    ["gl_FrontFacing", "bool"],
    ["gl_PointCoord", "vec2"],
    ["gl_FragDepth", "float"],
  ]);
  for (const m of headerOf(entry).matchAll(/^(?:uniform|in|out)\s+(\w+)\s+(\w+)(\[\d+\])?;/gm)) {
    vars.set(m[2], m[3] ? `${m[1]}[]` : m[1]);
  }
  return vars;
}

/** 着色器头部实际注入的 uniform 和 in 变量（vUV 这种），直接读头部，不另外写一份清单 */
export function headerInputs(entry: Entry): { uniforms: Set<string>; varyings: Set<string> } {
  const uniforms = new Set<string>();
  const varyings = new Set<string>();
  for (const m of headerOf(entry).matchAll(/^(uniform|in)\s+\w+\s+(\w+)/gm)) {
    (m[1] === "uniform" ? uniforms : varyings).add(m[2]);
  }
  return { uniforms, varyings };
}

const start = (node: Node): number => node.location.start.offset;
/** 节点的 location.end 把后面的空白和注释也算进去了，语句的结束要用分号的开头算 */
const semiEnd = (statement: Node): number => start(statement.semi) + 1;

/** 一条语句结束的位置。if、循环没有自己的分号，要看最后一个分支 */
export function statementEnd(statement: Node): number {
  switch (statement.type) {
    case "compound_statement":
    case "switch_statement":
      return start(statement.rb) + 1;
    case "if_statement":
      return statementEnd(statement.else ? statement.else[1] : statement.body);
    case "for_statement":
    case "while_statement":
      return statementEnd(statement.body);
    default:
      return semiEnd(statement);
  }
}

/**
 * 解析器只认顶层的预处理指令，写在函数里的 #if 整份都解析不了，而且 #define 也不需要它展开。
 * 所以先把所有指令换成等长的空格（保持位置不变），#define 和 #if 块的范围这里自己记。
 */
function blankDirectives(source: string): {
  text: string;
  macros: Map<string, string>;
  macroBodies: Map<string, string>;
  conditionals: [number, number][];
} {
  const macros = new Map<string, string>();
  const macroBodies = new Map<string, string>();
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
      if (def) {
        const body = def[3].replace(/\\\r?\n/g, " ").replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "").trim();
        macroBodies.set(def[1], body);
        if (!def[2]) macros.set(def[1], body);
      }
    }
    return line.replace(/[^\r\n]/g, " ");
  });
  return { text, macros, macroBodies, conditionals };
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export const isStepOperator = (op: unknown) => op === "++" || op === "--";

/** a.x++ 的 ++ 在后缀链的最后；返回运算符和被加的东西（a.x），不是 i++ 这种写法时返回 null */
export function postfixStep(node: Node): { op: string; target: Node } | null {
  if (node.type !== "postfix") return null;
  const { base, suffixes } = postfixChain(node);
  const op = suffixes[suffixes.length - 1].literal;
  if (!isStepOperator(op)) return null;
  const target = suffixes.slice(0, -1).reduce((expression, postfix) => ({ type: "postfix", expression, postfix }), base);
  return { op, target };
}

/**
 * 一条赋值语句（x = a、x += a、x++）写到哪里、写的值是什么。复合赋值的值写成 x + a 的语法树，
 * 打印器和普通的二元运算一样处理。不是赋值时返回 null。
 */
export function assignmentParts(node: Node): { left: Node; value: Node; plain: boolean } | null {
  const binary = (op: string, left: Node, right: Node) => ({ type: "binary", operator: { literal: op }, left, right });
  const one = { type: "int_constant", token: "1" };
  if (node.type === "assignment") {
    const op: string = node.operator.literal;
    return op === "="
      ? { left: node.left, value: node.right, plain: true }
      : { left: node.left, value: binary(op.slice(0, -1), node.left, node.right), plain: false };
  }
  const postfix = postfixStep(node);
  if (postfix) return { left: postfix.target, value: binary(postfix.op === "++" ? "+" : "-", postfix.target, one), plain: false };
  if (node.type === "unary" && isStepOperator(node.operator.literal)) {
    return { left: node.expression, value: binary(node.operator.literal === "++" ? "+" : "-", node.expression, one), plain: false };
  }
  return null;
}

/** 写到的变量：col、col.x、a[i] 的 col；写到别的东西上时返回 null */
export function assignedBase(left: Node): Node | null {
  let base = left;
  while (base.type === "group" || base.type === "postfix") base = base.expression;
  return base.type === "identifier" ? base : null;
}

export interface PiecewiseTarget {
  /** 左边的源码，同一个目标在两个分支里要写得一样 */
  key: string;
  left: Node;
  then: Node | null;
  otherwise: Node | null;
}

/**
 * 能展开成分段函数的 if：只含赋值、不超过 3 条语句、没有嵌套控制流。返回每个被赋值的目标，顺序和代码一样。
 * 一个分支里写同一个目标两次的不展开：分段函数的每一段只有一个式子。
 */
export function piecewiseTargets(node: Node, text: string): PiecewiseTarget[] | null {
  const assignments = (branch: Node | undefined): Node[] | null => {
    if (!branch) return [];
    const statements: Node[] = branch.type === "compound_statement" ? branch.statements : [branch];
    const out: Node[] = [];
    for (const s of statements) {
      if (s.type !== "expression_statement" || !s.expression || !assignmentParts(s.expression)) return null;
      out.push(s.expression);
    }
    return out;
  };
  const thenList = assignments(node.body);
  const elseList = assignments(node.else?.[1]);
  if (!thenList || !elseList) return null;
  const count = thenList.length + elseList.length;
  if (count === 0 || count > PIECEWISE_MAX_STATEMENTS) return null;

  const targets = new Map<string, PiecewiseTarget>();
  const add = (expression: Node, slot: "then" | "otherwise"): boolean => {
    const { left, value } = assignmentParts(expression)!;
    if (!assignedBase(left)) return false;
    const key = sourceOf(left, text);
    const target = targets.get(key) ?? { key, left, then: null, otherwise: null };
    if (target[slot]) return false;
    target[slot] = value;
    targets.set(key, target);
    return true;
  };
  if (!thenList.every((e) => add(e, "then")) || !elseList.every((e) => add(e, "otherwise"))) return null;
  // col 和 col.x 不能混着写：分段函数说不清
  const names = [...targets.values()].map((t) => assignedBase(t.left)!.identifier);
  if (new Set(names).size !== names.length) return null;
  return [...targets.values()];
}

/** 表达式的源码，去掉 location.end 带上的空白和注释。合成的节点没有位置 */
export function sourceOf(node: Node, text: string): string {
  if (node.location) return text.slice(start(node), node.location.end.offset).replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "").replace(/\s+/g, "");
  return generate(node).replace(/\s+/g, "");
}

export interface BuilderOptions {
  /** 依赖图的内容面板用：return、break 也显示一行，并记下每个控制语句对应哪几行 */
  detail?: boolean;
  /** 辅助函数：顶层的简单 if 写成分段函数，其余 if 标注「未折叠」 */
  functionBody?: boolean;
}

/** 从哪个函数开始；不给就是 mainImage */
export const findEntry = (program: Node[], entry: Entry): Node | undefined =>
  program.find((node) => node.type === "function" && node.prototype.header.name.identifier === entry);

interface Context {
  depth: number;
  inLoop: boolean;
  /** 语句是不带花括号的 if / else 分支 */
  braceless: boolean;
}

/** 一行公式：版本上标要等全部走完才知道，所以先记下怎么拼 */
type PendingRow = { row: AssignRow; build: (sup: string) => string } | { row: BlockRow; build?: undefined };

export class SkeletonBuilder implements TexEnv {
  readonly functions = new Map<string, { ret: string; params: string[] }[]>();
  readonly structs = new Map<string, Map<string, string>>();
  /** 语法树节点（赋值、声明、i++）对应哪一行：依赖图靠它拿到和逐行页签一样的版本号 */
  readonly rowOf = new Map<Node, AssignRow>();
  /** 逐行页签的公式不变；依赖图的内容面板窄，长公式要能折行 */
  readonly graphStyle: boolean;
  private readonly scopes: Map<string, string>[];
  private readonly printer = new TexPrinter(this);
  private readonly pending: PendingRow[] = [];
  private readonly macroTypes = new Map<string, string>();
  private readonly spans = new Map<Node, [number, number]>();
  private kept = new Set<Row>();
  private outParamOk = false;

  constructor(
    private readonly text: string,
    private readonly macros: Map<string, string>,
    private readonly entry: Entry,
    private readonly options: BuilderOptions = {},
  ) {
    this.scopes = [builtinVariables(entry), new Map()];
    this.graphStyle = !!options.detail;
  }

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

  private pushBlock(text: string, depth: number, unfolded = false, node?: Node): void {
    this.pending.push({ row: { kind: "block", text, depth, unfolded, ...(this.options.detail && node ? { from: start(node) } : {}) } });
  }

  private pushAssign(
    name: string,
    range: [number, number],
    context: Context,
    site: ProbeSite | null,
    key: Node,
    build: (sup: string) => string,
  ): void {
    const type = this.lookup(name) ?? UNKNOWN;
    const probeable = PROBE_TYPES.has(type);
    const blocked = probeable ? this.blockedReason(context, site) : null;
    const row: AssignRow = {
      kind: "assign",
      id: 0,
      name,
      version: 0,
      versions: 0,
      tex: "",
      from: range[0],
      to: range[1],
      depth: context.depth,
      type,
      probeable,
      site: probeable && !blocked ? site : null,
      blocked,
    };
    this.rowOf.set(key, row);
    this.pending.push({ build, row });
  }

  /** return、break 这些语句：只有依赖图的内容面板才显示，直接照抄源码 */
  private pushExit(node: Node, context: Context): void {
    if (!this.options.detail) return;
    const text = oneLine(this.text.slice(start(node), semiEnd(node)));
    this.pending.push({ row: { kind: "block", text, depth: context.depth, unfolded: false, exit: true, from: start(node) } });
  }

  /** 依赖图里没有对应行的探针目标（if 汇合之后、循环之后）能不能探。它们都不在循环里：依赖图不走进循环 */
  probeBlocked(): string | null {
    return this.blockedReason({ depth: 0, inLoop: false, braceless: false }, { at: 0, wrapFrom: null });
  }

  /** 写在 #if 里的不用挡：那一段没编译时，插进去的那句跟着一起没了，结果就是「没走到」 */
  private blockedReason(context: Context, site: ProbeSite | null): string | null {
    if (context.inLoop) return "循环内的变量，请双击代码查看";
    if (!site) return "这条赋值写在条件表达式里，探针不支持";
    if (!this.outParamOk) return `${this.entry} 的第一个参数不是 vec4，探针不知道写到哪里`;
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
      this.pushAssign(name, range, context, site, node, (sup) => `${build(sup)} = ${rhs}`);
    } else {
      const rhs = this.printer.binary(op.slice(0, -1), node.left, node.right).tex;
      this.pushAssign(name, range, context, site, node, (sup) => `${build(sup)} \\leftarrow ${rhs}`);
    }
  }

  /** i++ / --i：和 i += 1 一样 */
  private step(node: Node, target: Node, op: string, range: [number, number], context: Context, site: ProbeSite | null): void {
    const { name, build } = this.left(target);
    const one = { type: "int_constant", token: "1" };
    const rhs = this.printer.binary(op === "++" ? "+" : "-", target, one).tex;
    this.pushAssign(name, range, context, site, node, (sup) => `${build(sup)} \\leftarrow ${rhs}`);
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
      this.step(node, postfix.target, postfix.op, range ?? this.ownRange(node), context, site);
      return;
    }
    if (node.type === "unary" && isStepOperator(node.operator.literal)) {
      this.step(node, node.expression, node.operator.literal, range ?? this.ownRange(node), context, site);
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
      this.pushAssign(name, [from, to], context, site, d, (sup) => `${nameTex(name)}${sup} = ${rhs}`);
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
    const from = this.pending.length;
    this.statementRows(node, context);
    if (this.options.detail) this.spans.set(node, [from, this.pending.length]);
  }

  private statementRows(node: Node, context: Context): void {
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
        this.pushBlock(`while ${this.headText(node)}`, context.depth, true, node);
        this.branch(node.body, { ...context, depth: context.depth + 1, inLoop: true });
        return;
      case "do_statement":
        this.pushBlock(`do … while ${this.headText(node)}`, context.depth, true, node);
        this.branch(node.body, { ...context, depth: context.depth + 1, inLoop: true });
        this.collect(node.expression, { ...context, inLoop: true }, null);
        return;
      case "switch_statement":
        this.switchStatement(node, context);
        return;
      case "return_statement":
        this.collect(node.expression, context, null);
        this.pushExit(node, context);
        return;
      case "break_statement":
      case "continue_statement":
      case "discard_statement":
        this.pushExit(node, context);
        return;
      default:
        return;
    }
  }

  /** ( ... ) 这一段源码 */
  private headText(node: Node): string {
    return oneLine(this.text.slice(start(node.lp), start(node.rp) + 1));
  }

  /** 函数顶层的简单 if：每个被赋值的目标写成一行分段函数 */
  private piecewiseRows(node: Node, context: Context): boolean {
    const targets = piecewiseTargets(node, this.text);
    if (!targets) return false;
    const range: [number, number] = [start(node), start(node)];
    for (const target of targets) {
      const { name, build } = this.left(target.left);
      const cases = { type: "cases", then: target.then ?? target.left, condition: node.condition, otherwise: target.otherwise ?? target.left };
      const rhs = this.printer.expr(cases).tex;
      this.pushAssign(name, range, context, null, target, (sup) => `${build(sup)} = ${rhs}`);
    }
    return true;
  }

  private ifStatement(node: Node, context: Context, keyword: string): void {
    const atFunctionTop = !!this.options.functionBody && context.depth === 0;
    if (atFunctionTop && keyword === "if" && this.piecewiseRows(node, context)) return;
    this.collect(node.condition, context, null);
    this.pushBlock(`${keyword} ${this.headText(node)}`, context.depth, atFunctionTop, node);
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
    this.pushBlock(`for ${this.headText(node)}`, context.depth, true, node);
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
    this.pushBlock(`switch ${this.headText(node)}`, context.depth, false, node);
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
    const main = findEntry(program, this.entry);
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

    return { rows: this.finish(), mainFrom: start(main), bodyFrom: start(main.body.lb) + 1, outParam, ...(this.entry === "mainSurface" ? { model: true } : {}) };
  }

  /**
   * 辅助函数盒子的内容：f(参数) = 返回表达式，局部变量逐行列在 rows 里。
   * 只有函数最后一条语句是 return 时才有返回表达式；提前 return 的留在 rows 里。
   */
  buildFunction(program: Node[], fn: Node): { tex: string; rows: Row[] } {
    this.collectGlobals(program);
    this.scopes.push(new Map());
    const params: Node[] = fn.prototype.parameters ?? [];
    const names: string[] = [];
    for (const p of params) {
      if (!p.identifier) continue;
      this.declare(p.identifier.identifier, this.printer.specifierType(p.specifier));
      const out = /"(out|inout)"/.exec(JSON.stringify(p.qualifier ?? []));
      names.push(`${out ? `\\mathrm{${out[1]}}\\,` : ""}${nameTex(p.identifier.identifier)}`);
    }
    const statements: Node[] = fn.body.statements;
    const last = statements[statements.length - 1];
    const finalReturn = last?.type === "return_statement" && last.expression ? last : null;
    const context = { depth: 0, inLoop: false, braceless: false };
    for (const statement of finalReturn ? statements.slice(0, -1) : statements) this.statement(statement, context);
    const head = `\\mathrm{${fn.prototype.header.name.identifier.replace(/_/g, "\\_")}}(${names.join(",\\allowbreak ")})`;
    const tex = finalReturn ? `${head} = ${this.printer.expr(finalReturn.expression).tex}` : head;
    this.scopes.pop();
    return { tex, rows: this.finish() };
  }

  /** 一条控制语句（循环、if）里面的行，build 或 buildFunction 之后才能用 */
  rowsOf(statement: Node): Row[] {
    const span = this.spans.get(statement);
    if (!span) return [];
    return this.pending.slice(span[0], span[1]).map((entry) => entry.row).filter((row) => this.kept.has(row));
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
      const sup = row.versions > 1 ? versionSup(row.version) : "";
      row.tex = entry.build!(sup);
    }
    const kept: Row[] = [];
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const row = this.pending[i].row;
      const next = kept[0];
      const hasContent = next && (next.depth > row.depth || (next.depth === row.depth && next.kind === "block" && next.text.startsWith("else")));
      if (row.kind === "assign" || row.exit || hasContent) kept.unshift(row);
    }
    this.kept = new Set(kept);
    return kept;
  }
}

/** 解析结果：骨架和依赖图都从这里开始 */
export interface ParsedShader {
  text: string;
  /** 画的是哪个函数：骨架、依赖图、双击变量看的都是它 */
  entry: Entry;
  macros: Map<string, string>;
  /** 所有宏的内容（带参数的也在）：查它们依赖了什么 */
  macroBodies: Map<string, string>;
  /** #if 到 #endif 的范围 */
  conditionals: [number, number][];
  program: Node[];
}

export type ParseResult = { ok: true; parsed: ParsedShader | null } | { ok: false; line: number; column: number; message: string };

export function parseShader(source: string): ParseResult {
  const { text, macros, macroBodies, conditionals } = blankDirectives(source);
  // 只有注释和空白：解析器会报错，但这不算写错了
  if (!text.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "").trim()) return { ok: true, parsed: null };
  try {
    return { ok: true, parsed: { text, entry: entryOf(source), macros, macroBodies, conditionals, program: parse(text, PARSE_OPTIONS).program as Node[] } };
  } catch (err) {
    const e = err as { message?: string; location?: { start: { line: number; column: number } } };
    return {
      ok: false,
      line: e.location?.start.line ?? 0,
      column: e.location?.start.column ?? 0,
      message: String(e.message ?? err).split("\n")[0].replace(/^Error:\s*/, ""),
    };
  }
}

/** 解析一份着色器，生成 mainImage（模型模式是 mainSurface）的骨架。任何失败都不抛异常，由调用方沿用上一次的结果 */
export function buildSkeleton(source: string): ParseOutcome {
  const result = parseShader(source);
  if (!result.ok) return result;
  if (!result.parsed) return { ok: true, skeleton: null };
  const { text, entry, macros, program } = result.parsed;
  try {
    return { ok: true, skeleton: new SkeletonBuilder(text, macros, entry).build(program) };
  } catch (err) {
    return { ok: false, line: 0, column: 0, message: `公式生成出错：${String(err)}` };
  }
}
