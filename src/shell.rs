use crate::format::{ico, ini};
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
        fs::OpenOptions::new().write(true).open(p)?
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
        for k in ALLOWED {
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
const FOLDERS: [(&str, GUID); 5] = [
    ("folder-downloads", FOLDERID_Downloads),
    ("folder-documents", FOLDERID_Documents),
    ("folder-pictures", FOLDERID_Pictures),
    ("folder-music", FOLDERID_Music),
    ("folder-videos", FOLDERID_Videos),
];
const PC: &str = "{20D04FE0-3AEA-1069-A2D8-08002B30309D}";
const BIN: &str = "{645FF040-5081-101B-9F08-00AA002F954E}";
const REG: [(&str, &str, &str); 4] = [
    ("computer", PC, ""),
    ("user-trash", BIN, "empty"),
    ("user-trash-full", BIN, "full"),
    ("user-trash", BIN, ""),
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
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) }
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
fn restore_folder(j: &Path, id: &GUID) -> Result<()> {
    let v: Value = serde_json::from_slice(&fs::read(j)?)?;
    let d = folder(id)?;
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
    fs::remove_file(j)?;
    Ok(())
}
pub fn undo(root: &Path) -> Result<()> {
    let mut failures = vec![];
    for (k, id) in FOLDERS {
        let j = root.join(format!("{k}.json"));
        if j.exists() {
            if let Err(e) = restore_folder(&j, &id) {
                failures.push(e.to_string())
            }
        }
    }
    for (i, (_, id, n)) in REG.iter().enumerate() {
        let j = root.join(format!("reg{i}.json"));
        if !j.exists() {
            continue;
        }
        let v: Value = serde_json::from_slice(&fs::read(&j)?)?;
        let key = registry(id)?;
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
    }
    notify();
    ensure!(failures.is_empty(), "{}", failures.join(", "));
    Ok(())
}
fn install_folder(root: &Path, id: &GUID, k: &str, icon: &str) -> Result<()> {
    let d = folder(id)?;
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
    unsafe {
        let h = HSTRING::from(d.as_os_str());
        SHChangeNotify(SHCNE_UPDATEITEM, SHCNF_PATHW, Some(h.as_ptr().cast()), None)
    };
    Ok(())
}
pub fn apply(root: &Path, theme: &Path, images: &Value) -> Result<String> {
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
        pngs.push((k, bytes))
    }
    ensure!(!pngs.is_empty(), "Select a pack first");
    let owned = theme.join(".rustyicons");
    ensure!(
        !theme.exists() || owned.is_file(),
        "Existing RustyIcons folder belongs to another theme"
    );
    undo(root)?;
    remove_generated(theme, false)?;
    let dest = theme.join("256x256");
    fs::create_dir_all(&dest)?;
    fs::write(owned, b"1")?;
    fs::write(
        theme.join("index.theme"),
        "[Icon Theme]\nName=RustyIcons\nDirectories=256x256\n[256x256]\nSize=256\nType=Scalable\nMinSize=16\nMaxSize=256\nContext=Places\n",
    )?;
    let mut report = vec![];
    let mut count = 0;
    for (k, data) in pngs {
        fs::write(dest.join(format!("{k}.png")), &data)?;
        let path = root.join(format!("{k}.ico"));
        fs::write(&path, ico(&data))?;
        let icon = path.to_str().context("Unsupported path")?;
        if let Some((_, id)) = FOLDERS.iter().find(|(name, _)| name == k) {
            match install_folder(root, id, k, icon) {
                Ok(()) => count += 1,
                Err(e) => report.push(format!("{k}: {e}")),
            }
        }
        for (i, (_, id, n)) in REG.iter().enumerate().filter(|(_, r)| r.0 == k) {
            let key = registry(id)?;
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
                &root.join(format!("reg{i}.json")),
                json!({"old":old.as_ref().map(|v|B64.encode(&v.bytes)),"expand":old.is_some_and(|v|v.vtype==REG_EXPAND_SZ),"new":new}),
            )?;
            key.set_value(n, &new)?;
            count += 1
        }
    }
    notify();
    Ok(format!(
        "Installed RustyIcons. {count} Explorer settings written. {} Select RustyIcons in Rusty Files once.",
        report.join(", ")
    ))
}
