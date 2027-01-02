// Match rf-settings/src/merge.rs so a concurrent settings save cannot lose our edit.
use anyhow::{Context, Result, ensure};
use std::{fs, io::Write, path::Path};
use toml_edit::{DocumentMut, value};
use windows::{
    Win32::{
        Foundation::{CloseHandle, HANDLE, WAIT_ABANDONED, WAIT_OBJECT_0},
        System::Threading::{CreateMutexW, ReleaseMutex, WaitForSingleObject},
    },
    core::HSTRING,
};

struct Guard(HANDLE);
impl Drop for Guard {
    fn drop(&mut self) {
        unsafe {
            let _ = ReleaseMutex(self.0);
            let _ = CloseHandle(self.0);
        }
    }
}
fn guard(path: &Path) -> Result<Guard> {
    let hash = path
        .to_string_lossy()
        .to_lowercase()
        .bytes()
        .fold(0x811c9dc5u32, |h, b| {
            (h ^ u32::from(b)).wrapping_mul(0x01000193)
        });
    let name = HSTRING::from(format!("Local\\rustyfiles-settings-{hash:08x}"));
    unsafe {
        let handle = CreateMutexW(None, false, &name)?;
        if matches!(
            WaitForSingleObject(handle, 1500),
            WAIT_OBJECT_0 | WAIT_ABANDONED
        ) {
            return Ok(Guard(handle));
        }
        let _ = CloseHandle(handle);
        anyhow::bail!("Rusty Files is saving settings. Try again.")
    }
}
fn write(path: &Path, text: &str) -> Result<()> {
    let tmp = path.with_extension(format!("tmp-{}", std::process::id()));
    let mut f = fs::File::create_new(&tmp)?;
    let result = (|| -> Result<()> {
        f.write_all(text.as_bytes())?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp, path)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    result
}

pub fn change(theme: &Path, restore: bool) -> Result<()> {
    let config = theme
        .parent()
        .and_then(Path::parent)
        .context("No Rusty Files profile")?;
    let backup = config.join("rustyicons-previous.toml");
    if restore && !backup.try_exists()? {
        return Ok(());
    }
    let path = config.join("settings.toml");
    let _guard = guard(&path)?;
    if !restore {
        ensure!(
            theme.join(".rustyicons").is_file() && theme.join("index.theme").is_file(),
            "Apply a pack first"
        );
        if super::shell::host_selected(theme) {
            return Ok(());
        }
    }
    let meta = fs::symlink_metadata(&path)
        .context("Open Rusty Files once to create its settings, then try again")?;
    ensure!(
        meta.is_file() && !meta.permissions().readonly(),
        "Settings must be a writable regular file"
    );
    let original = fs::read_to_string(&path)?;
    let mut doc = original.parse::<DocumentMut>()?;
    let keys = ["icon_theme", "icon_theme_pack"];
    if restore {
        let old = fs::read_to_string(&backup)?.parse::<DocumentMut>()?;
        ensure!(
            old.get("owner").and_then(|x| x.as_str()) == Some("RustyIcons"),
            "Unknown backup"
        );
        if doc.get("icon_theme").and_then(|x| x.as_str()) != Some("freedesktop")
            || doc.get("icon_theme_pack").and_then(|x| x.as_str()) != Some("RustyIcons")
        {
            // A later manual selection wins.
            fs::remove_file(backup)?;
            return Ok(());
        }
        for key in keys {
            doc.remove(key);
            if let Some(item) = old.get(key) {
                doc[key] = item.clone();
            }
        }
    } else {
        let mut old = DocumentMut::new();
        old["owner"] = value("RustyIcons");
        for key in keys {
            if let Some(item) = doc.get(key) {
                old[key] = value(item.as_str().context("Unexpected icon preference")?);
            }
        }
        if backup.try_exists()? {
            let prior = fs::read_to_string(&backup)?.parse::<DocumentMut>()?;
            ensure!(
                prior.get("owner").and_then(|x| x.as_str()) == Some("RustyIcons"),
                "Backup path already in use"
            );
        }
        write(&backup, &old.to_string())?;
        doc["icon_theme"] = value("freedesktop");
        doc["icon_theme_pack"] = value("RustyIcons");
    }
    let updated = doc.to_string();
    updated.parse::<DocumentMut>()?;
    ensure!(
        fs::read_to_string(&path)? == original,
        "Settings changed. Try again."
    );
    write(&path, &updated)?;
    if restore {
        fs::remove_file(backup)?;
    }
    Ok(())
}
