import { rowProbe, versionLabel, type Graph, type GraphNode, type GraphNodeKind, type GraphRow, type ParseOutcome, type ProbeSite, type ProbeTarget, type Row } from "./model";
import { SourceNotes } from "./notes";
import {
  SkeletonBuilder,
  assignedBase,
  assignmentParts,
  findEntry,
  headerInputs,
  isProbeType,
  parseShader,
  piecewiseTargets,
  sourceOf,
  statementEnd,
  versionSup,
  type ParsedShader,
  type PiecewiseTarget,
} from "./skeleton";
import { P, TexPrinter, UNKNOWN, calleeName, callArgs, nameTex, postfixChain, visibleLength, type Node, type Printed, type TexEnv } from "./tex";

/** 推断出来的类型；不知道的不标，免得盒子上写着 unknown */
const knownType = (type: string | undefined): string | null => (type && type !== UNKNOWN ? type : null);

/**
 * 依赖图：从 fragColor 出发，每个变量沿自己的赋值链代入，碰到别的变量、辅助函数、代码块就停，停下的东西成为子节点。
 * 处理顺序：建图 → 标出输入类 → 合并 → 分层。布局在主线程做（要量文字宽度），见 layout.ts。
 *
 * 内部一律按「版本」算：每次赋值产生一个版本，读变量时读到的是当时最新的版本，所以天然没有环。
 * 然后把同一个变量的版本收拢成一个盒子。只有收拢会造成环时才拆开：
 * col = bg; l = f(col); col = mix(col, x, l) 里 l 读旧的 col、新的 col 又读 l，画成一个 col 盒子就是环，
 * 所以旧的那个单独一个盒子 col⁽¹⁾。代码块前后的同一个变量也是这样分开的。
 */

/** 合并「只被用一次的短变量」时，「短」的上限：自己表达式里的二元运算和函数调用个数之和 */
export const MERGE_MAX_OPS = 3;
/** 赋值链上的中间版本，代入之后那一行超过这么多字就不代入，单独写一行：col = pow(clamp(一大段, 0, 1), 0.95) 看不出那一大段的结构 */
export const CHAIN_MAX_CHARS = 60;
/** 指数里的字小，代入到指数里的中间版本不能超过这么多字：col = 1 - exp(-col) 这种色调映射很常见，把整段颜色压进指数就看不见了 */
export const EXPONENT_MAX_CHARS = 12;
/** 求和超过这么多字就按项分行 */
export const LONG_SUM_CHARS = 60;

const TEXTURE_CALL = /^(texture|texel)/;
/** 这个内建 uniform 只和分辨率有关，依赖它的变量还算输入类；其余 uniform 都会变，依赖它们的要保留成盒子 */
const STATIC_UNIFORM = "iResolution";

type ParamMode = "in" | "out" | "inout";

interface Sym {
  name: string;
  type: string;
  /** mainImage 的坐标参数：没被改写时算内建输入 */
  builtin: boolean;
  /** 同一个作用域里又声明了一遍的，指向第一次声明的那个：只会是 #if 和 #else 各写了一份，其实是同一个变量 */
  first?: Sym;
}

/** 一段代码读到了什么 */
interface Sink {
  /** 带重复：读几次记几次，用来判断一个版本能不能代入（读两次以上就不代入） */
  reads: Version[];
  /** 不是读值、但结果受它影响的代码块（提前 return 的 if） */
  blocks: Block[];
  helpers: Set<string>;
  inputs: Set<string>;
  texture: boolean;
}

interface Version {
  index: number;
  sym: Sym;
  /**
   * value：一次赋值。effect：函数调用写的（out 参数、全局变量），不能代入。
   * flow：从代码块流出的值，它的盒子就是那个代码块。initial：参数和全局变量的初始值，不是盒子。
   */
  kind: "value" | "effect" | "flow" | "initial";
  value: Node | null;
  /** 按分量写入时的左边（v.x、a[i]），写整个变量时是 null */
  left: Node | null;
  /** 和逐行页签一样的版本号 */
  row: number;
  sink: Sink;
  block: Block | null;
  /** 代入到读它的地方，自己不占一行 */
  inline: boolean;
  /** 并进了用它的盒子：名字留在公式里，式子列在公式下面 */
  aside: boolean;
  /** 被按分量写入了：写入那一行要指着它，不能代入 */
  keepLine: boolean;
  /** if 两个分支汇合之后的值，逐行页签里没有这个版本：上标带撇，和分支里的版本分开。嵌套的 if 只有里层写时内外版本号一样，外层多一撇 */
  gate: number;
  /** 这次赋值的源码位置：用来找注释 */
  span: [number, number] | null;
  probe: ProbeTarget | null;
}

interface Block {
  index: number;
  kind: "循环" | "条件";
  line: number;
  statement: Node;
  sink: Sink;
  flows: Version[];
}

interface FunctionInfo {
  /** 重载共用一个盒子 */
  nodes: Node[];
  modes: Map<number, ParamMode[]>;
  calls: Set<string>;
  inputs: Set<string>;
  /** 函数里（包括它调用的函数）写和读的可变全局变量 */
  globalWrites: Set<string>;
  globalReads: Set<string>;
}

/** 正在成形的一个节点 */
interface Draft {
  /** inputVar（灰标签）和 coordinate 都是输入类，区别是用没用到坐标 */
  kind: GraphNodeKind;
  /** 代码顺序；合并进来的版本也在这里 */
  versions: Version[];
  block: Block | null;
  fn: string | null;
  sym: Sym | null;
}

const newSink = (): Sink => ({ reads: [], blocks: [], helpers: new Set(), inputs: new Set(), texture: false });

function mergeSink(into: Sink, from: Sink): void {
  into.reads.push(...from.reads);
  into.blocks.push(...from.blocks);
  from.helpers.forEach((h) => into.helpers.add(h));
  from.inputs.forEach((i) => into.inputs.add(i));
  into.texture ||= from.texture;
}

const stripGroup = (node: Node): Node => {
  let n = node;
  while (n.type === "group") n = n.expression;
  return n;
};

/** 语句开头那一点的位置：if、循环、函数定义、函数调用找注释用。节点的 location.end 会带上后面的空白和注释，不能用 */
const spanOfHead = (node: Node): [number, number] | null => {
  const from: number | undefined = node.location?.start.offset;
  return from === undefined ? null : [from, from + 1];
};

interface CodeVisitor {
  /** 读到一个不是局部变量的名字 */
  read(name: string): void;
  /** 写到一个不是局部变量的名字 */
  write(name: string): void;
  call(name: string): void;
  /** return、discard：后面的代码不一定走得到 */
  exit(): void;
}

/** 走一段代码（函数体或代码块），分清局部变量，把对外的读写报告出来 */
function walkCode(root: Node, visitor: CodeVisitor, modesOf: (name: string, count: number) => ParamMode[] | null, locals: string[] = []): void {
  const scopes: Set<string>[] = [new Set(locals)];
  const isLocal = (name: string) => scopes.some((scope) => scope.has(name));
  const scoped = (body: () => void) => {
    scopes.push(new Set());
    body();
    scopes.pop();
  };
  /** v.x、a[i]：下标里的表达式是读 */
  const visitLeft = (left: Node, base: Node | null): void => {
    if (left === base) return;
    if (left.type === "group") visitLeft(left.expression, base);
    else if (left.type === "postfix") {
      visitLeft(left.expression, base);
      visit(left.postfix);
    } else visit(left);
  };
  const visit = (node: Node): void => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    switch (node.type) {
      case "identifier":
        if (!isLocal(node.identifier)) visitor.read(node.identifier);
        return;
      case "field_selection":
        return;
      case "declarator_list":
        for (const d of node.declarations ?? []) {
          visit(d.quantifier);
          visit(d.initializer);
          scopes[scopes.length - 1].add(d.identifier.identifier);
        }
        return;
      case "compound_statement":
        scoped(() => visit(node.statements));
        return;
      case "for_statement":
        scoped(() => {
          visit(node.init);
          visit(node.condition);
          visit(node.operation);
          visit(node.body);
        });
        return;
      case "if_statement":
        visit(node.condition);
        scoped(() => visit(node.body));
        if (node.else) scoped(() => visit(node.else));
        return;
      case "while_statement":
        visit(node.condition);
        scoped(() => visit(node.body));
        return;
      case "do_statement":
        scoped(() => visit(node.body));
        visit(node.expression);
        return;
      case "switch_statement":
        visit(node.expression);
        scoped(() => visit(node.cases));
        return;
      case "return_statement":
      case "discard_statement":
        visitor.exit();
        visit(node.expression);
        return;
      case "function_call": {
        const name = calleeName(node.identifier);
        if (name) visitor.call(name);
        else visit(node.identifier);
        const args = callArgs(node);
        const modes = name ? modesOf(name, args.length) : null;
        args.forEach((arg, i) => {
          const mode = modes?.[i] ?? "in";
          if (mode === "in") {
            visit(arg);
            return;
          }
          const base = assignedBase(arg);
          if (base && !isLocal(base.identifier)) {
            visitor.write(base.identifier);
            if (mode === "inout") visitor.read(base.identifier);
          }
          visitLeft(arg, base);
        });
        return;
      }
      default:
    }
    if (node.type === "assignment" || node.type === "postfix" || node.type === "unary") {
      const parts = assignmentParts(node);
      if (parts) {
        if (node.type === "assignment") visit(node.right);
        const base = assignedBase(parts.left);
        if (base && !isLocal(base.identifier)) {
          visitor.write(base.identifier);
          if (!parts.plain || stripGroup(parts.left) !== base) visitor.read(base.identifier);
        }
        visitLeft(parts.left, base);
        return;
      }
    }
    for (const key of Object.keys(node)) {
      if (key !== "location" && key !== "whitespace") visit(node[key]);
    }
  };
  visit(root);
}

class GraphBuilder implements TexEnv {
  readonly functions: Map<string, { ret: string; params: string[] }[]>;
  readonly structs: Map<string, Map<string, string>>;
  readonly graphStyle = true;
  private readonly printer = new TexPrinter(this);
  private readonly detail: SkeletonBuilder;
  private readonly notes: SourceNotes;
  private readonly info = new Map<string, FunctionInfo>();
  private readonly macroDeps = new Map<string, Sink>();
  /** 内建输入：着色器头部注入的 uniform、in 变量，加上 mainImage 的坐标参数 */
  private readonly builtins = new Set<string>();
  /** 每个像素不一样的输入（fragCoord、vUV）：它们自己，和用到它们的输入类变量，在图上是盒子 */
  private readonly coordinates = new Set<string>();
  /** 注入的坐标（vUV），不是 mainImage 的参数 */
  private readonly varyings: Set<string>;
  private readonly mutableGlobals = new Map<string, Sym>();

  private readonly scopes: Map<string, Sym>[] = [new Map(), new Map()];
  private current = new Map<Sym, Version | null>();
  private readonly versions: Version[] = [];
  private readonly blocks: Block[] = [];
  private readonly readOf = new Map<Node, { sym: Sym; version: Version | null }>();
  private readonly exitBlocks: Block[] = [];

  /** 打印时代入到了指数里的版本 */
  private readonly inExponent = new Set<Version>();
  /** 不带花括号的 if 分支：探针要插在它后面时得先包一层花括号 */
  private readonly braceless = new Set<Node>();
  /** mainImage 的参数（fragCoord）的类型：灰标签要标，它们不在着色器头部的清单里 */
  private readonly paramTypes = new Map<string, string>();
  /** 入口的参数，不含第一个（输出）；没写名字的是空字符串 */
  private readonly params: string[] = [];
  private readonly keyCounts = new Map<string, number>();
  /** 正在走的声明或表达式语句：函数写的变量，探针插在这条语句后面 */
  private currentStatement: Node | null = null;
  private readonly lastVersion = new Map<Sym, Version>();
  /** 代码块流出的变量里，后面确实有人读的 */
  private readonly reachedFlows = new Set<Version>();
  private readonly draftOf = new Map<Version | Block, Draft>();
  private readonly functionDrafts = new Map<string, Draft>();
  /** mainImage 函数体的花括号后面 */
  private bodyFrom = 0;

  constructor(private readonly parsed: ParsedShader) {
    this.detail = new SkeletonBuilder(parsed.text, parsed.macros, parsed.entry, { detail: true });
    this.notes = new SourceNotes(parsed.text);
    this.functions = this.detail.functions;
    this.structs = this.detail.structs;
    const { uniforms, varyings } = headerInputs(parsed.entry);
    this.varyings = varyings;
    uniforms.forEach((name) => this.builtins.add(name));
    varyings.forEach((name) => {
      this.builtins.add(name);
      this.coordinates.add(name);
    });
    // 不是注入的，但和 fragCoord 是一回事
    this.builtins.add("gl_FragCoord");
    this.coordinates.add("gl_FragCoord");
    // 模型的内壁和外壁：看得见两边，用到它的要有图。平面上恒为真，不算输入
    if (this.model) this.builtins.add("gl_FrontFacing");
  }

  private get model(): boolean {
    return this.parsed.entry === "mainSurface";
  }

  // ------------------------------------------------------------ 打印器的环境

  lookup(name: string): string | undefined {
    return this.detail.lookup(name);
  }

  typeName(name: string): string {
    return this.detail.typeName(name);
  }

  /** 公式里的变量：能代入的换成它的式子，不能的写名字，不是最后一个版本的带上标 */
  substitute(node: Node, small: boolean): Printed | undefined {
    const read: { sym: Sym; version: Version | null } | undefined = node.type === "version_read" ? node : node.type === "identifier" ? this.readOf.get(node) : undefined;
    if (!read) return undefined;
    if (read.version?.inline && read.version.value) {
      if (this.printer.exponentDepth) this.inExponent.add(read.version);
      return this.printer.expr(read.version.value, small);
    }
    return { tex: this.nameOf(read.sym, read.version), prec: P.atom, type: read.sym.type, plain: true };
  }

  private nameOf(sym: Sym, version: Version | null): string {
    const base = nameTex(sym.name);
    if (!version || version.kind === "initial" || version === this.lastVersion.get(sym)) return base;
    return `{${base}${versionSup(`${version.row}${"'".repeat(version.gate)}`)}}`;
  }

  // ------------------------------------------------------------ 准备：全局变量、函数

  private collectGlobals(): void {
    for (const node of this.parsed.program) {
      if (node.type !== "declaration_statement" || node.declaration.type !== "declarator_list") continue;
      const list = node.declaration;
      const qualifiers = JSON.stringify(list.specified_type.qualifiers ?? []);
      for (const d of list.declarations ?? []) {
        const name: string = d.identifier.identifier;
        if (/"uniform"/.test(qualifiers)) this.builtins.add(name);
        else if (!/"const"/.test(qualifiers)) {
          const type = this.printer.specifierType(list.specified_type.specifier);
          // 数组不能当成普通变量：探针插进去编译不过
          const sym: Sym = { name, type: d.quantifier?.length ? `${type}[]` : type, builtin: false };
          this.mutableGlobals.set(name, sym);
          this.scopes[0].set(name, sym);
          this.current.set(sym, this.initialVersion(sym));
        }
      }
    }
  }

  private initialVersion(sym: Sym): Version {
    return { index: -1, sym, kind: "initial", value: null, left: null, row: 0, sink: newSink(), block: null, inline: false, aside: false, keepLine: false, gate: 0, span: null, probe: null };
  }

  private modesOf = (name: string, count: number): ParamMode[] | null => {
    const fn = this.info.get(name);
    return fn ? fn.modes.get(count) ?? [...fn.modes.values()][0] ?? null : null;
  };

  /** 宏依赖了什么：#define T iTime 之后，用 T 的变量就依赖 iTime */
  private macroSink(name: string): Sink | null {
    if (!this.parsed.macroBodies.has(name)) return null;
    const known = this.macroDeps.get(name);
    if (known) return known;
    const sink = newSink();
    this.macroDeps.set(name, sink); // 宏里写到自己时不会死循环
    for (const [token] of this.parsed.macroBodies.get(name)!.matchAll(/[A-Za-z_]\w*/g)) {
      if (this.builtins.has(token)) sink.inputs.add(token);
      else if (this.info.has(token)) sink.helpers.add(token);
      else if (TEXTURE_CALL.test(token)) sink.texture = true;
      else {
        const inner = token === name ? null : this.macroSink(token);
        if (inner) mergeSink(sink, inner);
      }
    }
    return sink;
  }

  private collectFunctions(): void {
    const fns = this.parsed.program.filter((n) => n.type === "function" && n.prototype.header.name.identifier !== this.parsed.entry);
    for (const fn of fns) {
      const name: string = fn.prototype.header.name.identifier;
      const params: Node[] = fn.prototype.parameters ?? [];
      const modes: ParamMode[] = params.map((p) => {
        const q = JSON.stringify(p.qualifier ?? []);
        return /"inout"/.test(q) ? "inout" : /"out"/.test(q) ? "out" : "in";
      });
      const info: FunctionInfo = this.info.get(name) ?? { nodes: [], modes: new Map(), calls: new Set(), inputs: new Set(), globalWrites: new Set(), globalReads: new Set() };
      info.nodes.push(fn);
      info.modes.set(params.filter((p) => p.identifier).length, modes);
      this.info.set(name, info);
    }
    for (const fn of fns) {
      const info = this.info.get(fn.prototype.header.name.identifier)!;
      const params = (fn.prototype.parameters ?? []).filter((p: Node) => p.identifier).map((p: Node) => p.identifier.identifier);
      const addMacro = (name: string) => {
        const sink = this.macroSink(name);
        sink?.inputs.forEach((i) => info.inputs.add(i));
        sink?.helpers.forEach((h) => info.calls.add(h));
      };
      walkCode(
        fn.body,
        {
          read: (name) => {
            if (this.mutableGlobals.has(name)) info.globalReads.add(name);
            else if (this.builtins.has(name)) info.inputs.add(name);
            else addMacro(name);
          },
          write: (name) => {
            if (this.mutableGlobals.has(name)) info.globalWrites.add(name);
          },
          call: (name) => {
            if (this.info.has(name)) info.calls.add(name);
            else addMacro(name);
          },
          exit: () => {},
        },
        this.modesOf,
        params,
      );
    }
    // 函数调用的函数写的全局变量，也算这个函数写的
    let changed = true;
    while (changed) {
      changed = false;
      for (const info of this.info.values()) {
        for (const callee of info.calls) {
          const other = this.info.get(callee);
          if (!other) continue;
          for (const [from, into] of [[other.globalWrites, info.globalWrites], [other.globalReads, info.globalReads]]) {
            for (const name of from) {
              if (!into.has(name)) {
                into.add(name);
                changed = true;
              }
            }
          }
        }
      }
    }
  }

  // ------------------------------------------------------------ 建图：走 mainImage，产生版本

  private resolve(name: string): Sym | null {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const sym = this.scopes[i].get(name);
      if (sym) return sym;
    }
    return null;
  }

  private declare(name: string, type: string): Sym {
    const scope = this.scopes[this.scopes.length - 1];
    const before = scope.get(name);
    const sym: Sym = { name, type, builtin: false, first: before?.first ?? before };
    scope.set(name, sym);
    return sym;
  }

  private define(sym: Sym, kind: Version["kind"], value: Node | null, sink: Sink, left: Node | null, row: number, span: [number, number] | null = null): Version {
    const version: Version = { index: this.versions.length, sym, kind, value, left, row, sink, block: null, inline: false, aside: false, keepLine: false, gate: 0, span, probe: null };
    this.versions.push(version);
    this.current.set(sym, version);
    return version;
  }

  /**
   * 探针目标：这条语句后面这个变量的值。给逐行页签里没有对应行的版本用：if 汇合之后、循环之后、函数写的变量。
   * statement 为空：写在条件表达式里的（if (f(x, p) > 0.0)），后面没有地方插。
   */
  private probeAfter(sym: Sym, statement: Node | null, key: string, label: string): ProbeTarget | null {
    if (!statement || !isProbeType(sym.type)) return null;
    const from: number = statement.location.start.offset;
    const blocked = this.detail.probeBlocked();
    const site = blocked ? null : { at: statementEnd(statement), wrapFrom: this.braceless.has(statement) ? from : null };
    return { key, label, name: sym.name, type: sym.type, site, also: [], blocked };
  }

  /**
   * 盒子最终的值。写在 #if 里时，这个盒子里前面的每次赋值后面也要插（见 ProbeTarget.also）。
   * 解析时看不见 #if，#else 那份好像盖掉了 #if 那份，所以没进图的版本也算；进了别的盒子的不算
   */
  private finalProbe(draft: Draft, last: Version | undefined): ProbeTarget | null {
    const probe = last?.probe ?? null;
    const at = probe?.site?.at;
    if (!probe || !last || at === undefined || !this.parsed.conditionals.some(([from, to]) => from <= at && at <= to)) return probe;
    const variable = (sym: Sym) => sym.first ?? sym;
    const also = new Map<number, ProbeSite>();
    for (const version of this.versions) {
      const site = version.probe?.site;
      if (!site || version.index >= last.index || site.at === at) continue;
      if (variable(version.sym) !== variable(last.sym) || version.sym.type !== last.sym.type) continue;
      const owner = this.draftOf.get(version.kind === "flow" ? version.block! : version);
      if (!owner || owner === draft) also.set(site.at, site);
    }
    return { ...probe, also: [...also.values()] };
  }

  /** fragCoord、vUV 没有赋值语句：插在 mainImage 开头，看它自己的值 */
  private coordinateProbe(name: string): ProbeTarget | null {
    if (!this.coordinates.has(name)) return null;
    const blocked = this.detail.probeBlocked();
    const expression = name === "gl_FragCoord" ? "gl_FragCoord.xy" : name;
    const type = this.paramTypes.get(name) ?? "vec2";
    return { key: `${name}#in`, label: name, name: expression, type, site: blocked ? null : { at: this.bodyFrom, wrapFrom: null }, also: [], blocked };
  }

  /** 没有版本号的探针目标，按同名的第几个来认 */
  private occurrenceKey(name: string, kind: string): string {
    const key = `${name}#${kind}`;
    const count = (this.keyCounts.get(key) ?? 0) + 1;
    this.keyCounts.set(key, count);
    return `${key}${count}`;
  }

  private addRead(sink: Sink, sym: Sym, version: Version | null): void {
    if (!version) return;
    if (version.kind !== "initial") sink.reads.push(version);
    else if (sym.builtin) sink.inputs.add(sym.name);
  }

  private addName(name: string, sink: Sink): void {
    if (this.builtins.has(name)) sink.inputs.add(name);
    else {
      const macro = this.macroSink(name);
      if (macro) mergeSink(sink, macro);
    }
  }

  private read(node: Node, sink: Sink): void {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) this.read(item, sink);
      return;
    }
    if (node.type === "identifier") {
      const sym = this.resolve(node.identifier);
      if (sym) {
        const version = this.current.get(sym) ?? null;
        this.readOf.set(node, { sym, version });
        this.addRead(sink, sym, version);
      } else this.addName(node.identifier, sink);
      return;
    }
    if (node.type === "field_selection") return;
    if (node.type === "function_call") {
      this.call(node, sink);
      return;
    }
    if (node.type === "assignment" || node.type === "postfix" || node.type === "unary") {
      const parts = assignmentParts(node);
      if (parts) {
        const version = this.assign(node, parts);
        if (version) sink.reads.push(version);
        return;
      }
    }
    for (const key of Object.keys(node)) {
      if (key !== "location" && key !== "whitespace") this.read(node[key], sink);
    }
  }

  /** v.x、a[i] 的下标：是读；基础变量本身不算在这里 */
  private readLeft(left: Node, base: Node, sink: Sink): void {
    if (left === base) return;
    if (left.type === "group") this.readLeft(left.expression, base, sink);
    else if (left.type === "postfix") {
      this.readLeft(left.expression, base, sink);
      this.read(left.postfix, sink);
    }
  }

  private assign(node: Node, parts: { left: Node; value: Node; plain: boolean }): Version | null {
    const sink = newSink();
    if (node.type === "assignment") this.read(node.right, sink);
    const base = assignedBase(parts.left);
    const sym = base && this.resolve(base.identifier);
    if (!base || !sym) return null;
    const prior = this.current.get(sym) ?? null;
    const partial = stripGroup(parts.left) !== base;
    if (!parts.plain || partial) {
      this.readOf.set(base, { sym, version: prior });
      this.readLeft(parts.left, base, sink);
      this.addRead(sink, sym, prior);
      if (partial && prior) prior.keepLine = true;
    }
    const row = this.detail.rowOf.get(node);
    const version = this.define(sym, "value", parts.value, sink, partial ? parts.left : null, row?.version ?? prior?.row ?? 0, row ? [row.from, row.to] : null);
    if (row?.probeable) version.probe = rowProbe(row);
    return version;
  }

  private call(node: Node, sink: Sink): void {
    const name = calleeName(node.identifier);
    const args = callArgs(node);
    const fn = name ? this.info.get(name) : undefined;
    if (!fn) {
      if (name) {
        if (TEXTURE_CALL.test(name)) sink.texture = true;
        this.addName(name, sink);
      } else this.read(node.identifier, sink);
      this.read(args, sink);
      return;
    }
    const callSink = newSink();
    callSink.helpers.add(name!);
    const modes = this.modesOf(name!, args.length) ?? [];
    const outs: Node[] = [];
    args.forEach((arg, i) => {
      const mode = modes[i] ?? "in";
      if (mode !== "out") this.read(arg, callSink);
      if (mode !== "in") outs.push(arg);
    });
    for (const global of fn.globalReads) {
      const sym = this.mutableGlobals.get(global)!;
      this.addRead(callSink, sym, this.current.get(sym) ?? null);
    }
    mergeSink(sink, callSink);
    const copy = () => {
      const s = newSink();
      mergeSink(s, callSink);
      return s;
    };
    for (const arg of outs) {
      const base = assignedBase(arg);
      const sym = base && this.resolve(base.identifier);
      if (!base || !sym) continue;
      const prior = this.current.get(sym) ?? null;
      const partial = stripGroup(arg) !== base;
      if (partial && prior) prior.keepLine = true;
      const version = this.define(sym, "effect", node, copy(), partial ? arg : null, prior?.row ?? 0, spanOfHead(node));
      version.probe = this.probeAfter(sym, this.currentStatement, this.occurrenceKey(sym.name, "call"), sym.name);
    }
    for (const global of fn.globalWrites) {
      const sym = this.mutableGlobals.get(global)!;
      const prior = this.current.get(sym) ?? null;
      const sinkOfWrite = copy();
      this.addRead(sinkOfWrite, sym, prior);
      const version = this.define(sym, "effect", node, sinkOfWrite, null, prior?.row ?? 0, spanOfHead(node));
      version.probe = this.probeAfter(sym, this.currentStatement, this.occurrenceKey(sym.name, "call"), sym.name);
    }
  }

  private declaration(list: Node): void {
    const type = this.printer.specifierType(list.specified_type.specifier);
    for (const d of list.declarations ?? []) {
      const name: string = d.identifier.identifier;
      const declared = d.quantifier?.length ? `${type}[]` : type;
      if (!d.initializer) {
        this.current.set(this.declare(name, declared), null);
        continue;
      }
      const sink = newSink();
      this.read(d.initializer, sink);
      // 作用域从初值后面开始：float x = x; 右边的 x 是外面那个
      const sym = this.declare(name, declared);
      const row = this.detail.rowOf.get(d);
      const version = this.define(sym, "value", d.initializer, sink, null, row?.version ?? 0, row ? [row.from, row.to] : null);
      if (row?.probeable) version.probe = rowProbe(row);
    }
  }

  /** 这条赋值会调用写 out 参数或全局变量的函数：展开成分段函数就说不清了 */
  private hasEffects(node: Node): boolean {
    if (!node || typeof node !== "object") return false;
    if (Array.isArray(node)) return node.some((item) => this.hasEffects(item));
    if (node.type === "function_call") {
      const name = calleeName(node.identifier);
      const fn = name ? this.info.get(name) : undefined;
      if (fn && (fn.globalWrites.size || [...fn.modes.values()].some((modes) => modes.some((m) => m !== "in")))) return true;
    }
    return Object.keys(node).some((key) => key !== "location" && key !== "whitespace" && this.hasEffects(node[key]));
  }

  /** 走一个分支里的赋值，返回每个目标写出的版本 */
  private branchVersions(branch: Node | undefined): Map<string, Version> {
    const out = new Map<string, Version>();
    if (!branch) return out;
    const statements: Node[] = branch.type === "compound_statement" ? branch.statements : [branch];
    for (const statement of statements) {
      const parts = assignmentParts(statement.expression)!;
      const version = this.assign(statement.expression, parts);
      if (version) out.set(sourceOf(parts.left, this.parsed.text), version);
    }
    return out;
  }

  /** 简单的 if：在赋值链上加一个版本，它的值是分段函数 */
  private piecewise(node: Node, targets: PiecewiseTarget[]): void {
    const conditionSink = newSink();
    this.read(node.condition, conditionSink);
    const before = this.current;
    this.current = new Map(before);
    const thenVersions = this.branchVersions(node.body);
    this.current = new Map(before);
    const elseVersions = this.branchVersions(node.else?.[1]);
    this.current = before;
    for (const target of targets) {
      const sym = this.resolve(assignedBase(target.left)!.identifier);
      if (!sym) continue;
      const prior = before.get(sym) ?? null;
      const thenVersion = thenVersions.get(target.key);
      const elseVersion = elseVersions.get(target.key);
      if (stripGroup(target.left) === assignedBase(target.left)) {
        this.join(sym, thenVersion ?? prior, elseVersion ?? prior, conditionSink, node);
        continue;
      }
      // 按分量写入：两段直接用各自的式子，没写的那段就是左边本身
      const sink = newSink();
      mergeSink(sink, conditionSink);
      if (thenVersion) mergeSink(sink, thenVersion.sink);
      if (elseVersion) mergeSink(sink, elseVersion.sink);
      this.addRead(sink, sym, prior);
      if (prior) prior.keepLine = true;
      const value = { type: "cases", then: thenVersion?.value ?? target.left, condition: node.condition, otherwise: elseVersion?.value ?? target.left };
      const row = Math.max(thenVersion?.row ?? 0, elseVersion?.row ?? 0);
      const version = this.define(sym, "value", value, sink, target.left, row, spanOfHead(node));
      version.probe = this.probeAfter(sym, node, `${sym.name}#${row}'`, versionLabel(sym.name, row, 1));
    }
  }

  /** 两个分支汇合：这个变量的新版本是分段函数，两段各读一个版本，能代入的自然就代入了 */
  private join(sym: Sym, thenVersion: Version | null, elseVersion: Version | null, condition: Sink, statement: Node): void {
    const sink = newSink();
    mergeSink(sink, condition);
    const part = (version: Version | null) => {
      this.addRead(sink, sym, version);
      return { type: "version_read", sym, version };
    };
    const value = { type: "cases", then: part(thenVersion), condition: statement.condition, otherwise: part(elseVersion) };
    const row = Math.max(thenVersion?.row ?? 0, elseVersion?.row ?? 0);
    const version = this.define(sym, "value", value, sink, null, row, spanOfHead(statement));
    const primes = (part: Version | null) => (part?.row === row ? part.gate : 0);
    version.gate = Math.max(primes(thenVersion), primes(elseVersion)) + 1;
    version.probe = this.probeAfter(sym, statement, `${sym.name}#${row}${"'".repeat(version.gate)}`, versionLabel(sym.name, row, version.gate));
  }

  /**
   * 其他的 if：两个分支都当普通语句走，块内的变量和块外的一样出盒子、一样合并。
   * 只有块外用得到的变量在汇合的地方多一个版本。shader 的主体常常整个包在 if (t < FAR) 里，收成一个盒子就什么结构都看不到了。
   */
  private unfold(node: Node): void {
    const condition = newSink();
    this.read(node.condition, condition);
    const before = this.current;
    const walk = (branch: Node | undefined) => {
      this.current = new Map(before);
      if (branch) {
        if (branch.type !== "compound_statement") this.braceless.add(branch);
        this.statement(branch);
      }
      return this.current;
    };
    const afterThen = walk(node.body);
    const afterElse = walk(node.else?.[1]);
    this.current = before;
    // 分支里声明的变量不在 before 里，出了分支就用不到了
    for (const sym of before.keys()) {
      const thenVersion = afterThen.get(sym) ?? null;
      const elseVersion = afterElse.get(sym) ?? null;
      if (thenVersion !== elseVersion) this.join(sym, thenVersion, elseVersion, condition, node);
    }
  }

  /** 里面有 return、discard：后面的代码不一定走得到 */
  private exitsEarly(node: Node): boolean {
    let exits = false;
    const ignore = () => {};
    walkCode(node, { read: ignore, write: ignore, call: ignore, exit: () => (exits = true) }, this.modesOf);
    return exits;
  }

  /** 所有循环、switch、提前退出的 if：整个块是一个盒子。块里赋值的变量从这个盒子流出，块内声明的局部变量不出盒子 */
  private block(node: Node, kind: Block["kind"]): void {
    const reads = new Set<Sym>();
    const writes = new Set<Sym>();
    const sink = newSink();
    let exits = false;
    walkCode(
      node,
      {
        read: (name) => {
          const sym = this.resolve(name);
          if (sym) reads.add(sym);
          else this.addName(name, sink);
        },
        write: (name) => {
          const sym = this.resolve(name);
          if (sym) writes.add(sym);
        },
        call: (name) => {
          const fn = this.info.get(name);
          if (!fn) {
            if (TEXTURE_CALL.test(name)) sink.texture = true;
            this.addName(name, sink);
            return;
          }
          sink.helpers.add(name);
          fn.globalReads.forEach((g) => reads.add(this.mutableGlobals.get(g)!));
          fn.globalWrites.forEach((g) => writes.add(this.mutableGlobals.get(g)!));
        },
        exit: () => {
          exits = true;
        },
      },
      this.modesOf,
    );
    // 块里写的变量也算依赖：循环可能一次都不走、if 可能不成立，这时候流出去的还是原来的值
    for (const sym of new Set([...reads, ...writes])) this.addRead(sink, sym, this.current.get(sym) ?? null);

    const block: Block = { index: this.blocks.length, kind, line: node.location.start.line, statement: node, sink, flows: [] };
    this.blocks.push(block);
    if (exits) this.exitBlocks.push(block);
    const rows = this.detail.rowsOf(node);
    for (const sym of writes) {
      const prior = this.current.get(sym);
      const inBlock = rows.filter((row) => row.kind === "assign" && row.name === sym.name).map((row) => (row as { version: number }).version);
      const flow = this.define(sym, "flow", null, newSink(), null, Math.max(prior?.row ?? 0, ...inBlock));
      flow.block = block;
      flow.probe = this.probeAfter(sym, node, this.occurrenceKey(sym.name, "flow"), sym.name);
      block.flows.push(flow);
    }
  }

  /** 返回 true：走到了无条件的 return，后面的代码不会执行 */
  private statement(node: Node): boolean {
    this.currentStatement = node.type === "declaration_statement" || node.type === "expression_statement" ? node : null;
    switch (node.type) {
      case "compound_statement": {
        this.scopes.push(new Map());
        const done = this.statements(node.statements);
        this.scopes.pop();
        return done;
      }
      case "declaration_statement":
        if (node.declaration.type === "declarator_list") this.declaration(node.declaration);
        return false;
      case "expression_statement":
        if (node.expression) this.read(node.expression, newSink());
        return false;
      case "if_statement": {
        const targets = piecewiseTargets(node, this.parsed.text);
        if (targets && !this.hasEffects(node.body) && !this.hasEffects(node.else)) this.piecewise(node, targets);
        else if (this.exitsEarly(node)) this.block(node, "条件");
        else this.unfold(node);
        return false;
      }
      case "for_statement":
      case "while_statement":
      case "do_statement":
        this.block(node, "循环");
        return false;
      case "switch_statement":
        this.block(node, "条件");
        return false;
      case "return_statement":
      case "discard_statement":
        return true;
      default:
        return false;
    }
  }

  private statements(list: Node[]): boolean {
    return list.some((statement) => this.statement(statement));
  }

  // ------------------------------------------------------------ 收拢：版本 → 节点

  private owner(version: Version): Draft {
    return this.draftOf.get(version.kind === "flow" ? version.block! : version)!;
  }

  private functionDraft(name: string): Draft {
    let draft = this.functionDrafts.get(name);
    if (!draft) {
      draft = { kind: "function", versions: [], block: null, fn: name, sym: null };
      this.functionDrafts.set(name, draft);
    }
    return draft;
  }

  private depsOf(draft: Draft): Set<Draft> {
    const out = new Set<Draft>();
    const addSink = (sink: Sink) => {
      for (const read of sink.reads) out.add(this.owner(read));
      for (const block of sink.blocks) out.add(this.draftOf.get(block)!);
      for (const helper of sink.helpers) out.add(this.functionDraft(helper));
    };
    if (draft.block) addSink(draft.block.sink);
    for (const version of draft.versions) addSink(version.sink);
    if (draft.fn) for (const callee of this.info.get(draft.fn)!.calls) if (this.info.has(callee)) out.add(this.functionDraft(callee));
    out.delete(draft);
    return out;
  }

  /** a 经过别的节点能走到 b：这时把 a 和 b 收成一个节点就会有环 */
  private bridged(a: Draft, b: Draft): boolean {
    const seen = new Set<Draft>([a]);
    const stack = [...this.depsOf(a)].filter((d) => d !== b);
    while (stack.length) {
      const d = stack.pop()!;
      if (d === b) return true;
      if (seen.has(d)) continue;
      seen.add(d);
      stack.push(...this.depsOf(d));
    }
    return false;
  }

  /** 从 fragColor 的最后一个版本往回走，走不到的（被覆盖的、没人用的）不进图 */
  private reachable(output: Version): { versions: Version[]; blocks: Block[] } {
    const versions = new Set<Version>();
    const blocks = new Set<Block>();
    const visitSink = (sink: Sink) => {
      sink.reads.forEach(visit);
      sink.blocks.forEach(visitBlock);
    };
    const visitBlock = (block: Block) => {
      if (blocks.has(block)) return;
      blocks.add(block);
      visitSink(block.sink);
    };
    const visit = (version: Version) => {
      if (versions.has(version)) return;
      versions.add(version);
      if (version.kind === "flow") visitBlock(version.block!);
      else visitSink(version.sink);
    };
    visit(output);
    const byIndex = (a: { index: number }, b: { index: number }) => a.index - b.index;
    return { versions: [...versions].sort(byIndex), blocks: [...blocks].sort(byIndex) };
  }

  private draftAll(versions: Version[], blocks: Block[], output: Version): Draft {
    for (const block of blocks) this.draftOf.set(block, { kind: "block", versions: [], block, fn: null, sym: null });
    const bySym = new Map<Sym, Version[]>();
    for (const version of versions) {
      this.lastVersion.set(version.sym, version);
      if (version.kind === "flow") {
        this.reachedFlows.add(version);
        continue;
      }
      this.draftOf.set(version, { kind: "variable", versions: [version], block: null, fn: null, sym: version.sym });
      bySym.set(version.sym, [...(bySym.get(version.sym) ?? []), version]);
    }
    // 从最后一个版本往前收，收了会有环就另起一个。只有一个版本读它时跟着那个版本走：
    // col = vec3(0); if (t < FAR) { 写 col... } 里，初始值只有汇合的地方读，和分支里的版本没关系
    for (const list of bySym.values()) {
      let group = this.draftOf.get(list[list.length - 1])!;
      for (let i = list.length - 2; i >= 0; i--) {
        const earlier = this.draftOf.get(list[i])!;
        const readers = list.slice(i + 1).filter((v) => v.sink.reads.includes(list[i]));
        const target = readers.length === 1 ? this.draftOf.get(readers[0])! : group;
        if (this.bridged(target, earlier) || this.bridged(earlier, target)) {
          group = earlier;
          continue;
        }
        target.versions.unshift(...earlier.versions);
        for (const version of earlier.versions) this.draftOf.set(version, target);
      }
    }
    const top = this.draftOf.get(output)!;
    top.kind = "output";
    return top;
  }

  /**
   * 哪些版本代入到读它的地方。不代入的：盒子的最后一个版本（它就是这个盒子）、被别的盒子读到的、
   * 按分量写入的、函数调用写的、读了两次以上的（n = n / (‖n‖ + 1e-5) 代入两遍公式就没法看了），
   * 还有太长的、会被压进指数的。求和接着加不算太长：glass += a; glass += b 写成一串，按项分行就好。
   * versions 是代码顺序，算长度时前面的版本已经定了要不要代入。
   */
  private markInline(versions: Version[], blocks: Block[]): void {
    const readers = new Map<Version, Draft[]>();
    const note = (sink: Sink, draft: Draft) => {
      for (const read of sink.reads) readers.set(read, [...(readers.get(read) ?? []), draft]);
    };
    for (const version of versions) if (version.kind !== "flow") note(version.sink, this.owner(version));
    for (const block of blocks) note(block.sink, this.draftOf.get(block)!);
    for (const version of versions) {
      if (version.kind !== "value" || version.left || version.keepLine) continue;
      const draft = this.owner(version);
      const seenBy = readers.get(version) ?? [];
      if (version === draft.versions[draft.versions.length - 1] || seenBy.length !== 1 || seenBy[0] !== draft) continue;
      version.inline = true;
      const reader = draft.versions.find((v) => v.sink.reads.includes(version));
      if (!reader || this.continuesSum(reader, version)) continue;
      // 分段函数的每一段自己占一行，只看这一段
      const line = reader.value.type === "cases" ? version.value : reader.value;
      const tooLong = visibleLength(this.printer.expr(line).tex) > CHAIN_MAX_CHARS;
      const tooSmall = this.inExponent.has(version) && visibleLength(this.printer.expr(version.value).tex) > EXPONENT_MAX_CHARS;
      version.inline = !tooLong && !tooSmall;
    }
  }

  /** reader 是不是在 version 后面接着加：x += a、x = x - a */
  private continuesSum(reader: Version, version: Version): boolean {
    return this.sumPrior(reader) === version;
  }

  /** 这个版本是在哪个版本后面接着加的 */
  private sumPrior(version: Version): Version | null {
    const value = version.value;
    if (value?.type !== "binary" || !/^[+-]$/.test(value.operator.literal)) return null;
    const left = stripGroup(value.left);
    const read = left.type === "identifier" ? this.readOf.get(left)?.version ?? null : null;
    return read?.sym === version.sym ? read : null;
  }

  // ------------------------------------------------------------ 标出输入类

  private markInputs(drafts: Draft[]): void {
    const memo = new Map<Draft, boolean>();
    const check = (draft: Draft): boolean => {
      const known = memo.get(draft);
      if (known !== undefined) return known;
      memo.set(draft, false);
      let ok = draft.kind === "variable";
      for (const version of draft.versions) {
        if (version.kind !== "value" || version.sink.helpers.size || version.sink.texture) ok = false;
        for (const input of version.sink.inputs) if (input !== STATIC_UNIFORM && !this.coordinates.has(input)) ok = false;
        for (const read of version.sink.reads) {
          const other = this.owner(read);
          if (other !== draft && !check(other)) ok = false;
        }
      }
      memo.set(draft, ok);
      return ok;
    };
    const inputs = drafts.filter(check);
    for (const draft of inputs) draft.kind = "inputVar";
    // 直接或间接用到坐标的。输入类只依赖输入类，一轮一轮往外标，标到没有新的为止
    let changed = true;
    while (changed) {
      changed = false;
      for (const draft of inputs) {
        if (draft.kind === "coordinate") continue;
        if (!this.usesCoordinates(draft) && ![...this.depsOf(draft)].some((dep) => dep.kind === "coordinate")) continue;
        draft.kind = "coordinate";
        changed = true;
      }
    }
  }

  /**
   * 直接用到的内建输入。函数不是盒子，它自己读的坐标（vUV）算在用它的盒子上：
   * 不然图上看不出这个盒子跟着坐标变，vUV 也没有线连着
   */
  private builtinsOf(draft: Draft): Set<string> {
    const out = new Set<string>(draft.fn ? this.info.get(draft.fn)!.inputs : []);
    draft.block?.sink.inputs.forEach((name) => out.add(name));
    for (const version of draft.versions) version.sink.inputs.forEach((name) => out.add(name));
    if (draft.fn) return out;
    const seen = new Set<string>();
    const visit = (name: string) => {
      const info = this.info.get(name);
      if (!info || seen.has(name)) return;
      seen.add(name);
      for (const input of info.inputs) if (this.coordinates.has(input)) out.add(input);
      info.calls.forEach(visit);
    };
    for (const dep of this.depsOf(draft)) if (dep.fn) visit(dep.fn);
    return out;
  }

  private usesCoordinates(draft: Draft): boolean {
    return [...this.builtinsOf(draft)].some((name) => this.coordinates.has(name));
  }

  // ------------------------------------------------------------ 合并

  /** 公式里的二元运算和函数调用个数，代入进来和并进来的也算 */
  private countOps(node: Node): number {
    if (!node || typeof node !== "object") return 0;
    if (Array.isArray(node)) return node.reduce((sum: number, item: Node) => sum + this.countOps(item), 0);
    if (node.type === "version_read" || node.type === "identifier") {
      const read = node.type === "identifier" ? this.readOf.get(node) : node;
      return read?.version?.inline || read?.version?.aside ? this.countOps(read.version.value) : 0;
    }
    if (node.type === "field_selection") return 0;
    const own = node.type === "binary" || node.type === "function_call" ? 1 : 0;
    return Object.keys(node).reduce((sum, key) => {
      if (key === "location" || key === "whitespace" || (node.type === "function_call" && key === "identifier")) return sum;
      return sum + this.countOps(node[key]);
    }, own);
  }

  /** 到叶子的最长路径。函数和输入类是灰标签，不算 */
  private height(draft: Draft, memo: Map<Draft, number>): number {
    const known = memo.get(draft);
    if (known !== undefined) return known;
    memo.set(draft, 0); // 建图时已经保证没有环，万一有也别在这里死循环
    // fragCoord、vUV 是最左边一列的盒子，用到它们的至少在第二列
    let value = this.usesCoordinates(draft) ? 1 : 0;
    for (const dep of this.depsOf(draft)) {
      if (dep.kind !== "inputVar" && dep.kind !== "function") value = Math.max(value, this.height(dep, memo) + 1);
    }
    memo.set(draft, value);
    return value;
  }

  /**
   * 从最底层往上反复合并，直到一轮里没有变化。并进去只是不出盒子，名字留在公式里，代入就只剩符号了。
   * 能插进探针的不并：盒子里有它的预览图，并掉就看不见了。所以并的只有 int、bool、数组这些画不出来的。
   */
  private mergeShort(drafts: Draft[]): Draft[] {
    let boxes = drafts;
    let changed = true;
    while (changed) {
      changed = false;
      const memo = new Map<Draft, number>();
      const order = [...boxes].sort((a, b) => this.height(a, memo) - this.height(b, memo));
      for (const draft of order) {
        if (draft.kind !== "variable") continue;
        const lines = draft.versions.filter((v) => !v.inline && !v.aside);
        if (lines.length !== 1 || lines[0].kind !== "value" || lines[0].left || lines[0].probe?.site) continue;
        const users = boxes.filter((other) => other !== draft && other.kind !== "inputVar" && this.depsOf(other).has(draft));
        // 代码块的内容是逐行源码，代入不进去；块里读到的变量要留在图上
        if (users.length !== 1 || users[0].kind === "block" || users[0].kind === "function") continue;
        if (this.countOps(lines[0].value) > MERGE_MAX_OPS) continue;
        const [user] = users;
        user.versions.push(...draft.versions);
        user.versions.sort((a, b) => a.index - b.index);
        lines[0].aside = true;
        for (const version of draft.versions) this.draftOf.set(version, user);
        boxes = boxes.filter((other) => other !== draft);
        changed = true;
      }
    }
    return boxes;
  }

  // ------------------------------------------------------------ 输出

  private leftTex(version: Version): string {
    const name = this.nameOf(version.sym, version);
    if (!version.left) return name;
    const target = stripGroup(version.left);
    const subs = postfixChain(target).suffixes.map((suffix) => this.printer.subscriptOf(suffix));
    return subs.reduce((acc, sub) => `{${acc}}_{${sub}}`, name);
  }

  /** 这一行公式写到的版本：它自己和代入进来的 */
  private sourcesOf(version: Version): Version[] {
    const out = new Set<Version>();
    const visit = (v: Version) => {
      if (out.has(v)) return;
      out.add(v);
      for (const read of v.sink.reads) if (read.inline) visit(read);
    };
    visit(version);
    // 按源码位置：if 汇合的版本排在分支里的版本后面，它的注释却写在 if 上面
    return [...out].sort((a, b) => (a.span?.[0] ?? a.index) - (b.span?.[0] ?? b.index));
  }

  /** 这段代码的源码注释。同一段注释在一个盒子里只留第一次，一段话下面常常有好几条语句 */
  private freshNotes(span: [number, number] | null, seen: Set<string>): string[] {
    if (!span) return [];
    const fresh = this.notes.at(...span).filter((note) => !seen.has(note));
    fresh.forEach((note) => seen.add(note));
    return fresh;
  }

  private notesOf(versions: Version[], seen: Set<string>): string[] {
    return versions.flatMap((version) => this.freshNotes(version.span, seen));
  }

  private termCount(version: Version): number {
    const printed = this.printer.expr(version.value);
    return printed.prec === P.add && printed.terms ? printed.terms.length : 1;
  }

  /** 按项分行时，这个版本写的内容从第几项开始：glass += a 的注释要放在 a 那一行上面 */
  private firstTerm(version: Version): number {
    const prior = this.sumPrior(version);
    if (!prior) return 0;
    return prior.inline ? this.termCount(prior) : 1;
  }

  private lines(draft: Draft, seen: Set<string>): { tex: string[]; notes: string[][]; probes: (ProbeTarget | null)[] } {
    const tex: string[] = [];
    const notes: string[][] = [];
    const probes: (ProbeTarget | null)[] = [];
    for (const version of draft.versions) {
      if (version.inline || version.aside || !version.value) continue;
      const operator = version.kind === "effect" ? "\\leftarrow" : "=";
      const head = `${this.leftTex(version)} ${operator} `;
      const printed = this.printer.expr(version.value);
      const sources = this.sourcesOf(version);
      if (printed.prec === P.add && printed.terms && visibleLength(printed.tex) > LONG_SUM_CHARS) {
        // 每一项的探针看加到这一项为止的结果：这一项是哪个版本写完的。没写完一个版本的项没有按钮
        const finishedAt = new Map<number, Version>();
        for (const source of [...sources].sort((a, b) => a.index - b.index)) finishedAt.set(this.termCount(source) - 1, source);
        printed.terms.forEach((term, i) => {
          // 行首的 + 前面放一个空的 {}，它才算二元运算，间距才对
          tex.push(i === 0 ? `${head}${term}` : `\\quad {} ${term}`);
          notes.push(this.notesOf(sources.filter((source) => this.firstTerm(source) === i), seen));
          probes.push(finishedAt.get(i)?.probe ?? null);
        });
      } else {
        tex.push(`${head}${printed.tex}`);
        notes.push(this.notesOf(sources, seen));
        probes.push(version.probe);
      }
    }
    return { tex, notes, probes };
  }

  /** 并进这个盒子的短变量，代码顺序 */
  private asideLines(draft: Draft, seen: Set<string>): { tex: string[]; notes: string[][]; probes: (ProbeTarget | null)[] } {
    const asides = draft.versions.filter((v) => v.aside);
    return {
      tex: asides.map((v) => `${this.leftTex(v)} = ${this.printer.expr(v.value).tex}`),
      notes: asides.map((v) => this.notesOf(this.sourcesOf(v), seen)),
      probes: asides.map((v) => v.probe),
    };
  }

  /** 逐行的内容配上注释。整行的注释说的是下面一段，只在第一行显示 */
  private annotate(rows: Row[], seen: Set<string>): GraphRow[] {
    return rows.map((row) => {
      const from = row.from;
      if (from === undefined) return row;
      const notes = this.freshNotes([from, row.kind === "assign" ? Math.max(row.to, from + 1) : from + 1], seen);
      return notes.length ? { ...row, notes } : row;
    });
  }

  private functionContent(name: string, seen: Set<string>): { notes: string[]; tex: string[]; rows: GraphRow[] } {
    const notes: string[] = [];
    const tex: string[] = [];
    const rows: GraphRow[] = [];
    for (const fn of this.info.get(name)!.nodes) {
      const { text, macros, entry, program } = this.parsed;
      const content = new SkeletonBuilder(text, macros, entry, { detail: true, functionBody: true }).buildFunction(program, fn);
      notes.push(...this.freshNotes(spanOfHead(fn), seen));
      tex.push(content.tex);
      rows.push(...this.annotate(content.rows, seen));
    }
    return { notes, tex, rows };
  }

  /** 块内的行，顶格显示 */
  private blockRows(block: Block): Row[] {
    const rows = this.detail.rowsOf(block.statement);
    const base = Math.min(...rows.map((row) => row.depth));
    return rows.map((row) => ({ ...row, depth: row.depth - base }));
  }

  /** 盒子上标的数据类型 */
  private typeOf(draft: Draft): string | null {
    if (draft.fn) {
      const returns = [...new Set((this.functions.get(draft.fn) ?? []).map((overload) => overload.ret))];
      return returns.length ? returns.join(" | ") : null;
    }
    return draft.sym ? knownType(draft.sym.type) : null;
  }

  /** 一个节点在内容面板里显示的东西 */
  private contentOf(draft: Draft): Pick<GraphNode, "notes" | "tex" | "texNotes" | "texProbes" | "where" | "whereNotes" | "whereProbes" | "probe" | "rows" | "flows" | "flowProbes" | "flowTypes"> {
    const seen = new Set<string>();
    const none = { notes: [], tex: [], texNotes: [], texProbes: [], where: [], whereNotes: [], whereProbes: [], probe: null, rows: [], flows: [], flowProbes: [], flowTypes: [] };
    if (draft.fn) {
      const content = this.functionContent(draft.fn, seen);
      return { ...none, ...content, texNotes: content.tex.map(() => []), texProbes: content.tex.map(() => null) };
    }
    if (draft.block) {
      const flows = draft.block.flows.filter((f) => this.reachedFlows.has(f));
      return {
        ...none,
        notes: this.freshNotes(spanOfHead(draft.block.statement), seen),
        rows: this.annotate(this.blockRows(draft.block), seen),
        flows: flows.map((f) => f.sym.name),
        flowProbes: flows.map((f) => f.probe),
        flowTypes: flows.map((f) => knownType(f.sym.type)),
        // 第一个真的能插进去的
        probe: flows.find((f) => f.probe?.site)?.probe ?? null,
      };
    }
    const lines = this.lines(draft, seen);
    const asides = this.asideLines(draft, seen);
    const last = draft.versions.filter((v) => !v.inline && !v.aside && v.value).pop();
    // 输出就是原画面，不当成 vec4 变量探
    const final = draft.kind === "output" ? null : this.finalProbe(draft, last);
    return {
      ...none,
      tex: lines.tex,
      texNotes: lines.notes,
      texProbes: lines.probes.map((probe) => (probe && probe === last?.probe ? final : probe)),
      where: asides.tex,
      whereNotes: asides.notes,
      whereProbes: asides.probes,
      probe: final,
    };
  }

  build(main: Node): Graph | null {
    const params: Node[] = main.prototype.parameters ?? [];
    const outName: string | undefined = params[0]?.identifier?.identifier;
    if (!outName) return null;

    this.bodyFrom = this.detail.build(this.parsed.program)?.bodyFrom ?? 0;
    this.collectGlobals();
    this.collectFunctions();

    this.scopes.push(new Map());
    const outSym = this.declare(outName, this.printer.specifierType(params[0].specifier));
    this.current.set(outSym, null);
    this.params.push(...params.slice(1).map((p) => p.identifier?.identifier ?? ""));
    for (const p of params.slice(1)) {
      if (!p.identifier) continue;
      const sym = this.declare(p.identifier.identifier, this.printer.specifierType(p.specifier));
      sym.builtin = true;
      this.paramTypes.set(sym.name, sym.type);
      this.builtins.add(sym.name);
      this.coordinates.add(sym.name);
      this.current.set(sym, this.initialVersion(sym));
    }
    this.scopes.push(new Map());
    this.statements(main.body.statements);

    // 输出只在代码块里写：顶层盒子的值就是从块里流出来的那个
    let output = this.current.get(outSym) ?? null;
    if (!output || output.kind === "flow") {
      const sink = newSink();
      const flow = output;
      this.addRead(sink, outSym, flow);
      output = this.define(outSym, "value", flow ? { type: "version_read", sym: outSym, version: flow } : null, sink, null, flow?.row ?? 0);
    }
    output.sink.blocks.push(...this.exitBlocks);

    const { versions, blocks } = this.reachable(output);
    const top = this.draftAll(versions, blocks, output);
    this.markInline(versions, blocks);

    const unique = (list: Draft[]) => [...new Set(list)];
    const variableDrafts = unique(versions.filter((v) => v.kind !== "flow").map((v) => this.draftOf.get(v)!));
    const blockDrafts = blocks.map((b) => this.draftOf.get(b)!);
    this.markInputs(variableDrafts);

    // 走到的辅助函数：包括函数调用的函数
    const seenFunctions = new Set<string>();
    const visitFunction = (name: string) => {
      if (seenFunctions.has(name) || !this.info.has(name)) return;
      seenFunctions.add(name);
      this.functionDraft(name);
      this.info.get(name)!.calls.forEach(visitFunction);
    };
    for (const draft of [...variableDrafts, ...blockDrafts]) {
      for (const dep of this.depsOf(draft)) if (dep.fn) visitFunction(dep.fn);
    }
    const functionOrder = [...this.info.keys()].filter((name) => seenFunctions.has(name));
    const functionDrafts = functionOrder.map((name) => this.functionDraft(name));

    const firstIndex = (draft: Draft) => draft.block ? draft.block.flows[0]?.index ?? 1e9 : draft.versions[0]?.index ?? 1e9;
    const sourceOrder = [...variableDrafts, ...blockDrafts].sort((a, b) => firstIndex(a) - firstIndex(b));
    const drafts = [...this.mergeShort(sourceOrder), ...functionDrafts];

    return this.assemble(drafts, top);
  }

  private assemble(drafts: Draft[], top: Draft): Graph {
    const ids = new Map<Draft, string>();
    const labels = new Map<Draft, string>();
    const sameLabel = new Map<string, { draft: Draft; last: Version }[]>();
    for (const draft of drafts) {
      if (draft.block) {
        ids.set(draft, `b:${draft.block.index}`);
        labels.set(draft, `${draft.block.kind} · 第 ${draft.block.line} 行`);
      } else if (draft.fn) {
        ids.set(draft, `f:${draft.fn}`);
        labels.set(draft, draft.fn);
      } else {
        const last = draft.versions.filter((v) => !v.inline && !v.aside).pop() ?? draft.versions[draft.versions.length - 1];
        const isLast = last === this.lastVersion.get(last.sym);
        let label = isLast ? last.sym.name : versionLabel(last.sym.name, last.row, last.gate);
        // 里层有同名变量时带上版本号才分得开
        if (sameLabel.has(label)) label = versionLabel(last.sym.name, last.row, last.gate);
        const same = [...(sameLabel.get(label) ?? []), { draft, last }];
        sameLabel.set(label, same);
        labels.set(draft, label);
        // 编号不能重复：重复了几个盒子就并成一个，它们之间的线变成自己连自己
        ids.set(draft, same.length === 1 ? `v:${label}` : `v:${label}~${same.length}`);
      }
    }
    // 函数写的变量沿用上一次赋值的版本号，连着写几次名字就一样：标上行号分开
    for (const [label, same] of sameLabel) {
      if (same.length < 2) continue;
      for (const { draft, last } of same) if (last.span) labels.set(draft, `${label} · 第 ${this.lineAt(last.span[0])} 行`);
    }

    const memo = new Map<Draft, number>();
    const nodes = new Map<string, GraphNode>();
    const builtinNodes = new Map<string, GraphNode>();
    const builtinNode = (name: string): GraphNode => {
      let node = builtinNodes.get(name);
      if (!node) {
        const type = knownType(this.paramTypes.get(name) ?? this.lookup(name));
        const layer = this.coordinates.has(name) ? 0 : -1;
        node = { id: `i:${name}`, kind: "builtin", label: name, type, notes: [], tex: [], texNotes: [], texProbes: [], where: [], whereNotes: [], whereProbes: [], probe: this.coordinateProbe(name), rows: [], deps: [], inputs: [], helpers: [], users: [], flows: [], flowProbes: [], flowTypes: [], layer };
        if (this.model && this.params.includes(name)) node.param = this.params.indexOf(name) + 1;
        builtinNodes.set(name, node);
      }
      return node;
    };

    for (const draft of drafts) {
      const id = ids.get(draft)!;
      const node: GraphNode = {
        id,
        kind: draft.kind,
        label: labels.get(draft)!,
        type: this.typeOf(draft),
        ...this.contentOf(draft),
        deps: [],
        inputs: [],
        helpers: [],
        users: [],
        layer: draft.kind === "inputVar" || draft.kind === "function" ? -1 : this.height(draft, memo),
      };
      nodes.set(id, node);
    }

    const link = (from: GraphNode, to: GraphNode) => {
      (to.kind === "function" ? from.helpers : to.layer < 0 ? from.inputs : from.deps).push(to.id);
      to.users.push(from.id);
    };
    for (const draft of drafts) {
      const node = nodes.get(ids.get(draft)!)!;
      for (const dep of this.depsOf(draft)) link(node, nodes.get(ids.get(dep)!)!);
      for (const name of this.builtinsOf(draft)) link(node, builtinNode(name));
    }

    const all = [...nodes.values(), ...builtinNodes.values()];
    this.moveRight(all);
    return { nodes: all, top: ids.get(top)!, ...(this.model ? { model: true } : {}) };
  }

  private lineAt(offset: number): number {
    return this.parsed.text.slice(0, offset).split("\n").length;
  }

  /**
   * 没有依赖、只有一个依赖的盒子挪到最早用到它的那一列的左边一列，不从最左边拉一根长线过去。
   * 像素坐标例外：它是整张图的起点，留在最左边
   */
  private moveRight(nodes: GraphNode[]): void {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    // 从右往左：挪一个盒子时，用它的盒子都已经定好了
    for (const node of nodes.filter((n) => n.layer >= 0).sort((a, b) => b.layer - a.layer)) {
      if (node.deps.length > 1 || (node.kind === "builtin" && !this.varyings.has(node.label))) continue;
      const users = node.users.map((id) => byId.get(id)!.layer).filter((layer) => layer >= 0);
      if (users.length) node.layer = Math.min(...users) - 1;
    }
  }
}

export function buildGraph(parsed: ParsedShader): Graph | null {
  const main = findEntry(parsed.program, parsed.entry);
  return main ? new GraphBuilder(parsed).build(main) : null;
}

/** 解析一份着色器，生成骨架和依赖图。建图出错不影响骨架，逐行页签照常能用 */
export function buildFormula(source: string): ParseOutcome {
  const result = parseShader(source);
  if (!result.ok) return result;
  if (!result.parsed) return { ok: true, skeleton: null };
  const { text, macros, entry, program } = result.parsed;
  let skeleton;
  try {
    skeleton = new SkeletonBuilder(text, macros, entry).build(program);
  } catch (err) {
    return { ok: false, line: 0, column: 0, message: `公式生成出错：${String(err)}` };
  }
  if (!skeleton) return { ok: true, skeleton: null };
  try {
    skeleton.graph = buildGraph(result.parsed);
  } catch (err) {
    skeleton.graph = null;
    skeleton.graphError = String(err);
  }
  return { ok: true, skeleton };
}
