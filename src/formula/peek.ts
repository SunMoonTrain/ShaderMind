import { definesMain } from "../glsl";
import { versionLabel, type AssignRow, type LoopBody, type ProbeSite, type ProbeTarget, type Skeleton } from "./model";
import { assignedBase, assignmentParts, builtinVariables, isProbeType, parseShader, SkeletonBuilder, type ParsedShader } from "./skeleton";
import type { Node } from "./tex";

/**
 * 双击变量看它的值：找出双击的那个位置是哪个变量、该看它什么时候的值。
 * 双击的是被赋值的那一边，看这条语句算完的值；双击的是用到它的地方，看这条语句开始之前的值。
 */

export interface PeekInfo {
  /** 变量的类型 */
  type: string;
  /** 在第几行声明的；内建的是 null */
  declared: number | null;
  /** 看的是什么时候的值，比如「col⁽³⁾，第 25 行算完的值」 */
  when: string;
}

export type PeekOutcome =
  | { kind: "value"; info: PeekInfo; target: ProbeTarget; skeleton: Skeleton }
  /** 是变量，但画不出来 */
  | { kind: "blocked"; info: PeekInfo | null; reason: string }
  /** 不是变量 */
  | { kind: "none" };

interface Variable {
  type: string;
  /** 名字在源码里的位置；内建的是 null */
  at: number | null;
  /** 到处都是同一个值：const 全局变量、内建输入 */
  fixed: boolean;
}

interface Context {
  /** 不带花括号的 if / else 分支里的语句前面插不进东西，要插到整个 if 前面 */
  hoist: Node | null;
}

const IN_FUNCTION = "只能看 mainImage 里的变量：函数可能被调用好几次，不知道该看哪一次";
const IN_LOOP = "循环里的变量暂时看不了";
const IN_LOOP_HEAD = "位于循环头，请双击循环体内的变量";
const NO_VALUE = "这里只是声明，还没有赋值";
const NO_SITE = "写在条件或 return 里的赋值看不了";

const start = (node: Node): number => node.location.start.offset;
const contains = (node: Node | undefined, pos: number): boolean => !!node?.location && start(node) <= pos && pos < node.location.end.offset;
const between = (from: Node, to: Node, pos: number): boolean => start(from) <= pos && pos <= start(to);

/** 按代码顺序走遍子节点，path 是从外到里的祖先。visit 返回 true 就停 */
function walk(node: unknown, visit: (node: Node, path: Node[]) => boolean, path: Node[] = []): boolean {
  if (!node || typeof node !== "object") return false;
  if (Array.isArray(node)) return node.some((item) => walk(item, visit, path));
  const here = node as Node;
  if (here.type && visit(here, path)) return true;
  const inner = here.type ? [...path, here] : path;
  return Object.keys(here).some((key) => key !== "location" && key !== "whitespace" && walk(here[key], visit, inner));
}

class Finder {
  private readonly globals = new Map<string, Variable>();
  private readonly builtins = builtinVariables();
  private scopes: Map<string, Variable>[] = [];
  /** 正在找的地方在哪个循环体里，最内层的那个 */
  private loopBody: LoopBody | null = null;
  private readonly skeleton: Skeleton;

  constructor(
    private readonly parsed: ParsedShader,
    private readonly main: Node,
    private readonly name: string,
    private readonly pos: number,
  ) {
    this.skeleton = new SkeletonBuilder(parsed.text, parsed.macros).build(parsed.program)!;
    for (const node of parsed.program) {
      if (node.type !== "declaration_statement" || node.declaration.type !== "declarator_list") continue;
      const fixed = /"(const|uniform)"/.test(JSON.stringify(node.declaration.specified_type.qualifiers ?? []));
      this.declare(this.globals, node.declaration, fixed);
    }
  }

  find(): PeekOutcome {
    for (const node of this.parsed.program) {
      if (!contains(node, this.pos)) continue;
      if (node === this.main) return this.inMain();
      if (node.type === "function") return this.declaredIn(node) ? this.blocked(this.localOf(node), IN_FUNCTION) : this.global(IN_FUNCTION);
      return this.global(null);
    }
    return { kind: "none" };
  }

  // ------------------------------------------------------------ 变量

  private typeOf(specifier: Node): string {
    const inner = specifier.specifier;
    const name: string = inner.token ?? inner.identifier ?? inner.typeName?.identifier ?? "struct";
    return `${this.parsed.macros.get(name) ?? name}${specifier.quantifier?.length ? "[]" : ""}`;
  }

  private declare(scope: Map<string, Variable>, list: Node, fixed = false): void {
    const type = this.typeOf(list.specified_type.specifier);
    for (const d of list.declarations ?? []) {
      scope.set(d.identifier.identifier, { type: d.quantifier?.length ? `${type}[]` : type, at: start(d.identifier), fixed });
    }
  }

  private resolve(): Variable | null {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const found = this.scopes[i].get(this.name);
      if (found) return found;
    }
    const type = this.builtins.get(this.name);
    return this.globals.get(this.name) ?? (type ? { type, at: null, fixed: true } : null);
  }

  /** 这一段代码自己声明了同名的变量或参数 */
  private declaredIn(node: Node): boolean {
    return this.localOf(node) !== null;
  }

  private localOf(node: Node): Variable | null {
    const scope = new Map<string, Variable>();
    walk(node, (inner) => {
      if (inner.type === "declarator_list") this.declare(scope, inner);
      if (inner.type === "parameter_declaration" && inner.identifier) this.parameter(scope, inner);
      return scope.has(this.name);
    });
    return scope.get(this.name) ?? null;
  }

  private parameter(scope: Map<string, Variable>, p: Node): void {
    scope.set(p.identifier.identifier, { type: this.typeOf(p.specifier), at: start(p.identifier), fixed: false });
  }

  // ------------------------------------------------------------ 结果

  private line(at: number): number {
    return this.parsed.text.slice(0, at).split("\n").length;
  }

  private info(variable: Variable, when = ""): PeekInfo {
    return { type: variable.type, declared: variable.at === null ? null : this.line(variable.at), when };
  }

  private blocked(variable: Variable | null, reason: string): PeekOutcome {
    return variable ? { kind: "blocked", info: this.info(variable), reason } : { kind: "none" };
  }

  private noPicture(variable: Variable): PeekOutcome {
    return this.blocked(variable, `${variable.type} 类型没有图，能看的是 float、vec2、vec3、vec4`);
  }

  private value(variable: Variable, site: ProbeSite, when: string): PeekOutcome {
    if (!isProbeType(variable.type)) return this.noPicture(variable);
    const target: ProbeTarget = { key: "peek", label: this.name, name: this.name, type: variable.type, site, also: [], blocked: null, ...(this.loopBody && !variable.fixed ? { loop: this.loopBody } : {}) };
    return { kind: "value", info: this.info(variable, when), target, skeleton: { ...this.skeleton, rows: [] } };
  }

  /** 全局变量：哪里都一样的看 mainImage 开头的值。mutableReason：会变的全局变量在这里为什么看不了，null 是看得了 */
  private global(mutableReason: string | null): PeekOutcome {
    const variable = this.resolve();
    if (!variable) return { kind: "none" };
    if (!variable.fixed && mutableReason) return this.blocked(variable, mutableReason);
    const when = variable.at === null ? "内建输入现在的值" : variable.fixed ? "常量，到处都是这个值" : "mainImage 开始时的值";
    return this.value(variable, { at: this.skeleton.bodyFrom, wrapFrom: null }, when);
  }

  // ------------------------------------------------------------ mainImage

  private inMain(): PeekOutcome {
    const params = new Map<string, Variable>();
    this.scopes = [params];
    for (const p of this.main.prototype.parameters ?? []) {
      if (!p.identifier) continue;
      this.parameter(params, p);
      if (!contains(p.identifier, this.pos)) continue;
      const variable = params.get(this.name)!;
      if (/"out"/.test(JSON.stringify(p.qualifier ?? []))) return this.blocked(variable, NO_VALUE);
      return this.value(variable, { at: this.skeleton.bodyFrom, wrapFrom: null }, "传进来的值");
    }
    return this.block(this.main.body.statements);
  }

  private block(statements: Node[]): PeekOutcome {
    this.scopes.push(new Map());
    return this.sequence(statements) ?? { kind: "none" };
  }

  /** 走到要找的那条语句为止，前面声明的变量都记下来 */
  private sequence(statements: Node[]): PeekOutcome | null {
    for (const statement of statements) {
      if (contains(statement, this.pos)) return this.statement(statement, { hoist: null });
      if (statement.type === "declaration_statement" && statement.declaration.type === "declarator_list") {
        this.declare(this.scopes[this.scopes.length - 1], statement.declaration);
      }
    }
    return null;
  }

  private statement(node: Node, context: Context): PeekOutcome {
    switch (node.type) {
      case "compound_statement":
        return this.block(node.statements);
      case "if_statement": {
        if (between(node.lp, node.rp, this.pos)) return this.leaf(node, node.condition, context);
        const branch: Node = contains(node.body, this.pos) ? node.body : node.else?.[1];
        if (!contains(branch, this.pos)) return { kind: "none" };
        return this.statement(branch, { hoist: context.hoist ?? node });
      }
      case "switch_statement": {
        if (between(node.lp, node.rp, this.pos)) return this.leaf(node, node.expression, context);
        this.scopes.push(new Map());
        for (const item of node.cases ?? []) {
          const found = this.sequence(item.statements ?? []);
          if (found) return found;
        }
        // 只剩 case 后面的常量：都是整数，写明没有图
        return this.global(null);
      }
      case "for_statement":
      case "while_statement":
      case "do_statement": {
        if (node.type !== "do_statement" && node.body.type === "compound_statement") return this.loop(node);
        const local = this.localOf(node);
        if (local) return this.blocked(local, IN_LOOP);
        const outer = this.resolve();
        return outer?.fixed ? this.global(null) : this.blocked(outer, IN_LOOP);
      }
      default:
        return this.leaf(node, node, context);
    }
  }

  private loop(node: Node): PeekOutcome {
    const scope = new Map<string, Variable>();
    this.scopes.push(scope);
    const { init, condition, body } = node;
    if (init?.type === "declarator_list") this.declare(scope, contains(init, this.pos) ? { ...init, declarations: this.declaredBefore(init) } : init);
    // while (bool b = …)：初值里的同名变量是外面那个
    if (condition?.type === "condition_expression" && !contains(condition.initializer, this.pos)) this.declare(scope, { ...condition, declarations: [condition] });
    if (contains(body, this.pos)) {
      this.loopBody = { from: start(body.lb) + 1 };
      return this.statement(body, { hoist: null });
    }
    const variable = this.resolve();
    if (!variable) return { kind: "none" };
    if (!isProbeType(variable.type)) return this.noPicture(variable);
    return variable.fixed ? this.global(null) : this.blocked(variable, IN_LOOP_HEAD);
  }

  /** 一条声明里，在要找的位置已经声明好的。初值里的同名变量是外面那个：float x = x; */
  private declaredBefore(list: Node): Node[] {
    return list.declarations.filter((d: Node) => start(d.identifier) === this.pos || (start(d.identifier) < this.pos && !contains(d, this.pos)));
  }

  /** 一条不再往里分的语句，或者 if、switch 的条件（expression 是要找的那部分） */
  private leaf(statement: Node, expression: Node, context: Context): PeekOutcome {
    let found: { node: Node; path: Node[] } | null = null;
    walk(expression, (node, path) => {
      if (node.type !== "identifier" || node.identifier !== this.name || !node.location || start(node) !== this.pos) return false;
      found = { node, path };
      return true;
    });
    if (!found) return { kind: "none" };
    const { node, path } = found as { node: Node; path: Node[] };

    // 同一条声明里前面刚声明的：float a = 1.0, b = a;
    const own = new Map<string, Variable>();
    if (statement.type === "declaration_statement" && statement.declaration.type === "declarator_list") {
      this.declare(own, { ...statement.declaration, declarations: this.declaredBefore(statement.declaration) });
    }
    const mine = own.get(this.name);
    const variable = mine ?? this.resolve();
    if (!variable) return { kind: "none" };
    if (this.loopBody && !isProbeType(variable.type)) return this.noPicture(variable);

    const declarator = path.find((p) => p.type === "declaration" && p.identifier === node);
    if (declarator && !declarator.initializer) return this.blocked(variable, NO_VALUE);
    const line = this.line(this.pos);
    if (declarator || mine || path.some((p) => this.writes(p, node))) {
      if (!statement.semi || statement.type === "return_statement") return this.blocked(variable, NO_SITE);
      const site = { at: start(statement.semi) + 1, wrapFrom: context.hoist ? start(statement) : null };
      // 循环里的一条语句执行很多次，不写是第几次赋值
      const written = !this.loopBody && (!mine || !!declarator);
      return this.value(variable, site, `${written ? this.version(site) : ""}第 ${line} 行算完的值`);
    }
    if (variable.fixed) return this.global(null);
    return this.value(variable, { at: start(context.hoist ?? statement), wrapFrom: null }, `第 ${line} 行用到的值`);
  }

  /** 赋值过好几次的写明是第几次，和公式视图里的上标一样 */
  private version(site: ProbeSite): string {
    const rows = this.skeleton.rows.filter((row): row is AssignRow => row.kind === "assign" && row.name === this.name && row.site?.at === site.at);
    const row = rows[rows.length - 1];
    return row && row.versions > 1 ? `${versionLabel(row.name, row.version)}，` : "";
  }

  /** node 这一层有没有写到 target：赋值、++、当 out 参数传给函数 */
  private writes(node: Node, target: Node): boolean {
    const parts = assignmentParts(node);
    if (parts) return assignedBase(parts.left) === target;
    if (node.type !== "function_call") return false;
    const name = node.identifier?.specifier?.identifier ?? node.identifier?.identifier;
    const args: Node[] = (node.args ?? []).filter((arg: Node) => arg.type !== "literal");
    const index = args.findIndex((arg) => assignedBase(arg) === target);
    return index >= 0 && this.parsed.program.some((fn) => {
      if (fn.type !== "function" || fn.prototype.header.name.identifier !== name) return false;
      const params: Node[] = fn.prototype.parameters ?? [];
      return params.length === args.length && /"(out|inout)"/.test(JSON.stringify(params[index].qualifier ?? []));
    });
  }
}

/** name 是双击的词，pos 是它开头的位置 */
export function findPeek(source: string, name: string, pos: number): PeekOutcome {
  const result = parseShader(source);
  if (!result.ok) return { kind: "blocked", info: null, reason: `代码有语法错误${result.line ? `（第 ${result.line} 行）` : ""}，改好以后再双击` };
  const { parsed } = result;
  if (!parsed) return { kind: "none" };
  const main = parsed.program.find((node) => node.type === "function" && node.prototype.header.name.identifier === "mainImage");
  if (!main) return { kind: "blocked", info: null, reason: definesMain(source) ? "写的是 main()，只能看 mainImage 里的变量" : "没有 mainImage，画不出来" };
  try {
    return new Finder(parsed, main, name, pos).find();
  } catch (err) {
    return { kind: "blocked", info: null, reason: `找不出这个变量的值：${String(err)}` };
  }
}
