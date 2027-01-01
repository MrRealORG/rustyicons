#![windows_subsystem = "windows"]
mod catalog;
mod controls;
mod download;
mod format;
mod shell;
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};
use std::{env, fs, path::PathBuf, time::Duration};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    platform::windows::{WindowBuilderExtWindows, WindowExtWindows},
    window::WindowBuilder,
};
use windows::Win32::{
    Foundation::HWND,
    Graphics::Dwm::{
        DWMWA_SYSTEMBACKDROP_TYPE, DWMWA_USE_IMMERSIVE_DARK_MODE, DwmSetWindowAttribute,
    },
};
use wry::{WebContext, WebViewBuilder};

fn appearance(path: &PathBuf) -> Value {
    fs::read(path)
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .filter(|v| v["version"] == 1)
        .unwrap_or(json!({"theme":"dark","material":"glass"}))
}
fn configure(h: isize, v: &Value, attached: &mut bool) {
    let dark = v["theme"] != "light";
    let glass = v["material"] == "glass";
    if !glass && *attached {
        rf_glass::detach(h);
        *attached = false
    }
    let kind: i32 = match v["material"].as_str() {
        Some("mica") => 2,
        Some("acrylic") => 3,
        Some("mica_alt") => 4,
        _ => 1,
    };
    unsafe {
        for (attr, value) in [
            (DWMWA_USE_IMMERSIVE_DARK_MODE, dark as i32),
            (DWMWA_SYSTEMBACKDROP_TYPE, kind),
        ] {
            let _ = DwmSetWindowAttribute(HWND(h as _), attr, (&value as *const i32).cast(), 4);
        }
    }
    if glass {
        let x = |key: &str, d: f32| {
            v["glass"][key]
                .as_f64()
                .map(|n| n.clamp(0., 100.) as f32)
                .unwrap_or(d)
        };
        rf_glass::set_look(rf_glass::LookParams {
            frost: x("frost", 52.),
            tint: x("tint", 50.),
            refraction: x("refraction", 67.),
            saturation: x("saturation", 62.),
        });
        if *attached {
            rf_glass::set_dark(h, dark)
        } else {
            *attached = rf_glass::attach(h, dark)
        }
    }
}
fn main() {
    if let Err(e) = run() {
        use windows::{
            Win32::UI::WindowsAndMessaging::{MB_ICONERROR, MessageBoxW},
            core::HSTRING,
        };
        if !env::args().any(|a| matches!(a.as_str(), "--uninstall" | "--controls")) {
            unsafe {
                let _ = MessageBoxW(
                    None,
                    &HSTRING::from(format!("{e:#}")),
                    &HSTRING::from("Rusty Icons"),
                    MB_ICONERROR,
                );
            }
        }
        std::process::exit(1)
    }
}
const ICON_RGBA: &[u8; 64 * 64 * 4] = include_bytes!(concat!(env!("OUT_DIR"), "/icon.rgba"));

fn app_icon() -> Option<tao::window::Icon> {
    tao::window::Icon::from_rgba(ICON_RGBA.to_vec(), 64, 64).ok()
}

// Tao forwards dragging and resizing to Windows, keeping edge snapping and DPI handling.
fn frame_action(window: &tao::window::Window, action: &str) {
    use tao::window::ResizeDirection::*;
    match action {
        "minimize" => window.set_minimized(true),
        "maximize" => window.set_maximized(!window.is_maximized()),
        "move" => {
            let _ = window.drag_window();
        }
        _ if window.is_maximized() => (),
        edge => {
            let direction = match edge {
                "n" => North,
                "s" => South,
                "w" => West,
                "e" => East,
                "nw" => NorthWest,
                "ne" => NorthEast,
                "sw" => SouthWest,
                "se" => SouthEast,
                _ => return,
            };
            let _ = window.drag_resize_window(direction);
        }
    }
}

// Ask Windows for the default HTTPS handler even when Explorer is not the shell.
// Callers construct the URL from fixed store hosts and numeric pack IDs.
fn open_store(url: &str) -> Result<()> {
    use windows::{
        Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
        core::{HSTRING, w},
    };
    let result = unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            &HSTRING::from(url),
            None,
            None,
            SW_SHOWNORMAL,
        )
    };
    let code = result.0 as isize;
    ensure!(
        code > 32,
        "Windows could not open the store link (code {code})"
    );
    Ok(())
}

fn change_icons(
    root: &std::path::Path,
    theme: &std::path::Path,
    packs: &std::path::Path,
    picked: &[PathBuf],
    msg: &Value,
) -> Result<String> {
    let mut drives = serde_json::from_value::<Vec<char>>(msg["drives"].clone()).unwrap_or_default();
    ensure!(
        drives.len() <= 26 && drives.iter().all(char::is_ascii_uppercase),
        "Invalid drive selection"
    );
    drives.sort_unstable();
    drives.dedup();
    match msg["op"].as_str() {
        Some("refresh-icons") => shell::refresh_icons(root, theme),
        Some("apply") => shell::apply(root, theme, &msg["data"], picked, &drives),
        Some("undo") => {
            shell::undo(root)?;
            if theme.join(".rustyicons").is_file() {
                shell::remove_generated(theme, true)?
            }
            Ok("Restored Explorer icons. Select Windows in Rusty Files.".into())
        }
        Some("install") => {
            let id = msg["data"]["id"]
                .as_str()
                .context("Missing pack ID")?
                .parse::<u64>()?;

            let png = &msg["data"]["images"];
            let enabled = msg["data"]["enabled"].as_array().context("Select icons")?;
            // One-off fallback art must not become part of the saved community pack.
            let mut subset = png.clone();
            if let Some(extras) = msg["data"]["extras"].as_object() {
                let dest = subset.as_object_mut().context("Expected icons")?;
                for (name, value) in extras {
                    dest.entry(name.clone()).or_insert_with(|| value.clone());
                }
            }
            subset
                .as_object_mut()
                .context("Expected icons")?
                .retain(|key, _| enabled.iter().any(|n| n.as_str() == Some(key.as_str())));
            let note = shell::apply(root, theme, &subset, picked, &drives)?;
            let temp = packs.join(format!("{id}.tmp"));
            let saved = json!({"png":png,"files":msg["data"]["files"].as_u64(),"revision":msg["data"]["revision"].as_str()});
            fs::write(&temp, serde_json::to_vec(&saved)?)?;
            fs::rename(temp, packs.join(format!("{id}.json")))?;

            Ok(note)
        }
        _ => anyhow::bail!("Unknown operation"),
    }
}

fn run() -> Result<()> {
    let root = PathBuf::from(env::var_os("LOCALAPPDATA").unwrap()).join("RustyIcons");
    let config = env::var_os("RUSTYFILES_CONFIG_DIR")
        .filter(|p| !p.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            env::current_exe()
                .ok()?
                .ancestors()
                .nth(3)
                .filter(|dir| dir.ends_with("addons"))?
                .parent()
                .map(PathBuf::from)
        })
        .unwrap_or_else(|| PathBuf::from(env::var_os("APPDATA").unwrap()).join("rustyfiles"));
    let theme = config.join("icon-themes/RustyIcons");
    fs::create_dir_all(&root)?;
    let library = root.join("library.json");
    let lockfile = root.join("change.lock");
    let lock = move || -> Result<fs::File> {
        let f = fs::File::create(&lockfile)?;
        f.try_lock()?;
        Ok(f)
    };
    let stop = root.join("close.request");
    if env::args().any(|s| s == "--uninstall" || s == "--restore") {
        if env::args().any(|s| s == "--uninstall") {
            fs::write(&stop, b"close")?;
            let session = fs::File::open(root.join("session.lock"));
            if let Ok(session) = session {
                for _ in 0..200 {
                    if session.try_lock().is_ok() {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(100));
                }
            }
            let _ = fs::remove_file(&stop);
        }
        let _guard = lock()?;
        shell::undo(&root)?;
        if theme.join(".rustyicons").is_file() {
            shell::remove_generated(&theme, true)?
        }
        return Ok(());
    }
    let look = env::var_os("RUSTYFILES_LOOK")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            env::current_exe()
                .unwrap()
                .ancestors()
                .nth(3)
                .unwrap_or(&root)
                .join("look.json")
        });
    if env::args().nth(1).as_deref() == Some("--controls") {
        return controls::open(root, look).map_err(anyhow::Error::msg);
    }
    let instance = fs::File::create(root.join("session.lock"))?;
    instance
        .try_lock()
        .context("Rusty Icons is already open. Switch to its window using Alt+Tab.")?;
    let _ = fs::remove_file(&stop);
    let events = EventLoopBuilder::<String>::with_user_event().build();
    // A hidden or idle WebView may have no redraws. Wake the host explicitly.
    let ticker = events.create_proxy();
    let change = root.join("change.lock");
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(Duration::from_millis(500));
            if stop.exists() {
                let _ = ticker.send_event("close".into());
                // Leave time for normal window teardown. If the UI loop has stopped
                // responding, exit this process only after the last disk edit is done.
                std::thread::sleep(Duration::from_secs(3));
                if let Ok(f) = fs::OpenOptions::new()
                    .create(true)
                    .write(true)
                    .truncate(false)
                    .open(&change)
                {
                    if f.lock().is_ok() {
                        std::process::exit(0)
                    }
                }
            }
            if ticker.send_event("tick".into()).is_err() {
                break;
            }
        }
    });
    let updates = events.create_proxy();
    let cache = root.join("catalog.json");
    let mut refreshing = false;
    let mut transferring = false;
    let mut editing: Option<std::thread::JoinHandle<(bool, Result<String>)>> = None;
    let mut queued_save = None;
    let mut picked = shell::picked(&root);
    let mut picker: Option<std::process::Child> = None;
    let selection = root.join("selection.json");
    let packs = root.join("packs");
    fs::create_dir_all(&packs)?;
    let (tx, rx) = std::sync::mpsc::channel::<Result<Value>>();
    let proxy = events.create_proxy();
    let size = events
        .primary_monitor()
        .map(|m| m.size().to_logical::<f64>(m.scale_factor()))
        .unwrap_or(LogicalSize::new(1280., 900.));
    let width = (size.width - 64.).clamp(420., 924.);
    let height = (size.height - 120.).clamp(360., 704.);
    let window = WindowBuilder::new()
        .with_window_icon(app_icon())
        .with_decorations(false)
        .with_undecorated_shadow(true)
        .with_title("Rusty Icons")
        .with_transparent(true)
        .with_no_redirection_bitmap(true)
        .with_inner_size(LogicalSize::new(width, height))
        .with_min_inner_size(LogicalSize::new(width.min(580.), height.min(420.)))
        .build(&events)?;
    let hwnd = window.hwnd();
    let mut context = WebContext::new(Some(root.join("webview")));
    let html = include_str!("../index.html")
        .replace("<!--LOGO-->", include_str!("../logo.svg"))
        .replace("/*ASSETS*/", include_str!("../assets.js"))
        .replace("/*ZIP*/", include_str!("../jszip.min.js"))
        .replace("/*APP*/", include_str!("../app.js"));
    let web = WebViewBuilder::new_with_web_context(&mut context)
        .with_html(html)
        .with_transparent(true)
        .with_navigation_handler(|u| u == "about:blank" || u.starts_with("data:text/html"))
        .with_ipc_handler(move |r| {
            let _ = proxy.send_event(r.body().clone());
        })
        .build(&window).context("Cannot open the icon gallery. Check that Microsoft Edge WebView2 Runtime is installed and that WebView2Loader.dll is beside rustyicons.exe.")?;
    let mut attached = false;
    let mut old = appearance(&look);
    configure(hwnd, &old, &mut attached);
    let mut status = None;
    let mut maximized = false;

    events.run(move |event, _, flow| {
        let _keep = (&window, &instance);
        *flow = ControlFlow::Wait;
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                if let Some(writer) = editing.take() {
                    let _ = writer.join();
                }
                if let Some(mut child) = picker.take() {
                    let _ = child.kill();
                    let _ = child.wait();
                }
                rf_glass::detach(hwnd);
                *flow = ControlFlow::Exit
            }
            Event::UserEvent(s) if s == "close" => {
                if let Some(writer) = editing.take() {
                    let _ = writer.join();
                }
                if let Some(mut child) = picker.take() {
                    let _ = child.kill();
                    let _ = child.wait();
                }
                rf_glass::detach(hwnd);
                *flow = ControlFlow::Exit;
            }
            Event::UserEvent(s) if s.starts_with("frame:") => {
                frame_action(&window, &s[6..]);
            }
            Event::WindowEvent {
                event: WindowEvent::Resized(_),
                ..
            } => {
                let current = window.is_maximized();
                if maximized != current {
                    maximized = current;
                    let _ = web.evaluate_script(&format!("window.frameState?.({current})"));
                }
            }
            Event::UserEvent(s) if s == "tick" => {
                if let Some(child) = picker.as_mut() {
                    if let Ok(Some(exit)) = child.try_wait() {
                        picker = None;
                        let result = if exit.success() {
                            fs::read(&selection)
                                .ok()
                                .and_then(|bytes| {
                                    serde_json::from_slice::<Vec<String>>(&bytes).ok()
                                })
                                .filter(|v| {
                                    v.iter().all(|k| download::ALLOWED.contains(&k.as_str()))
                                })
                                .map_or(Value::Null, |v| json!(v))
                        } else {
                            json!(false)
                        };
                        let _ = web.evaluate_script(&format!("finishPicker({result})"));
                    }
                }
                let v = appearance(&look);
                if v != old {
                    configure(hwnd, &v, &mut attached);
                    old = v;
                    status = None
                }
                let running = rf_glass::state(hwnd) == rf_glass::GlassState::Running;
                if status != Some(running) {
                    let _ = web.evaluate_script(&format!("window.setLook?.({old},{running})"));
                    status = Some(running)
                }
            }
            Event::UserEvent(s) if s == "catalog-complete" || s == "catalog-error" => {
                refreshing = false;
                if s == "catalog-complete" {
                    if let Ok(bytes) = fs::read(&cache) {
                        if let Ok(data) = serde_json::from_slice::<Value>(&bytes) {
                            let _ = web.evaluate_script(&format!("acceptCatalog({data},true)"));
                            return;
                        }
                    }
                }
                let _ = web.evaluate_script("acceptCatalog(null,true)");
            }
            Event::UserEvent(s) if s == "icons-finished" => {
                if let Some(worker) = editing.take() {
                    let (undo, result) = worker
                        .join()
                        .unwrap_or_else(|_| (false, Err(anyhow::anyhow!("Icon writer stopped"))));
                    let ok = result.is_ok();
                    if undo && ok {
                        picked.clear();
                    }
                    let note = result.unwrap_or_else(|e| {
                        format!("Could not finish: {e}. Use Restore for partial changes.")
                    });
                    let _ = web.evaluate_script(&format!("feedback({},{ok})", json!(note)));
                    if let Some(save) = queued_save.take() {
                        let _ = updates.send_event(save);
                    }
                }
            }
            Event::UserEvent(s) if s.starts_with("drives:")=>{
                if let Ok(letters)=serde_json::from_str::<Vec<char>>(&s[7..]) {
                    let _=web.evaluate_script(&format!("driveStatus({})",json!(letters)));
                }
            }
            Event::UserEvent(s) if s == "pack-ready" => {
                transferring = false;
                if let Ok(outcome) = rx.try_recv() {
                    match outcome {
                        Ok(data) => {
                            let _ = web.evaluate_script(&format!("receivePack({data})"));
                        }
                        Err(err) => {
                            let _ = web
                                .evaluate_script(&format!("packError({})", json!(err.to_string())));
                        }
                    }
                }
            }
            Event::UserEvent(s) => {
                if s.len() < 100
                    && serde_json::from_str::<Value>(&s).is_ok_and(|msg| msg["op"] == "refresh")
                {
                    if !refreshing {
                        refreshing = true;
                        let updates = updates.clone();
                        let cache = cache.clone();
                        std::thread::spawn(move || {
                            let ok = catalog::refresh(&cache).is_ok();
                            let _ = updates.send_event(if ok {
                                "catalog-complete".into()
                            } else {
                                "catalog-error".into()
                            });
                        });
                    }
                    return;
                }

                let mut run = || -> Result<String> {
                    ensure!(s.len() < 48_000_000, "Library limit reached");
                    let msg: Value = serde_json::from_str(&s)?;
                    match msg["op"].as_str() {
                        Some("drives") => {
                            let events=updates.clone();
                            std::thread::spawn(move || {let _=events.send_event(format!("drives:{}",json!(shell::fixed_drives())));});
                            Ok(String::new())
                        }
                        Some("folders") => {
                            if msg["data"] == "clear" {
                                picked.clear();
                            } else if msg["data"] == "pick" {
                                if let Some(paths) = shell::pick_dirs(hwnd)? {
                                    picked = paths;
                                }
                            }
                            web.evaluate_script(&format!(
                                "folderStatus({},{})",
                                json!(picked),
                                shell::host_selected(&theme)
                            ))?;
                            Ok(String::new())
                        }
                        Some("controls") => {
                            if picker.is_none() {
                                let mask = msg["data"]["mask"].as_u64().unwrap_or_default();
                                let mode = if msg["data"]["mode"] == "guide" {
                                    "guide"
                                } else {
                                    "icons"
                                };
                                if selection.exists() {
                                    fs::remove_file(&selection)?;
                                }
                                picker = std::process::Command::new(env::current_exe()?)
                                    .env("RUSTYFILES_LOOK", &look)
                                    .arg("--controls")
                                    .arg(mask.to_string())
                                    .arg(mode)
                                    .spawn()
                                    .ok();
                                if picker.is_none() {
                                    web.evaluate_script("finishPicker(false)")?;
                                }
                            }
                            Ok(String::new())
                        }
                        Some("download") => {
                            let id = msg["data"]
                                .as_str()
                                .context("Invalid pack")?
                                .parse::<u64>()?;
                            if !transferring {
                                transferring = true;
                                let events = updates.clone();
                                let tx = tx.clone();
                                let path = packs.join(format!("{id}.json"));
                                let revision=msg["revision"].clone();
                                std::thread::spawn(move || {
                                    let result = std::panic::catch_unwind(|| {
                                        if let Some(data) = fs::read(path).ok().and_then(|bytes| {
                                            serde_json::from_slice::<Value>(&bytes).ok()
                                        }) {
                                            if data["png"].is_object() {
                                                if data["revision"]==revision {return Ok(json!({"id":id.to_string(),"png":data["png"],"files":data["files"]}));}
                                            }else if data.as_object().is_some_and(|o| !o.is_empty() && o.values().all(Value::is_string)) {
                                                return Ok(json!({"id":id.to_string(),"png":data}));
                                            }
                                        }
                                        download::fetch(id)
                                    })
                                    .unwrap_or_else(|_| {
                                        Err(anyhow::anyhow!("Could not decode the pack."))
                                    });
                                    let _ = tx.send(result);
                                    let _ = events.send_event("pack-ready".to_owned());
                                });
                            }
                            Ok(String::new())
                        }
                        Some("install" | "apply" | "undo" | "refresh-icons") => {
                            if editing.is_some() {
                                return Ok(String::new());
                            }
                            let guard = lock()?;
                            let events = updates.clone();
                            let (root, theme, picked, packs) =
                                (root.clone(), theme.clone(), picked.clone(), packs.clone());
                            // Keep the WebView moving during rasterization and synchronous shell writes.
                            editing = Some(
                                std::thread::Builder::new()
                                    .name("icon-writer".into())
                                    .spawn(move || {
                                        let undo = msg["op"] == "undo";
                                        use windows::Win32::System::Com::{
                                            COINIT_APARTMENTTHREADED, CoInitializeEx,
                                            CoUninitialize,
                                        };
                                        let com = unsafe {
                                            CoInitializeEx(None, COINIT_APARTMENTTHREADED)
                                        };
                                        let result = std::panic::catch_unwind(|| {
                                            com.ok()?;
                                            change_icons(&root, &theme, &packs, &picked, &msg)
                                        })
                                        .unwrap_or_else(|_| {
                                            Err(anyhow::anyhow!("Could not process the icons"))
                                        });
                                        if com.is_ok() {
                                            unsafe { CoUninitialize() };
                                        }
                                        drop(guard);
                                        let _ = events.send_event("icons-finished".into());
                                        (undo, result)
                                    })?,
                            );
                            Ok(String::new())
                        }
                        Some("store") => {
                            let id = msg["data"]["id"].as_str().unwrap_or("").parse::<u64>()?;
                            let host = match msg["data"]["host"].as_str() {
                                Some("kde") => "store.kde.org",
                                Some("pling") => "www.pling.com",
                                _ => "www.gnome-look.org",
                            };
                            open_store(&format!("https://{host}/p/{id}/"))?;
                            Ok(String::new())
                        }
                        Some("rendered") => {
                            if env::var_os("RUSTYICONS_SMOKE").is_some() {
                                window.set_title(if msg["data"] == "light" {
                                    "Rusty Icons - light"
                                } else {
                                    "Rusty Icons - dark"
                                });
                            }
                            Ok(String::new())
                        }
                        Some("ready") => {
                            if env::var_os("RUSTYICONS_SMOKE").is_some() {
                                window.set_title("Rusty Icons - loading catalog");
                            }
                            let data: Value = fs::read(&cache)
                                .ok()
                                .and_then(|b| serde_json::from_slice(&b).ok())
                                .unwrap_or_else(|| {
                                    serde_json::from_str(include_str!("../catalog.json")).unwrap()
                                });
                            web.evaluate_script(&format!("acceptCatalog({data},false)"))?;

                            let state: Value = fs::read(&library)
                                .ok()
                                .and_then(|b| serde_json::from_slice(&b).ok())
                                .unwrap_or(Value::Null);
                            web.evaluate_script(&format!(
                                "loadState({state});setLook({old},{})",
                                status.unwrap_or(false)
                            ))?;
                            Ok(String::new())
                        }
                        Some("save") => {
                            if editing.is_some() {
                                queued_save = Some(s.clone());
                                return Ok(String::new());
                            }
                            let temp = root.join("library.tmp");
                            let _guard = lock()?;
                            fs::write(&temp, msg["data"].to_string())?;
                            fs::rename(temp, &library)?;
                            Ok(String::new())
                        }
                        Some("browse") => {
                            open_store("https://www.gnome-look.org/browse?cat=132&ord=latest")?;
                            Ok(String::new())
                        }
                        _ => Ok(String::new()),
                    }
                };
                let result = run();
                let ok = result.is_ok();
                let note = result.unwrap_or_else(|e| {
                    format!("Could not finish: {e}. Use Restore for partial changes.")
                });
                if !note.is_empty() {
                    let _ = web.evaluate_script(&format!("feedback({},{ok})", json!(note)));
                }
            }
            _ => (),
        }
    });
}
