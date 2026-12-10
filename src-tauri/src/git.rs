//! 行号旁改动标记和文件名上色要的 Git 信息：某个文件在 HEAD 里的内容、一个文件夹里哪些文件改过 / 没被跟踪。
//! 只读，直接调本机的 `git` 命令（不用 libgit2：要多编一大块 C 代码，这里只需要两条只读命令）。
//! 不在仓库里、文件没被跟踪、本机没装 git、命令失败，一律当「没有信息」返回空，前端就什么都不画、也不报错。

use std::path::Path;
use std::process::Command;

/// HEAD 里的文件超过这么大就不比了（着色器不会这么大，免得把一个巨大的文件整个读进来）
const MAX_HEAD_BYTES: usize = 4 * 1024 * 1024;

/// 在 dir 里跑一条 git 命令，成功时返回标准输出。
/// `--no-optional-locks`：status 不去顺手刷新 index，免得和用户在别的工具里跑的 git 抢锁
fn git(dir: &Path, args: &[&str]) -> Option<Vec<u8>> {
    let mut cmd = Command::new("git");
    cmd.current_dir(dir).arg("--no-optional-locks").args(args).env("GIT_TERMINAL_PROMPT", "0");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        // 不弹黑色的命令行窗口
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let out = cmd.output().ok()?;
    out.status.success().then_some(out.stdout)
}

/// path 这个文件在 HEAD 里的内容；不在仓库里、没被跟踪、还没有提交过、读不了时是 None
fn head_text(path: &Path) -> Option<String> {
    let dir = path.parent()?;
    let name = path.file_name()?.to_str()?;
    // HEAD:./名字 —— ./ 让路径相对于当前文件夹，而不是仓库根目录
    let bytes = git(dir, &["show", &format!("HEAD:./{name}")])?;
    if bytes.len() > MAX_HEAD_BYTES {
        return None;
    }
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum FileStatus {
    /// 和 HEAD 比有改动（工作区或暂存区）
    Modified,
    /// Git 没跟踪的新文件
    Untracked,
}

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct StatusEntry {
    /// 绝对路径，斜杠是 /（前端比较路径时不分斜杠方向和大小写）
    path: String,
    status: FileStatus,
}

/// 解析 `git status --porcelain=v1 -z` 的输出：每项是「XY 路径\0」，改名和复制后面多跟一个原来的路径
fn parse_status(root: &str, out: &[u8]) -> Vec<StatusEntry> {
    let mut entries = Vec::new();
    let mut parts = out.split(|&b| b == 0);
    while let Some(item) = parts.next() {
        if item.len() < 4 {
            continue;
        }
        let (x, y) = (item[0], item[1]);
        let rel = String::from_utf8_lossy(&item[3..]);
        if x == b'R' || x == b'C' {
            parts.next();
        }
        let status = match (x, y) {
            (b'?', b'?') => FileStatus::Untracked,
            (b'!', b'!') => continue,
            // 删掉了的文件磁盘上已经没有了，没有地方可以上色
            (_, b'D') | (b'D', _) => continue,
            _ => FileStatus::Modified,
        };
        entries.push(StatusEntry { path: format!("{}/{}", root.trim_end_matches('/'), rel), status });
    }
    entries
}

/// dir 里（含子文件夹）改过的和没被跟踪的文件；没改过的不列。不在仓库里时是空的
fn status(dir: &Path) -> Vec<StatusEntry> {
    let Some(root) = git(dir, &["rev-parse", "--show-toplevel"]) else { return Vec::new() };
    let root = String::from_utf8_lossy(&root).trim().to_string();
    let Some(out) = git(dir, &["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", "."]) else {
        return Vec::new();
    };
    parse_status(&root, &out)
}

/// 前端：文件在 HEAD 里的内容（编辑器行号旁的改动标记拿它来比）。git 跑在后台线程里，不卡界面
#[tauri::command]
pub async fn git_head_text(path: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || head_text(Path::new(&path))).await.ok().flatten()
}

/// 前端：文件夹里改过的和没被跟踪的文件（文件树、标签页的文件名上色）
#[tauri::command]
pub async fn git_status(dir: String) -> Vec<StatusEntry> {
    tauri::async_runtime::spawn_blocking(move || status(Path::new(&dir))).await.unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("shadermind-git-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn run(dir: &Path, args: &[&str]) {
        let ok = Command::new("git").current_dir(dir).args(args).output().unwrap().status.success();
        assert!(ok, "git {args:?} 失败");
    }

    /// 建一个仓库：tracked.glsl、子文件夹里的 sub/b.glsl 已提交，再改一个、加一个没跟踪的
    fn repo(tag: &str) -> PathBuf {
        let dir = temp_dir(tag);
        run(&dir, &["init", "-q"]);
        run(&dir, &["config", "user.email", "test@example.com"]);
        run(&dir, &["config", "user.name", "test"]);
        run(&dir, &["config", "core.autocrlf", "false"]);
        fs::write(dir.join("tracked.glsl"), "line1\nline2\n").unwrap();
        fs::write(dir.join("clean.glsl"), "same\n").unwrap();
        fs::create_dir_all(dir.join("sub")).unwrap();
        fs::write(dir.join("sub").join("流动.glsl"), "a\n").unwrap();
        run(&dir, &["add", "."]);
        run(&dir, &["commit", "-q", "-m", "init"]);
        dir
    }

    #[test]
    fn head_text_reads_committed_version() {
        let dir = repo("head");
        fs::write(dir.join("tracked.glsl"), "changed\n").unwrap();
        assert_eq!(head_text(&dir.join("tracked.glsl")).as_deref(), Some("line1\nline2\n"));
        // 中文文件名、子文件夹
        assert_eq!(head_text(&dir.join("sub").join("流动.glsl")).as_deref(), Some("a\n"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn head_text_is_none_for_untracked_and_outside_repo() {
        let dir = repo("none");
        fs::write(dir.join("new.glsl"), "x\n").unwrap();
        assert_eq!(head_text(&dir.join("new.glsl")), None);
        assert_eq!(head_text(&dir.join("missing.glsl")), None);
        let outside = temp_dir("outside");
        fs::write(outside.join("a.glsl"), "x\n").unwrap();
        // 临时文件夹本身可能在某个仓库里（不太会），那样就不是 None 了；只在确实不在仓库里时检查
        if git(&outside, &["rev-parse", "--show-toplevel"]).is_none() {
            assert_eq!(head_text(&outside.join("a.glsl")), None);
            assert!(status(&outside).is_empty());
        }
        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_dir_all(&outside);
    }

    #[test]
    fn status_lists_modified_and_untracked() {
        let dir = repo("status");
        fs::write(dir.join("tracked.glsl"), "changed\n").unwrap();
        fs::write(dir.join("new.glsl"), "x\n").unwrap();
        fs::create_dir_all(dir.join("newdir")).unwrap();
        fs::write(dir.join("newdir").join("c.glsl"), "x\n").unwrap();
        let mut got: Vec<(String, FileStatus)> = status(&dir)
            .into_iter()
            .map(|e| (e.path.rsplit('/').next().unwrap().to_string(), e.status))
            .collect();
        got.sort_by(|a, b| a.0.cmp(&b.0));
        assert_eq!(
            got,
            vec![
                ("c.glsl".into(), FileStatus::Untracked),
                ("new.glsl".into(), FileStatus::Untracked),
                ("tracked.glsl".into(), FileStatus::Modified),
            ]
        );
        // 路径是绝对路径
        assert!(status(&dir).iter().all(|e| Path::new(&e.path).is_absolute()));
        // 只列这个文件夹里的
        let sub: Vec<_> = status(&dir.join("sub"));
        assert!(sub.is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn parse_status_handles_renames_and_skips_deleted() {
        let out = b"R  new.glsl\0old.glsl\0 D gone.glsl\0?? n.glsl\0MM m.glsl\0";
        assert_eq!(
            parse_status("C:/repo/", out),
            vec![
                StatusEntry { path: "C:/repo/new.glsl".into(), status: FileStatus::Modified },
                StatusEntry { path: "C:/repo/n.glsl".into(), status: FileStatus::Untracked },
                StatusEntry { path: "C:/repo/m.glsl".into(), status: FileStatus::Modified },
            ]
        );
    }
}
