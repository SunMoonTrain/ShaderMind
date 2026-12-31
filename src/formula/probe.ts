import { definesMain, entryOf, showColor, type AlphaMode } from "../glsl";
import type { ProbeSite, ProbeTarget, Skeleton } from "./model";
import { isBackdrop, paintSource, type PreviewType } from "./paint";

/**
 * 看中间量的办法：在要看的语句后面插一句「把数值记到一个全局变量里，并标记走到了」，程序照常往下跑完，
 * 最后由接在末尾的入口函数把记下的值输出。不提前 return：那样插到一百多处时 Direct3D 编译要十几秒，有的软件渲染还画不对。
 *
 * 插进用户代码的内容都不换行，编译错误的行号和编辑器里的一致。新加的名字都带同一个前缀；前缀里不能有连续两个下划线，WebGL 不让编译。
 */

/** 编译这份代码要的东西 */
export interface ProbeSource {
  code: string;
  /** 要另外赋值的 uniform：节点预览是「画第几个」（int），大预览的探针是配色（vec3，见 paintUniform） */
  uniform: string;
  /** 目标在循环里时才有：看第几圈的值（int），0 是末次 */
  pass?: string;
  /** 用户的代码是模型模式：编译时要写明，这份代码自带 main()，看它自己会当成平面 */
  model?: true;
}

/** 用户代码里已经有这个前缀时换一个，免得莫名其妙编译不过 */
function freePrefix(source: string): string {
  let prefix = "_fv";
  for (let i = 1; source.includes(prefix); i++) prefix = `_fv${i}x`;
  return prefix;
}

const sitesOf = (target: ProbeTarget): ProbeSite[] => (target.site ? [...target.also, target.site] : []);

/** 循环里的目标加的名字：选第几圈的 uniform、数到第几圈 */
const passNames = (prefix: string) => ({ pass: `${prefix}K`, count: `${prefix}N` });

/** 在 targets 的每个插入点插上记录，第 i 个目标的编号是 i */
function record(targets: ProbeTarget[], prefix: string): { at: number; text: string }[] {
  // 位置 → 要包的语句（null 表示不用包）→ 插的话
  const places = new Map<number, Map<number | null, string>>();
  const { pass, count } = passNames(prefix);
  const counters: { at: number; text: string }[] = [];
  const closings: { at: number; text: string }[] = [];
  targets.forEach((target, i) => {
    if (target.loop) {
      const { from, to } = target.loop;
      counters.push({ at: from, text: to === null ? ` ${count}++;` : `{ ${count}++; ` });
      if (to !== null) closings.push({ at: to, text: " }" });
    }
    const chosen = target.loop ? `if (${pass} == 0 || ${count} == ${pass}) ` : "";
    for (const { at, wrapFrom } of sitesOf(target)) {
      let place = places.get(at);
      if (!place) places.set(at, (place = new Map()));
      place.set(wrapFrom, `${place.get(wrapFrom) ?? ""} ${chosen}${prefix}R(${i}, ${target.name});`);
    }
  });
  const edits: { at: number; text: string }[] = [];
  const openings: { at: number; text: string }[] = [];
  for (const [at, place] of places) {
    // 不带花括号的分支要包一层。一句话同时是里外两层分支的结尾时（if (a) if (b) x = 1.0;），先收里面那层
    const wrapped = [...place].sort(([a], [b]) => (b ?? -1) - (a ?? -1));
    edits.push({ at, text: wrapped.map(([wrapFrom, text]) => (wrapFrom === null ? text : `${text} }`)).join("") });
    for (const [wrapFrom] of wrapped) if (wrapFrom !== null) openings.push({ at: wrapFrom, text: "{ " });
  }
  // 排序是稳定的：同一个位置先计数再记录，不然第一句的值会算到上一圈；先收上一句的花括号，再开下一句的；
  // 循环体补的花括号在记录后面收
  return [...counters, ...edits, ...closings, ...openings];
}

function assemble(source: string, skeleton: Skeleton, targets: ProbeTarget[], prefix: string, uniform: string, onlyIndex: string | null): string {
  const [value, index] = [`${prefix}V`, `${prefix}i`];
  const store = (type: string, rgb: string) =>
    `void ${prefix}R(int ${index}, ${type} ${prefix}v) { ${onlyIndex ? `if (${index} == ${onlyIndex}) ` : ""}${value} = vec4(${rgb}, 1.0);`;
  const { pass, count } = passNames(prefix);
  const declarations = [
    `uniform ${uniform};`,
    ...(targets.some((target) => target.loop) ? [`uniform int ${pass}; int ${count} = 0;`] : []),
    `vec4 ${value} = vec4(0.0);`,
    `${store("float", `${prefix}v, 0.0, 0.0`)} }`,
    `${store("vec2", `${prefix}v, 0.0`)} }`,
    `${store("vec3", `${prefix}v`)} }`,
    // 第四个分量没地方放：灰标签要写出四个数，另外画一次，编号是 alphaIndex
    `${store("vec4", `${prefix}v.rgb`)}${onlyIndex ? ` if (-2 - ${index} == ${onlyIndex}) ${value} = vec4(${prefix}v.a, 0.0, 0.0, 1.0);` : ""} }`,
    "",
  ].join(" ");
  const edits = [{ at: skeleton.mainFrom, text: declarations }, ...record(targets, prefix)].sort((a, b) => a.at - b.at);
  let code = "";
  let from = 0;
  for (const { at, text } of edits) {
    code += source.slice(from, at) + text;
    from = at;
  }
  return code + source.slice(from);
}

/** 看 vec4 变量第四个分量的编号 */
export const alphaIndex = (index: number) => -2 - index;
/** 画原画面的编号 */
export const OUTPUT_INDEX = -1;

/** 用户自己写了 main()：改个名字当普通函数调 */
function entry(code: string, source: string, prefix: string, coord: string): { code: string; run: string } {
  if (entryOf(source) === "mainSurface") return { code, run: "mainSurface(color, sm_position, normalize(sm_normal), vUV);" };
  if (definesMain(source)) return { code: code.replace(/\bvoid(\s+)main(\s*)\(/g, `void$1${prefix}Main$2(`), run: `${prefix}Main(); color = fragColor;` };
  return { code, run: `mainImage(color, ${coord});` };
}

/**
 * 节点预览：一份代码装下所有目标，uniform 说画第几个，输出记下的数值（a 为 0 表示没走到）；OUTPUT_INDEX 画原画面。
 * 目标在循环里时，a 里还带着循环转了几圈：记到了是正的，没走到是负的，读回后用 takePasses 取出来。
 * 小图只有一百多像素宽，坐标按大预览算：iResolution 传大预览的尺寸，这里把小图的位置换算成大预览里的像素坐标。
 *
 * 模型模式的 vUV 是贴图坐标，屏幕坐标改用小图在图集里的位置（sm_cell）换算；原画面的颜色先截断到 0 到 1，混合出来才和大预览一样。
 */
export function buildPreviewSource(source: string, skeleton: Skeleton, targets: ProbeTarget[], alpha: AlphaMode): ProbeSource {
  const prefix = freePrefix(source);
  const uniform = `${prefix}I`;
  const { pass, count } = passNames(prefix);
  const looped = targets.some((target) => target.loop);
  const model = entryOf(source) === "mainSurface";
  // 模型模式里很大的负数表示背景，圈数再多也不能碰到它
  const missed = model ? `-min(float(${count}), 99999.0)` : `-float(${count})`;
  const value = looped ? `vec4(${prefix}V.rgb, ${prefix}V.a > 0.0 ? float(${count}) : ${missed})` : `${prefix}V`;
  const coord = model ? "(floor((gl_FragCoord.xy - sm_cell.xy) / sm_cell.zw * iResolution.xy) + 0.5)" : "(floor(vUV * iResolution.xy) + 0.5)";
  const output = model
    ? "fragColor = clamp(color, 0.0, 1.0);\n  if (sm_backdrop.a > 0.0) fragColor = vec4(mix(sm_backdrop.rgb, fragColor.rgb, fragColor.a), 1.0);"
    : showColor(alpha, coord);
  const probed = assemble(source, skeleton, targets, prefix, `int ${uniform}`, uniform);
  const { code, run } = entry(probed.replace(/\bgl_FragCoord\b/g, `vec4(${coord}, gl_FragCoord.zw)`), source, prefix, coord);
  return {
    uniform,
    ...(looped ? { pass } : {}),
    ...(model ? { model } : {}),
    code: `${code}
void main() {
  vec4 color = vec4(0.0, 0.0, 0.0, 1.0);
  ${run}
  if (${uniform} != ${OUTPUT_INDEX}) { fragColor = ${value}; return; }
  ${output}
}
`,
  };
}

/** 取出一帧里循环最多转了几圈，再把 a 还原成 1（记到了）和 0（没走到）。一帧只能取一次。model：模型模式，背景不是圈数，跳过 */
export function takePasses(values: Float32Array, model = false): number {
  let passes = 0;
  for (let i = 3; i < values.length; i += 4) {
    if (model && isBackdrop(values[i])) continue;
    passes = Math.max(passes, Math.abs(values[i]));
    values[i] = values[i] > 0 ? 1 : 0;
  }
  return passes;
}

/** 大预览的探针：只看一个量，直接画成图；模型模式时照样画在模型上，不透明。target.site 为空时不能调用 */
export function buildProbeSource(source: string, skeleton: Skeleton, target: ProbeTarget): ProbeSource {
  const prefix = freePrefix(source);
  const uniform = `${prefix}P`;
  const { code, run } = entry(assemble(source, skeleton, [target], prefix, `vec3 ${uniform}`, null), source, prefix, "gl_FragCoord.xy");
  const model = entryOf(source) === "mainSurface";
  return {
    uniform,
    ...(model ? { model } : {}),
    code: `${code}
void main() {
  vec4 color = vec4(0.0, 0.0, 0.0, 1.0);
  ${run}
  ${paintSource(target.type as PreviewType, `${prefix}p`, `${prefix}V`, uniform, "fragColor", model)}
}
`,
  };
}

/** 这个目标插在哪几行（1 起）：编译报错时按行号找出是谁 */
export function targetLines(source: string, target: ProbeTarget): number[] {
  return sitesOf(target).map((site) => source.slice(0, site.at).split("\n").length);
}
