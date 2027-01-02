use crate::format::{ico, icon_names, ini};
use anyhow::{Context, Result, ensure};
use base64::{Engine, engine::general_purpose::STANDARD as B64};
use serde_json::{Value, json};
use std::{
    fs,
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
};
use windows::{
    Win32::{
        Storage::FileSystem::{FILE_FLAGS_AND_ATTRIBUTES, SetFileAttributesW},
        System::Com::CoTaskMemFree,
        UI::Shell::*,
    },
    core::{GUID, HSTRING},
};
use winreg::{RegKey, enums::*};

use crate::download::ALLOWED;
fn write_ini(p: &Path, bytes: &[u8], exists: bool) -> Result<()> {
    use std::io::Write;
    let mut f = if exists {
        let before = attrs(p)?;
        if before & 1 != 0 {
            set(p, before & !1)?;
        }
        let opened = fs::OpenOptions::new().write(true).open(p);
        // The write handle retains access after restoring the read-only bit.
        if before & 1 != 0 {
            set(p, before)?;
        }
        opened?
    } else {
        fs::File::create_new(p)?
    };
    f.write_all(bytes)?;
    f.set_len(bytes.len() as u64)?;
    f.sync_all()?;
    Ok(())
}
pub fn remove_generated(theme: &Path, all: bool) -> Result<()> {
    if !theme.exists() {
        return Ok(());
    }
    attrs(theme)?;
    let marker = theme.join(".rustyicons");
    ensure!(
        fs::read(&marker).ok().as_deref() == Some(b"1"),
        "Unmanaged theme folder"
    );
    let dest = theme.join("256x256");
    if dest.exists() {
        attrs(&dest)?;
        for k in ALLOWED.iter().flat_map(|&key| icon_names(key)) {
            let path = dest.join(format!("{k}.png"));
            if path.try_exists()? {
                fs::remove_file(path)?
            }
        }
    }
    if all {
        let index = theme.join("index.theme");
        if index.try_exists()? {
            fs::remove_file(index)?
        }
        fs::remove_file(marker)?;
        let _ = fs::remove_dir(dest);
        let _ = fs::remove_dir(theme);
    }
    Ok(())
}
const FOLDERS: [(&str, GUID); 6] = [
    ("user-desktop", FOLDERID_Desktop),
    ("folder-downloads", FOLDERID_Downloads),
    ("folder-documents", FOLDERID_Documents),
    ("folder-pictures", FOLDERID_Pictures),
    ("folder-music", FOLDERID_Music),
    ("folder-videos", FOLDERID_Videos),
];
const PC: &str = "{20D04FE0-3AEA-1069-A2D8-08002B30309D}";
const BIN: &str = "{645FF040-5081-101B-9F08-00AA002F954E}";
const REG: [(&str, &str, &str); 5] = [
    ("computer", PC, ""),
    ("user-trash", BIN, "empty"),
    ("user-trash-full", BIN, "full"),
    ("user-trash", BIN, ""),
    (
        "network-workgroup",
        "{F02C1A0D-BE21-4350-88B0-7367FC96EF3C}",
        "",
    ),
];
fn folder(id: &GUID) -> Result<PathBuf> {
    unsafe {
        let p = SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None)?;
        let path = p.to_string();
        CoTaskMemFree(Some(p.0.cast()));
        Ok(path?.into())
    }
}
fn attrs(p: &Path) -> Result<u32> {
    let a = p.symlink_metadata()?.file_attributes();
    ensure!(a & 1024 == 0, "Skipped linked path {}", p.display());
    Ok(a)
}
fn set(p: &Path, a: u32) -> Result<()> {
    unsafe {
        SetFileAttributesW(
            &HSTRING::from(p.as_os_str()),
            FILE_FLAGS_AND_ATTRIBUTES(if a & 0x27 == 0 { 128 } else { a & 0x27 }),
        )?
    };
    Ok(())
}
fn registry(id: &str) -> Result<RegKey> {
    Ok(RegKey::predef(HKEY_CURRENT_USER)
        .create_subkey(format!(
            r"Software\Microsoft\Windows\CurrentVersion\Explorer\CLSID\{id}\DefaultIcon"
        ))?
        .0)
}
fn notify() {
    // Ask the shell to drop cached associations and redraw Desktop contents.
    // This preserves running Explorer windows and does not delete cache files.
    unsafe {
        SHChangeNotify(
            SHCNE_ASSOCCHANGED,
            SHCNF_IDLIST | SHCNF_FLUSHNOWAIT,
            None,
            None,
        )
    }
    if let Ok(d) = folder(&FOLDERID_Desktop) {
        refresh_folder(&d);
    }
}
pub fn fixed_drives() -> Vec<char> {
    use windows::Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives};
    let mask = unsafe { GetLogicalDrives() };
    ('A'..='Z')
        .filter(|&letter| {
            mask & (1u32 << (letter as u8 - b'A')) != 0
                && unsafe { GetDriveTypeW(&HSTRING::from(format!(r"{letter}:\"))) == 3 }
        })
        .collect()
}
fn drive_registry(letter: char) -> Result<RegKey> {
    ensure!(letter.is_ascii_uppercase(), "Invalid drive letter");
    Ok(RegKey::predef(HKEY_CURRENT_USER)
        .create_subkey(format!(
            r"Software\Classes\Applications\Explorer.exe\Drives\{letter}\DefaultIcon"
        ))?
        .0)
}
pub fn refresh_icons(root: &Path, theme: &Path) -> Result<String> {
    for (_, id) in FOLDERS {
        if let Ok(d) = folder(&id) {
            refresh_folder(&d);
        }
    }
    for d in picked(root) {
        refresh_folder(&d)
    }
    for letter in fixed_drives() {
        refresh_folder(Path::new(&format!(r"{letter}:\")));
    }
    notify();
    Ok(format!(
        "Sent an icon refresh to Windows. {}",
        host_hint(theme)
    ))
}
fn host_hint(theme: &Path) -> &'static str {
    if host_selected(theme) {
        "If rustyfiles still shows old icons, restart Rusty Files."
    } else {
        "Use Folders → Connect to select RustyIcons."
    }
}
fn archive(p: &Path, v: Value) -> Result<()> {
    use std::io::Write;
    let mut f = fs::File::create_new(p)?;
    f.write_all(&serde_json::to_vec(&v)?)?;
    f.sync_all()?;
    Ok(())
}
fn old_bytes(p: &Path) -> Result<Vec<u8>> {
    if !p.try_exists()? {
        return Ok(vec![]);
    }
    attrs(p)?;
    ensure!(p.metadata()?.len() < 262144, "Large desktop.ini");
    Ok(fs::read(p)?)
}
// Folder paths only come from Windows' picker. The webview can clear the
// selection, but cannot supply arbitrary paths for desktop.ini edits.
pub fn pick_dirs(hwnd: isize) -> Result<Option<Vec<PathBuf>>> {
    use windows::Win32::{
        Foundation::{ERROR_CANCELLED, HWND},
        System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance},
    };
    unsafe {
        let dialog: IFileOpenDialog =
            CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
        dialog.SetOptions(
            dialog.GetOptions()?
                | FOS_PICKFOLDERS
                | FOS_ALLOWMULTISELECT
                | FOS_FORCEFILESYSTEM
                | FOS_PATHMUSTEXIST
                | FOS_DONTADDTORECENT,
        )?;
        dialog.SetTitle(&HSTRING::from(
            "Choose folders to customize on the next Apply",
        ))?;
        if let Err(err) = dialog.Show(Some(HWND(hwnd as _))) {
            if err.code() == ERROR_CANCELLED.to_hresult() {
                return Ok(None);
            }
            return Err(err.into());
        }
        let items = dialog.GetResults()?;
        let count = items.GetCount()?;
        ensure!(count <= 64, "Choose at most 64 folders");
        let mut paths = vec![];
        for i in 0..count {
            let item = items.GetItemAt(i)?;
            let ptr = item.GetDisplayName(SIGDN_FILESYSPATH)?;
            let name = ptr.to_string();
            CoTaskMemFree(Some(ptr.0.cast()));
            let dir = PathBuf::from(name?);
            validate_picked(&dir)?;
            ensure!(
                !FOLDERS
                    .iter()
                    .any(|(_, id)| folder(id).ok().as_ref() == Some(&dir)),
                "Use All icons for {}",
                dir.display()
            );
            if !paths.contains(&dir) {
                paths.push(dir)
            }
        }
        Ok(Some(paths))
    }
}
fn validate_picked(dir: &Path) -> Result<()> {
    use std::path::{Component, Prefix};
    ensure!(
        matches!(dir.components().next(),Some(Component::Prefix(p)) if matches!(p.kind(),Prefix::Disk(_)))
            && dir.is_absolute()
            && dir.parent().is_some()
            && !dir.components().any(|c| matches!(c, Component::ParentDir)),
        "Choose a local folder, not a drive root"
    );
    for ancestor in dir.ancestors() {
        attrs(ancestor)?;
    }
    ensure!(dir.is_dir(), "Folder missing");
    Ok(())
}
fn picked_dir(j: &Path) -> Result<PathBuf> {
    let v: Value = serde_json::from_slice(&fs::read(j)?)?;
    let d = PathBuf::from(v["dir"].as_str().context("Incomplete folder backup")?);
    validate_picked(&d)?;
    Ok(d)
}
fn picked_backups(root: &Path) -> impl Iterator<Item = PathBuf> + '_ {
    fs::read_dir(root)
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|p| {
            p.file_name()
                .and_then(|s| s.to_str())
                .and_then(|s| s.strip_prefix("picked-"))
                .and_then(|s| s.strip_suffix(".json"))
                .is_some_and(|s| s.parse::<u32>().is_ok())
        })
}
pub fn picked(root: &Path) -> Vec<PathBuf> {
    picked_backups(root)
        .filter_map(|j| picked_dir(&j).ok())
        .collect()
}
fn refresh_folder(dir: &Path) {
    unsafe {
        let h = HSTRING::from(dir.as_os_str());
        SHChangeNotify(SHCNE_UPDATEITEM, SHCNF_PATHW, Some(h.as_ptr().cast()), None);
        SHChangeNotify(SHCNE_UPDATEDIR, SHCNF_PATHW, Some(h.as_ptr().cast()), None);
        if let Some(parent) = dir.parent() {
            let h = HSTRING::from(parent.as_os_str());
            SHChangeNotify(SHCNE_UPDATEDIR, SHCNF_PATHW, Some(h.as_ptr().cast()), None);
        }
    }
}
pub fn host_selected(theme: &Path) -> bool {
    let Some(config) = theme.parent().and_then(Path::parent) else {
        return false;
    };
    let Ok(contents) = fs::read_to_string(config.join("settings.toml")) else {
        return false;
    };
    let Ok(settings) = contents.parse::<toml::Table>() else {
        return false;
    };
    settings
        .get("icon_theme_pack")
        .and_then(toml::Value::as_str)
        == Some("RustyIcons")
        && settings.get("icon_theme").and_then(toml::Value::as_str) == Some("freedesktop")
}
fn restore_folder(j: &Path, d: PathBuf) -> Result<()> {
    let v: Value = serde_json::from_slice(&fs::read(j)?)?;
    attrs(&d)?;
    ensure!(d.to_str() == v["dir"].as_str(), "Known folder moved");
    let p = d.join("desktop.ini");
    let now = old_bytes(&p)?;
    let old = B64.decode(v["old"].as_str().context("Backup incomplete")?)?;
    if B64.encode(&now) == v["new"] {
        if v["file"].is_null() {
            fs::remove_file(&p)?
        } else {
            write_ini(&p, &old, true)?;
            set(&p, v["file"].as_u64().unwrap_or(32) as u32)?
        }
    } else {
        ensure!(
            now == old,
            "desktop.ini changed independently in {}",
            d.display()
        )
    }
    let a = attrs(&d)?;
    if v["readonly"] == false && a & 1 != 0 {
        set(&d, a & !1)?
    }
    refresh_folder(&d);
    fs::remove_file(j)?;
    Ok(())
}
pub fn undo(root: &Path) -> Result<()> {
    undo_shortcuts(root)?;
    restore_previous(root, None)
}
fn restore_previous(root: &Path, mut report: Option<&mut Vec<String>>) -> Result<()> {
    let mut failures = vec![];
    let journals: Vec<_> = picked_backups(root).collect();
    for j in journals {
        let dir = picked_dir(&j);
        // Keep a missing directory's journal intact for a later Restore. A disconnected
        // drive shouldn't block switching packs on all the other folders.
        if let (Err(e), Some(notes)) = (&dir, report.as_mut()) {
            if e.downcast_ref::<std::io::Error>()
                .is_some_and(|e| e.kind() == std::io::ErrorKind::NotFound)
            {
                notes.push(format!("Missing folder. Kept backup {}.", j.display()));
                continue;
            }
        }
        if let Err(e) = dir.and_then(|dir| restore_folder(&j, dir)) {
            failures.push(format!("{} ({e})", j.display()))
        }
    }
    for (k, id) in FOLDERS {
        let j = root.join(format!("{k}.json"));
        if j.exists() {
            if let Err(e) = folder(&id).and_then(|d| restore_folder(&j, d)) {
                failures.push(e.to_string())
            }
        }
    }
    for (i, (_, id, n)) in REG.iter().enumerate() {
        let j = root.join(format!("reg{i}.json"));
        if !j.exists() {
            continue;
        }
        restore_value(&j, registry(id)?, n)?;
    }
    // Include disconnected letters when restoring a previous selection.
    for letter in 'A'..='Z' {
        let j = root.join(format!("drive-{letter}.json"));
        if j.try_exists()? {
            restore_value(&j, drive_registry(letter)?, "")?;
            if fixed_drives().contains(&letter) {
                refresh_folder(Path::new(&format!(r"{letter}:\")));
            }
        }
    }
    notify();
    ensure!(failures.is_empty(), "{}", failures.join(", "));
    Ok(())
}
fn restore_value(j: &Path, key: RegKey, n: &str) -> Result<()> {
    let v: Value = serde_json::from_slice(&fs::read(&j)?)?;

    if key.get_value::<String, _>(n).ok().as_deref() == v["new"].as_str() {
        if let Some(s) = v["old"].as_str() {
            key.set_raw_value(
                n,
                &winreg::RegValue {
                    bytes: B64.decode(s)?,
                    vtype: if v["expand"] == true {
                        REG_EXPAND_SZ
                    } else {
                        REG_SZ
                    },
                },
            )?
        } else {
            key.delete_value(n)?
        }
    }
    fs::remove_file(j)?;
    Ok(())
}
fn change_value(j: &Path, key: RegKey, n: &str, icon: &str) -> Result<()> {
    let old = match key.get_raw_value(n) {
        Ok(v) => Some(v),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(e.into()),
    };
    ensure!(
        old.as_ref()
            .is_none_or(|v| matches!(v.vtype, REG_SZ | REG_EXPAND_SZ)),
        "Unexpected registry type"
    );
    let new = format!("{icon},0");
    archive(
        j,
        json!({"old":old.as_ref().map(|v|B64.encode(&v.bytes)),"expand":old.is_some_and(|v|v.vtype==REG_EXPAND_SZ),"new":new}),
    )?;
    key.set_value(n, &new)?;
    Ok(())
}
fn install_folder(root: &Path, d: PathBuf, k: &str, icon: &str) -> Result<()> {
    let a = attrs(&d)?;
    let p = d.join("desktop.ini");
    let old = old_bytes(&p)?;
    let file = if p.try_exists()? {
        Some(attrs(&p)?)
    } else {
        None
    };
    let new = ini(&old, icon).context("Unsupported desktop.ini encoding")?;
    archive(
        &root.join(format!("{k}.json")),
        json!({"dir":d,"file":file,"readonly":a&1!=0,"old":B64.encode(old),"new":B64.encode(&new)}),
    )?;
    write_ini(&p, &new, file.is_some())?;
    set(&p, file.unwrap_or(32) | 6)?;
    set(&d, a | 1)?;
    refresh_folder(&d);
    Ok(())
}
pub fn apply(
    root: &Path,
    theme: &Path,
    images: &Value,
    picked: &[PathBuf],
    drives: &[char],
) -> Result<String> {
    let fixed = if drives.is_empty() {
        Vec::new()
    } else {
        fixed_drives()
    };
    let mut pngs = vec![];
    for (k, v) in images.as_object().context("Invalid icons")? {
        ensure!(ALLOWED.contains(&k.as_str()), "Invalid icon name");
        let bytes = B64.decode(v.as_str().context("Expected PNG")?)?;
        ensure!(
            bytes.len() < 800000
                && bytes.starts_with(b"\x89PNG\r\n\x1a\n")
                && bytes.get(16..24) == Some(&[0, 0, 1, 0, 0, 0, 1, 0]),
            "Expected 256px PNG"
        );
        // Validate and prepare every image before touching the existing theme.
        let icon = ico(&bytes)?;
        pngs.push((k, bytes, icon))
    }
    ensure!(!pngs.is_empty(), "Select a pack first");
    let owned = theme.join(".rustyicons");
    ensure!(
        !theme.exists() || owned.is_file(),
        "Existing RustyIcons folder belongs to another theme"
    );
    let mut report = vec![];
    restore_previous(root, Some(&mut report))?;
    remove_generated(theme, false)?;
    let dest = theme.join("256x256");
    fs::create_dir_all(&dest)?;
    fs::write(owned, b"1")?;
    fs::write(
        theme.join("index.theme"),
        "[Icon Theme]\nName=RustyIcons\nDirectories=256x256\n[256x256]\nSize=256\nType=Scalable\nMinSize=16\nMaxSize=256\nContext=Places\n",
    )?;
    let mut count = 0;
    let slots = pngs.len();
    let mut files = 0;
    let mut folders = 0;
    if !picked.is_empty() && images.get("folder").is_none() {
        report.push("No generic Folder icon selected for your extra folders.".to_owned())
    }
    let mut disk_count = 0;
    if !drives.is_empty() && images.get("drive-harddisk").is_none() {
        report.push("No Hard drive icon selected for Explorer.".to_owned());
    }
    for (k, data, icon_data) in pngs {
        for name in icon_names(k) {
            fs::write(dest.join(format!("{name}.png")), &data)?;
            files += 1;
        }
        if !(k == "folder" && !picked.is_empty())
            && !(k == "drive-harddisk" && !drives.is_empty())
            && !FOLDERS.iter().any(|(name, _)| name == k)
            && !REG.iter().any(|(name, _, _)| name == k)
        {
            continue;
        }
        // Explorer caches by file name. A different image must use a different path.
        use std::hash::{DefaultHasher, Hash, Hasher};
        let mut hash = DefaultHasher::new();
        icon_data.hash(&mut hash);
        let path = root.join(format!("{k}-{:016x}.ico", hash.finish()));
        fs::write(&path, icon_data)?;
        let icon = path.to_str().context("Unsupported path")?;
        if k == "drive-harddisk" {
            for &letter in drives {
                if !fixed.contains(&letter) {
                    report.push(format!("Skipped {letter}: it is no longer a fixed drive."));
                    continue;
                }
                let j = root.join(format!("drive-{letter}.json"));
                match drive_registry(letter).and_then(|key| change_value(&j, key, "", icon)) {
                    Ok(()) => {
                        disk_count += 1;
                        refresh_folder(Path::new(&format!(r"{letter}:\")));
                    }
                    Err(e) => report.push(format!("{letter}: {e}")),
                }
            }
        }
        if k == "folder" {
            let mut i = 0u32;
            for d in picked {
                while root.join(format!("picked-{i}.json")).try_exists()? {
                    i += 1;
                }
                match validate_picked(d)
                    .and_then(|_| install_folder(root, d.clone(), &format!("picked-{i}"), icon))
                {
                    Ok(()) => folders += 1,
                    Err(e) => report.push(format!("{}: {e}", d.display())),
                }
            }
        }
        if let Some((_, id)) = FOLDERS.iter().find(|(name, _)| name == k) {
            match folder(id).and_then(|d| install_folder(root, d, k, icon)) {
                Ok(()) => folders += 1,
                Err(e) => report.push(format!("{k}: {e}")),
            }
        }
        for (i, (_, id, n)) in REG.iter().enumerate().filter(|(_, r)| r.0 == k) {
            let key = registry(id)?;
            change_value(&root.join(format!("reg{i}.json")), key, n, icon)?;
            count += 1
        }
    }
    notify();
    let hint = host_hint(theme);
    Ok(format!(
        "Rusty Files · {slots} icons ({files} names). Explorer · {folders} folders, {disk_count} drives, {count} shell settings. {hint} {}",
        report.join(", ")
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn registry_icon_roundtrip() -> Result<()> {
        let root = std::env::temp_dir().join(format!("RustyIcons-reg-test-{}", std::process::id()));
        fs::create_dir(&root)?;
        let j = root.join("backup.json");
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let path = format!(r"Software\RustyIcons-test-{}", std::process::id());
        let open = || hkcu.create_subkey(&path).map(|r| r.0);
        open()?.set_value("", &"original")?;
        change_value(&j, open()?, "", "updated.ico")?;
        assert_eq!(open()?.get_value::<String, _>("")?, "updated.ico,0");
        restore_value(&j, open()?, "")?;
        assert_eq!(open()?.get_value::<String, _>("")?, "original");
        change_value(&j, open()?, "", "updated.ico")?;
        open()?.set_value("", &"changed externally")?;
        restore_value(&j, open()?, "")?;
        assert_eq!(open()?.get_value::<String, _>("")?, "changed externally");
        hkcu.delete_subkey(path)?;
        fs::remove_dir(root)?;
        Ok(())
    }
    #[test]
    fn folder_roundtrip() -> Result<()> {
        let root = std::env::temp_dir().join(format!("RustyIcons-test-{}", std::process::id()));
        fs::create_dir(&root)?;
        let d = root.join("Personal");
        fs::create_dir(&d)?;
        let path = d.join("desktop.ini");
        let journal = root.join("picked-0.json");
        let old = b"[.ShellClassInfo]\r\nIconResource=old.ico,1\r\nInfoTip=keep\r\n";
        fs::write(&path, old)?;
        set(&path, 7)?;
        let orig = attrs(&d)?;
        let icon = r"C:\Icons\Folder.ico";
        install_folder(&root, d.clone(), "picked-0", icon)?;
        assert_eq!(fs::read(&path)?, ini(old, icon).unwrap());
        assert_eq!(attrs(&d)? & 1, 1);
        restore_folder(&journal, d.clone())?;
        assert_eq!(fs::read(&path)?, old);
        assert_eq!(attrs(&path)? & 7, 7);
        assert_eq!(attrs(&d)? & 1, orig & 1);
        assert!(!journal.exists());
        set(&path, 32)?;
        fs::remove_file(&path)?;
        install_folder(&root, d.clone(), "picked-0", icon)?;
        restore_folder(&journal, d.clone())?;
        assert!(!path.exists());
        fs::remove_dir(d)?;
        let theme = root.join("icon-themes/RustyIcons");
        let settings = root.join("settings.toml");
        assert!(!host_selected(&theme));
        fs::write(
            &settings,
            "icon_theme='freedesktop'\nicon_theme_pack='RustyIcons'\n",
        )?;
        assert!(host_selected(&theme));
        fs::remove_file(settings)?;
        fs::remove_dir(root)?;
        Ok(())
    }
}

// Keep the target in native code. Web content can choose artwork but never a path.
pub fn choose_app(hwnd: isize) -> Result<Option<PathBuf>> {
    use windows::Win32::{
        Foundation::{ERROR_CANCELLED, HWND},
        System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance},
    };
    unsafe {
        let d: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
        d.SetOptions(
            d.GetOptions()?
                | FOS_NODEREFERENCELINKS
                | FOS_FILEMUSTEXIST
                | FOS_FORCEFILESYSTEM
                | FOS_DONTADDTORECENT,
        )?;
        d.SetTitle(&HSTRING::from(
            "Choose a shortcut (.lnk) to edit, or an app (.exe) for a new desktop shortcut",
        ))?;
        if let Err(e) = d.Show(Some(HWND(hwnd as _))) {
            if e.code() == ERROR_CANCELLED.to_hresult() {
                return Ok(None);
            }
            return Err(e.into());
        }
        let ptr = d.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
        let path = ptr.to_string();
        CoTaskMemFree(Some(ptr.0.cast()));
        let path = PathBuf::from(path?);
        ensure!(
            path.is_file() && path.to_string_lossy().as_bytes().get(1) == Some(&b':'),
            "Choose a local app or shortcut"
        );
        attrs(&path)?;
        Ok(Some(path))
    }
}

pub fn shortcut(root: &Path, path: &Path, png: &str) -> Result<String> {
    use windows::{
        Win32::System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance, IPersistFile, STGM_READ},
        core::Interface,
    };
    let ext = path
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase();
    ensure!(ext == "lnk" || ext == "exe", "Choose a .lnk or .exe file");
    ensure!(png.len() < 2000000, "Icon too large");
    let bytes = ico(&B64.decode(png)?)?;
    let dir = root.join("shortcuts");
    fs::create_dir_all(&dir)?;
    let target = if ext == "exe" {
        let dest = folder(&FOLDERID_Desktop)?.join(format!(
            "{} · Rusty Icons.lnk",
            path.file_stem().unwrap().to_string_lossy()
        ));
        ensure!(
            !dest.try_exists()?,
            "Shortcut exists. Choose the .lnk to edit it."
        );
        dest
    } else {
        path.to_owned()
    };
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)?
        .as_nanos();
    let art = dir.join(format!("{stamp}.ico"));
    let temp = dir.join(format!("{stamp}.lnk"));
    let record = dir.join(format!("{stamp}.json"));
    let before = if ext == "lnk" {
        ensure!(path.metadata()?.len() < 1024 * 1024, "Shortcut too large");
        Some(fs::read(path)?)
    } else {
        None
    };
    fs::write(&art, bytes)?;
    unsafe {
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        let file: IPersistFile = link.cast()?;
        let source = HSTRING::from(path.as_os_str());
        if before.is_some() {
            file.Load(&source, STGM_READ)?
        } else {
            link.SetPath(&source)?;
            link.SetWorkingDirectory(&HSTRING::from(path.parent().unwrap().as_os_str()))?;
        }
        link.SetIconLocation(&HSTRING::from(art.as_os_str()), 0)?;
        file.Save(&HSTRING::from(temp.as_os_str()), true)?;
    }
    let after = fs::read(&temp)?;
    fs::remove_file(temp)?;
    if let Some(old) = &before {
        ensure!(fs::read(&target)? == *old, "Shortcut changed. Try again.");
    }
    archive(
        &record,
        json!({"path":target,"before":before.as_ref().map(|v|B64.encode(v)),"after":B64.encode(&after)}),
    )?;
    if let Err(err) = write_shortcut(&target, &after, before.as_deref()) {
        let _ = fs::remove_file(record);
        let _ = fs::remove_file(art);
        return Err(err);
    }
    refresh_folder(target.parent().unwrap());
    notify();
    Ok(format!("Shortcut saved · {}", target.display()))
}

pub fn undo_shortcuts(root: &Path) -> Result<String> {
    let (mut count, mut skipped) = (0, 0);
    let dir = root.join("shortcuts");
    if !dir.try_exists()? {
        return Ok("No app icons to restore.".into());
    }
    let mut files = fs::read_dir(dir)?.collect::<std::io::Result<Vec<_>>>()?;
    files.sort_by_key(|e| std::cmp::Reverse(e.file_name()));
    for f in files {
        let p = f.path();
        if !p.extension().is_some_and(|s| s == "json") {
            continue;
        }
        let j: Value = serde_json::from_slice(&fs::read(&p)?)?;
        let dest = PathBuf::from(j["path"].as_str().context("Missing shortcut")?);
        ensure!(
            dest.extension()
                .is_some_and(|s| s.eq_ignore_ascii_case("lnk")),
            "Invalid shortcut"
        );
        if dest.try_exists()? {
            attrs(&dest)?;
            if dest.metadata()?.len() > 1024 * 1024 || B64.encode(fs::read(&dest)?) != j["after"] {
                skipped += 1;
                continue;
            }
            if let Some(old) = j["before"].as_str() {
                write_shortcut(
                    &dest,
                    &B64.decode(old)?,
                    Some(&B64.decode(j["after"].as_str().context("Missing backup")?)?),
                )?
            } else {
                fs::remove_file(&dest)?
            }
            refresh_folder(dest.parent().unwrap());
        } else if j["before"].is_string() {
            skipped += 1;
            continue;
        }
        count += 1;
        fs::remove_file(&p)?;
        let _ = fs::remove_file(p.with_extension("ico"));
    }
    notify();
    Ok(format!(
        "Restored {count} shortcut changes. Kept {skipped} backups for missing or edited shortcuts."
    ))
}

fn write_shortcut(path: &Path, bytes: &[u8], expected: Option<&[u8]>) -> Result<()> {
    use std::io::Write;
    let temp = path.with_extension(format!("rustyicons-{}.tmp", std::process::id()));
    let mut file = fs::File::create_new(&temp)?;
    let result = (|| -> Result<()> {
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        if let Some(old) = expected {
            attrs(path)?;
            ensure!(fs::read(path)? == old, "Shortcut changed. Try again.");
            fs::rename(&temp, path)?;
        } else {
            // Windows rename can overwrite a file created after the picker closed.
            fs::hard_link(&temp, path)?;
        }
        Ok(())
    })();
    let _ = fs::remove_file(temp);
    result
}
