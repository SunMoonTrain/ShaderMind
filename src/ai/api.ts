/**
 * AI 助手和 Rust 侧的接口。
 *
 * 请求体在前端组装，由 Rust 的 `ai_messages` 带上密钥转发到 Messages API：
 * 密钥只在 Windows 凭据管理器和 Rust 进程里，WebView 里的脚本拿不到。
 * 这里只用 @anthropic-ai/sdk 的类型定义（import type，不打进包里），不用它发请求。
 */
import { invoke } from "@tauri-apps/api/core";
import type Anthropic from "@anthropic-ai/sdk";

export type MessageParams = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
export type Message = Anthropic.Beta.Messages.BetaMessage;
export type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
export type ContentBlockParam = Anthropic.Beta.Messages.BetaContentBlockParam;
export type Tool = Anthropic.Beta.Messages.BetaTool;
export type Usage = Anthropic.Beta.Messages.BetaUsage;

/**
 * 模型被安全分类器拒绝时，由服务端换一个模型重跑（按拒绝类别自动选），
 * 不支持的模型上等于没开。
 */
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export function keyStatus(): Promise<boolean> {
  return invoke<boolean>("ai_key_status");
}

export function saveKey(key: string): Promise<void> {
  return invoke("ai_set_key", { key });
}

export function deleteKey(): Promise<void> {
  return invoke("ai_delete_key");
}

/**
 * 发一次请求；HTTP 错误、网络错误、没设密钥都以字符串形式 reject。
 * effort 为空时不传 output_config.effort，用模型自己的默认值。一次请求里的各次调用要用同一个值：中途换了，对话的缓存会失效
 */
export function createMessage(params: MessageParams, effort = "", signal?: AbortSignal): Promise<Message> {
  const body: MessageParams = {
    ...params,
    fallbacks: "default",
    ...(effort ? { output_config: { ...params.output_config, effort: effort as "low" } } : {}),
  };
  if (!signal) return invoke<Message>("ai_messages", { body, betas: [FALLBACK_BETA] });
  if (signal.aborted) return Promise.reject(new Cancelled());
  const requestId = crypto.randomUUID();
  const request = invoke<Message>("ai_messages", { body, betas: [FALLBACK_BETA], requestId }).catch((err) => {
    throw err === CANCELLED ? new Cancelled() : err;
  });
  // 点了停止：界面马上停下，同时让 Rust 那边断开连接（不等它确认）
  const stopped = new Promise<never>((_, reject) => {
    signal.addEventListener(
      "abort",
      () => {
        void invoke("ai_cancel", { requestId }).catch(() => {});
        reject(new Cancelled());
      },
      { once: true },
    );
  });
  return Promise.race([request, stopped]);
}

/** Rust 侧停掉的请求 reject 的内容（见 lib.rs 的 AI_CANCELLED） */
const CANCELLED = "__cancelled__";

/** 用户点了「停止」 */
export class Cancelled extends Error {
  constructor() {
    super("已停止");
  }
}

/** 给用户看的失败原因 */
export function errorText(err: unknown): string {
  // Rust 侧的错误是字符串；其余是 Error
  return err instanceof Error ? err.message : String(err);
}
