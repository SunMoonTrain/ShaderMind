/** 要原样告诉 Claude 的错误：说清是什么、下一步怎么办 */
export class McpError extends Error {}

/** 和 src-tauri/src/mcp.rs 的 TIMED_OUT 一致：前端先到点，后端多等几秒兜底 */
export const TIMED_OUT = "超时，这次没做。可能是着色器太重，或者前面还有别的在排队";
export const GPU_LOST = "显卡刚重置，等恢复后再试，不是代码的问题";
