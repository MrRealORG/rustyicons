# Rusty Icons 0.9.0 • Windows x64 experimental build

Targets Windows 10 and 11 x64, Microsoft Edge WebView2 Runtime, and a current Rusty Files build with local add-on support. Unsigned development build, cross-compiled on Linux. Test in a disposable Windows account before using it on your usual profile. No administrator access required.

**Click Apply on a pack.** Rusty Icons fetches compatible icons, prepares them for Windows, installs the Rusty Files theme, and changes supported Explorer icons. No browser or manual archive handling is needed for supported packs. The first Rusty Files selection is described below.

![Explore in Rusty Icons](Explore.png)

## App shortcuts and automatic backups

Open **Apps**, select one of six designs or **Use image**, then **Choose shortcut or app**. Choose a local Windows .lnk file to update that shortcut. Choosing a local .exe creates a new desktop shortcut with a separate name. You can use any local desktop program, including rustyfiles or explorer.exe. Windows Store app IDs, websites, taskbar pins and icons inside running programs are outside this feature. Choose only shortcuts you trust.

The app saves the original shortcut and a copy of the applied version under %LOCALAPPDATA%\RustyIcons\shortcuts. **Apps → Restore app icons** reverses changes in order and removes generated shortcuts if unchanged. Edited or moved shortcuts keep their backups. Move a shortcut back to its original path before restoring. Full Restore and uninstall also attempt to undo shortcut changes. Generated shortcut files need a desktop volume supporting hard links.

Open About and click Check downloads on GitHub to request Windows ZIP totals from the public GitHub releases API, including prereleases. The host maintains a separate cache.

## Community packs

Use **+** to import or create a pack. Enter a creator name and save to place it at the top of Downloaded. Downloaded also checks the local pack cache, including cached packs no longer in the current feed.

To publish, use Export ZIP and Share. Sign in to Pling in the browser. Select Full Icon Themes, include the tag rustyfiles, attach the ZIP and a preview you have rights to share, and publish. Nothing is uploaded automatically. After the store indexes the listing, Refresh loads it under Community and prioritizes it in Hot. The public byline and download count come from the store. Counts measure downloads, not unique people. Tags are self-reported and do not indicate endorsement.

## Preview a pack

Click **Download** to save compatible icons in Downloaded without changing Explorer or Rusty Files. Click **Preview** to see the supported slots out of 28, enabled matches and distinct artwork. For new downloads, the image file count includes different sizes of the same icon. Open **More info** for the store links and pack details. Preview can download the archive but leaves your icons alone. Apply reuses the prepared artwork.

If a pack lacks a folder, archive or media icon, select **Fill missing icons with Aurora** for this application. Disabled slots stay off and the saved pack keeps its original artwork.

## Choose what changes

Use **Appearance** to switch between Glass, Pearl, Ink and Pixel. Glass follows the Rusty Files appearance. For matching pixel artwork on folders and files, click **Apply** on the Pixel pack in Explore. Appearance alone changes the gallery.

1. For ordinary Windows Explorer folders, open **Folders → Choose folders** and select up to 64 local folders together. Keep **Folder** enabled under **All icons**. Subfolders are left alone.
2. Apply a pack. The Folders panel shows what was installed and which folders were skipped. Apply replaces the previous set, including when a new pack only supplies file icons.
3. Confirm **Switch now** on first open if you already have a pack. Otherwise choose **Connect on Apply** and apply a pack in this session. **Not now** leaves your selection alone. You can connect later under **Folders → Connect**. Restart Rusty Files if it still displays the previous theme.

Connecting edits only icon_theme and icon_theme_pack in the current Rusty Files settings.toml. It saves the previous values in rustyicons-previous.toml beside that file. Restore and uninstall use that backup.
4. Use **Restore** before moving or renaming a customized folder. If a folder disappears, the backup stays on disk. Return it to the original path and retry Restore. Independently edited desktop.ini files are protected from overwrites.

Under **Folders → Fixed drives**, select drive letters to use the Hard drive icon in Explorer. No drive is selected by default. This uses per-user Explorer settings and leaves drive contents alone. Windows may ignore the override in some views. Apply sends an icon refresh automatically. Use **Folders → Refresh Windows icons** to request it again. Changing Desktop changes the folder icon, leaving shortcuts and their targets alone.

Use **All icons** to pick individual items or choose **Folders only**. Save your selection, then click **Apply** on a pack. Your choice applies to future packs. Unchecked slots revert to their previous Explorer settings and lose their RustyIcons overrides on the next successful apply. Downloads keep the full converted set. The red **Restore** button restores Explorer settings and removes the generated RustyIcons folder. Restart Rusty Files to refresh cached icons. Guide opens the short walkthrough.

## Install with the local catalog

1. Extract the outer download. Keep the inner rustyicons-0.9.0-x64.zip intact. Exit Rusty Files completely.
2. Open PowerShell in the extracted folder. Run the following with the location of your Rusty Files executable.

       .\Open-Addons.ps1 -RustyFiles "C:\path\to\rustyfiles.exe"

3. In Settings → Add-ons → Add-on store choose Rusty Icons → Install → Open. This launch uses a local catalog. Start Rusty Files normally next time for its standard catalog. The original 0.5.1 store listing was merged in [Rusty Files PR 8730](https://github.com/gelenmedya/rustyfiles/pull/8730).
4. In Rusty Files choose Settings → Appearance → Glass and transparency → HyperGlass. The add-on reads the live look file. GPU capture can exclude the window from screenshots. Failed glass uses a solid background.

For standalone testing extract the tagged release ZIP or the inner ZIP to its own folder. Open rustyicons.exe. Keep WebView2Loader.dll beside it for GNU builds. The MSVC release uses the static loader. A standalone start without a host appearance file requests HyperGlass by default.

## Use

Drag an empty part of the title bar to move the window. Double-click to maximize or restore it. Select the blue folder to open About. Use the text tabs to browse. The **+** button opens the editor to create or upload a pack. Ctrl+K focuses search. Use the clear button to reset your search and keep typing. Ctrl+1 opens Explore, Ctrl+2 Favorites, Ctrl+3 Upload and Ctrl+4 Downloaded. The initial window adapts to the primary display scale. A second instance reports that the first is already open.

Explore opens the shared GNOME Look, KDE Store and Pling Full Icon Themes feed (OCS category 132). The bundled snapshot contains 1,302 distinct returned IDs and 570 creator accounts. The service reported 1,305 entries but returned 1,302 across 14 pages. Creator totals count account handles. Hot combines logarithmic download counts, score and update recency relative to the newest entry. It is an app ranking. Latest sorts by update date.

Select a creator to see their packs. Select a cover for details. Apply works directly from a card or the detail view. Downloaded keeps the converted PNGs for reuse without fetching the archive again. Use the arrows above Hot to preview Pixel, Aurora, WhiteSur, Fluent and Tela. Pixel and Aurora cover all 28 slots. Customize opens a copy in the editor. Local packs includes your own creations.

The Windows app requests fresh links from the OCS API and tries up to three free archives. Supported formats include ZIP, TAR, TAR.GZ, TAR.XZ, TAR.BZ2 and unencrypted 7z. Only matching icon images are used. The add-on does not execute installers or extract arbitrary paths. Downloads are limited to 96 MiB per file. Files without standard icon names, links, unsupported hosts, encrypted archives, unavailable files and rate limits can prevent a match. The app can reuse a generic folder for missing special folders and an empty trash icon for both states. File-only packs are supported in Rusty Files. Check the license before sharing any imported pack.

Choose Local packs to edit a bundled theme, or **+** to build a pack from scratch. Use Set thumbnail for a picture. Import accepts ZIP, TAR, TAR.GZ, TGZ or image selections with standard names like folder-downloads.svg. Extract XZ, BZ2 or 7Z first. TAR import reads regular images only and skips links. Use Replace icon for an arbitrary file. Click Save to Downloaded. Favorites use the heart. The store links under More info open in your browser.

Rusty Files reads folders and file types from the generated RustyIcons theme. Matching icons can appear in file lists for PDFs, text, media, Office documents, archives, code and disk images. Thumbnails, custom application icons and host overrides can take priority.

Explorer targets include Desktop, Downloads, Documents, Music, Pictures and Videos. The add-on uses desktop.ini and folder attributes. Linked folders and unsupported encodings can be skipped. This PC, Network and both Recycle Bin states use HKCU Explorer CLSID DefaultIcon values. Desktop and Explorer views vary across Windows builds. Windows may keep cached icons or ignore overrides, especially in Home and the navigation pane. No generic file associations or system DLLs are replaced. A partial pack replaces the previous applied set.

## Undo

Use Restore or run .\rustyicons.exe --restore to undo Explorer changes and remove the generated theme. Restore also undoes a confirmed connection unless you have since selected another theme. Close the add-on before removing it through the store. The --uninstall hook restores Explorer and removes the generated theme. Separately changed desktop.ini files are left alone on conflict. Keep the backup files until restoration succeeds. If a write reports a failure, use Restore before trying again.

Settings, backups, generated ICOs, WebView2 data, favorites and user imports remain in %LOCALAPPDATA%\RustyIcons. Do not delete this folder while a theme is applied. Only use one instance at a time. Explorer changes affect the current account even from a test configuration. Uploaded images remain local. Browsing loads previews via HTTPS from images.pling.com. Preview and Apply can send the public item ID to the store API and fetch the selected file from store servers or approved HTTPS mirrors including GitHub, GitLab, OpenCode and DigitalOcean Spaces. It does not upload local artwork. Network services receive standard connection metadata. Refresh in the Windows app uses Windows System32 curl.exe to request paginated public metadata from api.gnome-look.org and api.kde-look.org. A successful refresh replaces catalog.json in the local data folder. Search and filtering are local. Store links open the chosen host in your browser. The standalone HTML preview uses only the bundled catalog and cannot apply changes to Windows. WebView2 has its own runtime policies.

## Development

Guide and All icons run inside the existing WebView. Windows 10 and 11 both follow the host HyperGlass preference.

Rust 2024, Tao, Wry and the upstream rf-glass source at gelenmedya/rustyfiles bdbc8bdb71ac7e0beca99c4e4770f5d7dcd41b67 with standalone Cargo metadata. Build with cargo build --locked --release on Windows x64. GNU builds need a target-compatible windres on PATH and require the x64 Microsoft WebView2Loader.dll from webview2-com-sys 0.38.2 alongside the executable. A cross-build uses the upstream runtime shader compiler. The source package includes the editable UI and original SVG data in assets.js. The source license is MIT. Aurora is generated from original paths in app.js. Credits for third-party packs are in credits/ and ICONS-COPYING. Icon selections from WhiteSur, Fluent and Tela retain GPL v3 and their upstream credits. Check rights before publishing imported packs.

Verified Windows PE build and dependencies, icon container and INI transformation tests, and Chromium UI interactions with simulated IPC. Windows runtime, host installation, GPU composition, profile writes, restore, and uninstall require testing on Windows.
