pub fn ini(old: &[u8], icon: &str) -> Option<Vec<u8>> {
    let mut text = if old.starts_with(&[255, 254]) && old.len() % 2 == 0 {
        String::from_utf16(
            &old[2..]
                .chunks_exact(2)
                .map(|c| u16::from_le_bytes([c[0], c[1]]))
                .collect::<Vec<_>>(),
        )
        .ok()?
    } else if old.is_ascii() && !old.contains(&0) {
        String::from_utf8(old.to_vec()).ok()?
    } else {
        return None;
    };
    let mut found = false;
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
        let i = text.to_ascii_lowercase().find("[.shellclassinfo]")? + 17;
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
pub fn ico(png: &[u8]) -> Vec<u8> {
    let mut data = vec![0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 32, 0];
    data.extend((png.len() as u32).to_le_bytes());
    data.extend(22u32.to_le_bytes());
    data.extend(png);
    data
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
    assert_eq!(&ico(b"abc")[22..], b"abc");
    assert!(ini(&[200], "").is_none())
}
