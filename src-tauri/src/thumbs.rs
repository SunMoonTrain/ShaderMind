//! 文件缩略图的缓存：每个着色器文件一张 40×40 的 PNG，存在文件所在文件夹的 `.shadermind/thumbs/` 里。
//! 什么时候生成、叫什么名字都由前端定（见 src/thumbs.ts），这里只管读和写，并且只碰这个缓存文件夹里的 .png。

use std::fs;
use std::path::{Path, PathBuf};

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;

const CACHE_DIR: &str = ".shadermind";
const THUMBS_DIR: &str = "thumbs";
const PNG_PREFIX: &str = "data:image/png;base64,";
const PNG_MAGIC: &[u8] = b"\x89PNG\r\n\x1a\n";
/// 一张缩略图最大这么多字节：40×40 的 PNG 远用不到，再大就不是它该有的东西了
const MAX_BYTES: usize = 256 * 1024;
const MAX_NAME: usize = 80;

#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Thumb {
    name: String,
    data_url: String,
}

fn thumbs_dir(dir: &str) -> PathBuf {
    Path::new(dir).join(CACHE_DIR).join(THUMBS_DIR)
}

/// 缓存文件名只能是字母、数字、短横线加 `.png`：不能带路径，免得写到缓存文件夹外面去
fn valid_name(name: &str) -> bool {
    match name.strip_suffix(".png") {
        Some(stem) => !stem.is_empty() && name.len() <= MAX_NAME && stem.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'),
        None => false,
    }
}

fn valid_prefix(prefix: &str) -> bool {
    !prefix.is_empty() && prefix.len() <= MAX_NAME && prefix.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn load(dir: &str) -> Result<Vec<Thumb>, String> {
    let folder = thumbs_dir(dir);
    let entries = match fs::read_dir(&folder) {
        Ok(entries) => entries,
        // 还没有缓存文件夹：一张图也没有，不算错
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("读不了缩略图缓存 {}：{e}", folder.display())),
    };
    let mut thumbs = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !valid_name(&name) {
            continue;
        }
        // 读不出来、太大、不是 PNG 的跳过：缓存坏了一张不该让整个文件夹都没有图
        let Ok(bytes) = fs::read(entry.path()) else { continue };
        if bytes.len() > MAX_BYTES || !bytes.starts_with(PNG_MAGIC) {
            continue;
        }
        thumbs.push(Thumb { name, data_url: format!("{PNG_PREFIX}{}", BASE64.encode(bytes)) });
    }
    thumbs.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(thumbs)
}

fn save(dir: &str, name: &str, data_url: &str, prefix: &str) -> Result<(), String> {
    if !valid_name(name) || !valid_prefix(prefix) || !name.starts_with(prefix) {
        return Err(format!("缩略图的名字不对：{name}"));
    }
    let encoded = data_url.strip_prefix(PNG_PREFIX).ok_or("缩略图不是 PNG 的 data URL")?;
    let bytes = BASE64.decode(encoded).map_err(|e| format!("缩略图解码失败：{e}"))?;
    if bytes.len() > MAX_BYTES || !bytes.starts_with(PNG_MAGIC) {
        return Err("缩略图不是 PNG，或者太大".to_string());
    }
    // 只往已有的文件夹里放缓存，不替人建上级文件夹
    if !Path::new(dir).is_dir() {
        return Err(format!("{dir} 不是文件夹"));
    }
    let cache = Path::new(dir).join(CACHE_DIR);
    let folder = cache.join(THUMBS_DIR);
    fs::create_dir_all(&folder).map_err(|e| format!("建不了缩略图缓存 {}：{e}", folder.display()))?;
    // 文件夹在 git 仓库里时，缓存不该出现在「未跟踪的文件」里：让它忽略自己
    let ignore = cache.join(".gitignore");
    if !ignore.exists() {
        let _ = fs::write(&ignore, "*\n");
    }
    fs::write(folder.join(name), bytes).map_err(|e| format!("存不了缩略图 {name}：{e}"))?;

    // 同一个文件以前的图（内容变之前的）用不上了
    if let Ok(entries) = fs::read_dir(&folder) {
        for entry in entries.flatten() {
            let other = entry.file_name().to_string_lossy().into_owned();
            if other != name && other.starts_with(prefix) && valid_name(&other) {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
    Ok(())
}

/// dir 这个文件夹的缓存里现有的缩略图（文件名和 data URL）；还没有缓存时返回空列表。
#[tauri::command]
pub fn load_thumbnails(dir: String) -> Result<Vec<Thumb>, String> {
    load(&dir)
}

/// 存一张缩略图到 dir 的缓存里；名字以 prefix 开头的其它图是同一个文件以前的，一起删掉。
#[tauri::command]
pub fn save_thumbnail(dir: String, name: String, data_url: String, prefix: String) -> Result<(), String> {
    save(&dir, &name, &data_url, &prefix)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png(extra: &[u8]) -> String {
        let mut bytes = PNG_MAGIC.to_vec();
        bytes.extend_from_slice(extra);
        format!("{PNG_PREFIX}{}", BASE64.encode(bytes))
    }

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("shadermind-thumbs-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn names_cannot_leave_the_cache_folder() {
        assert!(valid_name("1a2b3c4d-1f-9abc0123.png"));
        for bad in ["", ".png", "a.jpg", "../a.png", "a/b.png", "a\\b.png", "a b.png", "a.png.exe", "..png"] {
            assert!(!valid_name(bad), "{bad} 不该通过");
        }
        assert!(!valid_name(&format!("{}.png", "a".repeat(MAX_NAME))));
    }

    #[test]
    fn missing_cache_is_empty_not_an_error() {
        let dir = temp_dir("empty");
        assert_eq!(load(dir.to_str().unwrap()).unwrap(), Vec::new());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn save_then_load_round_trips_and_replaces_older_image_of_same_file() {
        let dir = temp_dir("roundtrip");
        let d = dir.to_str().unwrap();
        save(d, "aaaa-old.png", &png(b"old"), "aaaa-").unwrap();
        save(d, "bbbb-x.png", &png(b"other file"), "bbbb-").unwrap();
        save(d, "aaaa-new.png", &png(b"new"), "aaaa-").unwrap();

        let thumbs = load(d).unwrap();
        assert_eq!(
            thumbs,
            vec![
                Thumb { name: "aaaa-new.png".into(), data_url: png(b"new") },
                Thumb { name: "bbbb-x.png".into(), data_url: png(b"other file") },
            ]
        );
        // 缓存文件夹让 git 忽略自己
        assert_eq!(fs::read_to_string(dir.join(CACHE_DIR).join(".gitignore")).unwrap(), "*\n");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn rejects_bad_names_non_png_and_missing_folders() {
        let dir = temp_dir("reject");
        let d = dir.to_str().unwrap();
        assert!(save(d, "../evil.png", &png(b"x"), "..").is_err());
        assert!(save(d, "aaaa-x.png", &png(b"x"), "bbbb-").is_err(), "名字要以 prefix 开头");
        assert!(save(d, "aaaa-x.png", "data:image/png;base64,aGVsbG8=", "aaaa-").is_err(), "不是 PNG 的内容");
        assert!(save(d, "aaaa-x.png", "data:text/plain;base64,aGVsbG8=", "aaaa-").is_err());
        assert!(save(dir.join("nope").to_str().unwrap(), "aaaa-x.png", &png(b"x"), "aaaa-").is_err());
        assert!(!dir.join(CACHE_DIR).exists(), "被拒绝的都不该建出缓存文件夹");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn load_skips_files_that_are_not_thumbnails() {
        let dir = temp_dir("skip");
        let d = dir.to_str().unwrap();
        save(d, "aaaa-x.png", &png(b"x"), "aaaa-").unwrap();
        let folder = thumbs_dir(d);
        fs::write(folder.join("notes.txt"), "hi").unwrap();
        fs::write(folder.join("cccc-broken.png"), "not a png").unwrap();
        let names: Vec<String> = load(d).unwrap().into_iter().map(|t| t.name).collect();
        assert_eq!(names, vec!["aaaa-x.png".to_string()]);
        fs::remove_dir_all(&dir).unwrap();
    }
}
