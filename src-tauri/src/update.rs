//! 检查更新：问 GitHub 最新发布的是哪一版。只查，不下载、不安装。
//!
//! 问的是发布页的「最新版」网址：它会跳到那一版的页面，版本号就在跳到的地址里。
//! 不用 API：不登录时一小时只能问 60 次，同一个网络出口的人共用，很容易用完。

use std::process::Command;
use std::time::Duration;

const LATEST: &str = "https://github.com/SunMoonTrain/ShaderMind/releases/latest";
const PAGE: &str = "https://github.com/SunMoonTrain/ShaderMind/releases/tag/v";
const TIMEOUT: Duration = Duration::from_secs(20);

/// 从跳到的地址里取版本号
fn version_of(url: &str) -> Option<&str> {
    url.strip_prefix(PAGE).filter(|version| is_version(version))
}

/// 只认数字和点：之后要拼进网址
fn is_version(text: &str) -> bool {
    let parts: Vec<&str> = text.split('.').collect();
    parts.len() == 3 && parts.iter().all(|p| !p.is_empty() && p.len() <= 6 && p.bytes().all(|b| b.is_ascii_digit()))
}

/// 最新发布的版本号，比如 0.4.1
#[tauri::command]
pub async fn latest_version() -> Result<String, String> {
    let response = crate::http_client()?
        .head(LATEST)
        .header("User-Agent", "ShaderMind")
        .timeout(TIMEOUT)
        .send()
        .await
        .map_err(|e| format!("连不上 GitHub：{}", crate::error_chain(&e)))?;
    if !response.status().is_success() {
        return Err(format!("GitHub 返回了 {}", response.status().as_u16()));
    }
    version_of(response.url().as_str()).map(str::to_owned).ok_or_else(|| "看不懂 GitHub 回复的版本号".to_owned())
}

/// 在浏览器里打开某一版的发布页。网址在这里拼，前端给不了别的地址
#[tauri::command]
pub fn open_release_page(version: String) -> Result<(), String> {
    if !is_version(&version) {
        return Err("版本号不对".to_owned());
    }
    #[cfg(target_os = "windows")]
    let program = "explorer";
    #[cfg(target_os = "macos")]
    let program = "open";
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let program = "xdg-open";
    Command::new(program).arg(format!("{PAGE}{version}")).spawn().map(|_| ()).map_err(|e| format!("打不开浏览器：{e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_version_from_redirected_url() {
        assert_eq!(version_of("https://github.com/SunMoonTrain/ShaderMind/releases/tag/v1.10.0"), Some("1.10.0"));
        // 一版都没发布过时跳到列表页
        assert_eq!(version_of("https://github.com/SunMoonTrain/ShaderMind/releases"), None);
        assert_eq!(version_of("https://example.com/releases/tag/v1.10.0"), None);
    }

    #[test]
    fn version_cannot_carry_anything_else_into_the_url() {
        for bad in ["", "0.4", "0.4.1.2", "0.4.1/../x", "0.4.1 &calc", "0..1", "v0.4.1", "0.4.1-beta"] {
            assert!(!is_version(bad), "{bad}");
        }
        assert!(open_release_page("0.4.1 &calc".into()).is_err());
    }
}
