// OCS category 132 is shared by GNOME Look, KDE Store and Pling.
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use std::{collections::BTreeMap, path::Path, process::Command};

fn parse(xml: &str, items: &mut BTreeMap<String, Vec<String>>) -> Result<usize> {
    let doc = roxmltree::Document::parse(xml)?;
    let root = doc.root_element();
    let meta = root
        .children()
        .find(|n| n.has_tag_name("meta"))
        .context("No metadata")?;
    let field = |name: &str| {
        meta.children()
            .find(|n| n.has_tag_name(name))
            .and_then(|n| n.text())
            .unwrap_or("")
    };
    ensure!(field("statuscode") == "100", "Catalog request failed");
    let count = field("totalitems").parse::<usize>()?;
    ensure!((1..=10000).contains(&count), "Unexpected catalog size");
    for node in root.descendants().filter(|n| n.has_tag_name("content")) {
        let mut row = Vec::new();
        for key in [
            "id",
            "name",
            "personid",
            "downloads",
            "score",
            "comments",
            "changed",
            "previewpic1",
            "tags",
            "downloadname1",
        ] {
            let value = node
                .children()
                .find(|n| n.has_tag_name(key))
                .and_then(|n| n.text())
                .unwrap_or("");
            let cap = match key {
                "changed" => 10,
                "previewpic1" => 600,
                _ => 160,
            };
            row.push(value.chars().take(cap).collect::<String>());
        }
        if row[0].parse::<u64>().is_ok() && !row[1].is_empty() {
            items.insert(row[0].clone(), row);
        }
    }
    Ok(count)
}
pub fn refresh(cache: &Path) -> Result<Value> {
    #[cfg(windows)]
    use std::os::windows::process::CommandExt;
    let mut items = BTreeMap::new();
    let mut page = 0;
    let curl = std::path::PathBuf::from(
        std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into()),
    )
    .join("System32/curl.exe");
    loop {
        let mut cmd = Command::new(&curl);
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);
        let host = if page % 2 == 0 {
            "api.gnome-look.org"
        } else {
            "api.kde-look.org"
        };
        let output = cmd
            .args([
                "-q",
                "--fail",
                "--silent",
                "--max-time",
                "25",
                "--max-filesize",
                "8000000",
                "--retry",
                "1",
            ])
            .arg(format!(
                "https://{host}/ocs/v1/content/data?categories=132&pagesize=100&page={page}"
            ))
            .output()?;
        ensure!(output.status.success(), "Store unavailable");
        let count = parse(std::str::from_utf8(&output.stdout)?, &mut items)?;
        page += 1;
        if page * 100 >= count {
            ensure!(items.len() * 10 >= count * 9, "Incomplete catalog");
            break;
        }
    }
    let data = serde_json::to_value(items.into_values().collect::<Vec<_>>())?;
    let tmp = cache.with_extension("tmp");
    std::fs::write(&tmp, serde_json::to_vec(&data)?)?;
    std::fs::rename(tmp, cache)?;
    Ok(data)
}
#[test]
fn repeated_results() {
    let mut entries = BTreeMap::new();
    let xml = "<ocs><meta><statuscode>100</statuscode><totalitems>1</totalitems></meta><data><content><id>123</id><name>A &amp; B</name></content></data></ocs>";
    for _ in 0..2 {
        assert_eq!(parse(xml, &mut entries).unwrap(), 1)
    }
    assert_eq!(entries.len(), 1);
    assert_eq!(entries["123"][1], "A & B");
    assert!(parse("<html/>", &mut entries).is_err())
}
