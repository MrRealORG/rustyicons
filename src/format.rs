pub fn ini(old: &[u8], icon: &str) -> Option<Vec<u8>> {
    let mut text = if old.starts_with(&[255, 254]) && old.len() % 2 == 0 {
        String::from_utf16(
            &old[2..]
                .chunks_exact(2)
                .map(|c| u16::from_le_bytes([c[0], c[1]]))
                .collect::<Vec<_>>(),
        )
        .ok()?
    } else if !old.contains(&0) {
        std::str::from_utf8(old)
            .ok()?
            .trim_start_matches('\u{feff}')
            .to_string()
    } else {
        return None;
    };
    let mut found = false;
    if icon.contains(['\r', '\n', '\0']) {
        return None;
    }
    let mut inside = false;
    text = text
        .lines()
        .filter(|line| {
            let s = line.trim();
            if s.starts_with('[') {
                inside = s.eq_ignore_ascii_case("[.ShellClassInfo]");
                found |= inside
            }
            !(inside
                && s.split_once('=').is_some_and(|(k, _)| {
                    matches!(
                        k.trim().to_ascii_lowercase().as_str(),
                        "iconresource" | "iconfile" | "iconindex"
                    )
                }))
        })
        .collect::<Vec<_>>()
        .join("\r\n");
    let value = format!("IconResource={icon},0");
    if found {
        let mut i = 0;
        for line in text.split("\r\n") {
            i += line.len();
            if line.trim().eq_ignore_ascii_case("[.shellclassinfo]") {
                break;
            }
            i += 2;
        }
        text.insert_str(i, &format!("\r\n{value}"))
    } else {
        text.push_str(&format!("\r\n[.ShellClassInfo]\r\n{value}"))
    }
    Some(
        format!("\u{feff}{text}\r\n")
            .encode_utf16()
            .flat_map(u16::to_le_bytes)
            .collect(),
    )
}
// Explorer requests small images in Details and navigation views. Keep the original
// 256px image for large views and downsample with alpha-weighted box filtering.
pub fn ico(png_bytes: &[u8]) -> anyhow::Result<Vec<u8>> {
    use anyhow::ensure;
    use std::io::Cursor;
    let mut reader = png::Decoder::new(Cursor::new(png_bytes)).read_info()?;
    ensure!(
        reader.info().width == 256 && reader.info().height == 256,
        "Expected 256px PNG"
    );
    let mut pixels = vec![0; 256 * 256 * 4];
    let info = reader.next_frame(&mut pixels)?;
    ensure!(
        info.bit_depth == png::BitDepth::Eight
            && matches!(info.color_type, png::ColorType::Rgb | png::ColorType::Rgba),
        "Unsupported PNG format"
    );
    let stride = info.color_type.samples();
    let sizes = [16usize, 32, 48, 64, 128, 256];
    let mut header = vec![0, 0, 1, 0, sizes.len() as u8, 0];
    let mut body = Vec::new();
    for n in sizes {
        let mut bytes = Vec::new();
        if n == 256 {
            bytes.extend_from_slice(png_bytes);
        } else {
            let mut out = Vec::with_capacity(n * n * 4);
            for y in 0..n {
                for x in 0..n {
                    let mut rgb = [0u32; 3];
                    let mut alpha = 0;
                    let mut count = 0;
                    for j in y * 256 / n..(y + 1) * 256 / n {
                        for i in x * 256 / n..(x + 1) * 256 / n {
                            let p = (j * 256 + i) * stride;
                            let a = if stride == 4 {
                                pixels[p + 3] as u32
                            } else {
                                255
                            };
                            for c in 0..3 {
                                rgb[c] += pixels[p + c] as u32 * a;
                            }
                            alpha += a;
                            count += 1;
                        }
                    }
                    out.extend(rgb.map(|c| (c / alpha.max(1)) as u8));
                    out.push((alpha / count) as u8);
                }
            }
            let mut enc = png::Encoder::new(&mut bytes, n as u32, n as u32);
            enc.set_color(png::ColorType::Rgba);
            enc.set_depth(png::BitDepth::Eight);
            enc.set_compression(png::Compression::Fast);
            enc.write_header()?.write_image_data(&out)?;
        }
        header.extend([n as u8, n as u8, 0, 0, 1, 0, 32, 0]);
        header.extend((bytes.len() as u32).to_le_bytes());
        header.extend(((6 + 16 * sizes.len() + body.len()) as u32).to_le_bytes());
        body.extend(bytes);
    }
    header.extend(body);
    Ok(header)
}

// Rusty Files asks for exact MIME names, even for a generic archive or code slot.
pub fn icon_names(slot: &str) -> impl Iterator<Item = &str> {
    let aliases: &[&str] = match slot {
        "package-x-generic" => &[
            "application-zip",
            "application-x-rar",
            "application-x-7z-compressed",
            "application-x-tar",
            "application-x-compressed-tar",
            "application-x-xz-compressed-tar",
            "application-x-bzip-compressed-tar",
            "application-zstd",
        ],
        "text-x-source" => &[
            "text-x-python",
            "text-x-rust",
            "text-x-javascript",
            "text-html",
            "text-css",
            "text-xml",
            "application-json",
            "application-x-shellscript",
        ],
        "folder" => &["inode-directory", "directory"],
        "user-home" => &["folder-home"],
        "user-desktop" => &["folder-desktop"],
        "network-workgroup" => &["folder-network", "folder-remote"],
        "drive-harddisk" => &["drive-harddisk-system"],
        "drive-removable-media" => &["drive-harddisk-usb"],
        "drive-optical" => &["drive-cdrom"],
        "folder-videos" => &["folder-video"],
        _ => &[],
    };
    std::iter::once(slot).chain(aliases.iter().copied())
}

#[test]
fn file_aliases() {
    assert!(icon_names("package-x-generic").any(|k| k == "application-zip"));
    assert!(icon_names("text-x-source").any(|k| k == "text-x-rust"));
    assert_eq!(icon_names("folder-downloads").count(), 1);
}

#[test]
fn multi_size_icon() {
    let mut data = vec![];
    {
        let mut enc = png::Encoder::new(&mut data, 256, 256);
        enc.set_color(png::ColorType::Rgba);
        enc.write_header()
            .unwrap()
            .write_image_data(&vec![123; 256 * 256 * 4])
            .unwrap();
    }
    let out = ico(&data).unwrap();
    assert_eq!(out[4], 6);
    for (i, n) in [16, 32, 48, 64, 128, 256].iter().enumerate() {
        let entry = &out[6 + i * 16..];
        let offset = u32::from_le_bytes(entry[12..16].try_into().unwrap()) as usize;
        let length = u32::from_le_bytes(entry[8..12].try_into().unwrap()) as usize;
        let reader = png::Decoder::new(std::io::Cursor::new(&out[offset..offset + length]))
            .read_info()
            .unwrap();
        assert_eq!(reader.info().width, *n);
    }
    assert!(ico(b"invalid").is_err());
}
#[test]
fn preserves_sections() {
    let a = ini(
        b"[.ShellClassInfo]\r\nIconResource=old,1\r\nInfoTip=yes\r\n[Other]\r\nIconFile=x",
        "new",
    )
    .unwrap();
    let b = ini(&a, "new").unwrap();
    assert_eq!(a, b);
    let s = String::from_utf16(
        &b.chunks_exact(2)
            .map(|x| u16::from_le_bytes([x[0], x[1]]))
            .collect::<Vec<_>>(),
    )
    .unwrap();
    assert!(s.contains("[.ShellClassInfo]\r\nIconResource=new,0\r\nInfoTip=yes"));
    assert!(s.contains("IconFile=x"));
    assert!(!s.contains("old"));
}
#[test]
fn offsets() {
    assert!(ini("\u{feff}[.ShellClassInfo]\nInfoTip=café".as_bytes(), "x").is_some());
    assert!(ini(&[200], "").is_none())
}
