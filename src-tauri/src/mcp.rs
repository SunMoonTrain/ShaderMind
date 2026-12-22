//! 让 Claude 连进来：Rust 这一侧只管本机端口，把请求转给前端，再把前端的结果送回去。
//! 请求里是什么、怎么做，全在前端的 src/mcp/；连过来的是 mcp/server.mjs（见《ShaderMind 接 MCP 技术方案.md》）。
//!
//! 什么时候监听由前端说了算：开关开着、启动时的纹理图也读完了，前端调 [`mcp_start`]；关掉开关调 [`mcp_stop`]。
//! 没人调 `mcp_start` 就不监听，也不写文件。
//!
//! 协议是一行一个 JSON，一次连接只办一件事：
//! 1. 对方先发 `{"token": "…"}`，口令和端口都写在应用配置目录的 mcp.json 里；口令不对直接断开，一个字也不回；
//! 2. 这边回 `{"app": "ShaderMind"}`；
//! 3. 对方发 `{"tool": "look", "args": {…}}`，这边回 `{"ok": true, "value": …}` 或 `{"ok": false, "error": "…"}`，断开。

use std::collections::HashMap;
use std::fs;
use std::future::Future;
use std::net::{Ipv4Addr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufRead, AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::oneshot;
use tokio::task::JoinSet;
use tokio::time::timeout;

/// 开发版和正式版的应用标识相同、配置目录也相同，用一个名字会互相覆盖
const PORT_FILE: &str = if cfg!(debug_assertions) { "mcp-dev.json" } else { "mcp.json" };
/// 前端监听的事件名，和 src/mcp/host.ts 一致
const REQUEST_EVENT: &str = "mcp-request";
/// 口令多少字节，写成十六进制
const TOKEN_BYTES: usize = 32;
/// 连上以后多久之内要把口令、请求发过来
const READ_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_HELLO: u64 = 1024;
/// 请求里可能带着整份代码
const MAX_REQUEST: u64 = 16 * 1024 * 1024;
/// 前端自己最多做 55 秒，这里多等一会儿兜底，防止前端卡死
const REPLY_TIMEOUT: Duration = Duration::from_secs(60);
/// 和 src/mcp/error.ts 的 TIMED_OUT 一致
const TIMED_OUT: &str = "超时，这次没做。可能是着色器太重，或者前面还有别的在排队";

type Reply = Result<Value, String>;

struct Running {
    task: tauri::async_runtime::JoinHandle<()>,
    file: PathBuf,
    token: String,
}

/// 正在监听的端口，和已经转给前端、还没等到结果的请求
#[derive(Default)]
pub struct Mcp {
    running: Mutex<Option<Running>>,
    pending: Mutex<HashMap<u64, oneshot::Sender<Reply>>>,
    next_id: AtomicU64,
}

impl Mcp {
    /// 不再监听，正连着的也断开，删掉端口文件
    fn stop(&self) {
        if let Some(running) = lock(&self.running).take() {
            running.task.abort();
            remove_port_file(&running.file, &running.token);
        }
        lock(&self.pending).clear();
    }
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

/// 开始监听。前端重新加载后会再叫一次：先关掉旧的再开新的，端口和口令都换
#[tauri::command]
pub fn mcp_start(app: AppHandle, state: tauri::State<'_, Mcp>) -> Result<(), String> {
    state.stop();
    let file = crate::app_file(&app, PORT_FILE)?;
    let token = new_token()?;
    let listener = std::net::TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, 0)))
        .and_then(|listener| listener.set_nonblocking(true).map(|()| listener))
        .map_err(|e| format!("打不开本机端口：{e}"))?;
    let port = listener.local_addr().map_err(|e| format!("打不开本机端口：{e}"))?.port();
    crate::save_json(&app, PORT_FILE, &json!({ "port": port, "token": token }), true)?;

    let secret = token.clone();
    let task = tauri::async_runtime::spawn(async move {
        match TcpListener::from_std(listener) {
            Ok(listener) => serve(listener, secret, move |tool, args| ask_frontend(app.clone(), tool, args)).await,
            Err(e) => eprintln!("[mcp] 监听失败：{e}"),
        }
    });
    *lock(&state.running) = Some(Running { task, file, token });
    Ok(())
}

#[tauri::command]
pub fn mcp_stop(state: tauri::State<'_, Mcp>) {
    state.stop();
}

/// 前端做完了：按编号交回结果。error 不为空就是没做成的原因。等的人已经走了（超时、断开）就丢掉
#[tauri::command]
pub fn mcp_reply(state: tauri::State<'_, Mcp>, id: u64, value: Value, error: Option<String>) {
    if let Some(waiting) = lock(&state.pending).remove(&id) {
        let _ = waiting.send(error.map_or(Ok(value), Err));
    }
}

/// 应用退出时调用
pub fn shutdown(app: &AppHandle) {
    app.state::<Mcp>().stop();
}

/// 把请求交给前端，等它调 mcp_reply
async fn ask_frontend(app: AppHandle, tool: String, args: Value) -> Reply {
    let state = app.state::<Mcp>();
    let id = state.next_id.fetch_add(1, Ordering::Relaxed);
    let (sender, receiver) = oneshot::channel();
    lock(&state.pending).insert(id, sender);
    // 前端从这个时刻起算 55 秒：它的主线程正忙时事件会晚到，从收到时算就可能超过这边的 60 秒
    let sent_at = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    if let Err(e) = app.emit_to("main", REQUEST_EVENT, json!({ "id": id, "sentAt": sent_at, "tool": tool, "args": args })) {
        lock(&state.pending).remove(&id);
        return Err(format!("转给 ShaderMind 的界面失败：{e}"));
    }
    let reply = timeout(REPLY_TIMEOUT, receiver).await;
    lock(&state.pending).remove(&id);
    match reply {
        Ok(Ok(reply)) => reply,
        Ok(Err(_)) => Err("ShaderMind 在处理的中途停下了".into()),
        Err(_) => Err(TIMED_OUT.into()),
    }
}

// ---------------------------------------------------------------- 端口

/// 接连接，几个可以同时来。这个 future 被丢掉（abort）时，正连着的也一起断开
async fn serve<F, Fut>(listener: TcpListener, token: String, call: F)
where
    F: Fn(String, Value) -> Fut + Clone + Send + Sync + 'static,
    Fut: Future<Output = Reply> + Send + 'static,
{
    let mut connections = JoinSet::new();
    loop {
        match listener.accept().await {
            Ok((stream, _)) => {
                let (token, call) = (token.clone(), call.clone());
                connections.spawn(async move {
                    if let Err(e) = talk(stream, &token, call).await {
                        eprintln!("[mcp] 连接中断：{e}");
                    }
                });
            }
            // 比如句柄暂时用完了：歇一下再接
            Err(e) => {
                eprintln!("[mcp] 接不了连接：{e}");
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        }
        while connections.try_join_next().is_some() {}
    }
}

async fn talk<F, Fut>(stream: TcpStream, token: &str, call: F) -> std::io::Result<()>
where
    F: Fn(String, Value) -> Fut,
    Fut: Future<Output = Reply>,
{
    let mut stream = BufReader::new(stream);
    let hello = read_json(&mut stream, MAX_HELLO).await;
    if !hello.is_some_and(|hello| hello["token"].as_str().is_some_and(|given| same_token(given, token))) {
        return Ok(());
    }
    write_json(&mut stream, &json!({ "app": "ShaderMind" })).await?;
    let Some(mut request) = read_json(&mut stream, MAX_REQUEST).await else { return Ok(()) };
    let tool = request["tool"].as_str().unwrap_or_default().to_string();
    let reply = match call(tool, request["args"].take()).await {
        Ok(value) => json!({ "ok": true, "value": value }),
        Err(error) => json!({ "ok": false, "error": error }),
    };
    write_json(&mut stream, &reply).await
}

/// 读一行 JSON；太久、太长、断开了、不是 JSON 都是 None
async fn read_json<R: AsyncBufRead + Unpin>(reader: &mut R, limit: u64) -> Option<Value> {
    let mut line = Vec::new();
    let mut limited = reader.take(limit);
    timeout(READ_TIMEOUT, limited.read_until(b'\n', &mut line)).await.ok()?.ok()?;
    if line.last() != Some(&b'\n') {
        return None;
    }
    serde_json::from_slice(&line).ok()
}

async fn write_json(stream: &mut BufReader<TcpStream>, value: &Value) -> std::io::Result<()> {
    let mut line = value.to_string();
    line.push('\n');
    stream.write_all(line.as_bytes()).await?;
    stream.flush().await
}

// ---------------------------------------------------------------- 口令和端口文件

/// 随机数用 rustls 带着的 ring：系统的安全随机源，不用另加一个库
fn new_token() -> Result<String, String> {
    let mut bytes = [0u8; TOKEN_BYTES];
    rustls::crypto::ring::default_provider()
        .secure_random
        .fill(&mut bytes)
        .map_err(|_| "生成不了随机口令".to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// 每一位都比完再下结论，花的时间和对了几位无关
fn same_token(given: &str, token: &str) -> bool {
    given.len() == token.len() && given.bytes().zip(token.bytes()).fold(0, |diff, (a, b)| diff | (a ^ b)) == 0
}

/// 只删自己写的：同时开着两个开发版时，文件可能已经是另一个的了
fn remove_port_file(file: &Path, token: &str) {
    let ours = fs::read(file)
        .ok()
        .and_then(|text| serde_json::from_slice::<Value>(&text).ok())
        .is_some_and(|value| value["token"] == token);
    if ours {
        let _ = fs::remove_file(file);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TOKEN: &str = "0123456789abcdef";

    /// 起一个真的端口；工具就是把收到的原样还回去，叫 fail 的报错，叫 slow 的一直不回
    async fn start() -> (SocketAddr, tokio::task::JoinHandle<()>) {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let address = listener.local_addr().unwrap();
        let task = tokio::spawn(serve(listener, TOKEN.into(), |tool, args| async move {
            match tool.as_str() {
                "fail" => Err("不行".to_string()),
                "slow" => std::future::pending().await,
                _ => Ok(json!({ "tool": tool, "args": args })),
            }
        }));
        (address, task)
    }

    async fn connect(address: SocketAddr, first: &str) -> BufReader<TcpStream> {
        let mut stream = BufReader::new(TcpStream::connect(address).await.unwrap());
        stream.write_all(format!("{first}\n").as_bytes()).await.unwrap();
        stream
    }

    /// 读一行；对方断开了是 None
    async fn line(stream: &mut BufReader<TcpStream>) -> Option<Value> {
        read_json(stream, MAX_REQUEST).await
    }

    fn hello(token: &str) -> String {
        json!({ "token": token }).to_string()
    }

    #[tokio::test]
    async fn right_token_gets_an_answer() {
        let (address, _task) = start().await;
        let mut stream = connect(address, &hello(TOKEN)).await;
        assert_eq!(line(&mut stream).await, Some(json!({ "app": "ShaderMind" })));
        write_json(&mut stream, &json!({ "tool": "look", "args": { "tab": 3 } })).await.unwrap();
        assert_eq!(line(&mut stream).await, Some(json!({ "ok": true, "value": { "tool": "look", "args": { "tab": 3 } } })));
        // 一次连接只办一件事，回完就断
        assert_eq!(line(&mut stream).await, None);

        let mut stream = connect(address, &hello(TOKEN)).await;
        line(&mut stream).await;
        write_json(&mut stream, &json!({ "tool": "fail" })).await.unwrap();
        assert_eq!(line(&mut stream).await, Some(json!({ "ok": false, "error": "不行" })));
    }

    #[tokio::test]
    async fn wrong_token_is_cut_off_without_a_word() {
        let (address, _task) = start().await;
        let same_length = "0123456789abcdee";
        // 口令错、没给、不是 JSON、网页发来的 HTTP 请求
        for first in [hello(same_length), hello(""), hello(&TOKEN[1..]), "{}".into(), "1".into(), "GET / HTTP/1.1".into()] {
            let mut stream = connect(address, &first).await;
            let mut left = Vec::new();
            // 断开时对方可能还有没读的数据，系统报「连接被重置」也算断开
            let _ = timeout(Duration::from_secs(2), stream.read_to_end(&mut left)).await.expect("没有断开");
            assert!(left.is_empty(), "{first} 收到了 {left:?}");
        }
    }

    #[tokio::test]
    async fn two_connections_at_once() {
        let (address, _task) = start().await;
        let mut slow = connect(address, &hello(TOKEN)).await;
        line(&mut slow).await;
        write_json(&mut slow, &json!({ "tool": "slow" })).await.unwrap();
        let mut quick = connect(address, &hello(TOKEN)).await;
        line(&mut quick).await;
        write_json(&mut quick, &json!({ "tool": "look" })).await.unwrap();
        assert!(line(&mut quick).await.is_some());
    }

    #[tokio::test]
    async fn stopping_drops_open_connections() {
        let (address, task) = start().await;
        let mut slow = connect(address, &hello(TOKEN)).await;
        line(&mut slow).await;
        write_json(&mut slow, &json!({ "tool": "slow" })).await.unwrap();
        tokio::time::sleep(Duration::from_millis(50)).await;
        task.abort();
        let mut left = Vec::new();
        let _ = timeout(Duration::from_secs(2), slow.read_to_end(&mut left)).await.expect("没有断开");
        assert!(left.is_empty());
        assert!(TcpStream::connect(address).await.is_err());
    }

    #[test]
    fn tokens_are_random() {
        let (a, b) = (new_token().unwrap(), new_token().unwrap());
        assert_eq!(a.len(), TOKEN_BYTES * 2);
        assert_ne!(a, b);
    }

    #[test]
    fn only_removes_its_own_port_file() {
        let file = std::env::temp_dir().join(format!("shadermind-mcp-{}.json", std::process::id()));
        fs::write(&file, json!({ "port": 1, "token": "别人的" }).to_string()).unwrap();
        remove_port_file(&file, "我的");
        assert!(file.exists());
        remove_port_file(&file, "别人的");
        assert!(!file.exists());
    }
}
