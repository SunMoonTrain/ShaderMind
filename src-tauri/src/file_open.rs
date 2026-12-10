//! 双击着色器文件用 ShaderMind 打开。
//!
//! 文件路径从三个地方来：
//! - 冷启动的命令行参数（Windows 双击文件时安装包注册的命令是 `ShaderMind.exe "%1"`）；
//! - 应用已经开着时又双击了文件：第二个进程被 single-instance 插件拦下，把它的 argv 转给这里；
//! - macOS 不走 argv，Finder 打开文件时发 `RunEvent::Opened`。
//!
//! 前端还没加载完时收到的路径先存在 [`PendingOpens`] 里，前端注册好监听后调 `take_pending_opens`
//! 一次取走，之后再来的路径直接发 [`OPEN_FILES_EVENT`] 事件。两步在同一把锁里切换，不会丢也不会重复。
//!
//! 开发版不注册 single-instance 插件（见 lib.rs 的 run），Windows 上「转给已有窗口」那一半用不到。
#![cfg_attr(debug_assertions, allow(dead_code))]

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, Runtime};

/// 前端监听的事件名，载荷是路径数组
pub const OPEN_FILES_EVENT: &str = "open-files";

/// 认作着色器的扩展名（不分大小写）。和前端打开对话框的 GLSL_EXTENSIONS 保持一致；
/// 注册为默认打开方式的只有其中一部分（见 tauri.conf.json 的 fileAssociations）
const SHADER_EXTENSIONS: &[&str] = &["glsl", "frag", "fs", "fsh", "txt"];

fn has_shader_extension(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| SHADER_EXTENSIONS.iter().any(|known| known.eq_ignore_ascii_case(ext)))
}

/// 着色器文件的路径转成给前端的字符串；扩展名不对、不是文件、不是合法 UTF-8 的都丢掉
fn accept(path: PathBuf, is_file: &impl Fn(&Path) -> bool) -> Option<String> {
    if !has_shader_extension(&path) || !is_file(&path) {
        return None;
    }
    path.into_os_string().into_string().ok()
}

/// 从命令行参数里挑出要打开的着色器文件。
/// 第一个参数是程序自己，跳过；`-` 开头的当成开关跳过（比如老版本 macOS 的 `-psn_…`）；
/// 相对路径按 `cwd` 补全（从命令行 `ShaderMind a.glsl` 启动时是相对路径）。
/// `is_file` 单独传进来是为了单测不碰磁盘。
pub fn shader_paths_from_args<I, S>(args: I, cwd: &Path, is_file: impl Fn(&Path) -> bool) -> Vec<String>
where
    I: IntoIterator<Item = S>,
    S: Into<OsString>,
{
    args.into_iter()
        .skip(1)
        .map(Into::into)
        .filter(|arg| !arg.to_string_lossy().starts_with('-'))
        .filter_map(|arg| accept(cwd.join(arg), &is_file))
        .collect()
}

/// macOS 的 `RunEvent::Opened` 给的是 file:// 地址
#[cfg(target_os = "macos")]
pub fn shader_paths_from_urls(urls: &[tauri::Url]) -> Vec<String> {
    urls.iter()
        .filter_map(|url| url.to_file_path().ok())
        .filter_map(|path| accept(path, &|p: &Path| p.is_file()))
        .collect()
}

#[derive(Default)]
struct Pending {
    /// 前端已经注册好监听、取走过一次队列
    ready: bool,
    queue: Vec<String>,
}

/// 前端就绪前收到的路径
#[derive(Default)]
pub struct PendingOpens(Mutex<Pending>);

impl PendingOpens {
    pub fn new(initial: Vec<String>) -> Self {
        Self(Mutex::new(Pending { ready: false, queue: initial }))
    }

    /// 前端已就绪时原样还回去（调用方马上发事件），否则排进队列返回 None
    fn push(&self, paths: Vec<String>) -> Option<Vec<String>> {
        let mut pending = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if pending.ready {
            Some(paths)
        } else {
            pending.queue.extend(paths);
            None
        }
    }

    /// 前端取走排队的路径，从此以后的路径都走事件
    fn take(&self) -> Vec<String> {
        let mut pending = self.0.lock().unwrap_or_else(|e| e.into_inner());
        pending.ready = true;
        std::mem::take(&mut pending.queue)
    }

    fn is_ready(&self) -> bool {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).ready
    }
}

/// 前端加载完、注册好 open-files 监听后调用，取走启动时就带着的、以及加载期间收到的路径
#[tauri::command]
pub fn take_pending_opens(state: tauri::State<'_, PendingOpens>) -> Vec<String> {
    state.take()
}

/// 把路径交给前端：前端就绪就发事件，没就绪就排队
pub fn deliver<R: Runtime>(app: &AppHandle<R>, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    if let Some(paths) = app.state::<PendingOpens>().push(paths) {
        if let Err(err) = app.emit(OPEN_FILES_EVENT, paths) {
            eprintln!("通知前端打开文件失败：{err}");
        }
    }
}

/// 把主窗口提到前面。前端还没就绪时不 show：窗口平时等主题就绪才由前端显示，
/// 这时强行显示会闪一下默认样式（前端加载失败的话 setup 里的兜底定时器会显示）
pub fn focus_main<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window("main") else { return };
    if window.is_minimized().unwrap_or(false) {
        let _ = window.unminimize();
    }
    if app.state::<PendingOpens>().is_ready() {
        let _ = window.show();
    }
    let _ = window.set_focus();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn all_files(_: &Path) -> bool {
        true
    }

    #[test]
    fn picks_shader_files_and_skips_exe_and_flags() {
        // 用 / 开头的绝对路径：Windows 和 macOS 上 join 都会整个替换掉 cwd
        let cwd = Path::new("/work");
        let args = ["/Apps/ShaderMind", "--flag", "-psn_0_123", "/shaders/wave.glsl", "notes.md"];
        assert_eq!(shader_paths_from_args(args, cwd, all_files), vec!["/shaders/wave.glsl".to_string()]);
    }

    #[test]
    fn extensions_are_case_insensitive() {
        let cwd = Path::new("/tmp");
        let args = ["app", "/a/X.GLSL", "/a/y.Frag", "/a/z.fs", "/a/w.fsh", "/a/v.txt", "/a/u.vert", "/a/noext"];
        assert_eq!(
            shader_paths_from_args(args, cwd, all_files),
            vec!["/a/X.GLSL", "/a/y.Frag", "/a/z.fs", "/a/w.fsh", "/a/v.txt"]
        );
    }

    #[test]
    fn relative_paths_join_cwd() {
        let cwd = PathBuf::from("base");
        let got = shader_paths_from_args(["app", "sub/a.glsl"], &cwd, all_files);
        assert_eq!(got, vec![cwd.join("sub/a.glsl").into_os_string().into_string().unwrap()]);
    }

    #[test]
    fn missing_files_are_dropped() {
        let got = shader_paths_from_args(["app", "/a/gone.glsl", "/a/here.glsl"], Path::new("/"), |p: &Path| {
            p.ends_with("here.glsl")
        });
        assert_eq!(got, vec!["/a/here.glsl"]);
    }

    #[test]
    fn no_args_means_nothing_to_open() {
        assert!(shader_paths_from_args(["app"], Path::new("/"), all_files).is_empty());
        assert!(shader_paths_from_args(Vec::<String>::new(), Path::new("/"), all_files).is_empty());
    }

    #[test]
    fn real_disk_check() {
        let dir = std::env::temp_dir().join(format!("shadermind-open-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("folder.glsl")).unwrap();
        std::fs::write(dir.join("real.glsl"), "void main(){}").unwrap();
        let got = shader_paths_from_args(["app", "real.glsl", "folder.glsl", "gone.glsl"], &dir, |p: &Path| p.is_file());
        assert_eq!(got, vec![dir.join("real.glsl").into_os_string().into_string().unwrap()]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn queue_until_ready_then_pass_through() {
        let pending = PendingOpens::new(vec!["a.glsl".into()]);
        assert!(!pending.is_ready());
        assert_eq!(pending.push(vec!["b.glsl".into()]), None);
        assert_eq!(pending.take(), vec!["a.glsl", "b.glsl"]);
        assert!(pending.is_ready());
        assert_eq!(pending.push(vec!["c.glsl".into()]), Some(vec!["c.glsl".to_string()]));
        // 前端刷新页面后再取一次：之前的已经交出去了，不重复
        assert!(pending.take().is_empty());
    }
}
