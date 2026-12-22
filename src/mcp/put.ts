/** 「放」：把代码放进一个标签。编过了才放；放进哪个、换不换过去由 main.ts 在放的那一刻决定 */
import { tabNameError } from "../tabs";
import type { SlotInfo } from "../channels";
import { sourceRef, type Args } from "./args";
import type { Camera } from "./camera";
import { McpError } from "./error";
import { describeDiagnostic } from "./look";
import { missingSlots } from "./shoot";

export interface PutResult {
  id: number;
  /** 标签上最后显示的名字 */
  name: string;
  /** 更新了上次放的，还是新开的 */
  updated: boolean;
  /** 没换过去的原因；换过去了是 null */
  stayed: string | null;
}

export interface PutDeps {
  camera: Camera;
  slots(): SlotInfo[];
  source(args: Args): Promise<{ source: string }>;
  courseActive(): boolean;
  /** 看完所有条件就放，中间不等任何东西 */
  put(name: string, source: string): PutResult;
  check(): void;
}

export function checkCourse(active: boolean): void {
  if (active) throw new McpError("现在在课程模式，回到自由模式再放");
}

export function putName(args: Args): string {
  const name = typeof args.name === "string" ? args.name.trim() : "";
  const wrong = tabNameError(name);
  if (wrong) throw new McpError(`${wrong}，换一个再放`);
  return name;
}

export async function put(args: Args, deps: PutDeps): Promise<{ text: string }> {
  const wanted = putName(args);
  if (sourceRef(args).kind === "tab") throw new McpError("code 和 file 要给一个");
  const { source } = await deps.source(args);
  const { errors } = await deps.camera.compile(source);
  if (errors.length) throw new McpError(`编译不过，没有放。\n${errors.map((d) => `- ${describeDiagnostic(d)}`).join("\n")}`);

  // 编译要一两秒，这期间什么都可能变：放之前再看一遍，看完马上放
  deps.check();
  checkCourse(deps.courseActive());
  const { id, name, updated, stayed } = deps.put(wanted, source);

  const missing = missingSlots(source, deps.slots());
  const text = [
    `放好了：${id} 号标签「${name}」，${updated ? "更新了你上次放的内容，用户按 Ctrl+Z 能退回上一版" : "新开的"}${
      name === wanted ? "" : updated ? "" : `。「${wanted}」已经有标签在用，所以叫这个名字`
    }`,
    stayed ? `没有换过去：${stayed}。标签闪了一下，用户点它就能看` : "已经换过去了，预览里就是它",
    ...(missing.length ? [`代码用到、但是没有图的槽（画的是黑色）：\n${missing.join("\n")}\n纹理槽没有动，请告诉用户该放什么图`] : []),
  ].join("\n\n");
  return { text };
}
