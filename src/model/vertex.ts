/**
 * 代码里写了 mainVertex（顶点变形）时，用它拼出这份代码自己的顶点着色器。
 * 整份代码再编进顶点着色器一遍，常量和辅助函数两边共用；行号和片段着色器的一样，报错照样对得上。
 */
import { stripComments } from "../channel-usage";
import { FRAGMENT_HEADER, SURFACE_HEADER } from "../glsl";

const MAIN_VERTEX = /\bvoid\s+mainVertex\s*\(/;

/** 顶点着色器里没有的名字换成什么。导数没有意义，当 0；discard 去掉；texture 不能带偏移 */
const REPLACED: [RegExp, string][] = [
  [/\b(?:dFdx|dFdy|fwidth)\b/g, "sm_zero"],
  [/\bdiscard\b/g, ""],
  [/\btexture(?=\s*\()/g, "sm_texture"],
  [/\bgl_FragCoord\b/g, "sm_fragCoord"],
  [/\bgl_FrontFacing\b/g, "sm_frontFacing"],
  [/\bgl_PointCoord\b/g, "sm_fragCoord.xy"],
  [/\bgl_FragDepth\b/g, "sm_fragCoord.z"],
];

/** 都写在头部最后一行，不多占行数。sm_cell：公式视图生成的代码会用到（见 glsl.ts 的 GENERATED_INPUTS） */
const EXTRAS = [
  "layout(location = 0) in vec3 sm_inPosition; layout(location = 1) in vec3 sm_inNormal; layout(location = 2) in vec2 sm_inUV;",
  "uniform mat4 sm_viewProjection; uniform vec4 sm_cell; out vec3 sm_position; out vec3 sm_normal; vec4 sm_fragCoord; bool sm_frontFacing = true;",
  ...["float", "vec2", "vec3", "vec4"].map((type) => `${type} sm_zero(${type} p) { return p * 0.0; }`),
  "vec4 sm_texture(sampler2D s, vec2 p) { return textureLod(s, p, 0.0); }",
  "vec4 sm_texture(sampler2D s, vec2 p, float bias) { return textureLod(s, p, max(bias, 0.0)); }",
].join(" ");

const HEADER =
  FRAGMENT_HEADER.replace("in vec2 vUV;\nout vec4 fragColor;\n", "out vec2 vUV;\nvec4 fragColor;\n") + `${SURFACE_HEADER.trimEnd()} ${EXTRAS}\n`;

const FOOTER = `
void main() {
  vUV = sm_inUV;
  vec3 position = sm_inPosition;
  vec3 normal = sm_inNormal;
  mainVertex(position, normal, sm_inUV);
  sm_position = position;
  sm_normal = normalize(normal);
  gl_Position = sm_viewProjection * vec4(position, 1.0);
}
`;

/** 去掉片段着色器的入口（换成空行）：顶点着色器有自己的 main */
function withoutEntries(code: string): string {
  const entry = /\bvoid\s+(?:mainSurface|main)\s*\([^)]*\)\s*\{/g;
  for (let match = entry.exec(code); match; match = entry.exec(code)) {
    let end = match.index + match[0].length;
    for (let depth = 1; end < code.length && depth; end++) depth += code[end] === "{" ? 1 : code[end] === "}" ? -1 : 0;
    code = code.slice(0, match.index) + code.slice(match.index, end).replace(/[^\n]/g, " ") + code.slice(end);
  }
  return code;
}

/** 模型模式的代码要的顶点着色器；没写 mainVertex 时是 null，用公用的那份 */
export function buildVertexSource(userSource: string): string | null {
  if (!userSource.includes("mainVertex")) return null;
  const code = stripComments(userSource);
  if (!MAIN_VERTEX.test(code)) return null;
  const own = withoutEntries(code.replace(/^[ \t]*#version[^\n]*/m, ""));
  return HEADER + REPLACED.reduce((text, [name, to]) => text.replace(name, to), own) + FOOTER;
}
