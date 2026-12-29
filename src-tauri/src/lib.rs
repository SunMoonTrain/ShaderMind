use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use tauri::Manager;
use tokio::sync::Notify;
use tauri_plugin_window_state::StateFlags;

#[cfg(target_os = "macos")]
mod macos_titlebar;
mod file_open;
mod thumbs;
mod git;
mod mcp;
mod update;

const CONFIG_FILE: &str = "config.json";
/// 课程模式的进度，放在 config.json 旁边
const PROGRESS_FILE: &str = "progress.json";
const WINDOW_SHOW_FALLBACK: Duration = Duration::from_secs(5);
/// AI 助手的原始响应存在日志目录的这个子目录里，只留最近这么多条
const AI_RESPONSE_DIR: &str = "ai-responses";
const AI_RESPONSE_KEEP: usize = 30;

fn app_file(app: &tauri::AppHandle, name: &str) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("找不到配置目录：{e}"))?;
    Ok(dir.join(name))
}

/// 读应用配置目录里的 JSON。文件不存在或内容损坏都返回 null，由前端回落到默认值。
fn load_json(app: &tauri::AppHandle, name: &str) -> Result<Option<serde_json::Value>, String> {
    let path = app_file(app, name)?;
    if !path.exists() {
        return Ok(None);
    }
    let text = fs::read_to_string(&path).map_err(|e| format!("读取 {name} 失败：{e}"))?;
    Ok(serde_json::from_str(&text).ok())
}

/// atomic：先写同目录的临时文件再改名覆盖，写到一半崩溃或断电，原来的文件还在（课程进度用；配置照旧直接写）
fn save_json(app: &tauri::AppHandle, name: &str, value: &serde_json::Value, atomic: bool) -> Result<(), String> {
    let path = app_file(app, name)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建配置目录失败：{e}"))?;
    }
    let text = serde_json::to_string_pretty(value).map_err(|e| format!("序列化 {name} 失败：{e}"))?;
    if !atomic {
        return fs::write(&path, text).map_err(|e| format!("写入 {name} 失败：{e}"));
    }
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text).map_err(|e| format!("写入 {name} 失败：{e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("写入 {name} 失败：{e}"))
}

/// 读取本地配置。文件不存在或内容损坏都返回 null，由前端回落到默认值。
#[tauri::command]
fn load_config(app: tauri::AppHandle) -> Result<Option<serde_json::Value>, String> {
    load_json(&app, CONFIG_FILE)
}

#[tauri::command]
fn save_config(app: tauri::AppHandle, config: serde_json::Value) -> Result<(), String> {
    save_json(&app, CONFIG_FILE, &config, false)
}

/// 读出来的课程进度。backup：原来的 progress.json 解析不了时改名留着，这是新名字；这时 progress 为空，从头记
#[derive(serde::Serialize)]
struct ProgressFile {
    progress: Option<serde_json::Value>,
    backup: Option<String>,
}

#[tauri::command]
fn load_progress(app: tauri::AppHandle) -> Result<ProgressFile, String> {
    let path = app_file(&app, PROGRESS_FILE)?;
    if !path.exists() {
        return Ok(ProgressFile { progress: None, backup: None });
    }
    let text = fs::read_to_string(&path).map_err(|e| format!("读取 {PROGRESS_FILE} 失败：{e}"))?;
    if let Ok(value) = serde_json::from_str(&text) {
        return Ok(ProgressFile { progress: Some(value), backup: None });
    }
    // 内容坏了：改名留着再从头记，不拿空进度在原地覆盖
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let backup = format!("progress.broken-{stamp}.json");
    fs::rename(&path, path.with_file_name(&backup)).map_err(|e| format!("{PROGRESS_FILE} 坏了，改名留着也失败了：{e}"))?;
    Ok(ProgressFile { progress: None, backup: Some(backup) })
}

#[tauri::command]
fn save_progress(app: tauri::AppHandle, progress: serde_json::Value) -> Result<(), String> {
    save_json(&app, PROGRESS_FILE, &progress, true)
}

#[derive(serde::Serialize)]
struct DirEntry {
    name: String,
    dir: bool,
}

/// 列出文件夹里的条目，按名字排序（课程模式扫描课程文件夹用）。
#[tauri::command]
fn list_dir(path: String) -> Result<Vec<DirEntry>, String> {
    let mut entries = Vec::new();
    for entry in fs::read_dir(&path).map_err(|e| format!("{e}"))? {
        let entry = entry.map_err(|e| format!("{e}"))?;
        entries.push(DirEntry {
            name: entry.file_name().to_string_lossy().into_owned(),
            dir: entry.file_type().map(|t| t.is_dir()).unwrap_or(false),
        });
    }
    entries.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(entries)
}

fn mime_for(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase()
        .as_str()
    {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        _ => "application/octet-stream",
    }
}

/// 把图片读成 data URL 交给前端。
///
/// 走这条路而不是 asset 协议，是为了不必给任意路径开放文件访问范围。
#[tauri::command]
fn load_image(path: String) -> Result<String, String> {
    let path = PathBuf::from(path);
    let bytes = fs::read(&path).map_err(|e| format!("{e}"))?;
    Ok(format!(
        "data:{};base64,{}",
        mime_for(&path),
        BASE64.encode(bytes)
    ))
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("{e}"))
}

#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    fs::write(&path, contents).map_err(|e| format!("{e}"))
}

// ---------------------------------------------------------------- 课程：存进 shader 库

/// 文件或文件夹在不在（挑不重名的名字用）；没有权限看之类的错误照实报，不当成不在。
#[tauri::command]
fn path_exists(path: String) -> Result<bool, String> {
    Path::new(&path).try_exists().map_err(|e| format!("{e}"))
}

/// 建一个新文件夹，上级文件夹要已经在；已经有了就报错，不往别人的文件夹里写。
#[tauri::command]
fn create_dir(path: String) -> Result<(), String> {
    fs::create_dir(&path).map_err(|e| format!("建不了文件夹 {path}：{e}"))
}

/// 复制文件；目标已经在了就报错，不覆盖。
#[tauri::command]
fn copy_file(from: String, to: String) -> Result<(), String> {
    if Path::new(&to).try_exists().map_err(|e| format!("{e}"))? {
        return Err(format!("{to} 已经在了，没有覆盖"));
    }
    fs::copy(&from, &to).map(|_| ()).map_err(|e| format!("复制 {from} 失败：{e}"))
}

/// 重命名或移动文件、文件夹（标签改名、侧边栏改名和拖进子文件夹）；目标已经在了就报错，不覆盖。
/// 目标和原文件是同一个文件时（Windows 上只改大小写，比如 a.glsl → A.glsl）照常改名。
/// 先查再改之间别的程序抢先建了同名文件的话，fs::rename 在 Windows 上会覆盖它；编辑器里手动改名的场景不考虑这种竞争。
///
/// overwrite 为 true 时（侧边栏拖进文件夹、用户选了「替换」）：目标那个文件先移到回收站，再改过去。
/// 只替换文件；任一边是文件夹时照样报错（合并文件夹不做）。
#[tauri::command]
fn rename_file(from: String, to: String, overwrite: Option<bool>) -> Result<(), String> {
    let (src, dst) = (Path::new(&from), Path::new(&to));
    if dst.try_exists().map_err(|e| format!("{e}"))? && !same_file(src, dst) {
        let name = dst.file_name().map_or(to.clone(), |n| n.to_string_lossy().into_owned());
        if !overwrite.unwrap_or(false) {
            return Err(format!("「{name}」已经在了，没有覆盖"));
        }
        if src.is_dir() || dst.is_dir() {
            return Err(format!("「{name}」是文件夹（或要移过去的是文件夹），不能替换"));
        }
        trash::delete(dst).map_err(|e| format!("替换前把原来的「{name}」移到回收站失败：{e}"))?;
    }
    fs::rename(src, dst).map_err(|e| format!("重命名 {from} 失败：{e}"))
}

/// 删除文件或文件夹（侧边栏的删除）：移到回收站（macOS 废纸篓），不直接删掉，删错了还能找回来。
#[tauri::command]
fn move_to_trash(path: String) -> Result<(), String> {
    if !Path::new(&path).try_exists().map_err(|e| format!("{e}"))? {
        return Err(format!("{path} 已经不在了"));
    }
    trash::delete(&path).map_err(|e| format!("删除 {path} 失败：{e}"))
}

/// 在系统文件管理器里显示（Windows 资源管理器 / macOS 访达），打开它所在的文件夹并选中它。
#[tauri::command]
fn reveal_in_file_manager(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    if !target.try_exists().map_err(|e| format!("{e}"))? {
        return Err(format!("{path} 不在了"));
    }
    reveal(target).map_err(|e| format!("打不开文件管理器：{e}"))
}

#[cfg(target_os = "windows")]
fn reveal(target: &Path) -> std::io::Result<()> {
    use std::os::windows::process::CommandExt;
    // explorer 要的是 /select,"路径" 这种写法，整段被引号包起来的话它不认；Windows 路径里不会有引号。
    // explorer 成功时退出码也不是 0，所以只管启动，不看退出码
    std::process::Command::new("explorer")
        .raw_arg(format!("/select,\"{}\"", target.display()))
        .spawn()
        .map(|_| ())
}

#[cfg(target_os = "macos")]
fn reveal(target: &Path) -> std::io::Result<()> {
    std::process::Command::new("open").arg("-R").arg(target).spawn().map(|_| ())
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn reveal(target: &Path) -> std::io::Result<()> {
    // 各家文件管理器选中文件的方式不统一：打开所在的文件夹
    let dir = target.parent().unwrap_or(target);
    std::process::Command::new("xdg-open").arg(dir).spawn().map(|_| ())
}

/// 两个路径指向的是不是同一个文件（都解析成真实路径再比）
fn same_file(a: &Path, b: &Path) -> bool {
    match (fs::canonicalize(a), fs::canonicalize(b)) {
        (Ok(x), Ok(y)) => x == y,
        _ => false,
    }
}

// ---------------------------------------------------------------- AI 助手

/// 系统凭据存储里的条目。keyring 在 Windows 上把目标名写成 "user.service"，
/// 正式版即「Windows 凭据 → 普通凭据」里的 `anthropic-api-key.ShaderMind`。
const KEYRING_SERVICE: &str = "ShaderMind";
const KEYRING_USER: &str = "anthropic-api-key";
const APP_IDENTIFIER: &str = "com.shadermind.desktop";

const API_BASE: &str = "https://api.anthropic.com";
const API_VERSION: &str = "2026-10-21";
/// 429 / 5xx / 连不上时的自动重试次数（和官方 SDK 的默认值一致）
const HTTP_RETRIES: u32 = 2;

/// 换了 identifier 构建的副本（比如测试用的）用自己的条目，不会读写正式版存的密钥。
fn key_entry(app: &tauri::AppHandle) -> Result<keyring::Entry, String> {
    let identifier = &app.config().identifier;
    let service = if identifier == APP_IDENTIFIER { KEYRING_SERVICE } else { identifier.as_str() };
    keyring::Entry::new(service, KEYRING_USER).map_err(|e| format!("打开系统凭据存储失败：{e}"))
}

/// 只回答「有没有存」，密钥本身永远不交给前端。
#[tauri::command]
fn ai_key_status(app: tauri::AppHandle) -> Result<bool, String> {
    match key_entry(&app)?.get_password() {
        Ok(_) => Ok(true),
        Err(keyring::Error::NoEntry) => Ok(false),
        Err(e) => Err(format!("读取凭据失败：{e}")),
    }
}

#[tauri::command]
fn ai_set_key(app: tauri::AppHandle, key: String) -> Result<(), String> {
    let key = key.trim();
    if key.is_empty() {
        return Err("密钥为空".into());
    }
    key_entry(&app)?
        .set_password(key)
        .map_err(|e| format!("写入系统凭据存储失败：{e}"))
}

#[tauri::command]
fn ai_delete_key(app: tauri::AppHandle) -> Result<(), String> {
    match key_entry(&app)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("删除凭据失败：{e}")),
    }
}

/// reqwest 的错误信息只有最外层一句，把 source 链拼上，代理 / 证书问题才看得出来。
fn error_chain(err: &dyn std::error::Error) -> String {
    let mut text = err.to_string();
    let mut source = err.source();
    while let Some(inner) = source {
        text.push_str("：");
        text.push_str(&inner.to_string());
        source = inner.source();
    }
    text
}

/// 正在进行的请求：前端点「停止」时按 request_id 找到它，通知它放弃。
/// 停止先于请求登记到达时（IPC 先后不定）也先放一个 Notify 进去，它会记住这次通知，请求一登记就立刻停。
fn ai_cancels() -> &'static Mutex<HashMap<String, Arc<Notify>>> {
    static CANCELS: OnceLock<Mutex<HashMap<String, Arc<Notify>>>> = OnceLock::new();
    CANCELS.get_or_init(Default::default)
}

fn ai_cancel_handle(request_id: &str) -> Arc<Notify> {
    ai_cancels()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .entry(request_id.to_string())
        .or_default()
        .clone()
}

/// 停掉一次进行中的请求：丢掉等回复的 future，HTTP 连接随之断开。服务端可能已经生成了一部分，这部分照样计费
#[tauri::command]
fn ai_cancel(request_id: String) {
    ai_cancel_handle(&request_id).notify_one();
}

/// 转发一次 Messages API 请求：请求体由前端组装，这里只负责带上密钥发出去。
/// 带了 request_id 的可以用 ai_cancel 中途停掉。
#[tauri::command]
async fn ai_messages(
    app: tauri::AppHandle,
    body: serde_json::Value,
    betas: Vec<String>,
    request_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let Some(id) = request_id else {
        return send_messages(app, body, betas).await;
    };
    let cancel = ai_cancel_handle(&id);
    let result = tokio::select! {
        result = send_messages(app, body, betas) => result,
        _ = cancel.notified() => Err(AI_CANCELLED.into()),
    };
    ai_cancels().lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
    result
}

/// 停掉的请求 reject 的内容，前端按它认出是用户停的
const AI_CANCELLED: &str = "__cancelled__";

/// 环境变量 SHADERMIND_API_BASE 可以把请求指到别的地址（本地模拟服务器、自建代理），默认官方地址。
async fn send_messages(
    app: tauri::AppHandle,
    body: serde_json::Value,
    betas: Vec<String>,
) -> Result<serde_json::Value, String> {
    let key = key_entry(&app)?.get_password().map_err(|e| match e {
        keyring::Error::NoEntry => "还没有设置 API 密钥：在 设置 → AI 助手 里填写".to_string(),
        e => format!("读取凭据失败：{e}"),
    })?;
    let http = http_client()?;
    let base = std::env::var("SHADERMIND_API_BASE").unwrap_or_else(|_| API_BASE.into());
    let url = format!("{}/v1/messages", base.trim_end_matches('/'));
    // 非流式请求要等整条回复生成完才有响应：上限调大时放宽总超时（按官方 SDK 的估算，每小时 128000 token），至少 10 分钟
    let timeout = (body["max_tokens"].as_u64().unwrap_or(0) * 3600 / 128_000).max(600);
    let started = std::time::Instant::now();

    let mut attempt = 0;
    loop {
        let mut request = http
            .post(&url)
            .timeout(std::time::Duration::from_secs(timeout))
            .header("x-api-key", &key)
            .header("anthropic-version", API_VERSION)
            .json(&body);
        if !betas.is_empty() {
            request = request.header("anthropic-beta", betas.join(","));
        }

        let response = match request.send().await {
            Ok(response) => response,
            Err(e) if attempt < HTTP_RETRIES && e.is_connect() => {
                attempt += 1;
                backoff(attempt, None).await;
                continue;
            }
            // 等回复超时不重发：服务端可能已经生成完、记了费，重发要再付一遍
            Err(e) if e.is_timeout() && !e.is_connect() => {
                return Err(format!("等了 {timeout} 秒模型还没写完，已停下，这次可能已经计费"));
            }
            Err(e) => return Err(format!("请求失败：{}", error_chain(&e))),
        };

        let status = response.status();
        let retry_after = response
            .headers()
            .get("retry-after")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.parse::<u64>().ok());
        let retryable = status.as_u16() == 429 || status.is_server_error();
        if retryable && attempt < HTTP_RETRIES {
            attempt += 1;
            backoff(attempt, retry_after).await;
            continue;
        }

        let text = response
            .text()
            .await
            .map_err(|e| format!("读取回复失败：{}", error_chain(&e)))?;
        save_raw_response(&app, &text);
        let parsed = serde_json::from_str::<serde_json::Value>(&text);
        if !status.is_success() {
            let message = parsed
                .ok()
                .and_then(|v| v.pointer("/error/message").and_then(|m| m.as_str()).map(String::from))
                .unwrap_or_else(|| text.chars().take(300).collect());
            return Err(format!("HTTP {}：{message}", status.as_u16()));
        }
        let value = parsed.map_err(|e| format!("回复不是合法的 JSON：{e}"))?;
        // 开发时在终端打印每次响应的用量（看提示词缓存有没有命中）、用时、结束原因和回复里的内容块（看调了哪个工具）
        if cfg!(debug_assertions) {
            let usage = &value["usage"];
            let blocks: Vec<String> = value["content"]
                .as_array()
                .map(|blocks| {
                    blocks
                        .iter()
                        .map(|b| match b["name"].as_str() {
                            Some(name) => format!("{name}({} chars)", b["input"].to_string().chars().count()),
                            None => b["type"].as_str().unwrap_or("?").to_string(),
                        })
                        .collect()
                })
                .unwrap_or_default();
            eprintln!(
                "[ai usage] {}s model={} stop_reason={} blocks={} cache_creation_input_tokens={} cache_read_input_tokens={} input_tokens={} output_tokens={}",
                started.elapsed().as_secs(),
                value["model"].as_str().unwrap_or("?"),
                value["stop_reason"].as_str().unwrap_or("?"),
                blocks.join("+"),
                usage["cache_creation_input_tokens"], usage["cache_read_input_tokens"], usage["input_tokens"], usage["output_tokens"],
            );
        }
        return Ok(value);
    }
}

/// 把一次响应的原文存进日志目录（Windows 上是 %LOCALAPPDATA%\<应用标识>\logs\ai-responses）。
/// 前端拿到结果后可能因为各种原因没用上（比如等待期间编辑器改过了），几万 token 的回复不能只活在内存里。
/// 文件名是收到的毫秒时间戳，按名字排序就是先后；存失败不影响这次请求。
fn save_raw_response(app: &tauri::AppHandle, text: &str) {
    let result = app
        .path()
        .app_log_dir()
        .map_err(|e| e.to_string())
        .and_then(|dir| write_rotated(&dir.join(AI_RESPONSE_DIR), text, AI_RESPONSE_KEEP).map_err(|e| e.to_string()));
    if let Err(e) = result {
        eprintln!("[ai] 保存原始响应失败：{e}");
    }
}

/// 在 dir 里写一个 <毫秒时间戳>.json，再删掉最旧的，只留 keep 个 .json
fn write_rotated(dir: &Path, text: &str, keep: usize) -> std::io::Result<PathBuf> {
    fs::create_dir_all(dir)?;
    let millis = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    // 同一毫秒收到两条（几乎不会）时往后挪，不覆盖
    let mut stamp = millis;
    let path = loop {
        let path = dir.join(format!("{stamp:015}.json"));
        if !path.exists() {
            break path;
        }
        stamp += 1;
    };
    fs::write(&path, text)?;
    let mut files: Vec<PathBuf> = fs::read_dir(dir)?
        .filter_map(|entry| entry.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|ext| ext == "json"))
        .collect();
    files.sort();
    let excess = files.len().saturating_sub(keep);
    for old in &files[..excess] {
        let _ = fs::remove_file(old);
    }
    Ok(path)
}

/// 第 n 次重试前等待：有 retry-after 就按它（最多 20 秒），否则 1s、2s……
async fn backoff(attempt: u32, retry_after: Option<u64>) {
    let secs = retry_after.unwrap_or(1u64 << (attempt - 1)).min(20);
    tokio::time::sleep(std::time::Duration::from_secs(secs)).await;
}

/// 第一次发请求时才创建（AI 助手关闭时什么都不做），之后复用连接。
fn http_client() -> Result<&'static reqwest::Client, String> {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    if let Some(client) = CLIENT.get() {
        return Ok(client);
    }
    // reqwest 用的是 rustls-no-provider，必须先装好加密实现
    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败：{}", error_chain(&e)))?;
    Ok(CLIENT.get_or_init(|| client))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // 双击着色器文件冷启动时，文件路径在命令行参数里；先排队，等前端加载完来取
    let cwd = std::env::current_dir().unwrap_or_default();
    let initial_opens = file_open::shader_paths_from_args(std::env::args_os(), &cwd, |p| p.is_file());

    let builder = tauri::Builder::default();
    // 必须第一个注册：应用已经开着时再启动（比如又双击了一个文件），
    // 第二个进程到这里就把参数转给第一个进程然后退出，不会再开一个窗口。
    // 只在正式版里注册：开发版和装好的正式版是同一个应用标识，注册了的话正式版开着时
    // `tauri dev` 起来的开发版会把自己转交给正式版然后直接退出。要在开发版里试「转给已有窗口」，临时去掉这个 cfg
    #[cfg(not(debug_assertions))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
        let paths = file_open::shader_paths_from_args(argv, Path::new(&cwd), |p| p.is_file());
        file_open::deliver(app, paths);
        file_open::focus_main(app);
    }));

    builder
        .manage(file_open::PendingOpens::new(initial_opens))
        .manage(mcp::Mcp::default())
        // 记住窗口的尺寸与位置。不记 DECORATIONS：标题栏是自己画的，
        // 否则旧版本存下的 decorated: true 会把系统标题栏恢复回来。
        // 不记 VISIBLE：插件恢复时会立刻显示窗口，抢在前端应用主题之前
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() & !StateFlags::DECORATIONS & !StateFlags::VISIBLE)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        // 窗口平时由前端在主题就绪后显示；前端加载失败时靠这里兜底，否则窗口永远不出来
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                #[cfg(target_os = "macos")]
                macos_titlebar::install(&window);
                std::thread::spawn(move || {
                    std::thread::sleep(WINDOW_SHOW_FALLBACK);
                    let _ = window.show();
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_config,
            save_config,
            load_progress,
            save_progress,
            list_dir,
            load_image,
            read_text_file,
            write_text_file,
            path_exists,
            create_dir,
            copy_file,
            rename_file,
            reveal_in_file_manager,
            move_to_trash,
            ai_key_status,
            ai_set_key,
            ai_delete_key,
            ai_messages,
            ai_cancel,
            file_open::take_pending_opens,
            thumbs::load_thumbnails,
            thumbs::save_thumbnail,
            git::git_head_text,
            git::git_status,
            mcp::mcp_start,
            mcp::mcp_stop,
            mcp::mcp_reply,
            update::latest_version,
            update::open_release_page
        ])
        .build(tauri::generate_context!())
        .expect("启动 ShaderMind 失败")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                mcp::shutdown(app);
            }
            // macOS 双击文件不走命令行参数，系统发 Opened 事件（冷启动和已开着时都是）
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = event {
                file_open::deliver(app, file_open::shader_paths_from_urls(&urls));
                file_open::focus_main(app);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn write_rotated_keeps_newest() {
        let dir = std::env::temp_dir().join(format!("shadermind-rotate-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let mut written = Vec::new();
        for i in 0..5 {
            written.push(write_rotated(&dir, &format!("{{\"n\":{i}}}"), 3).unwrap());
        }
        let mut left: Vec<PathBuf> = fs::read_dir(&dir).unwrap().map(|e| e.unwrap().path()).collect();
        left.sort();
        assert_eq!(left, written[2..].to_vec());
        assert_eq!(fs::read_to_string(&left[2]).unwrap(), "{\"n\":4}");
        fs::remove_dir_all(&dir).unwrap();
    }
}
