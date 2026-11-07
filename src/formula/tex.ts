import { generate } from "@shaderfrog/glsl-parser";

/**
 * GLSL 表达式 → TeX。自底向上打印，每一层带上类型和优先级，外层靠它们决定写 ⊙ 还是并列、加不加括号。
 * 只做直译：不合并常量，不展开 #define，smoothstep 这些函数的参数顺序和代码一样。
 */

// 语法树节点：库自带的类型是手写的，和实际输出对不上（比如 field_selection.selection），这里按实际输出读
export type Node = any;

export const UNKNOWN = "unknown";

export const isVector = (type: string) => /^[iub]?vec[234]$/.test(type);
export const isMatrix = (type: string) => /^mat[234](x[234])?$/.test(type);
export const isTypeName = (name: string) => /^(float|int|uint|bool|[iub]?vec[234]|mat[234](x[234])?)$/.test(name);

/** 打印结果 */
export interface Printed {
  tex: string;
  prec: number;
  type: string;
  /** 数字字面量：乘积里排到最前面 */
  number?: boolean;
  /** 负号下面的表达式：乘积里把符号提出来 */
  negOf?: Printed;
  /** 乘积的因子，供外层继续拼接 */
  factors?: Printed[];
  /** 分式：做幂的底数时要加括号 */
  frac?: boolean;
  /** 已经带下标：再取下标时要包一层，否则 KaTeX 报 double subscript */
  sub?: boolean;
  /** 含分式，比普通字高：括号要跟着变高 */
  tall?: boolean;
  /** 一个名字（可以带下标）：和数字一样，写两遍也不占地方 */
  plain?: boolean;
  /** 求和的各项，第二项起带符号：依赖图把长的求和按项分行 */
  terms?: string[];
  /** 分段函数的各行：else if 接在外层的后面，不套两层 */
  caseRows?: string[];
}

/** 优先级，和 GLSL 一样从低到高 */
export const P = {
  comma: 0,
  ternary: 1,
  or: 2,
  xor: 3,
  and: 4,
  bitOr: 5,
  bitXor: 6,
  bitAnd: 7,
  eq: 8,
  rel: 9,
  shift: 10,
  add: 11,
  /** a · b 做乘积的因子时要加括号：(a · b) c 和 a · (b c) 不是一回事 */
  dot: 12,
  mul: 13,
  unary: 14,
  pow: 15,
  atom: 16,
};

const INFIX: Record<string, { tex: string; prec: number; bool?: boolean }> = {
  ",": { tex: ",\\;", prec: P.comma },
  "||": { tex: "\\lor", prec: P.or, bool: true },
  "^^": { tex: "\\oplus", prec: P.xor, bool: true },
  "&&": { tex: "\\land", prec: P.and, bool: true },
  "|": { tex: "\\mathbin{|}", prec: P.bitOr },
  "^": { tex: "\\oplus", prec: P.bitXor },
  "&": { tex: "\\mathbin{\\&}", prec: P.bitAnd },
  "==": { tex: "=\\!=", prec: P.eq, bool: true },
  "!=": { tex: "\\ne", prec: P.eq, bool: true },
  "<": { tex: "<", prec: P.rel, bool: true },
  ">": { tex: ">", prec: P.rel, bool: true },
  "<=": { tex: "\\le", prec: P.rel, bool: true },
  ">=": { tex: "\\ge", prec: P.rel, bool: true },
  "<<": { tex: "\\ll", prec: P.shift },
  ">>": { tex: "\\gg", prec: P.shift },
  "%": { tex: "\\bmod", prec: P.mul },
};

/** 返回值和第一个参数同类型的内置函数 */
const SAME_AS_FIRST = new Set(
  "abs sign floor ceil trunc round roundEven fract mod min max clamp mix sin cos tan asin acos atan sinh cosh tanh asinh acosh atanh pow exp log exp2 log2 sqrt inversesqrt radians degrees normalize reflect refract faceforward dFdx dFdy fwidth not transpose inverse".split(
    " ",
  ),
);
/** 返回值和最后一个参数同类型的内置函数（前面的 edge 可以是标量） */
const SAME_AS_LAST = new Set(["step", "smoothstep"]);
const FIXED_RETURN: Record<string, string> = {
  length: "float",
  distance: "float",
  dot: "float",
  determinant: "float",
  cross: "vec3",
  texture: "vec4",
  textureLod: "vec4",
  textureProj: "vec4",
  textureGrad: "vec4",
  textureOffset: "vec4",
  texelFetch: "vec4",
  textureSize: "ivec2",
  any: "bool",
  all: "bool",
};
/** 这些函数名有现成的 TeX 写法；其余的写成 \mathrm{name} */
const OPERATOR_NAMES = new Set(["min", "max", "sin", "cos", "tan", "log"]);

const escapeName = (name: string) => name.replace(/_/g, "\\_");

/** 变量名：单个字母用数学斜体，多个字母用正体 */
export function nameTex(name: string): string {
  return name.length === 1 && name !== "_" ? name : `\\mathrm{${escapeName(name)}}`;
}

const isSwizzle = (field: string) => /^([xyzw]+|[rgba]+|[stpq]+)$/.test(field);

/** 公式大概有多少个字：去掉 TeX 命令、颜色和花括号，用来判断长短 */
export function visibleLength(tex: string): number {
  return tex.replace(/\{#[0-9a-fA-F]+\}|\\[a-zA-Z]+|\\[,;!]|[{}]/g, "").length;
}

/** a.b[1].c 的语法树是往右嵌套的（后缀里再套后缀），摊平成「a + 后缀列表」 */
export function postfixChain(node: Node): { base: Node; suffixes: Node[] } {
  const suffixes: Node[] = [];
  let suffix = node.postfix;
  while (suffix.type === "postfix") {
    suffixes.push(suffix.expression);
    suffix = suffix.postfix;
  }
  suffixes.push(suffix);
  return { base: node.expression, suffixes };
}

function trimZeros(text: string): string {
  if (!text.includes(".")) return text;
  const trimmed = text.replace(/0+$/, "").replace(/\.$/, "");
  const withInt = trimmed.startsWith(".") ? `0${trimmed}` : trimmed;
  return withInt === "" ? "0" : withInt;
}

function numberPrinted(token: string, type: string): Printed {
  if (/^0[xX]/.test(token)) return { tex: token.replace(/[uU]$/, ""), prec: P.atom, type, number: true };
  const text = token.replace(/[fFuU]$/, "");
  const sci = /^(.*)[eE]([+-]?\d+)$/.exec(text);
  if (!sci) return { tex: trimZeros(text), prec: P.atom, type, number: true };
  const mantissa = trimZeros(sci[1]);
  const exponent = Number(sci[2]);
  return mantissa === "1"
    ? { tex: `10^{${exponent}}`, prec: P.pow, type, number: true }
    : { tex: `${mantissa} \\times 10^{${exponent}}`, prec: P.mul, type, number: true };
}

/*
 * 折行：KaTeX 只在最外层的运算符后面折行，括号里的也算最外层，float(c - 1) 会从减号断开。
 * 所以括号和每个参数都包一层花括号（\left( 自带），只留下参数之间的 \allowbreak。
 * 依赖图代入之后公式很长，整段包在 clamp(...) 里就断不开了，只能横向滚动，所以太长的括号和参数不包（loose）。
 */
const LONG_GROUP = 120;

function parens(p: Printed, loose: boolean): string {
  if (loose && p.tex.length > LONG_GROUP) return `(${p.tex})`;
  return p.tall ? `\\left(${p.tex}\\right)` : `{(${p.tex})}`;
}

function argList(args: Printed[], loose: boolean): string {
  const isLong = (a: Printed) => loose && a.tex.length > LONG_GROUP;
  const inner = args.map((a) => (isLong(a) ? a.tex : `{${a.tex}}`)).join(",\\allowbreak ");
  return args.some((a) => a.tall) && !args.some(isLong) ? `\\left(${inner}\\right)` : `(${inner})`;
}

function arithType(a: string, b: string): string {
  if (isMatrix(a)) return a;
  if (isMatrix(b)) return b;
  if (isVector(a)) return a;
  if (isVector(b)) return b;
  if (a === UNKNOWN || b === UNKNOWN) return UNKNOWN;
  return a === "float" || b === "float" ? "float" : a;
}

function mulType(a: string, b: string): string {
  // 矩阵 × 向量、向量 × 矩阵得到向量
  if (isMatrix(a) && isVector(b)) return b;
  if (isVector(a) && isMatrix(b)) return a;
  return arithType(a, b);
}

function componentType(vector: string): string {
  if (vector.startsWith("i")) return "int";
  if (vector.startsWith("u")) return "uint";
  if (vector.startsWith("b")) return "bool";
  return "float";
}

/** 打印时要查的类型信息 */
export interface TexEnv {
  /** 变量或宏的类型；不认识时返回 undefined */
  lookup(name: string): string | undefined;
  functions: Map<string, { ret: string; params: string[] }[]>;
  /** 结构体名 → 字段名 → 字段类型 */
  structs: Map<string, Map<string, string>>;
  /** #define V vec2 这种宏：V 其实是 vec2；不是这种宏时原样返回 */
  typeName(name: string): string;
  /**
   * 依赖图的写法。代入之后公式长，和逐行页签有三点不同：太长的括号和参数里面也可以折行；
   * mix、normalize 的参数不是一个名字或数字时不展开（展开要把它写两遍）；pow(x, vec3(k)) 的指数写 k。
   */
  graphStyle?: boolean;
  /** 依赖图的代入：这个节点要换成别的写法（变量代入成它的式子、带版本号的名字）时返回结果 */
  substitute?(node: Node, small: boolean): Printed | undefined;
}

/** 调用的函数名；方法调用（a.length()）没有名字 */
export function calleeName(callee: Node): string | null {
  if (callee.type === "identifier") return callee.identifier;
  if (callee.type !== "type_specifier") return null;
  const spec = callee.specifier;
  return spec.token ?? spec.identifier ?? spec.typeName?.identifier ?? null;
}

/** 调用的参数：语法树里混着逗号 */
export const callArgs = (node: Node): Node[] => (node.args ?? []).filter((a: Node) => !(a.type === "literal" && a.literal === ","));

export class TexPrinter {
  /** 大于 0：正在打印指数 */
  exponentDepth = 0;

  constructor(private readonly env: TexEnv) {}

  private get loose(): boolean {
    return !!this.env.graphStyle;
  }

  /** 依赖图里这个参数要写两遍时不展开：只有名字和数字才值得写两遍 */
  private tooLongToRepeat(p: Printed): boolean {
    return !!this.env.graphStyle && !p.plain && !p.number;
  }

  /** small：在分子分母、指数、下标里，分式不用再放大 */
  expr(node: Node, small = false): Printed {
    const replaced = this.env.substitute?.(node, small);
    if (replaced) return replaced;
    switch (node.type) {
      case "identifier":
        return { tex: nameTex(node.identifier), prec: P.atom, type: this.env.lookup(node.identifier) ?? UNKNOWN, plain: true };
      case "float_constant":
      case "double_constant":
        return numberPrinted(node.token, "float");
      case "int_constant":
      case "uint_constant":
        return numberPrinted(node.token, /[uU]$/.test(node.token) ? "uint" : "int");
      case "bool_constant":
        return { tex: `\\mathrm{${node.token}}`, prec: P.atom, type: "bool" };
      case "group":
        return this.expr(node.expression, small);
      case "unary":
        return this.unary(node, small);
      case "binary":
        return this.binary(node.operator.literal, node.left, node.right, small);
      case "postfix":
        return this.postfix(node, small);
      case "function_call":
        return this.call(node, small);
      case "ternary":
        return this.ternary(node, small);
      // 赋值表达式的值就是左边；这条赋值自己有一行
      case "assignment":
        return this.expr(node.left, small);
      case "cases":
        return this.cases(node, small);
      default:
        return this.raw(node);
    }
  }

  /** 二元运算；复合赋值 g *= x 也从这里走，left 就是 g */
  binary(op: string, left: Node, right: Node, small = false): Printed {
    if (op === "/") return this.frac(this.expr(left, true), this.expr(right, true), small);
    const a = this.expr(left, small);
    const b = this.expr(right, small);
    if (op === "+" || op === "-") return this.add(op, a, b);
    if (op === "*") return this.mul(a, b);
    return this.infix(op, a, b);
  }

  add(op: "+" | "-", a: Printed, b: Printed): Printed {
    const left = a.prec < P.add ? parens(a, this.loose) : a.tex;
    // a + (b + c) 不用括号；a - (b + c) 要
    const right = b.negOf || b.prec < P.add || (op === "-" && b.prec === P.add) ? parens(b, this.loose) : b.tex;
    const head = a.prec === P.add && a.terms ? a.terms : [left];
    const tail = op === "+" && b.prec === P.add && b.terms ? [`+ ${b.terms[0]}`, ...b.terms.slice(1)] : [`${op} ${right}`];
    return { tex: `${left} ${op} ${right}`, prec: P.add, type: arithType(a.type, b.type), tall: a.tall || b.tall, terms: [...head, ...tail] };
  }

  /** a ∗ b：标量并列书写，向量 × 向量写 ⊙；符号提到最前面 */
  mul(a: Printed, b: Printed): Printed {
    const x = a.negOf ?? a;
    const y = b.negOf ?? b;
    const left = x.factors ?? [x];
    const right = y.factors ?? [y];
    // 只有矩阵不满足交换律：a * (M * b) 和 (a * M) * b 不一样，这时右边不拆开
    const keepRight = y.factors && [...left, ...right].some((f) => isMatrix(f.type));
    const product = makeProduct([...left, ...(keepRight ? [{ ...y, tex: parens(y, this.loose), prec: P.atom, factors: undefined }] : right)], this.loose);
    return !a.negOf !== !b.negOf ? this.neg(product) : product;
  }

  private frac(a: Printed, b: Printed, small: boolean): Printed {
    // 指数里的 \frac 只有字号的一半，看不清；\tfrac 和指数里的其他字一样大
    const command = small ? "\\tfrac" : "\\dfrac";
    return { tex: `${command}{${a.tex}}{${b.tex}}`, prec: P.atom, type: arithType(a.type, b.type), frac: true, tall: true };
  }

  private infix(op: string, a: Printed, b: Printed): Printed {
    const info = INFIX[op];
    if (!info) return { tex: `${a.tex} \\mathbin{\\texttt{${escapeTex(op)}}} ${b.tex}`, prec: P.comma, type: UNKNOWN };
    const left = a.prec < info.prec ? parens(a, this.loose) : a.tex;
    const right = b.prec <= info.prec ? parens(b, this.loose) : b.tex;
    return {
      tex: `${left} ${info.tex} ${right}`,
      prec: info.prec,
      type: info.bool ? "bool" : op === "," ? b.type : arithType(a.type, b.type),
      tall: a.tall || b.tall,
    };
  }

  private neg(a: Printed): Printed {
    // -(a b) 和 (-a) b 一样，不用括号；-(a + b) 要
    const inner = a.negOf || a.prec < P.mul ? parens(a, this.loose) : a.tex;
    return { tex: `-${inner}`, prec: P.unary, type: a.type, negOf: a, tall: a.tall };
  }

  private unary(node: Node, small: boolean): Printed {
    const x = this.expr(node.expression, small);
    const wrapped = x.prec < P.unary ? parens(x, this.loose) : x.tex;
    switch (node.operator.literal) {
      case "-":
        return this.neg(x);
      case "+":
        return { tex: `+${wrapped}`, prec: P.unary, type: x.type, tall: x.tall };
      case "!":
        return { tex: `\\lnot ${wrapped}`, prec: P.unary, type: "bool", tall: x.tall };
      case "~":
        return { tex: `\\sim ${wrapped}`, prec: P.unary, type: x.type, tall: x.tall };
      // ++i 写在表达式中间：这里只显示写法，它自己另有一行
      default:
        return { tex: `{${escapeTex(node.operator.literal)}}${wrapped}`, prec: P.unary, type: x.type, tall: x.tall };
    }
  }

  private postfix(node: Node, small: boolean): Printed {
    const { base, suffixes } = postfixChain(node);
    let result = this.expr(base, small);
    for (const suffix of suffixes) {
      if (suffix.type === "field_selection") {
        const field: string = suffix.selection.identifier ?? suffix.selection.literal;
        result = this.subscripted(result, this.fieldTex(field), this.fieldType(result.type, field));
      } else if (suffix.type === "quantifier") {
        result = this.subscripted(result, this.expr(suffix.expression, true).tex, this.indexType(result.type));
      } else {
        // i++ 写在表达式中间：同上
        const wrapped = result.prec < P.atom ? parens(result, this.loose) : result.tex;
        result = { tex: `${wrapped}{${escapeTex(suffix.literal ?? "")}}`, prec: P.unary, type: result.type };
      }
    }
    return result;
  }

  /** v.x、a[i] 的下标写法：赋值左边也要用 */
  subscriptOf(suffix: Node): string {
    return suffix.type === "field_selection"
      ? this.fieldTex(suffix.selection.identifier ?? suffix.selection.literal)
      : this.expr(suffix.expression, true).tex;
  }

  private fieldTex(field: string): string {
    return isSwizzle(field) ? field : `\\mathrm{${escapeName(field)}}`;
  }

  private subscripted(base: Printed, sub: string, type: string): Printed {
    const b = base.prec < P.atom || base.frac ? parens(base, this.loose) : base.sub ? `{${base.tex}}` : base.tex;
    return { tex: `${b}_{${sub}}`, prec: P.atom, type, sub: true, tall: base.tall, plain: base.plain };
  }

  private fieldType(base: string, field: string): string {
    if (isVector(base) && isSwizzle(field)) {
      const component = componentType(base);
      if (field.length === 1) return component;
      return `${component === "float" ? "" : component[0]}vec${field.length}`;
    }
    return this.env.structs.get(base)?.get(field) ?? UNKNOWN;
  }

  private indexType(base: string): string {
    if (base.endsWith("[]")) return base.slice(0, -2);
    if (isVector(base)) return componentType(base);
    if (isMatrix(base)) return `vec${base[3]}`;
    return UNKNOWN;
  }

  private ternary(node: Node, small: boolean): Printed {
    const cond = this.expr(node.expression, small);
    const a = this.expr(node.left, small);
    const b = this.expr(node.right, small);
    const c = cond.prec <= P.ternary ? parens(cond, this.loose) : cond.tex;
    return { tex: `${c} \\;?\\; ${a.tex} : ${b.tex}`, prec: P.ternary, type: a.type, tall: cond.tall || a.tall || b.tall };
  }

  /** 分段函数：依赖图把简单的 if 展开到赋值链里。节点是 { type: "cases", then, condition, otherwise } */
  private cases(node: Node, small: boolean): Printed {
    const a = this.expr(node.then, small);
    const b = this.expr(node.otherwise, small);
    const c = this.expr(node.condition, small);
    const caseRows = [`${a.tex} & \\text{若 } ${c.tex}`, ...(b.caseRows ?? [`${b.tex} & \\text{否则}`])];
    return {
      tex: `\\begin{cases} ${caseRows.join(" \\\\ ")} \\end{cases}`,
      prec: P.atom,
      type: a.type === UNKNOWN ? b.type : a.type,
      // 和分式一样：做幂的底数、取下标时要加括号
      frac: true,
      tall: true,
      caseRows,
    };
  }

  private call(node: Node, small: boolean): Printed {
    const callee = node.identifier;
    const argNodes = callArgs(node);
    // float[3](...)：数组构造
    if (callee.type === "type_specifier" && callee.quantifier?.length) {
      const args = argNodes.map((a) => this.expr(a, small));
      return { tex: `\\texttt{${escapeTex(generate(callee).trim())}}${argList(args, this.loose)}`, prec: P.atom, type: this.specifierType(callee), tall: args.some((a) => a.tall) };
    }
    let name = calleeName(callee);
    if (!name) return this.raw(node);
    // #define V vec2 之后的 V(a, b) 就是 vec2(a, b)
    name = this.env.typeName(name);

    // 用户自己定义了同名函数时，就是普通调用，不按内置函数的规则翻译
    const builtin = this.env.functions.has(name) ? null : this.builtinCall(name, argNodes, small);
    if (builtin) return builtin;

    const args = argNodes.map((a) => this.expr(a, small));
    const type = this.returnType(name, args.map((a) => a.type));
    // 函数名都用正体，单字母的函数也一样，和变量区分
    const head = OPERATOR_NAMES.has(name) && !this.env.functions.has(name) ? `\\${name}` : `\\mathrm{${escapeName(name)}}`;
    return { tex: `${head}${argList(args, this.loose)}`, prec: P.atom, type, tall: args.some((a) => a.tall) };
  }

  /** 翻译规则。参数个数不对时返回 null，退回普通调用（编译器会报错，公式里照抄） */
  private builtinCall(name: string, args: Node[], small: boolean): Printed | null {
    const n = args.length;
    if (name === "dot" && n === 2) {
      const [a, b] = args.map((x) => this.expr(x, small));
      const side = (p: Printed) => (p.negOf || p.prec <= P.mul ? parens(p, this.loose) : p.tex);
      return { tex: `${side(a)} \\cdot ${side(b)}`, prec: P.dot, type: "float", tall: a.tall || b.tall };
    }
    if (name === "length" && n === 1) return this.fence("\\lVert", "\\rVert", this.expr(args[0], small), "float");
    if (name === "abs" && n === 1) {
      const x = this.expr(args[0], small);
      return this.fence("\\lvert", "\\rvert", x, x.type);
    }
    if (name === "normalize" && n === 1) {
      const x = this.expr(args[0], true);
      if (this.tooLongToRepeat(x)) return null;
      return this.frac(x, this.fence("\\lVert", "\\rVert", x, "float"), small);
    }
    if (name === "pow" && n === 2) {
      const base = this.expr(args[0], small);
      const b = base.prec < P.atom || base.frac ? parens(base, this.loose) : base.tex;
      const exponent = this.exponent((this.env.graphStyle && this.splatOf(args[1])) || args[1]);
      return { tex: `${b}^{${exponent.tex}}`, prec: P.pow, type: base.type, tall: base.tall };
    }
    if (name === "exp" && n === 1) {
      const x = this.exponent(args[0]);
      return { tex: `\\mathrm{e}^{${x.tex}}`, prec: P.pow, type: x.type };
    }
    if (name === "sqrt" && n === 1) {
      const x = this.expr(args[0], small);
      return { tex: `\\sqrt{${x.tex}}`, prec: P.atom, type: x.type, tall: x.tall };
    }
    if (name === "mix" && n === 3) {
      const [a, b, t] = args.map((x) => this.expr(x, small));
      // mix(a, b, bvec) 是按分量选择，不是线性插值
      if (t.type === "bool" || t.type.startsWith("bvec") || this.tooLongToRepeat(t)) return null;
      const one = numberPrinted("1.0", "float");
      return this.add("+", this.mul(this.add("-", one, t), a), this.mul(t, b));
    }
    if (name === "smoothstep" && n === 3) {
      const list = args.map((x) => this.expr(x, small));
      return { tex: `S${argList(list, this.loose)}`, prec: P.atom, type: list[2].type, tall: list.some((a) => a.tall) };
    }
    // vec2(a, b) 写成 (a, b)；vec3(1.0) 这种只有一个参数的不是元组，保留函数名
    if (/^[iub]?vec[234]$/.test(name) && n >= 2) {
      const list = args.map((x) => this.expr(x, small));
      return { tex: argList(list, this.loose), prec: P.atom, type: name, tall: list.some((a) => a.tall) };
    }
    return null;
  }

  private exponent(node: Node): Printed {
    this.exponentDepth++;
    const printed = this.expr(node, true);
    this.exponentDepth--;
    return printed;
  }

  /** vec3(0.95) 这种各分量相同的向量里面的 0.95；不是这种向量时返回 null */
  private splatOf(node: Node): Node | null {
    if (node.type !== "function_call") return null;
    const name = calleeName(node.identifier);
    const args = callArgs(node);
    return name && args.length === 1 && isVector(this.env.typeName(name)) ? args[0] : null;
  }

  /** type_specifier 的类型名；数组带 [] */
  specifierType(spec: Node): string {
    const s = spec.specifier;
    const base: string = s.type === "keyword" ? s.token : s.type === "struct" ? s.typeName?.identifier ?? UNKNOWN : s.identifier ?? UNKNOWN;
    const name = this.env.typeName(base);
    return spec.quantifier?.length ? `${name}[]` : name;
  }

  private fence(open: string, close: string, x: Printed, type: string): Printed {
    const tex = x.tall ? `\\left${open} ${x.tex} \\right${close}` : `{${open} ${x.tex} ${close}}`;
    return { tex, prec: P.atom, type, tall: x.tall };
  }

  private returnType(name: string, args: string[]): string {
    const overloads = this.env.functions.get(name);
    if (overloads) {
      const candidates = overloads.filter((f) => f.params.length === args.length);
      const exact = candidates.find((f) => f.params.every((p, i) => p === args[i]));
      return (exact ?? candidates[0] ?? overloads[0]).ret;
    }
    if (isTypeName(name) || this.env.structs.has(name)) return name;
    if (SAME_AS_FIRST.has(name)) return args[0] ?? UNKNOWN;
    if (SAME_AS_LAST.has(name)) return args[args.length - 1] ?? UNKNOWN;
    if (/^(lessThan|lessThanEqual|greaterThan|greaterThanEqual|equal|notEqual)$/.test(name)) {
      return isVector(args[0] ?? "") ? `bvec${args[0].slice(-1)}` : UNKNOWN;
    }
    return FIXED_RETURN[name] ?? UNKNOWN;
  }

  /** 不认识的节点：照抄源码 */
  raw(node: Node): Printed {
    let text = "";
    try {
      text = generate(node).trim();
    } catch {
      text = String(node?.type ?? "?");
    }
    return { tex: `\\texttt{${escapeTex(text)}}`, prec: P.atom, type: UNKNOWN };
  }
}

function makeProduct(factors: Printed[], loose: boolean): Printed {
  // 标量和任何东西相乘都能交换，数字排前面读起来才像公式：p * 0.88 写成 0.88 p
  const ordered = [...factors.filter((f) => f.number), ...factors.filter((f) => !f.number)];
  let type = ordered[0].type;
  let tex = "";
  ordered.forEach((f, i) => {
    if (i > 0) {
      const prev = ordered[i - 1];
      tex += isVector(type) && isVector(f.type) ? " \\odot " : prev.number && f.number ? " \\times " : "\\,\\allowbreak ";
      type = mulType(type, f.type);
    }
    tex += f.prec <= P.mul && !f.number ? parens(f, loose) : f.tex;
  });
  return { tex, prec: P.mul, type, factors: ordered, tall: ordered.some((f) => f.tall) };
}

export function escapeTex(text: string): string {
  return text.replace(/[\\{}$&#^_%~]/g, (c) => {
    if (c === "\\") return "\\textbackslash{}";
    if (c === "^") return "\\textasciicircum{}";
    if (c === "~") return "\\textasciitilde{}";
    return `\\${c}`;
  });
}
