// Generate the taskbar, file and picker icons from the title bar artwork.
use std::{env, fs, path::PathBuf};

fn main() {
    println!("cargo:rerun-if-changed=logo.svg");
    println!("cargo:rerun-if-changed=build.rs");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let tree = resvg::usvg::Tree::from_data(
        include_bytes!("logo.svg"),
        &Default::default(),
        &Default::default(),
    )
    .unwrap();
    let sizes = [16u32, 20, 24, 32, 40, 48, 64, 96, 128, 256];
    let mut ico = vec![0, 0, 1, 0, sizes.len() as u8, 0];
    let mut images = Vec::new();
    for size in sizes {
        let mut pix = tiny_skia::Pixmap::new(size, size).unwrap();
        let scale = size as f32 / tree.size().width();
        resvg::render(
            &tree,
            tiny_skia::Transform::from_scale(scale, scale),
            &mut pix.as_mut(),
        );
        let png = pix.encode_png().unwrap();
        if size == 64 {
            fs::write(out.join("icon.rgba"), pix.take_demultiplied()).unwrap();
        }
        // A zero dimension in the ICO directory denotes 256 pixels.
        let offset = 6 + 16 * sizes.len() + images.len();
        ico.extend([size as u8, size as u8, 0, 0, 1, 0, 32, 0]);
        ico.extend((png.len() as u32).to_le_bytes());
        ico.extend((offset as u32).to_le_bytes());
        images.extend(png);
    }
    ico.extend(images);
    let icon = out.join("rustyicons.ico");
    fs::write(&icon, ico).unwrap();
    let rc = out.join("icon.rc");
    fs::write(
        &rc,
        format!(
            "1 ICON \"{}\"\n",
            icon.display().to_string().replace('\\', "/")
        ),
    )
    .unwrap();
    embed_resource::compile_for(&rc, ["rustyicons"], embed_resource::NONE)
        .manifest_optional()
        .expect("embed the Windows icon");
}
