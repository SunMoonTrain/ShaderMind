// 渲染应用图标。默认是绳结版（knot：深蓝底上一条发光的线绕成的三叶结，规格见 makeKnot 上方的注释），
// 另有一版备选的分屏版（split：左边代码、右边渲染，照着应用界面的布局画），
// 以及三版早先的风格（a：八道光线的星星 / bigbang / ripple），这三版的配色是示例着色器的余弦调色板。
// 在 CPU 上逐像素求值，不依赖任何第三方包。
//
//   node scripts/render-icon.mjs
//
// 一条命令导出全部：
//   1. 先用 1024 的图跑一次 `tauri icon`，刷新 icns、Square*Logo 等其它平台的文件
//      （绳结版和分屏版这一步用的是 macOS 留白的那张，icon.icns 因此和程序坞里其它图标一样大）；
//      在 macOS 上，icon.icns 随后再按尺寸单独绘制、用 iconutil 重新打包；
//   2. 再把 16 / 32 / 48 / 64 / 128 / 256 / 512 / 1024 每个尺寸单独按规格绘制，覆盖进 src-tauri/icons/，
//      icon.ico 用单独绘制的 256 / 48 / 32 / 16 打包（256 在最前，见下方注释）—— 都不从大图缩小；
//   3. 标题栏用的 src/assets/app-icon.svg（矢量，任何缩放都清晰）。
//
// 预览单张：node scripts/render-icon.mjs out.png 256        （加 --mac 看 macOS 留白的那张）
//           node scripts/render-icon.mjs --style=split out.png 256
// 只重新生成标题栏的 SVG：node scripts/render-icon.mjs --svg
import { execSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const TAU = Math.PI * 2;
const clamp01 = (v) => Math.min(Math.max(v, 0), 1);
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** 示例着色器里的 palette()。 */
function palette(t) {
  return [0, 0.28, 0.55].map((d) => 0.55 + 0.45 * Math.cos(TAU * (t + d)));
}

// ---------------------------------------------------------------- 分屏版（默认）：左边代码，右边渲染
//
// 照着应用界面的布局画：一块圆角方形，左半是深色编辑器和几行按语法着色的代码，右半是渲染出来的画面。
// 两边都只用平涂的圆角图形。坐标：圆角方形的半边长为 1（u、v），y 朝上。
//   - 圆角方形：圆角半径 0.45（= 边长的 22.5%，macOS 图标模板的比例）
//   - 左半：上亮下暗的深色底；代码用圆头色条表示，颜色取 Dark Modern 主题
//   - 右半：自上而下由紫到蓝的渐变底，中间一颗从左上打光的暖色小球，球下一片椭圆的影子
// 两种留白（half = 圆角方形半边长占画布半边长的比例）：
//   - macOS（icon.icns）：824 / 1024，系统图标模板的留白，和程序坞里其它图标一样大
//   - 其它（各尺寸 PNG、icon.ico）：0.94；48 及以下铺满画布，并换成紧凑版
// 紧凑版（48 及以下，以及标题栏的 SVG）：画在 16 × 16 的格子上，三根方头色条，全部落在整格上，
// 16 像素时每根色条正好占整像素，不会糊；右半的球心落在格子中心，不画影子。

const SPLIT_RADIUS = 0.45;
const SPLIT_HALF_MAC = 824 / 1024;
const SPLIT_HALF_FULL = 0.94;
const SPLIT_COMPACT_MAX = 48;

/** Dark Modern 主题的语法配色。 */
const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const SYN = {
  comment: hexRgb("#6a9955"),
  keyword: hexRgb("#c586c0"),
  qualifier: hexRgb("#569cd6"),
  type: hexRgb("#4ec9b0"),
  fn: hexRgb("#dcdcaa"),
  variable: hexRgb("#9cdcfe"),
  number: hexRgb("#b5cea8"),
  punct: hexRgb("#8a8d98"),
};

/** 圆角矩形的有向距离：半边长 1，内部为负。 */
function roundSquareSd(u, v, radius) {
  const qx = Math.abs(u) - 1 + radius;
  const qy = Math.abs(v) - 1 + radius;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

// 完整版的代码行：六行，自上而下；每行是若干 [颜色, 长度] 的色条，indent 是缩进级数
const SPLIT_ROW_TOP = 0.6;
const SPLIT_ROW_STEP = 0.24;
const SPLIT_BAR_HALF = 0.052; // 色条半高，也是圆头的半径
const SPLIT_CODE_LEFT = -0.8;
const SPLIT_INDENT = 0.13;
const SPLIT_TOKEN_GAP = 0.05;
const SPLIT_ROWS = [
  { indent: 0, tokens: [[SYN.comment, 0.4]] }, //                                    // comment
  { indent: 0, tokens: [[SYN.qualifier, 0.15], [SYN.fn, 0.33]] }, //                  void mainImage(
  { indent: 1, tokens: [[SYN.type, 0.15], [SYN.variable, 0.12], [SYN.number, 0.17]] }, //  vec2 uv = …
  { indent: 1, tokens: [[SYN.type, 0.17], [SYN.variable, 0.12], [SYN.fn, 0.16]] }, //      float r = length(
  { indent: 1, tokens: [[SYN.variable, 0.12], [SYN.fn, 0.25]], caret: true }, //         col = palette(|
  { indent: 0, tokens: [[SYN.punct, 0.17]] }, //                                     }
];
/** 展开成一根根色条：{ x0, x1, y, color }，x0 / x1 是色条两端（含圆头）。 */
const SPLIT_BARS = SPLIT_ROWS.flatMap((row, i) => {
  let x = SPLIT_CODE_LEFT + row.indent * SPLIT_INDENT;
  const y = SPLIT_ROW_TOP - i * SPLIT_ROW_STEP;
  const bars = row.tokens.map(([color, len]) => {
    const bar = { x0: x, x1: x + len, y, color };
    x += len + SPLIT_TOKEN_GAP;
    return bar;
  });
  // 光标：最后一个色条后面的一道竖线
  if (row.caret) bars.push({ caret: true, x0: x - 0.012, x1: x + 0.012, y, color: [1, 1, 1] });
  return bars;
});

// 紧凑版的三根色条，单位是 16 × 16 的格子（原点左上、y 朝下）：[x0, y0, x1, y1, 颜色]
const SPLIT_COMPACT_BARS = [
  [2, 3, 6, 5, SYN.keyword],
  [3, 7, 7, 9, SYN.variable],
  [3, 11, 5, 13, SYN.fn],
];

/** 编辑器底色：上亮下暗，略带一点蓝，深色和浅色的任务栏上都分得出轮廓。 */
function splitEditorBg(v) {
  const k = (v + 1) / 2;
  return [0.098 + 0.075 * k, 0.102 + 0.078 * k, 0.128 + 0.094 * k];
}

// 右半的画面：渐变底上一颗打了光的球
const SPLIT_SKY = [hexRgb("#7a5cff"), hexRgb("#3d9bff")]; // 底色，自上而下
const SPLIT_BALL_STOPS = [hexRgb("#fff3c4"), hexRgb("#ffb23e"), hexRgb("#ff5d6c")]; // 球：高光、中间、暗部
const SPLIT_BALL_STOP_AT = [0, 0.5, 1];
const SPLIT_SHADOW_ALPHA = 0.2; // 影子：把底色压暗这么多

/** 右半画面的几何。紧凑版的球心落在格子中心、半径 2.5 格，不画影子。 */
function splitBall(compact) {
  const r = compact ? 0.3125 : 0.31;
  const cx = 0.5, cy = compact ? 0 : 0.07;
  return {
    cx, cy, r,
    // 光从左上打过来：高光点 (lx, ly) 偏向左上，颜色按到高光点的距离（lr 处最暗）从亮到暗
    lx: cx - 0.36 * r, ly: cy + 0.4 * r, lr: 1.6 * r,
    shadow: compact ? null : { cx, cy: cy - r - 0.13, rx: 0.23, ry: 0.04 },
  };
}

/** 右半的画面：(u, v) 处的颜色。 */
function splitScene(compact) {
  const ball = splitBall(compact);
  const lerp = (a, b, t) => a.map((c, i) => c + (b[i] - c) * t);
  return (u, v) => {
    let col = lerp(SPLIT_SKY[0], SPLIT_SKY[1], (1 - v) / 2);
    const s = ball.shadow;
    if (s && ((u - s.cx) / s.rx) ** 2 + ((v - s.cy) / s.ry) ** 2 <= 1) col = col.map((c) => c * (1 - SPLIT_SHADOW_ALPHA));
    if (Math.hypot(u - ball.cx, v - ball.cy) <= ball.r) {
      const t = clamp01(Math.hypot(u - ball.lx, v - ball.ly) / ball.lr);
      const k = t < SPLIT_BALL_STOP_AT[1] ? 0 : 1;
      const local = (t - SPLIT_BALL_STOP_AT[k]) / (SPLIT_BALL_STOP_AT[k + 1] - SPLIT_BALL_STOP_AT[k]);
      col = lerp(SPLIT_BALL_STOPS[k], SPLIT_BALL_STOPS[k + 1], local);
    }
    return col;
  };
}

/** 分屏版的着色函数。half：圆角方形半边长占画布半边长的比例；compact：紧凑版。 */
function makeSplit({ half, compact }) {
  const scene = splitScene(compact);
  return (x, y) => {
    const u = x / half, v = y / half;
    const sd = roundSquareSd(u, v, SPLIT_RADIUS);
    if (sd > 0) return [0, 0, 0, 0];

    let col;
    if (u >= 0) {
      col = scene(u, v);
    } else {
      col = splitEditorBg(v);

      if (compact) {
        const gx = (u + 1) * 8, gy = (1 - v) * 8;
        for (const [x0, y0, x1, y1, color] of SPLIT_COMPACT_BARS) {
          if (gx >= x0 && gx < x1 && gy >= y0 && gy < y1) col = color;
        }
      } else {
        for (const bar of SPLIT_BARS) {
          if (bar.caret) {
            if (u >= bar.x0 && u <= bar.x1 && Math.abs(v - bar.y) <= SPLIT_BAR_HALF * 1.7) col = bar.color;
            continue;
          }
          // 圆头线段：到线段 [x0 + h, x1 - h] 的距离不超过 h
          const cx = Math.min(Math.max(u, bar.x0 + SPLIT_BAR_HALF), bar.x1 - SPLIT_BAR_HALF);
          if (Math.hypot(u - cx, v - bar.y) <= SPLIT_BAR_HALF) col = bar.color;
        }
      }
    }

    // 完整版沿边缘描一圈很淡的高光，深色底上轮廓更清楚；紧凑版像素太少，不描
    if (!compact && sd > -0.014) col = col.map((c) => c + (1 - c) * 0.2);
    return [...col.map(clamp01), 1];
  };
}

/** 按尺寸选分屏版的着色函数（留白和紧凑与否）。 */
function splitShadeFor(size, mac = false) {
  if (mac) return makeSplit({ half: SPLIT_HALF_MAC, compact: false });
  const compact = size <= SPLIT_COMPACT_MAX;
  return makeSplit({ half: compact ? 1 : SPLIT_HALF_FULL, compact });
}

/** 紧凑版的 SVG（标题栏用）：16 × 16 的格子（原点左上、y 朝下），和紧凑版 PNG 是同一套几何和颜色。 */
function svgSplit() {
  const hex = (rgb) => "#" + rgb.map((c) => Math.round(clamp01(c) * 255).toString(16).padStart(2, "0")).join("");
  const n = (v) => +v.toFixed(4);
  const gx = (u) => n((u + 1) * 8), gy = (v) => n((1 - v) * 8); // (u, v) 换成格子坐标
  const ball = splitBall(true);
  const bars = SPLIT_COMPACT_BARS.map(
    ([x0, y0, x1, y1, color]) => `    <rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="${hex(color)}"/>`,
  );
  const stops = (colors, at) => colors.map((c, i) => `      <stop offset="${at[i]}" stop-color="${hex(c)}"/>`);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">`,
    `  <!-- 由 scripts/render-icon.mjs 生成，不要手改 -->`,
    `  <defs>`,
    `    <clipPath id="tile"><rect width="16" height="16" rx="${n(8 * SPLIT_RADIUS)}"/></clipPath>`,
    `    <linearGradient id="editor" x1="0" y1="0" x2="0" y2="1">`,
    ...stops([splitEditorBg(1), splitEditorBg(-1)], [0, 1]),
    `    </linearGradient>`,
    `    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">`,
    ...stops(SPLIT_SKY, [0, 1]),
    `    </linearGradient>`,
    `    <radialGradient id="ball" gradientUnits="userSpaceOnUse" cx="${gx(ball.lx)}" cy="${gy(ball.ly)}" r="${n(ball.lr * 8)}">`,
    ...stops(SPLIT_BALL_STOPS, SPLIT_BALL_STOP_AT),
    `    </radialGradient>`,
    `  </defs>`,
    `  <g clip-path="url(#tile)">`,
    `    <rect width="8" height="16" fill="url(#editor)"/>`,
    `    <rect x="8" width="8" height="16" fill="url(#sky)"/>`,
    `    <circle cx="${gx(ball.cx)}" cy="${gy(ball.cy)}" r="${n(ball.r * 8)}" fill="url(#ball)"/>`,
    ...bars,
    `  </g>`,
    `</svg>`,
    "",
  ].join("\n");
}

// ---------------------------------------------------------------- 绳结版：一条发光的线绕成的结
//
// 深海军蓝的圆角方形上，一条首尾相接的发光线条绕成一个结，颜色沿着线从青色渐变到品红再回到青色，
// 带柔和的光晕。坐标和留白同分屏版（圆角方形半边长为 1）。
//   - 线的走向：knotCurve 给出的空间曲线（三叶结），投影到平面上；z 只用来决定交叉处谁压着谁，以及近处略粗略亮
//   - 交叉：先画靠后的那股，再画靠前的那股把它盖住，就是普通的遮挡，不留空隙也不压暗；
//     靠前那股边缘的泛光会染到靠后那股上（叠光，只增亮）；靠前那股自己在交叉处不做任何特殊处理；
//     靠前的线段粗一些、线芯更白，靠后的细一些、保持本色
//   - 光晕：把整条线当成线光源，对每个像素沿线积分（两层：贴着线的一层窄而亮，外面一层宽而淡），
//     所以两股线靠近的地方更亮，不同颜色的光晕之间也没有接缝
// 线和光晕都按到线的距离解析计算，自带抗锯齿，不需要超采样（shade.samples = 1）。

const KNOT_BG_CENTER = hexRgb("#0c2152");
const KNOT_BG_EDGE = hexRgb("#040a1e");
// 线的颜色按色相走：青（187°）→ 蓝 → 紫 → 品红（316°），一路保持鲜艳。
// 不能直接在两个 RGB 颜色之间插值：青和品红接近互补，中间那段会变成发灰的淡紫。
const KNOT_HUE = [187, 316];
const KNOT_SATURATION = [0.88, 0.7]; // 两端 / 中段（蓝紫本身偏暗，中段饱和度降一点，亮度才跟得上）
const KNOT_SEGMENTS = 480;
const KNOT_EXTENT = 0.66; // 结的外沿到中心的距离
const KNOT_LINE = 0.024; // 线的半宽
const KNOT_DEPTH_WIDTH = 0.14; // 线宽随远近变化的幅度：靠前的粗，靠后的细
// 交叉处的交融：前面那股边缘的泛光染到后面那股上
const KNOT_BLEND = 0.3; // 紧贴前面那股边缘处，叠到后面那股上的光有多强（前面那股本色的倍数）
const KNOT_BLEND_SPREAD = 1.5; // 染色向外衰减的距离（线半宽的倍数）
const KNOT_BLEND_REACH = 7; // 离线多远以内要考虑交叉（线半宽的倍数），染色在这个范围内衰减到看不出
const KNOT_GLOW = [
  { spread: 0.05, gain: 0.85 }, // 贴着线的一层
  { spread: 0.2, gain: 0.38 }, // 外面的一层
];

// 小图变「利」：圆角方形的边长（像素）在 KNOT_CRISP_FROM 以上原样，到 KNOT_CRISP_FULL 及以下完全生效
const KNOT_CRISP_FROM = 600;
const KNOT_CRISP_FULL = 100;
const KNOT_CRISP_LINE = 1.0; // 线最多加粗这么多（倍数）
const KNOT_CRISP_SPREAD = 0.55; // 光晕最多收窄这么多
const KNOT_CRISP_GAIN = 0.35; // 光晕最多减弱这么多

/** 结的空间曲线（三叶结），t 在 [0, 1) 走完一圈；返回 [x, y, z]，尺度随意（之后会归一化）。 */
function knotCurve(t) {
  const a = TAU * t;
  return [Math.sin(a) + 2 * Math.sin(2 * a), Math.cos(a) - 2 * Math.cos(2 * a), -Math.sin(3 * a)];
}

/** 线上 k 处的颜色，k 从 0（青）到 1（品红）。 */
function knotColor(k) {
  const hue = (KNOT_HUE[0] + (KNOT_HUE[1] - KNOT_HUE[0]) * k) / 60;
  const sat = KNOT_SATURATION[0] + (KNOT_SATURATION[1] - KNOT_SATURATION[0]) * Math.sin(Math.PI * k);
  // HSV 转 RGB，明度固定为 1
  return [5, 3, 1].map((n) => {
    const m = (n + hue) % 6;
    return 1 - sat * Math.max(0, Math.min(m, 4 - m, 1));
  });
}

/** 把曲线切成线段：平面上居中、缩放到 KNOT_EXTENT，z 归一到 [-1, 1]。 */
function knotSegments() {
  const raw = Array.from({ length: KNOT_SEGMENTS }, (_, i) => knotCurve(i / KNOT_SEGMENTS));
  const mid = (k) => (Math.max(...raw.map((p) => p[k])) + Math.min(...raw.map((p) => p[k]))) / 2;
  const cx = mid(0), cy = mid(1), cz = mid(2);
  const reach = Math.max(...raw.map((p) => Math.hypot(p[0] - cx, p[1] - cy)));
  const depth = Math.max(...raw.map((p) => Math.abs(p[2] - cz))) || 1;
  return raw.map((p) => [((p[0] - cx) / reach) * KNOT_EXTENT, ((p[1] - cy) / reach) * KNOT_EXTENT, (p[2] - cz) / depth]);
}

/** 绳结版的着色函数。half：圆角方形半边长占画布半边长的比例；size：画布边长（像素）。 */
function makeKnot({ half, size }) {
  const pts = knotSegments();
  const N = pts.length;
  const pixel = 2 / (size * half); // 一个像素在 (u, v) 里的长度
  // 越小越「利」：0 是大图原样，1 是最小的图。小图上光晕一大就看着像没对上焦，
  // 所以线加粗、光晕收窄变淡，让线条的硬边成为主角
  const crisp = clamp01((KNOT_CRISP_FROM - size * half) / (KNOT_CRISP_FROM - KNOT_CRISP_FULL));
  // 线不能细于大约两个像素
  const line = Math.max(KNOT_LINE * (1 + KNOT_CRISP_LINE * crisp), 0.95 * pixel);
  const glow = KNOT_GLOW.map(({ spread, gain }) => {
    const s = spread * (1 - KNOT_CRISP_SPREAD * crisp);
    gain *= 1 - KNOT_CRISP_GAIN * crisp;
    // 无限长直线上这个核的积分是 π s / 2，除掉它，线上的亮度就正好是 gain
    return { inv: 1 / (s * s), gain: gain / ((Math.PI * s) / 2) };
  });

  // 每段：起点、方向、长度、起止的 z、颜色
  const ax = new Float64Array(N), ay = new Float64Array(N), dx = new Float64Array(N), dy = new Float64Array(N);
  const inv = new Float64Array(N), len = new Float64Array(N), z0 = new Float64Array(N), z1 = new Float64Array(N);
  const cr = new Float64Array(N), cg = new Float64Array(N), cb = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const a = pts[i], b = pts[(i + 1) % N];
    ax[i] = a[0]; ay[i] = a[1]; dx[i] = b[0] - a[0]; dy[i] = b[1] - a[1];
    len[i] = Math.hypot(dx[i], dy[i]);
    inv[i] = 1 / (dx[i] * dx[i] + dy[i] * dy[i]);
    z0[i] = a[2]; z1[i] = b[2];
    const k = 0.5 - 0.5 * Math.cos((TAU * (i + 0.5)) / N); // 青 → 品红 → 青
    [cr[i], cg[i], cb[i]] = knotColor(k);
  }
  const dist2 = new Float64Array(N), along = new Float64Array(N);
  const APART = Math.round(N / 10); // 沿线隔这么多段以上，才算另一股

  /** 一股线在这个像素上的不透明度和颜色：i 是最近的那一段，d 是距离。 */
  const strand = (i, d) => {
    const z = z0[i] + (z1[i] - z0[i]) * along[i];
    const near = (z + 1) / 2; // 0 最靠后，1 最靠前
    const w = line * (1 + KNOT_DEPTH_WIDTH * z);
    // 像灯管：边缘是本色，线芯发白；靠后的那段白芯略收一点，但亮度不降，仍然是一根完整的灯管
    const hot = (0.04 + 0.62 * clamp01(1 - d / w) ** 1.6) * (0.85 + 0.15 * near);
    const base = [cr[i], cg[i], cb[i]];
    return {
      z, d, w, base,
      alpha: clamp01((w - d) / pixel + 0.5),
      /**
       * 这股线在这个像素上的颜色。tint / amount 给出时，本色上再叠一层 tint 颜色的光（滤色），明暗照旧。
       * 是叠光而不是把两种颜色取平均：青和品红接近互补，取平均会变暗变灰，叠光只会更亮。
       */
      rgb: (tint = base, amount = 0) => base.map((c, k) => {
        const mixed = 1 - (1 - c) * (1 - tint[k] * amount);
        return mixed + (1 - mixed) * hot;
      }),
    };
  };

  const shade = (x, y) => {
    const u = x / half, v = y / half;
    const cover = clamp01(0.5 - roundSquareSd(u, v, SPLIT_RADIUS) / pixel);
    if (cover <= 0) return [0, 0, 0, 0];

    // 底色：中间偏亮的深蓝，向四周暗下去
    const fade = smoothstep(0, 1.35, Math.hypot(u, v - 0.05));
    let col = KNOT_BG_CENTER.map((c, k) => c + (KNOT_BG_EDGE[k] - c) * fade);

    // 一趟扫完所有线段：累加光晕，顺便记下每段的距离
    let gr = 0, gg = 0, gb = 0, nearest = 0;
    for (let i = 0; i < N; i++) {
      const ex = u - ax[i], ey = v - ay[i];
      let h = (ex * dx[i] + ey * dy[i]) * inv[i];
      h = h < 0 ? 0 : h > 1 ? 1 : h;
      const px = ex - dx[i] * h, py = ey - dy[i] * h;
      const dd = px * px + py * py;
      dist2[i] = dd;
      along[i] = h;
      if (dd < dist2[nearest]) nearest = i;
      const k0 = 1 / (1 + dd * glow[0].inv), k1 = 1 / (1 + dd * glow[1].inv);
      const wgt = (k0 * k0 * glow[0].gain + k1 * k1 * glow[1].gain) * len[i];
      gr += cr[i] * wgt; gg += cg[i] * wgt; gb += cb[i] * wgt;
    }
    col = [col[0] + gr, col[1] + gg, col[2] + gb].map((c) => 1 - Math.exp(-c)); // 柔和地压到 1 以内

    // 线本身：只有离线很近的像素才需要算
    const reach = line * KNOT_BLEND_REACH + pixel;
    const dA = Math.sqrt(dist2[nearest]);
    if (dA < reach) {
      // 另一股：沿线离得够远的线段里最近的那段（只在交叉附近才会落在范围内）
      let other = -1;
      for (let i = 0; i < N; i++) {
        const sep = Math.abs(i - nearest);
        if (Math.min(sep, N - sep) <= APART) continue;
        if (other < 0 || dist2[i] < dist2[other]) other = i;
      }
      let top = strand(nearest, dA), under = null;
      if (other >= 0 && Math.sqrt(dist2[other]) < reach) {
        const b = strand(other, Math.sqrt(dist2[other]));
        [top, under] = b.z > top.z ? [b, top] : [top, b];
      }
      // 先画后面那股，再画前面那股盖住它，就是普通的遮挡。
      // 前面那股在交叉处和别处画法完全一样（不虚化、不透光），否则它的边缘会变淡，看上去像变细了
      if (under) {
        // 交融：前面那股边缘的泛光染到后面那股上，贴着边缘最浓，向外很快淡掉
        const spill = KNOT_BLEND * Math.exp(-Math.max(top.d - top.w, 0) / (line * KNOT_BLEND_SPREAD));
        // 只在本色上叠光，白芯和明暗不变：后面那股到被盖住为止都还是一根完整的灯管，而且只会更亮
        const tinted = under.rgb(top.base, spill);
        col = col.map((c, k) => c + (tinted[k] - c) * under.alpha);
      }
      const front = top.rgb();
      col = col.map((c, k) => c + (front[k] - c) * top.alpha);
    }
    return [...col.map(clamp01), cover];
  };
  shade.samples = 1;
  return shade;
}

/** 按尺寸选绳结版的着色函数，留白的规则同分屏版。 */
function knotShadeFor(size, mac = false) {
  const half = mac ? SPLIT_HALF_MAC : size <= SPLIT_COMPACT_MAX ? 1 : SPLIT_HALF_FULL;
  return makeKnot({ half, size });
}

// 标题栏的 SVG 只有 20 像素上下，线要画得比大图粗得多才看得清
const KNOT_SVG_LINE = 0.19; // 线宽（viewBox 是 [-1, 1]）
const KNOT_SVG_CORE = 0.065; // 白芯的宽度
const KNOT_SVG_GLOW = 0.1; // 光晕的模糊半径
const KNOT_SVG_STEP = 4; // 每隔几个采样点取一个

// 标题栏上不画底色方块，只画线和光晕，直接融进工具栏背景；没有方块占地方，视野收紧一点让结大一些
const KNOT_SVG_VIEW = 0.86; // viewBox 的半边长（结的外沿 0.66 加半个线宽，光晕的边缘淡到看不出才被裁掉）

/**
 * 绳结版的 SVG（标题栏用）：透明底，y 朝下。
 * 把线按「在前 / 在后」切成几段（z 变号的地方断开），先画整条线，再把在前的几段重画一遍，交叉处就是前面盖住后面；
 * 每段的描边是一条从段首颜色到段尾颜色的渐变。光晕是同一批线条模糊后垫在最下面。
 */
function svgKnot() {
  const hex = (rgb) => "#" + rgb.map((c) => Math.round(clamp01(c) * 255).toString(16).padStart(2, "0")).join("");
  const n = (v) => +v.toFixed(4);
  const all = knotSegments();
  const pts = all.filter((_, i) => i % KNOT_SVG_STEP === 0).map(([x, y, z], i, list) => ({
    x: n(x), y: n(-y), z,
    color: knotColor(0.5 - 0.5 * Math.cos((TAU * i) / list.length)),
  }));
  const M = pts.length;
  // z 变号的位置：从这些点把闭合的线切开
  const cuts = [];
  for (let i = 0; i < M; i++) if (pts[i].z >= 0 !== pts[(i + 1) % M].z >= 0) cuts.push((i + 1) % M);
  const runs = cuts.map((start, j) => {
    const end = cuts[(j + 1) % cuts.length];
    const run = [];
    for (let i = start; ; i = (i + 1) % M) {
      run.push(pts[i]);
      if (i === end) break; // 段尾和下一段的段首是同一个点，圆头描边盖住接缝
    }
    return run;
  });
  // 在后的先画
  const depth = (run) => run.reduce((sum, p) => sum + p.z, 0) / run.length;
  runs.sort((a, b) => depth(a) - depth(b));

  const defs = runs.flatMap((run, j) => {
    const first = run[0], mid = run[run.length >> 1], last = run[run.length - 1];
    return [
      `    <path id="k${j}" d="M${run.map((p) => `${p.x},${p.y}`).join(" L")}"/>`,
      `    <linearGradient id="g${j}" gradientUnits="userSpaceOnUse" x1="${first.x}" y1="${first.y}" x2="${last.x}" y2="${last.y}">`,
      `      <stop offset="0" stop-color="${hex(first.color)}"/>`,
      `      <stop offset="0.5" stop-color="${hex(mid.color)}"/>`,
      `      <stop offset="1" stop-color="${hex(last.color)}"/>`,
      `    </linearGradient>`,
    ];
  });
  const stroke = (j, cap = "") => `<use href="#k${j}" stroke="url(#g${j})" stroke-width="${KNOT_SVG_LINE}"${cap}/>`;
  const core = (j, cap = "") => `<use href="#k${j}" stroke="#ffffff" stroke-width="${KNOT_SVG_CORE}"${cap}/>`;
  // 白芯的透明度加在整组上：段与段的圆头相叠的地方不会叠成两倍亮
  const cores = (lines) => [`    <g opacity="0.55">`, ...lines.map((line) => `      ${line}`), `    </g>`];
  const order = runs.map((_, j) => j);
  const front = order.filter((j) => depth(runs[j]) > 0);
  const BUTT = ` stroke-linecap="butt"`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-KNOT_SVG_VIEW} ${-KNOT_SVG_VIEW} ${2 * KNOT_SVG_VIEW} ${2 * KNOT_SVG_VIEW}">`,
    `  <!-- 由 scripts/render-icon.mjs 生成，不要手改 -->`,
    `  <defs>`,
    `    <filter id="glow" x="-1" y="-1" width="2" height="2" filterUnits="userSpaceOnUse">`,
    `      <feGaussianBlur stdDeviation="${KNOT_SVG_GLOW}"/>`,
    `    </filter>`,
    ...defs,
    `  </defs>`,
    `  <g fill="none" stroke-linecap="round" stroke-linejoin="round">`,
    `    <g filter="url(#glow)" opacity="0.9">`,
    ...order.map((j) => `      ${stroke(j)}`),
    `    </g>`,
    // 第一层：整条线，先全部的本色再全部的白芯，段与段用圆头相接，白芯是连续的
    ...order.map((j) => `    ${stroke(j)}`),
    ...cores(order.map((j) => core(j))),
    // 第二层：只把在前的几段再画一遍，盖住交叉处在后那股的白芯；
    // 用平头，段的两端（远离交叉）正好和下面一样，不会盖到相邻那段的白芯
    ...front.map((j) => `    ${stroke(j, BUTT)}`),
    ...cores(front.map((j) => core(j, BUTT))),
    `  </g>`,
    `</svg>`,
    "",
  ].join("\n");
}

// ---------------------------------------------------------------- 早先的 A 版：小白核 + 八道光线
//
// 坐标：中心为原点，半径 1 = 边长的一半；角度以正上方为 0°，顺时针增加。
// 图层（从下往上，全部硬边，只有抗锯齿；光线和白核以外全部透明，不画底盘）：
//   1. 八道光线 i = 0..7：方向 i × 45°，三角形；底边两点在半径 0.2、方向 ± 0.32 弧度，
//      尖端半径偶数 0.98、奇数 0.68；颜色 palette(i / 8)，截断到 [0, 1]
//   2. 中心白核：半径 0.15，#FFFFFF
// （最初的规格是白核 0.11、底边 0.16 / ±0.2、尖端 0.828 / 0.558，后来整体加粗加大到现在的数值）

const A_CORE_R = 0.15;
const A_RAY_BASE_R = 0.2;
const A_RAY_HALF_WIDTH = 0.32;
const A_RAY_TIP = [0.98, 0.68];

/** 极坐标（角度从正上方顺时针）转成 y 朝上的平面坐标。 */
const polar = (radius, angle) => [radius * Math.sin(angle), radius * Math.cos(angle)];

const A_RAYS = Array.from({ length: 8 }, (_, i) => {
  const dir = (i * Math.PI) / 4;
  return {
    points: [
      polar(A_RAY_BASE_R, dir - A_RAY_HALF_WIDTH),
      polar(A_RAY_TIP[i % 2], dir),
      polar(A_RAY_BASE_R, dir + A_RAY_HALF_WIDTH),
    ],
    color: palette(i / 8).map(clamp01),
  };
});

function inTriangle(x, y, [[ax, ay], [bx, by], [cx, cy]]) {
  const d1 = (x - bx) * (ay - by) - (ax - bx) * (y - by);
  const d2 = (x - cx) * (by - cy) - (bx - cx) * (y - cy);
  const d3 = (x - ax) * (cy - ay) - (cx - ax) * (y - ay);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

function shadeA(x, y) {
  if (Math.hypot(x, y) <= A_CORE_R) return [1, 1, 1, 1];
  for (const ray of A_RAYS) if (inTriangle(x, y, ray.points)) return [...ray.color, 1];
  return [0, 0, 0, 0];
}

/** 同一套几何的 SVG（标题栏用）。viewBox 是 [-1, 1]，SVG 的 y 朝下，所以翻一下 y。 */
function svgA() {
  const hex = (rgb) => "#" + rgb.map((c) => Math.round(c * 255).toString(16).padStart(2, "0")).join("");
  const pt = ([x, y]) => `${+x.toFixed(5)},${+(-y).toFixed(5)}`;
  const rays = A_RAYS.map((ray) => `  <polygon points="${ray.points.map(pt).join(" ")}" fill="${hex(ray.color)}"/>`);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 2 2">`,
    `  <!-- 由 scripts/render-icon.mjs 生成，不要手改 -->`,
    ...rays,
    `  <circle r="${A_CORE_R}" fill="#ffffff"/>`,
    `</svg>`,
    "",
  ].join("\n");
}

// ---------------------------------------------------------------- 试验风格：涟漪

/** 涟漪风格：一个采样点的颜色（rgb + alpha）。x、y 在 [-1, 1]，y 朝上。 */
function shadeRipple(x, y) {
  // 圆形图标，圆外完全透明
  const r = Math.hypot(x, y);
  if (r > 1) return [0, 0, 0, 0];
  const a = Math.atan2(y, x);

  // 向外扩散的同心圆环：只有三圈左右，越往外越疏、越暗；纯余弦明暗，环与环之间是平滑过渡
  const phase = r * 4 - Math.pow(r, 1.6) * 0.9;
  const wave = 0.5 + 0.5 * Math.cos(TAU * phase);
  const ring = wave * Math.exp(-r * 0.8);

  // 颜色沿半径和角度一起流动；环少了，靠更大的半径跨度保证色彩够丰富
  let col = palette(r * 1.35 + phase * 0.1 + 0.06 * Math.sin(a * 3));

  // 环亮、环间暗，中心发光，边缘压暗
  const glow = 0.05 / (r + 0.06);
  const vignette = 1 - 0.65 * smoothstep(0.55, 1.45, r);
  col = col.map((c) => (c * (0.42 + 1.1 * ring) + glow) * vignette);

  // 底色：深紫黑，让暗处也带颜色
  const base = [0.05, 0.035, 0.09];
  col = col.map((c, i) => base[i] + c);
  return [...col.map((c) => Math.pow(clamp01(c), 0.9)), 1];
}

// ---------------------------------------------------------------- 大爆炸风格

/** 2D 哈希，返回 [0, 1)。 */
function hash(x, y) {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

/** 值噪声。 */
function noise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x, y) {
  let v = 0, amp = 0.5;
  for (let i = 0; i < 5; i++) {
    v += amp * noise(x, y);
    // 每层旋转一下再放大，避免网格感
    [x, y] = [x * 1.6 - y * 1.2 + 3.1, x * 1.2 + y * 1.6 + 1.7];
    amp *= 0.5;
  }
  return v;
}

/** 星点：把平面分成格子，少数格子里放一颗随机位置、随机亮度的星。 */
function stars(x, y, cells) {
  const gx = (x + 1) * cells, gy = (y + 1) * cells;
  const cx = Math.floor(gx), cy = Math.floor(gy);
  if (hash(cx, cy) < 0.88) return 0;
  const sx = cx + 0.2 + 0.6 * hash(cx + 7.1, cy + 3.3);
  const sy = cy + 0.2 + 0.6 * hash(cx + 1.9, cy + 9.4);
  const d = Math.hypot(gx - sx, gy - sy);
  const size = 0.06 + 0.1 * hash(cx + 4.2, cy + 8.8);
  return Math.exp(-(d * d) / (size * size)) * (0.4 + 0.6 * hash(cx + 2.5, cy + 6.6));
}

/** 宇宙大爆炸：白热的核心、向外迸射的光芒、彩色星云、冲击波环，背景是星空。 */
function shadeBigBang(x, y) {
  const r = Math.hypot(x, y);
  if (r > 1) return [0, 0, 0, 0];
  const dx = x / (r || 1), dy = y / (r || 1);

  // 深空底色 + 两层星点（近处少而亮，远处多而暗）
  let col = [0.012, 0.01, 0.035];
  const s = stars(x, y, 26) + 0.6 * stars(x + 0.37, y - 0.21, 55);
  col = col.map((c, i) => c + s * [0.9, 0.95, 1.1][i]);

  // 星云：扭曲过的 fbm，按半径越往外越淡，颜色用示例着色器的调色板
  const wx = fbm(x * 2.2 + 5.2, y * 2.2 + 1.3);
  const wy = fbm(x * 2.2 + 8.3, y * 2.2 + 2.8);
  const cloud = fbm(x * 2.6 + wx * 1.8, y * 2.6 + wy * 1.8);
  const density = smoothstep(0.38, 0.85, cloud) * (1 - smoothstep(0.25, 1.0, r));
  const nebula = palette(cloud * 1.6 + r * 0.4 + 0.6);
  col = col.map((c, i) => c + nebula[i] * density * 1.6);

  // 光芒：只随方向变化的噪声，拉成一根根放射状的光束（粗光束 + 细丝），越往外越弱
  const rays =
    Math.pow(fbm(dx * 4 + 10, dy * 4 + 10), 4) * 8 + Math.pow(fbm(dx * 13 + 4, dy * 13 + 4), 5) * 6;
  const rayFade = Math.exp(-r * 1.9);
  const rayCol = palette(0.08 + r * 0.5);
  col = col.map((c, i) => c + rayCol[i] * rays * rayFade);

  // 冲击波：一圈被噪声打散的亮环，颜色绕一圈走完整个彩虹
  const shock = Math.exp(-Math.pow((r - 0.6 - 0.04 * (wx - 0.5)) * 11, 2)) * (0.35 + 0.9 * cloud);
  const shockCol = palette(Math.atan2(y, x) / TAU + 0.3 * wy);
  col = col.map((c, i) => c + shockCol[i] * shock * 0.9);

  // 核心：白热的点 + 偏暖的辉光 + 外面一层品红色的光晕
  const core = Math.exp(-r * r * 90) * 2.5 + 0.035 / (r + 0.015);
  const halo = Math.exp(-r * 4.5) * 0.55;
  col = col.map((c, i) => c + core * [1.0, 0.8, 0.6][i] + halo * [1.0, 0.35, 0.7][i]);

  // 色调映射：高光柔和地压到 1 以内，不会一片死白
  return [...col.map((c) => Math.pow(1 - Math.exp(-c * 1.35), 0.85)), 1];
}

/** 各风格：给定尺寸（和是否 macOS 留白）返回着色函数。只有分屏版随尺寸变化。 */
const STYLES = {
  knot: knotShadeFor,
  split: splitShadeFor,
  a: () => shadeA,
  ripple: () => shadeRipple,
  bigbang: () => shadeBigBang,
};

function render(size, samples, shade) {
  const out = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const x = ((px + (sx + 0.5) / samples) / size) * 2 - 1;
          const y = 1 - ((py + (sy + 0.5) / samples) / size) * 2;
          const c = shade(x, y);
          r += c[0] * c[3];
          g += c[1] * c[3];
          b += c[2] * c[3];
          a += c[3];
        }
      }
      const i = (py * size + px) * 4;
      // 取平均后除回 alpha（非预乘），边缘半透明像素颜色才不会发黑
      out[i] = a ? Math.round((r / a) * 255) : 0;
      out[i + 1] = a ? Math.round((g / a) * 255) : 0;
      out[i + 2] = a ? Math.round((b / a) * 255) : 0;
      out[i + 3] = Math.round((a / (samples * samples)) * 255);
    }
  }
  return out;
}

// ---------------------------------------------------------------- 最小 PNG 编码

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng(size, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // 位深
  header[9] = 6; // RGBA
  // 每行前面加一个 0（不做行过滤）
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** 把几张 PNG 原样打包成 .ico（Vista 起支持 PNG 格式的图标项）。 */
function encodeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2); // 类型：图标
  header.writeUInt16LE(entries.length, 4);
  let offset = 6 + entries.length * 16;
  const dir = entries.map(({ size, png }) => {
    const e = Buffer.alloc(16);
    e[0] = size >= 256 ? 0 : size; // 0 表示 256
    e[1] = size >= 256 ? 0 : size;
    e.writeUInt16LE(1, 4); // 色彩平面
    e.writeUInt16LE(32, 6); // 位深
    e.writeUInt32LE(png.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += png.length;
    return e;
  });
  return Buffer.concat([header, ...dir, ...entries.map((e) => e.png)]);
}

/** 超采样数：小图多采一些，抗锯齿边缘才平滑。 */
const samplesFor = (size) => (size <= 64 ? 8 : size <= 256 ? 6 : 4);

const styleArg = process.argv.find((a) => a.startsWith("--style="));
const styleName = styleArg ? styleArg.slice("--style=".length) : "knot";
const shadeFor = STYLES[styleName];
if (!shadeFor) throw new Error(`未知风格 ${styleName}，可选：${Object.keys(STYLES).join(" / ")}`);
const mac = process.argv.includes("--mac");
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const draw = (size, forMac = false) => {
  const shade = shadeFor(size, forMac);
  return encodePng(size, render(size, shade.samples ?? samplesFor(size), shade));
};

if (process.argv.includes("--svg")) {
  // 只重新生成标题栏的 SVG
  const svg = { knot: svgKnot, split: svgSplit, a: svgA }[styleName];
  if (!svg) throw new Error(`${styleName} 没有矢量版`);
  writeFileSync("src/assets/app-icon.svg", svg());
  console.log("wrote src/assets/app-icon.svg");
} else if (args[0]) {
  // 预览单张
  const size = Number(args[1] ?? 256);
  writeFileSync(args[0], draw(size, mac));
  console.log(`wrote ${args[0]} (${size}×${size})`);
} else {
  const ICONS = "src-tauri/icons";
  const SIZES = [16, 32, 48, 64, 128, 256, 512, 1024];
  const pngs = new Map(SIZES.map((size) => [size, draw(size)]));

  // 1. 用 1024 的图刷新其它平台的文件（icns、Windows 商店的 Square*Logo 等），手机端的不要。
  //    这里用 macOS 留白的那张：icon.icns 只在 macOS 上用，留白要和系统图标模板一致
  writeFileSync(`${ICONS}/1024x1024.png`, draw(1024, true));
  execSync(`npx tauri icon ${ICONS}/1024x1024.png`, { stdio: "ignore" });
  rmSync(`${ICONS}/android`, { recursive: true, force: true });
  rmSync(`${ICONS}/ios`, { recursive: true, force: true });

  //    icon.icns 再按尺寸单独绘制一遍覆盖掉：tauri icon 是把 1024 的图缩小，程序坞里的 128 / 256 线细、光晕糊。
  //    打包用 macOS 自带的 iconutil，其它系统上没有它，就留着 tauri icon 缩出来的那份
  if (process.platform === "darwin") {
    const iconset = `${ICONS}/icon.iconset`;
    rmSync(iconset, { recursive: true, force: true });
    mkdirSync(iconset);
    for (const pt of [16, 32, 128, 256, 512]) {
      writeFileSync(`${iconset}/icon_${pt}x${pt}.png`, draw(pt, true));
      writeFileSync(`${iconset}/icon_${pt}x${pt}@2x.png`, draw(pt * 2, true));
    }
    execSync(`iconutil -c icns -o ${ICONS}/icon.icns ${iconset}`);
    rmSync(iconset, { recursive: true, force: true });
  }

  // 2. 每个尺寸单独绘制的结果覆盖进去；tauri.conf.json 引用的 128x128@2x / icon.png 也用对应尺寸
  for (const [size, png] of pngs) writeFileSync(`${ICONS}/${size}x${size}.png`, png);
  writeFileSync(`${ICONS}/128x128@2x.png`, pngs.get(256));
  writeFileSync(`${ICONS}/icon.png`, pngs.get(512));
  // 256 必须排第一：tauri-codegen 取 icon.ico 的第一项当窗口图标（任务栏显示的就是它），
  // 第一项若是 16，任务栏会把 16×16 放大显示，一片模糊
  writeFileSync(`${ICONS}/icon.ico`, encodeIco([256, 48, 32, 16].map((size) => ({ size, png: pngs.get(size) }))));
  console.log(`wrote ${ICONS}: ${SIZES.join(" / ")} 的 PNG 与 icon.ico（256 / 48 / 32 / 16）`);

  // 3. 标题栏用的矢量图（试验风格没有矢量版，不动它）
  const svg = { knot: svgKnot, split: svgSplit, a: svgA }[styleName];
  if (svg) {
    writeFileSync("src/assets/app-icon.svg", svg());
    console.log("wrote src/assets/app-icon.svg");
  }
}
