// rust-glass owns its winit loop. Keep it separate from the gallery's Tao loop.
use crate::download::ALLOWED;
use rust_glass::{context::HostCommand, prelude::*};
use std::{
    path::PathBuf,
    time::{Duration, Instant},
};
const LABELS: [&str; ALLOWED.len()] = [
    "Folder",
    "Downloads",
    "Documents",
    "Pictures",
    "Music",
    "Videos",
    "Home",
    "Desktop",
    "This PC",
    "Hard drive",
    "Empty bin",
    "Full bin",
    "Server",
    "Network",
    "Disc",
    "Removable",
    "PDF",
    "Text",
    "Image",
    "Video",
    "Audio",
    "Program",
    "Archives",
    "Documents (Office)",
    "Spreadsheets",
    "Presentations",
    "Source code",
    "Disk images",
];
struct Controls {
    on: [bool; ALLOWED.len()],
    tab: usize,
    look: PathBuf,
    out: PathBuf,
    next: Instant,
    stop: PathBuf,
}
impl App for Controls {
    fn update(&mut self, ctx: &mut Context, _: &FrameInfo) {
        if Instant::now() >= self.next {
            if self.stop.exists() {
                ctx.host_commands.push(HostCommand::Close);
                return;
            }
            let v = crate::appearance(&self.look);
            ctx.theme.dark = v["theme"] != "light";
            let color = v["accent"]
                .as_str()
                .unwrap_or("#648fff")
                .trim_start_matches('#');
            ctx.theme.accent = Color::hex(
                u32::from_str_radix(color.get(..6).unwrap_or("648fff"), 16).unwrap_or(0x648fff),
            );
            self.next = Instant::now() + Duration::from_millis(500);
        }
        ctx.request_repaint_after(Duration::from_millis(500));
        let screen = ctx.screen;
        let (a, b) = if ctx.theme.dark {
            (0x111822, 0x183964)
        } else {
            (0xe0efff, 0xdae6ff)
        };
        ctx.background().gradient(
            screen.expand(40.),
            0.,
            Color::hex(a),
            Color::hex(b),
            vec2(0.7, 0.6),
        );
        Panel::new("controls", screen.shrink(14.))
            .padding(20.)
            .show(ctx, |ui| {
                ui.segmented(&mut self.tab, &["Choose icons", "Quick guide"]);
                if self.tab == 1 {
                    guide(ui, screen.height());
                } else {
                    self.choose(ui, screen.height());
                }
            });
    }
}

fn guide(ui: &mut Ui, height: f32) {
    let steps = [
        (
            "1   Find a pack",
            "Search by name or creator. Click a heart to keep a favorite.",
        ),
        (
            "2   Choose icons",
            "Pick items in All icons. To include other Explorer folders, enable Folder and use Folders → Choose folders.",
        ),
        (
            "3   Apply",
            "Apply a pack. Under Appearance → File and folder icons, choose RustyIcons. If cached, switch to Windows and back.",
        ),
        (
            "4   Restore",
            "Restore undoes Explorer changes. Choose Windows in Rusty Files to return to the default.",
        ),
    ];
    ScrollArea::new()
        .height((height - 170.).max(90.))
        .show(ui, |ui| {
            for (title, body) in steps {
                ui.card(|ui| {
                    ui.strong(title);
                    ui.label(body);
                });
            }
        });
    if ui.prominent_button("Done").clicked() {
        ui.ctx.host_commands.push(HostCommand::Close);
    }
}

impl Controls {
    fn choose(&mut self, ui: &mut Ui, height: f32) {
        ui.horizontal(|ui| {
            if ui.button("All").clicked() {
                self.on.fill(true)
            }
            if ui.button("Folders only").clicked() {
                self.on = std::array::from_fn(|i| i < 8)
            }
            if ui.button("Clear").clicked() {
                self.on.fill(false)
            }
        });
        ui.secondary("Unchecked items return to their previous settings on the next Apply.");
        ScrollArea::new()
            .height((height - 255.).max(90.))
            .show(ui, |ui| {
                for i in (0..LABELS.len()).step_by(2) {
                    ui.grid(2, 12., |ui, j| {
                        ui.checkbox(&mut self.on[i + j], LABELS[i + j]);
                    });
                }
            });
        ui.horizontal_right(|ui| {
            if ui.button("Cancel").clicked() {
                ui.ctx.host_commands.push(HostCommand::Close)
            }
            let count = self.on.iter().filter(|&&b| b).count();
            let label = if count == 1 {
                "Use 1 icon".to_owned()
            } else {
                format!("Use {count} icons")
            };
            if count > 0 && ui.prominent_button(&label).clicked() {
                let disabled: Vec<_> = ALLOWED
                    .iter()
                    .enumerate()
                    .filter_map(|(i, key)| (!self.on[i]).then_some(*key))
                    .collect();
                if std::fs::write(&self.out, serde_json::to_vec(&disabled).unwrap()).is_err() {
                    std::process::exit(1);
                }
                ui.ctx.host_commands.push(HostCommand::Close);
            }
        });
    }
}
pub fn open(root: PathBuf, look: PathBuf) -> Result<(), String> {
    let mask = std::env::args()
        .nth(2)
        .and_then(|v| v.parse::<u32>().ok())
        .unwrap_or_default();
    let tab = usize::from(std::env::args().nth(3).as_deref() == Some("guide"));
    run(
        Options {
            title: "Rusty Icons".into(),
            size: (548., 640.),
            icon: Some(rust_glass::WindowIcon {
                width: 64,
                height: 64,
                rgba: crate::ICON_RGBA.to_vec(),
            }),
            min_size: Some((390., 410.)),
            ..Default::default()
        },
        Controls {
            on: std::array::from_fn(|i| mask & (1 << i) == 0),
            tab,
            look,
            out: root.join("selection.json"),
            next: Instant::now(),
            stop: root.join("close.request"),
        },
    )
}
