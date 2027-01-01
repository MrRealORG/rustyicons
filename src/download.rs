pub const ALLOWED: &[&str] = &[
    "folder",
    "folder-downloads",
    "folder-documents",
    "folder-pictures",
    "folder-music",
    "folder-videos",
    "user-home",
    "user-desktop",
    "computer",
    "drive-harddisk",
    "user-trash",
    "user-trash-full",
    "network-server",
    "network-workgroup",
    "drive-optical",
    "drive-removable-media",
    "application-pdf",
    "text-x-generic",
    "image-x-generic",
    "video-x-generic",
    "audio-x-generic",
    "application-x-executable",
    "package-x-generic",
    "x-office-document",
    "x-office-spreadsheet",
    "x-office-presentation",
    "text-x-source",
    "application-x-iso",
];
use anyhow::{Context, Result, bail, ensure};
use base64::{Engine, engine::general_purpose::STANDARD as B64};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    io::{Cursor, Read},
    process::{Command, Stdio},
};
use url::Url;
const MAX: u64 = 96 * 1024 * 1024;
const MAX_EXPANDED: u64 = 384 * 1024 * 1024;

fn allowed(address: &str) -> bool {
    let Ok(u) = Url::parse(address) else {
        return false;
    };
    let h = u.host_str().unwrap_or("");
    u.scheme() == "https"
        && u.username().is_empty()
        && u.password().is_none()
        && u.port().is_none()
        && (matches!(
            h,
            "api.kde-look.org"
                | "api.gnome-look.org"
                | "api.pling.com"
                | "github.com"
                | "codeload.github.com"
                | "release-assets.githubusercontent.com"
                | "objects.githubusercontent.com"
                | "opencode.net"
                | "www.opencode.net"
                | "gitlab.com"
                | "ocs-dl.fra1.cdn.digitaloceanspaces.com"
                | "ocs-dl.fra1.digitaloceanspaces.com"
        ) || [
            "pling.com",
            "opendesktop.org",
            "kde-look.org",
            "gnome-look.org",
        ]
        .iter()
        .any(|domain| {
            h.strip_suffix(&format!(".{domain}"))
                .and_then(|p| p.strip_prefix("files"))
                .is_some_and(|s| s.bytes().all(|c| c.is_ascii_digit()))
        }))
}
// Check each redirect before connecting. Never save or log the signed URL.
fn get(mut address: String, cap: u64) -> Result<Vec<u8>> {
    #[cfg(windows)]
    use std::os::windows::process::CommandExt;
    for _ in 0..5 {
        ensure!(
            allowed(&address),
            "This file is hosted outside the supported store servers."
        );
        let mut cmd = Command::new(
            std::path::PathBuf::from(
                std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into()),
            )
            .join("System32/curl.exe"),
        );
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);
        let mut child = cmd
            .args([
                "-q",
                "--silent",
                "--globoff",
                "--max-time",
                "90",
                "--connect-timeout",
                "12",
                "--max-filesize",
                &cap.to_string(),
                "--write-out",
                "\nOCS:%{http_code}:%{redirect_url}",
                "--url",
                &address,
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        let mut bytes = vec![];
        let read = child
            .stdout
            .take()
            .unwrap()
            .take(cap + 16384)
            .read_to_end(&mut bytes);
        let status = child.wait()?;
        read?;
        ensure!(status.success(), "Store transfer failed or exceeded 96 MB.");
        let end = bytes
            .iter()
            .rposition(|b| *b == 10)
            .context("Missing response")?;
        let (code, next) = std::str::from_utf8(&bytes[end + 1..])?
            .strip_prefix("OCS:")
            .context("Invalid response")?
            .split_once(':')
            .context("Invalid status")?;
        match code {
            "200" => {
                ensure!(end as u64 <= cap, "File too large");
                bytes.truncate(end);
                return Ok(bytes);
            }
            "301" | "302" | "303" | "307" | "308" => address = next.into(),
            _ => bail!("Store returned HTTP {code}."),
        }
    }
    bail!("Too many redirects")
}

type Icons = BTreeMap<String, (i32, String)>;
fn select(icons: &mut Icons, path: &str, mut reader: impl Read) -> Result<()> {
    let lower = path.to_ascii_lowercase();
    let file = lower.rsplit('/').next().unwrap_or("");
    let Some((stem, ext)) = file.rsplit_once('.') else {
        return Ok(());
    };
    if !matches!(ext, "svg" | "png" | "ico" | "webp") || lower.contains("symbolic") {
        return Ok(());
    }
    let clean = [
        "blue-", "yellow-", "purple-", "green-", "red-", "orange-", "grey-",
    ]
    .iter()
    .find_map(|pre| stem.strip_prefix(pre))
    .unwrap_or(stem);
    let key = match clean {
        "folder-download" | "user-downloads" | "downloads" => "folder-downloads",
        "folder-images" | "folder-image" | "pictures" => "folder-pictures",
        "folder-video" | "videos" => "folder-videos",
        "folder-document" | "documents" => "folder-documents",
        "music" => "folder-music",
        "folder-desktop" | "desktop" => "user-desktop",
        "folder-home" | "home" => "user-home",
        "drive-harddisk-usb" | "drive-removable" | "drive-usb" => "drive-removable-media",
        "drive-harddisk-system"
        | "drive-harddisk-solidstate"
        | "drive-harddisk-internal"
        | "harddisk"
        | "drive-harddisk-hdd" => "drive-harddisk",
        "drive-cdrom" => "drive-optical",
        "audio-flac" | "audio-x-flac" | "audio-mpeg" | "audio-x-mp3" | "audio-x-wav"
        | "audio-ogg" | "audio-x-vorbis+ogg" | "audio" => "audio-x-generic",
        "video-mp4" | "video-x-matroska" | "video-mpeg" | "video-webm" | "video-x-msvideo"
        | "video" => "video-x-generic",
        "image-jpeg" | "image-png" | "image-webp" => "image-x-generic",
        "computer-laptop" | "computer-desktop" | "this-pc" => "computer",
        "trash" | "trash-empty" | "user-trash-empty" => "user-trash",
        "trash-full" => "user-trash-full",
        "folder-blue" | "inode-directory" | "directory" | "folder-closed" | "folder-default"
        | "folder-open" | "folder-normal" => "folder",
        "folder-picture" | "user-pictures" => "folder-pictures",
        "user-documents" => "folder-documents",
        "user-music" => "folder-music",
        "user-videos" => "folder-videos",
        "application-zip"
        | "application-x-rar"
        | "application-x-rar-compressed"
        | "application-vnd.rar"
        | "application-x-compressed-tar"
        | "application-x-zip"
        | "application-x-7z-compressed"
        | "application-x-tar"
        | "application-x-archive"
        | "archive" => "package-x-generic",
        "application-msword" | "application-vnd.oasis.opendocument.text" => "x-office-document",
        "application-vnd.ms-excel" | "application-vnd.oasis.opendocument.spreadsheet" => {
            "x-office-spreadsheet"
        }
        "application-vnd.ms-powerpoint" | "application-vnd.oasis.opendocument.presentation" => {
            "x-office-presentation"
        }
        "application-json" | "text-x-script" | "text-x-python" | "text-x-javascript"
        | "text-x-rust" | "text-html" => "text-x-source",
        "application-x-cd-image" => "application-x-iso",
        _ => clean,
    };
    if !ALLOWED.contains(&key) {
        return Ok(());
    }
    let mut rank = if stem == key { 40 } else { 0 };
    if lower.contains("scalable") {
        rank += 7
    }
    if ext == "svg" {
        rank += 8
    }
    if lower.contains("places") || lower.contains("devices") {
        rank += 3
    }
    if lower.contains("/small/") {
        rank -= 6
    }
    rank += lower
        .split('/')
        .filter_map(|s| s.split('x').next()?.parse::<u32>().ok())
        .filter(|s| *s <= 512)
        .max()
        .unwrap_or(0)
        .min(256) as i32
        / 16;
    if icons.get(key).is_some_and(|(r, _)| *r >= rank) {
        return Ok(());
    }
    let mut data = vec![];
    reader.by_ref().take(1048577).read_to_end(&mut data)?;
    if data.len() > 1048576 || data.is_empty() {
        return Ok(());
    }
    let mime = match ext {
        "svg" if data.windows(4).any(|b| b == b"<svg") => "svg+xml",
        "png" if data.starts_with(b"\x89PNG") => "png",
        "ico" if data.starts_with(&[0, 0, 1, 0]) => "x-icon",
        "webp" if data.starts_with(b"RIFF") => "webp",
        _ => return Ok(()),
    };
    icons.insert(
        key.into(),
        (
            rank,
            format!("data:image/{mime};base64,{}", B64.encode(data)),
        ),
    );
    Ok(())
}
fn image_file(name: &str) -> usize {
    usize::from(name.rsplit_once('.').is_some_and(|(_, ext)| {
        matches!(
            ext.to_ascii_lowercase().as_str(),
            "png" | "ico" | "svg" | "webp"
        )
    }))
}
fn unpack(bytes: &[u8]) -> Result<(Value, usize)> {
    let mut files = 0;
    let mut icons = Icons::new();
    if bytes.starts_with(b"7z\xbc\xaf\x27\x1c") {
        let mut archive = sevenz_rust2::ArchiveReader::new_with_memory_limit(
            Cursor::new(bytes),
            sevenz_rust2::Password::empty(),
            131072,
        )?;
        let entries = &archive.archive().files;
        ensure!(
            entries.len() < 100000
                && entries
                    .iter()
                    .fold(0u64, |sum, f| sum.saturating_add(f.size()))
                    <= MAX_EXPANDED,
            "7z archive too large"
        );
        archive.for_each_entries(|entry, reader| {
            if !entry.is_directory() {
                files += image_file(entry.name());
            }
            if !entry.is_directory() && entry.size() <= 1048576 {
                select(&mut icons, entry.name(), &mut *reader).map_err(std::io::Error::other)?;
            }
            std::io::copy(reader, &mut std::io::sink())?;
            Ok(true)
        })?;
    } else if bytes.starts_with(b"PK") {
        let mut zip = zip::ZipArchive::new(Cursor::new(bytes))?;
        ensure!(zip.len() < 100000, "Too many files");
        let mut total = 0;
        for i in 0..zip.len() {
            let Ok(f) = zip.by_index(i) else { continue };
            if f.is_file() {
                files += image_file(f.name());
            }
            if f.is_file() && f.size() <= 1048576 {
                total += f.size();
                ensure!(total <= MAX_EXPANDED, "Archive too large");
                let name = f.name().to_owned();
                select(&mut icons, &name, f)?;
            }
        }
    } else {
        let stream: Box<dyn Read + '_> = if bytes.starts_with(&[31, 139]) {
            Box::new(flate2::read::GzDecoder::new(bytes))
        } else if bytes.starts_with(b"\xfd7zXZ\0") {
            Box::new(lzma_rust2::XzReader::new(bytes, false))
        } else if bytes.starts_with(b"BZh") {
            Box::new(bzip2::read::BzDecoder::new(bytes))
        } else {
            Box::new(bytes)
        };
        let mut archive = tar::Archive::new(stream.take(MAX_EXPANDED));
        for (i, entry) in archive.entries()?.enumerate() {
            ensure!(i < 400000, "Too many files");
            let f = entry?;
            if f.header().entry_type().is_file() {
                let name = f.path()?.to_string_lossy().into_owned();
                files += image_file(&name);
                if f.size() > 1048576 {
                    continue;
                }
                select(&mut icons, &name, f)?;
            }
        }
    }
    ensure!(!icons.is_empty(), "No matching desktop icons in this pack.");
    Ok((
        Value::Object(
            icons
                .into_iter()
                .map(|(k, (_, v))| (k, Value::String(v)))
                .collect(),
        ),
        files,
    ))
}
pub fn fetch(id: u64) -> Result<Value> {
    let bytes = get(
        format!("https://api.kde-look.org/ocs/v1/content/data/{id}"),
        4000000,
    )
    .or_else(|_| {
        get(
            format!("https://api.gnome-look.org/ocs/v1/content/data/{id}"),
            4000000,
        )
    })?;
    let doc = roxmltree::Document::parse(std::str::from_utf8(&bytes)?)?;
    let item = doc
        .descendants()
        .find(|n| n.has_tag_name("content"))
        .context("This listing is no longer available.")?;
    let field = |key: &str| {
        item.children()
            .find(|n| n.has_tag_name(key))
            .and_then(|n| n.text())
            .unwrap_or("")
    };
    ensure!(
        field("typeid") == "132" && field("id") == id.to_string(),
        "Not an icon theme"
    );
    let mut last = "No free supported archive on this listing.".to_owned();
    let mut attempts = 0;
    for n in 1..=64 {
        let name = field(&format!("downloadname{n}")).to_ascii_lowercase();
        let link = field(&format!("downloadlink{n}"));
        if !allowed(link)
            || ![".tar", ".gz", ".xz", ".bz2", ".zip", ".tgz", ".txz", ".7z"]
                .iter()
                .any(|s| name.ends_with(s))
            || !matches!(field(&format!("downloadprice{n}")), "0" | "0.00" | "")
        {
            continue;
        }
        attempts += 1;
        match get(link.into(), MAX).and_then(|data| unpack(&data)) {
            Ok((images, files)) => {
                return Ok(json!({"id":id.to_string(),"images":images,"files":files}));
            }
            Err(e) => last = e.to_string(),
        }
        if attempts >= 3 {
            break;
        }
    }
    bail!("{last}")
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reject_other_hosts() {
        assert!(!allowed("https://files06.pling.com.example.net/a"));
        assert!(!allowed("http://files06.pling.com/a"));
        assert!(!allowed("https://files06.pling.com@localhost/"));
        assert!(allowed("https://files06.pling.com/a"))
    }
    #[test]
    fn files_without_folders() {
        let mut icons = Icons::new();
        for (name, key) in [
            ("application-zip", "package-x-generic"),
            ("application-msword", "x-office-document"),
            ("text-x-rust", "text-x-source"),
            ("application-x-cd-image", "application-x-iso"),
        ] {
            select(
                &mut icons,
                &format!("theme/mimetypes/{name}.svg"),
                b"<svg/>".as_slice(),
            )
            .unwrap();
            assert!(icons.contains_key(key));
        }
        assert_eq!(icons.len(), 4);
    }
    #[test]
    fn count_files_separately_from_targets() {
        use std::io::Write;
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::<u8>::new()));
        for name in [
            "audio-flac.svg",
            "audio-mpeg.svg",
            "video-mp4.svg",
            "application-vnd.rar.svg",
            "folder-open.svg",
            "drive-harddisk-system.svg",
            "readme.txt",
        ] {
            zip.start_file(name, zip::write::SimpleFileOptions::default())
                .unwrap();
            zip.write_all(b"<svg/>").unwrap();
        }
        let (images, files) = unpack(&zip.finish().unwrap().into_inner()).unwrap();
        assert_eq!(files, 6);
        assert_eq!(images.as_object().unwrap().len(), 5);
        for name in [
            "audio-x-generic",
            "video-x-generic",
            "package-x-generic",
            "folder",
            "drive-harddisk",
        ] {
            assert!(images[name].is_string());
        }
    }
    #[test]
    fn skip_scripts() {
        let mut icons = Icons::new();
        select(&mut icons, "install.sh", b"echo hi".as_slice()).unwrap();
        assert!(icons.is_empty());
        assert!(unpack(b"not a theme").is_err())
    }
}
