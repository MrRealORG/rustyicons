const keys = [
    ...Object.keys(packs.WhiteSur.icons),
    "package-x-generic",
    "x-office-document",
    "x-office-spreadsheet",
    "x-office-presentation",
    "text-x-source",
    "application-x-iso",
  ],
  labels =
    "Folder|Downloads|Documents|Pictures|Music|Videos|Home|Desktop|This PC|Hard drive|Bin · empty|Bin · full|Server|Network|Disc|Removable|PDF|Text|Image|Video|Audio|Program|Archives|Office docs|Spreadsheets|Slides|Code|Disk images".split(
      "|",
    ),
  titleInput = document.querySelector("#name");
let base = "",
  custom = {},
  angles = {},
  selected = 1;
const placeholder =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M32 20v24M20 32h24" stroke="#a8afbd" stroke-width="3"/></svg>',
  );
function icon(i) {
  return custom[i] || packs[base]?.icons[keys[i]];
}
function filter(i) {
  return "hue-rotate(" + (angles[i] || 0) + "deg)";
}
async function raster(src, angle = "none") {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d"),
    scale = 256 / Math.max(img.naturalWidth, img.naturalHeight),
    w = img.naturalWidth * scale,
    h = img.naturalHeight * scale;
  ctx.filter = angle;
  ctx.drawImage(img, (256 - w) / 2, (256 - h) / 2, w, h);
  return c.toDataURL();
}
async function read(file) {
  if (file.size > 2097152) throw Error("Use icons under 2 MB.");
  const url = URL.createObjectURL(file);
  try {
    return await raster(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}
single.onchange = async () => {
  const i = selected;
  try {
    custom[i] = await read(single.files[0]);
    delete angles[i];
    render();
    notice.textContent = "Updated " + labels[i];
  } catch {
    notice.textContent = "Choose a valid image under 2 MB.";
  }
  single.value = "";
};
// Read regular images in memory only. Skip archive links, scripts and device entries.
async function readTar(file, match) {
  let stream = file.stream();
  if (!/\.tar$/i.test(file.name))
    stream = stream.pipeThrough(new DecompressionStream("gzip"));
  const reader = stream.getReader(),
    parts = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((total += value.length) > 192 * 1024 * 1024)
        throw Error("Unpacked theme exceeds 192 MB.");
      parts.push(value);
    }
  } finally {
    await reader.cancel();
  }
  const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
  const decoder = new TextDecoder(),
    text = (at, len) =>
      decoder.decode(bytes.subarray(at, at + len)).split("\0")[0];
  for (let at = 0; at + 512 <= bytes.length && bytes[at];) {
    const size = parseInt(text(at + 124, 12).trim(), 8);
    if (
      !Number.isSafeInteger(size) ||
      size < 0 ||
      at + 512 + size > bytes.length
    )
      throw Error("Invalid TAR archive.");
    const path = text(at, 100),
      type = bytes[at + 156],
      start = at + 512;
    if (
      (type === 0 || type === 48) &&
      size <= 2097152 &&
      /\.(svg|png|ico|webp)$/i.test(path)
    ) {
      match(
        path,
        () =>
          new Blob([bytes.subarray(start, start + size)], {
            type: /\.svg$/i.test(path) ? "image/svg+xml" : "image/png",
          }),
      );
    }
    at = start + Math.ceil(size / 512) * 512;
  }
}
upload.onchange = async () => {
  try {
    const matches = new Map();
    function match(path, get) {
      let stem = path
        .split("/")
        .pop()
        .toLowerCase()
        .replace(/\.(svg|png|ico|webp)$/, "");
      if (stem === path.split("/").pop().toLowerCase()) return;
      stem = stem.replace(/^(blue|purple|yellow|red|green)-/, "");
      const aliases = {
        directory: "folder",
        "inode-directory": "folder",
        "folder-closed": "folder",
        "application-zip": "package-x-generic",
        "application-x-rar": "package-x-generic",
        "application-vnd.rar": "package-x-generic",
        "application-x-rar-compressed": "package-x-generic",
        "application-x-7z-compressed": "package-x-generic",
        "audio-flac": "audio-x-generic",
        "audio-x-flac": "audio-x-generic",
        "audio-mpeg": "audio-x-generic",
        "audio-x-wav": "audio-x-generic",
        "video-mp4": "video-x-generic",
        "video-x-matroska": "video-x-generic",
        "video-webm": "video-x-generic",
        "folder-open": "folder",
        "folder-default": "folder",
        "drive-harddisk-system": "drive-harddisk",
        "application-x-archive": "package-x-generic",
        "text-x-python": "text-x-source",
        "text-x-javascript": "text-x-source",
        "application-json": "text-x-source",
        "text-html": "text-x-source",
        "application-msword": "x-office-document",
        "application-vnd.ms-excel": "x-office-spreadsheet",
        "application-vnd.ms-powerpoint": "x-office-presentation",
        "folder-download": "folder-downloads",
        "folder-video": "folder-videos",
        "folder-images": "folder-pictures",
        "folder-home": "user-home",
        "folder-desktop": "user-desktop",
        "drive-harddisk-usb": "drive-removable-media",
      };
      const i = keys.findIndex(
        (k, j) =>
          k === (aliases[stem] || stem) || labels[j].toLowerCase() === stem,
      );
      if (i < 0 || /symbolic|__MACOSX|\/source\//.test(path)) return;
      const score =
        (/scalable/.test(path) ? 10 : 0) +
        (/\.svg$/i.test(path) ? 4 : 0) +
        (path.endsWith("/" + keys[i] + ".svg") ? 3 : 0);
      if (!matches.has(i) || matches.get(i).score < score)
        matches.set(i, { get, score });
    }
    for (const f of upload.files) {
      if (/\.(tar|tar\.gz|tgz)$/i.test(f.name)) {
        notice.textContent = "Reading archive…";
        await readTar(f, match);
        continue;
      }
      if (!/\.zip$/i.test(f.name)) {
        match(f.name, () => f);
        continue;
      }
      if (f.size > 80000000) throw Error("ZIP exceeds 80 MB.");
      const z = await JSZip.loadAsync(f);
      const cover = Object.values(z.files).find(
        (e) =>
          /(^|\/)thumbnail.jpg$/i.test(e.name) &&
          e._data.uncompressedSize <= 2097152,
      );
      if (cover)
        thumb.src = "data:image/jpeg;base64," + (await cover.async("base64"));
      z.forEach((path, e) => {
        if (!e.dir && e._data.uncompressedSize <= 2097152)
          match(
            path,
            async () =>
              new Blob([await e.async("uint8array")], {
                type: /\.svg$/i.test(path) ? "image/svg+xml" : "image/png",
              }),
          );
      });
    }
    let count = 0;
    for (const [i, m] of matches)
      try {
        custom[i] = await read(await m.get());
        delete angles[i];
        count++;
      } catch {}
    render();
    notice.textContent = count
      ? "Imported " + count + " of " + keys.length + " slots. Other icons kept."
      : "No matching icons. Try folder-downloads.svg or upload an individual icon.";
  } catch (e) {
    notice.textContent = e.message;
  } finally {
    upload.value = "";
  }
};
function download(blob, file) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
const native = !!window.ipc;
let state = { fav: [], local: [], saved: [] },
  page = 0,
  editing = null,
  timer,
  pending = null,
  saveOnly = false;
const paths = {
  Explore:
    "M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12M16 8L13.5 13.5L8 16L10.5 10.5Z",
  Favorites: "M12 21L3 12C-2 4 7 0 12 6C17 0 26 4 21 12Z",
  Downloaded: "M4 15V20H20V15M12 3V15M6 9L12 15L18 9",
  Restore: "M4 10A8 8 0 1 1 6 18M4 4V10H10",
  Flame:
    "M12 2C14 7 9 8 11 12C12 10 14 10 15 7C22 12 22 20 13 22C17 17 13 16 13 14C12 17 8 17 10 22C1 19 3 11 7 8C7 10 8 11 8 11C8 7 12 5 12 2Z",
  Star: "M12 1L15.4 8.3L23.4 9.2L17.5 14.8L19.1 22.8L12 18.7L4.9 22.8L6.5 14.8L0.6 9.2L8.6 8.3Z",
  Info: "M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12M12 11V17M12 7V7.5",
};
const svg = (k) =>
  '<svg viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  paths[k] +
  '"/></svg>';
let currentLook = { theme: "dark" },
  glassRunning = false;
function appearanceMode(mode) {
  state.mode = mode;
  persist();
  setLook(currentLook, glassRunning);
  stylesPanel.close();
  if (mode === "pixel" && !page && !query.value && ranking === "Hot") {
    featuredIndex = builtin.findIndex((p) => p.id === "pixel");
    previewPack();
  }
}
function openStyles() {
  stylesPanel.showModal();
}
let checkedHost = false, hasTheme = false, connectOnApply = false;
function askConnection() {
  folderPanel.close();
  linkTiming.textContent = hasTheme
    ? "Switch to your installed pack now? Explorer will stay as it is."
    : "When you apply your first pack in this session, Rusty Files will use it too. Preview and Download won’t switch icons.";
  acceptLink.textContent = hasTheme ? "Switch now" : "Connect on Apply";
  linkPrompt.showModal();
}
linkButton.onclick = askConnection;
skipLink.onclick = () => linkPrompt.close();
linkPrompt.onclose = () => {
  state.linkAsked = true;
  persist();
};
function connectHost() {
  connectOnApply = false;
  restoring = true;
  progress("Connecting Rusty Files…");
  post("connect");
}
acceptLink.onclick = () => {
  linkPrompt.close();
  if (hasTheme) return connectHost();
  connectOnApply = true;
  feedback("Choose a pack and click Apply to connect Rusty Files.");
};
function folderStatus(dirs, connected, installed = false) {
  hasTheme = installed;
  linkButton.hidden = !native || connected;
  if (native && !checkedHost && arguments.length === 3) {
    checkedHost = true;
    if (!connected && !state.linkAsked && !pending && !document.querySelector("dialog[open]"))
      askConnection();
  }
  const list = document.getElementById("targetList");
  list.replaceChildren();
  for (const path of dirs) {
    const li = document.createElement("li");
    li.textContent = path;
    list.append(li);
  }
  folderCount.textContent = dirs.length
    ? "Folders · " + dirs.length
    : "Folders";
  clearDirs.hidden = !dirs.length;
  hostInfo.textContent = connected
    ? "RustyIcons is selected. Restart Rusty Files if you still see old icons."
    : connectOnApply ? "Your next Apply will also select RustyIcons."
    : "Connect to use your pack in Rusty Files.";
}
function driveStatus(letters) {
  const host = document.getElementById("driveList");
  host.replaceChildren();
  for (const letter of [...new Set([...letters, ...(state.drives || [])])]) {
    const label = document.createElement("label"),
      box = document.createElement("input");
    box.type = "checkbox";
    box.checked = state.drives?.includes(letter) || false;
    box.onchange = () => {
      const selected = new Set(state.drives || []);
      if (box.checked) selected.add(letter);
      else selected.delete(letter);
      state.drives = [...selected];
      persist();
    };
    label.append(
      box,
      letter + ":" + (letters.includes(letter) ? "" : " offline"),
    );
    host.append(label);
  }
  if (!host.childElementCount) host.textContent = "No fixed disks found.";
}
function refreshIcons() {
  if (pending || restoring) return;
  if (!native) {
    hostInfo.textContent = "Refresh is available in the Windows app.";
    return;
  }
  folderPanel.close();
  restoring = true;
  progress("Refreshing Windows icons…");
  post("refresh-icons");
}
releaseCounts.onclick = async () => {
  releaseCounts.disabled = true;
  releaseStats.textContent = "Checking GitHub…";
  try {
    let total=0;
    const rows=[];
    for(let page=1; ;page++){
      const r=await fetch("https://api.github.com/repos/MrRealORG/rustyicons/releases?per_page=100&page="+page,
        {credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(12000)});
      if(!r.ok)throw Error();
      const releases=await r.json();
      for(const release of releases){
        const files=release.assets.filter(a=>/^rustyicons-.*-x64[.]zip$/i.test(a.name));
        if(!files.length)continue;
        const count=files.reduce((n,a)=>n+a.download_count,0);
        rows.push(release.tag_name+" · "+number(count));
        total+=count;
      }
      if(releases.length<100)break;
    }
    releaseStats.style.whiteSpace="pre-line";
    releaseStats.textContent=[number(total)+" Windows downloads across all releases",...rows].join("\n");
  }catch{
    releaseStats.textContent="GitHub counts unavailable. Check your connection or try again later.";
  }finally{releaseCounts.disabled=false}
};
function openApps() {
  if(pending || restoring) return;
  appNote.textContent="";
  appDesigns.replaceChildren();
  const designs=[
    ["Discord","D","#a6aeff","#5057dc"],["Firefox","F","#ffbc55","#c42b78"],
    ["Chrome","C","#61d896","#2369d7"],["Edge","E","#6cf1d0","#105da8"],
    ["Explorer","▰","#ffdc79","#e58921"],["Rusty Files","R","#ff956e","#ad2c43"]
  ];
  for(const [name,letter,top,bottom] of designs){
    const b=document.createElement("button"), img=new Image(48,48);
    const c=document.createElement("canvas");c.width=c.height=256;
    const ctx=c.getContext("2d"),g=ctx.createLinearGradient(40,0,195,250);
    g.addColorStop(0,top);g.addColorStop(1,bottom);
    ctx.fillStyle=g;ctx.beginPath();ctx.roundRect(8,8,240,240,60);ctx.fill();
    const symbols={
      D:"M69 62H187Q206 62 206 82V151Q206 174 184 174H121L76 203V174H69Q49 174 49 151V82Q49 62 69 62Z M86 118a13 13 0 1 0 26 0a13 13 0 1 0 -26 0 M144 118a13 13 0 1 0 26 0a13 13 0 1 0 -26 0",
      F:"M129 38Q194 83 195 141A68 68 0 1 1 59 141Q57 109 88 74Q85 105 107 117Q144 90 129 38Z M127 128Q98 159 104 174A26 26 0 0 0 154 165Q155 149 127 128",
      C:"M128 43A85 85 0 1 1 127.9 43Z M128 67A61 61 0 1 0 128.1 67Z M128 96A32 32 0 1 1 127.9 96Z",
      E:"M40 148Q84 41 153 85Q185 105 178 132Q148 93 108 126Q63 161 119 193Q156 212 206 173Q160 242 91 205Q48 184 40 148Z M46 118Q68 24 156 48Q233 70 202 154L117 154Q129 130 186 148Q211 91 153 69Q99 49 46 118",
      "▰":"M43 93V78Q43 62 59 62H103L127 84H194Q213 84 213 104H43Z M43 118H213V175Q213 194 194 194H62Q43 194 43 175Z M138 142H186V157H138Z",
      R:"M43 106V76Q43 58 61 58H104L128 82H195Q213 82 213 102V106Z M43 119H213V178Q213 196 195 196H61Q43 196 43 178Z M128 121L139 147L166 157L139 166L128 192L117 166L90 157L117 147Z"
    };
    ctx.shadowColor="#1324504d";ctx.shadowBlur=13;ctx.shadowOffsetY=7;
    ctx.fillStyle="white";ctx.fill(new Path2D(symbols[letter]),"evenodd");
    img.src=c.toDataURL();
    b.append(img,document.createTextNode(name));
    b.onclick=()=>{
      for(const el of appDesigns.children)el.setAttribute("aria-pressed",String(el===b));
      appArt.src=img.src;
    };
    appDesigns.append(b);
  }
  appDesigns.lastChild.click();
  appsPanel.showModal();
}
appFile.onchange=async()=>{
  if(!appFile.files.length)return;
  try{
    appArt.src=await read(appFile.files[0]);
    for(const b of appDesigns.children)b.setAttribute("aria-pressed","false");
  }catch(e){appNote.textContent=e.message}
  appFile.value="";
};
undoApps.onclick=()=>{
  if(!native){appNote.textContent="Restore is available in the Windows app.";return}
  appsPanel.close();
  restoring=true;
  progress("Restoring app icons…");
  post("restore-apps");
};
chooseApp.onclick=async()=>{
  if(!native){appNote.textContent="Choose shortcuts in the Windows app.";return}
  const image=await raster(appArt.src);
  appsPanel.close();
  post("shortcut",image.split(",")[1]);
};
function openFolders() {
  if (pending || restoring) return;
  if (native) {
    post("drives");
    post("folders", "status");
  } else {
    folderStatus([], false);
    driveStatus(["C", "D"]);
  }
  folderPanel.showModal();
}
function requestDirs(mode) {
  if (native) post("folders", mode);
  else hostInfo.textContent = "Open the Windows add-on to choose real folders.";
}

function setLook(v, running) {
  currentLook = v;
  glassRunning = running;
  const mode = state.mode || "glass";
  document.body.dataset.mode = mode;
  for (const b of stylesPanel.querySelectorAll("[data-style]"))
    b.setAttribute("aria-pressed", String(b.dataset.style === mode));
  if (mode !== "glass") {
    const light = mode === "pearl";
    v = {
      theme: light ? "light" : "dark",
      text_percent: v.text_percent,
      accent: light ? "#225ede" : mode === "pixel" ? "#67eccb" : "#9dc1ff",
      colors: light
        ? {
            window: "#eff2f7",
            card: "#ffffff",
            text: "#1b2432",
            text_secondary: "#536075",
          }
        : mode === "pixel"
          ? {
              window: "#111a2e",
              card: "#1d2b45",
              text: "#ebf8ff",
              text_secondary: "#adc5de",
            }
          : {
              window: "#101115",
              card: "#1d1e25",
              text: "#f9fafe",
              text_secondary: "#b7bbc5",
            },
    };
    running = false;
  }
  const css = document.body.style,
    light = v.theme === "light",
    colors = v.colors || {};
  document.body.classList.toggle("light", light);
  css.setProperty("--text", colors.text || (light ? "#141419" : "#f9f8ff"));
  css.setProperty("--panel", colors.card || (light ? "#f3f3f5" : "#1c1c25"));
  css.setProperty("--accent", v.accent || "#decaff");
  css.setProperty(
    "--dim",
    colors.text_secondary || (light ? "#51515b" : "#babacc"),
  );
  css.fontFamily = v.font ? v.font + ",system-ui" : "system-ui";
  css.fontSize = (15 * (v.text_percent || 100)) / 100 + "px";
  const s = v.glass?.surface ?? 50,
    mid = light ? 0.2 : 0.18,
    alpha =
      s < 50
        ? (mid * s) / 50
        : mid + ((s - 50) / 50) * ((light ? 0.3 : 0.4) - mid);
  const wash = running
    ? alpha
    : ["mica", "mica_alt", "acrylic"].includes(v.material)
      ? 0.52
      : 1;
  css.background =
    "color-mix(in srgb, " +
    (colors.window?.slice(0, 7) || (light ? "#efeff4" : "#101019")) +
    " " +
    wash * 100 +
    "%,transparent)";
  if (mode === "pixel") css.fontFamily = "Consolas,monospace";
  if (native && gallery.children.length) post("rendered", currentLook.theme);
}
function post(op, data) {
  if (native) {
    const drives = ["apply", "install"].includes(op)
      ? state.drives || []
      : undefined;
    const revision =
      op === "download" ? catalog.find((p) => p.key === data)?.date : undefined;
    window.ipc.postMessage(JSON.stringify({ op, data, drives, revision, saved: op==="download" && state.saved.includes("ocs:"+data) }));
  } else if (op === "browse")
    window.open(
      "https://www.gnome-look.org/browse?cat=132&ord=latest",
      "_blank",
      "noopener",
    );
  else if (op === "save") {
    try {
      localStorage.rustyIcons = JSON.stringify(data);
    } catch {}
  } else if (op === "undo")
    feedback("Restored Explorer icons. Restart Rusty Files to refresh its icons.");
  else if (op === "apply")
    feedback("Open the Windows add-on to change Explorer.", false);
}
function persist() {
  post("save", state);
}
function feedback(msg, ok = true) {
  const switchNow = ok && pending && !saveOnly && connectOnApply;
  restoring = false;
  toast.classList.remove("working");
  document.body.classList.remove("busy");
  if (ok && pending) {
    if (!state.saved.includes(pending)) state.saved.push(pending);
    for (const b of document.querySelectorAll(".getPack"))
      if (b.dataset.pack === pending) {
        b.textContent = "Saved";
        b.disabled = true;
      }
    const source=catalog.find(p=>p.id===pending);
    if(source) (state.savedInfo??={})[pending]=source;
    if (!saveOnly) markApplied(msg);
    persist();
  }
  saveOnly = false;
  function markApplied(msg) {
    reportText.textContent = msg;
    state.report = msg;
    state.current = pending;
    document
      .querySelectorAll("[data-id]")
      .forEach((el) =>
        el.classList.toggle("applied", el.dataset.id === pending),
      );

  }
  if (ok && msg === "Restored Explorer icons. Restart Rusty Files to refresh its icons.") {
    if (!native) msg = "Demo selection cleared. Windows is unchanged.";
    connectOnApply = false;
    state.drives = [];
    state.current = null;
    state.report = "";
    reportText.textContent = "";
    folderStatus([], false);
    persist();
    document
      .querySelectorAll(".applied")
      .forEach((e) => e.classList.remove("applied"));
  }
  pending = null;
  if (switchNow) return connectHost();
  toast.textContent = msg.length > 320 ? msg.slice(0, 318) + "…" : msg;
  if (!ok && folderPanel.open) hostInfo.textContent = msg;
  clearTimeout(timer);
  timer = setTimeout(() => (toast.textContent = ""), 7000);
}
function scene(i) {
  const c = document.createElement("canvas");
  c.width = 880;
  c.height = 716;
  const g = c.getContext("2d");
  let seed = 100 + i;
  const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const p = [
    [
      "#225197",
      "#86c6fb",
      "#ffdbba",
      "#6e9bc9",
      "#426fab",
      "#2e548c",
      "#173866",
      "#0d2147",
    ],
    [
      "#e9805c",
      "#ffb771",
      "#ffdfae",
      "#de8147",
      "#c46839",
      "#a3482a",
      "#792c22",
      "#3c1d25",
    ],
    [
      "#332064",
      "#935ecb",
      "#f5a8d0",
      "#a471cc",
      "#7145a7",
      "#502c87",
      "#382066",
      "#211341",
    ],
  ][i];
  const sky = g.createLinearGradient(0, 0, 0, 490);
  p.slice(0, 3).forEach((col, n) => sky.addColorStop(n / 2, col));
  g.fillStyle = sky;
  g.fillRect(0, 0, 880, 716);
  if (i !== 1)
    for (let n = 0; n < 200; n++) {
      g.fillStyle = "#fff9";
      g.fillRect(rng() * 880, rng() * 320, 2, 2);
    }
  g.fillStyle = "#fff2d2";
  g.beginPath();
  g.arc([632, 230, 610][i], 155, i === 1 ? 85 : 46, 0, 7);
  g.fill();
  for (let j = 0; j < 5; j++) {
    g.beginPath();
    g.moveTo(0, 716);
    let noise = 0;
    for (let x = 0; x <= 880; x++) {
      noise = noise * 0.965 + (rng() - 0.5) * (i === 1 ? 0 : 8);
      let y = 345 + j * 76 + Math.sin(x / 160 + j * 4 + i) * 82 + noise;
      if (i === 0) y -= Math.abs(Math.cos(x / 91 + j)) * 74;
      if (i === 2) y += Math.cos(x / 53 + j) * 19;
      g.lineTo(x, y);
    }
    g.lineTo(880, 716);
    g.closePath();
    g.fillStyle = p[3 + j];
    g.fill();
  }
  const pixels = g.getImageData(0, 0, 880, 716);
  for (let n = 0; n < pixels.data.length; n += 4) {
    let k = (rng() - 0.5) * 14;
    for (let j = 0; j < 3; j++) pixels.data[n + j] += k;
  }
  g.putImageData(pixels, 0, 0);
  return c.toDataURL("image/jpeg", 0.88);
}
const builtin = Object.entries(packs).map(([name, p], i) => ({
  name,
  id: name,
  images: p.icons,
  thumb: scene(i),
  origin: name,
}));
// Local cover art and icons for the Rusty Icons collection.
function makeAurora() {
  const glyphs = [
    "M8 15h8M8 19h6",
    "M12 4v14m-6-6 6 6 6-6M5 21h14",
    "M6 3h9l4 4v14H6ZM9 11h7m-7 5h7",
    "M3 4h18v16H3Zm0 13 6-6 5 5 3-3 4 4M15 8h.2",
    "M9 17V5l11-2v12M9 17a3 3 0 1 1-3-3h3m11 1a3 3 0 1 1-3-3h3",
    "M3 6h12v12H3Zm12 4 6-4v12l-6-4",
    "M3 11l9-8 9 8M6 9v12h12V9m-7 12v-7h2v7",
    "M3 4h18v13H3Zm9 13v4m-5 0h10",
    "M2 4h14v12H2Zm7 12v4M5 20h8m6-16h3v16h-3z",
    "M3 14l3-9h12l3 9v5H3Zm0 0h18m-4 2.5h.4",
    "M4 6h16M9 3h6M6 6l1 15h10l1-15",
    "M4 6h16M9 3h6M6 6l1 15h10l1-15M10 10v7m4-7v7",
    "M4 3h16v7H4Zm0 11h16v7H4Zm3-7h1m-1 10h1",
    "M9 3h6v5H9ZM3 16h6v5H3Zm12 0h6v5h-6zm-3-8v4m-6 4v-4h12v4",
    "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0m-7 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
    "M6 9h12v12H6Zm2 0V3h8v6m-5-3h2",
    "M4 18V6h4a3 3 0 0 1 0 6H4m10-6h5m-5 6h4m-4-6v12",
    "M5 5h14M5 10h14M5 15h14M5 20h9",
    null,
    null,
    null,
    "M8 6l-6 6 6 6m8-12 6 6-6 6",
    "M5 6h14v14H5ZM5 10h14M10 6v4m4 1v4h-4v-1",
    "M4 5l4 14 4-10 4 10 4-14",
    "M5 5l14 14M19 5L5 19",
    "M6 20V4h7a5 5 0 010 10H6",
    "M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16",
    "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  ];
  const images = {};
  keys.forEach((key, i) => {
    const hue = [
      241, 196, 222, 324, 272, 12, 168, 210, 252, 226, 185, 348, 193, 265, 245,
      170, 351, 221, 324, 12, 272, 160, 33, 217, 149, 12, 260, 200,
    ][i];
    const d = glyphs[i] || glyphs[[3, 5, 4][i - 18]];
    let art =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96"><defs><linearGradient id="g" x2=".5" y2="1"><stop stop-color="hsl(' +
      hue +
      ',100%,80%)"/><stop offset="1" stop-color="hsl(' +
      (hue + 17) +
      ',78%,50%)"/></linearGradient></defs>';
    art +=
      i < 6
        ? '<path fill="hsl(' +
          hue +
          ',68%,46%)" d="M5 30Q5 16 17 16H36L47 26H79Q91 26 91 38V75H5Z"/><rect fill="#ecf6ff" x="12" y="29" width="72" height="28" rx="5"/><rect x="4" y="34" width="88" height="50" rx="10" fill="url(#g)"/>'
        : '<rect x="8" y="8" width="80" height="80" rx="22" fill="url(#g)"/>';
    art +=
      '<path transform="' +
      (i < 6 ? "translate(30 40) scale(1.5)" : "translate(22 22) scale(2.16)") +
      '" d="' +
      d +
      '" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    images[key] = "data:image/svg+xml;base64," + btoa(art);
  });
  return { id: "aurora", name: "Aurora", thumb: builtin[2].thumb, images };
}
builtin.unshift(makeAurora());
// Original 16 × 16 artwork. Use integer scaling so exported icons stay crisp.
function pixelPack() {
  const ink = "#172746",
    white = "#fffbeb";
  const colors = [
    "#ffc65e",
    "#65c3ff",
    "#9d98ff",
    "#f88ca3",
    "#bb91f7",
    "#ff9566",
    "#69d4b1",
  ];
  const symbols = [
    "",
    "0444150e04",
    "1f001f001c",
    "04010b151f",
    "0705051d18",
    "081c1e1c08",
    "040e1f111b",
    "1f11111f04",
    "1f111f041f",
    "0e111f151f",
    "1f0e0a0a0e",
    "1f0e0e0e0e",
    "1f151f151f",
    "04040e1111",
    "0e1115110e",
    "040e04151f",
    "1e111e1010",
    "1f001f0018",
    "04010b151f",
    "081c1e1c08",
    "0705051d18",
    "151f0e1f15",
    "0c060c060c",
    "111115151b",
    "110a040a11",
    "1e111e1010",
    "000a110a00",
    "0e1115110e",
  ];
  const images = {};
  for (const [i, key] of keys.entries()) {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d");
    g.scale(16, 16);
    const box = (x, y, w, h, color) => {
      g.fillStyle = color;
      g.fillRect(x, y, w, h);
    };
    const bevel = (x, y, w, h, color) => {
      box(x + 1, y, w - 2, h, ink);
      box(x, y + 1, w, h - 2, ink);
      box(x + 1, y + 1, w - 2, h - 2, color);
      box(x + 1, y + 1, w - 2, 1, "#ffffff91");
      box(x + 1, y + h - 2, w - 2, 1, "#18265a42");
    };
    const color = colors[i % colors.length];
    if (i < 6) {
      bevel(0, 2, 8, 7, color);
      bevel(0, 4, 16, 10, color);
      box(2, 5, 12, 2, white);
      bevel(0, 6, 16, 9, color);
      box(2, 8, 1, 5, "#fff6");
    } else if (i === 8 || i === 7) {
      bevel(0, 1, 16, 11, "#9cacd5");
      box(2, 3, 12, 6, ink);
      box(3, 4, 10, 4, "#64e1df");
      box(4, 4, 3, 1, white);
      box(4, 5, 1, 1, white);
      box(10, 6, 2, 1, ink);
      box(6, 12, 4, 2, ink);
      box(4, 14, 8, 1, ink);
      box(7, 12, 2, 1, "#bbc9ed");
    } else if (i === 10 || i === 11) {
      bevel(3, 4, 10, 11, i === 11 ? "#fea18b" : "#8bd9cb");
      box(2, 3, 12, 2, ink);
      box(6, 1, 4, 2, ink);
      box(3, 3, 10, 1, white);
      for (let x = 5; x < 12; x += 2) box(x, 7, 1, 5, "#213b6177");
    } else if (i >= 16) {
      bevel(2, 0, 12, 16, white);
      box(10, 1, 3, 3, color);
      box(9, 1, 1, 4, ink);
      box(10, 4, 3, 1, ink);
      bevel(1, 5, 12, 10, color);
    } else {
      bevel(1, 1, 14, 14, color);
      box(3, 3, 10, 1, "#ffffff70");
    }
    if (symbols[i] && ![7, 8, 10, 11].includes(i)) {
      const bits = symbols[i].match(/../g);
      bits.forEach((row, y) => {
        for (let x = 0; x < 5; x++)
          if (parseInt(row, 16) & (16 >> x))
            box(
              (i >= 16 ? 4 : 6) + x,
              (i < 6 ? 8 : i >= 16 ? 7 : 6) + y,
              1,
              1,
              ink,
            );
      });
    }
    images[key] = c.toDataURL();
  }
  return { id: "pixel", name: "Pixel", images, thumb: scene(0) };
}
builtin.push(pixelPack());

function progress(msg) {
  clearTimeout(timer);
  toast.textContent = msg.length > 320 ? msg.slice(0, 318) + "…" : msg;
  toast.classList.add("working");
  document.body.classList.add("busy");
}
// A preview shares the download and decoding with Apply. Only an explicit
// Apply can post an install message. Keep one request in flight at a time.
const prepared = new Map();
let reading = "",
  queued = "";
function readPack(id) {
  if (reading) {
    queued = reading === id ? "" : id;
    return;
  }
  reading = id;
  if (viewing(id)) detail.querySelector(".coverage").textContent =
    state.saved.includes(id) ? "Loading saved icons…" : "Downloading pack…";
  const key = id.slice(4);
  if (native) post("download", key);
  else if (window.samples?.[key]) receivePack(window.samples[key]);
  else
    packError(
      "This browser demo includes selected packs. Open the Windows app for this download.",
    );
}
function nextRead() {
  reading = "";
  const id = queued;
  queued = "";
  if (id && (pending === id || viewing(id))) readPack(id);
}
function viewing(id) {
  return detail.open && detail.dataset.id === id;
}
function packError(reason) {
  if (reason.includes("429"))
    reason = "Download limit reached. Try a saved pack or try again later.";
  if (reading && viewing(reading)) {
    detail.querySelector(".coverage").textContent = reason;
    detail.querySelector(".tryAgain").hidden = !native;
    detail.querySelector(".confirm").disabled = true;
  }
  if (pending && (!reading || pending === reading)) feedback(reason, false);
  nextRead();
}
function startDownload(p, only = false) {
  if (pending || restoring) return;
  saveOnly = only;
  pending = p.id;
  const cached = prepared.get(p.id);
  if (cached) return finishRead(p.id, cached);
  progress(
    (state.saved.includes(p.id) ? "Loading " : "Downloading ") + p.name + "…",
  );
  readPack(p.id);
}
function finishRead(id, pack) {
  if (!saveOnly) return installReady(id, pack);
  if (!native) return feedback("Demo only · Pack marked as downloaded.");
  progress("Saving to Downloaded…");
  post("cache", { id: id.slice(4), ...pack });
}
async function installReady(id, pack, fill = false) {
  try {
    const extras = {};
    if (fill) {
      progress("Preparing missing icons…");
      for (const k of keys)
        if (!pack.images[k] && !state.disabled?.includes(k))
          extras[k] = (await raster(builtin[0].images[k])).split(",")[1];
    }
    const combined = { ...pack.images, ...extras };
    const enabled = Object.keys(selectedImages(combined));
    if (!native) return simulate(combined);
    progress("Applying icons…");
    post("install", {
      id: id.slice(4),
      images: pack.images,
      extras,
      enabled,
      files: pack.files,
      revision: pack.revision,
    });
  } catch (e) {
    feedback(e.message, false);
  }
}
function simulate(images) {
  const selected = selectedImages(images);
  feedback(
    "Preview only · " +
      Object.keys(selected).length +
      " icons selected. Windows is unchanged.",
  );
}
async function receivePack(data) {
  const id = "ocs:" + data.id;
  if (reading && reading !== id) return;
  try {
    const images = { ...data.png };
    if (!data.png) {
      if (pending === id) progress("Preparing icons…");
      const entries = Object.entries(data.images).filter(([k]) =>
        keys.includes(k),
      );
      for (let i = 0; i < entries.length; i += 2) {
        const note = "Preparing icons · " + i + " of " + entries.length;
        if (pending === id) progress(note);
        if (viewing(id)) detail.querySelector(".coverage").textContent = note;
        await Promise.all(
          entries.slice(i, i + 2).map(async ([k, url]) => {
            try {
              images[k] = (await raster(url)).split(",")[1];
            } catch {}
          }),
        );
      }
    }
    if (!Object.keys(images).length)
      throw Error("No compatible icons were found. Your theme is unchanged.");
    const pack = {
      images: withFallbacks(images),
      files: data.files,
      revision: catalog.find((p) => p.id === id)?.date,
    };
    prepared.set(id, pack);
    if (prepared.size > 3) prepared.delete(prepared.keys().next().value);
    if (viewing(id)) paintIcons(pack.images, pack.files, true);
    if (pending === id) finishRead(id, pack);
    nextRead();
  } catch (e) {
    packError(e.message);
  }
}
function withFallbacks(original) {
  const images = { ...original };
  if (images.folder)
    for (const k of [...keys.slice(1, 6), "user-desktop", "user-home"])
      images[k] ||= images.folder;
  if (images["user-trash"]) images["user-trash-full"] ||= images["user-trash"];
  if (images["drive-harddisk"])
    images["drive-removable-media"] ||= images["drive-harddisk"];
  return images;
}
function directButton(p) {
  const b = document.createElement("button");
  b.className = "direct";
  const cached = state.saved.includes(p.id);
  b.innerHTML = svg(cached ? "Explore" : "Downloaded") + "Apply";
  b.title = cached
    ? "Apply saved icons to Explorer and Rusty Files"
    : "Download and change supported Explorer icons for this account";
  b.onclick = () => {
    detail.close();
    startDownload(p);
  };
  return b;
}
let catalog = [],
  ranking = "Hot",
  limit = 18,
  filtered = [],
  creatorFilter = "";
const number = (n) => Number(n).toLocaleString("en-US");
const compact = (n) =>
  n === ""
    ? "—"
    : Intl.NumberFormat("en", {
        notation: "compact",
        maximumFractionDigits: 1,
      }).format(n);
function acceptCatalog(data, manual) {
  sync.disabled = false;
  sync.textContent = "↻ Refresh";
  if (!data) {
    if (!pending && !restoring)
      feedback("Refresh failed. Showing the last saved catalog.", false);
    return;
  }
  const recent = Math.max(...data.map((p) => Date.parse(p[6]) || 0));
  const counts = new Map();
  catalog = data.map(
    ([
      key,
      name,
      author,
      downloads,
      score,
      comments,
      date,
      thumb,
      tags,
      file,
    ]) => {
      counts.set(author, (counts.get(author) || 0) + 1);
      let age = Math.max(0, (recent - Date.parse(date)) / 86400000);
      return {
        key,
        id: "ocs:" + key,
        search: (name + " " + author + " " + tags).toLowerCase(),
        name,
        author,
        downloads,
        score,
        comments,
        date,
        thumb,
        community: /\brusty[ -]?files\b/i.test(tags+" "+file+" "+name),
        tags,
        file,
        hot:
          Math.log10(1 + Number(downloads)) * 0.75 +
          Number(score) / 24 +
          3.5 * Math.exp(-age / 125),
      };
    },
  );
  for (const p of catalog) p.count = counts.get(p.author);
  totals.textContent =
    number(catalog.length) + " packs  ·  " + number(counts.size) + " creators";
  if (manual) {
    if (!detail.open) prepared.clear();
    show(page);
    if (!pending && !restoring)
      feedback("Updated " + number(catalog.length) + " packs.");
  }
}
function visit(p, host) {
  if (native) post("store", { id: p.key, host });
  else
    window.open(
      "https://" +
        {
          kde: "store.kde.org",
          gnome: "www.gnome-look.org",
          pling: "www.pling.com",
        }[host] +
        "/p/" +
        p.key +
        "/",
      "_blank",
      "noopener",
    );
}
const thumbQueue = new IntersectionObserver(
  (items) => {
    for (const item of items)
      if (item.isIntersecting) {
        const img = item.target;
        thumbQueue.unobserve(img);
        if (img.isConnected) img.src = img.dataset.thumb;
      }
  },
  { root: document.querySelector("main"), rootMargin: "160px" },
);
function art(img, p, large = false) {
  img.referrerPolicy = "no-referrer";
  const priority = large || gallery.childElementCount < 4;
  img.loading = priority ? "eager" : "lazy";
  img.fetchPriority = priority ? "high" : "low";
  const full = p.thumb || "";
  if (!full) { img.hidden=true; img.parentElement.classList.add("missing"); return; }
  const small = full.replace("/cache/770x540-4/", "/cache/360x240-4/");
  img.decoding = "async";
  img.alt = p.name;
  img.onerror = () => {
    if (!large && img.src === small && small !== full && img.isConnected) {
      img.src = full;
      return;
    }
    img.onerror = null;
    img.removeAttribute("src");
    img.hidden = true;
    img.parentElement.classList.add("missing");
  };
  if (!/^https:\/\/images\.pling\.com\//.test(p.thumb)) return img.onerror();
  if (priority) img.src = large ? full : small;
  else {
    img.dataset.thumb = small;
    thumbQueue.observe(img);
  }
}
function authorView(p) {
  creatorFilter = p.author;
  query.value = p.author;
  ranking = "Hot";
  limit = 18;
  show(0);
  document.querySelector("main").scrollTop = 0;
}
function paintIcons(original, files, raw = false) {
  const fill = detail.querySelector(".completePack input");
  fill.parentElement.hidden = keys.every((k) => original[k]);
  fill.onchange = () => paintIcons(original, files, raw);
  const images = fill.checked
    ? { ...builtin[0].images, ...original }
    : original;
  const available = keys.filter((k) => images[k]);
  const chosen = available.filter((k) => !state.disabled?.includes(k));
  const grid = detail.querySelector(".iconGrid");
  grid.replaceChildren();
  for (const k of available) {
    const cell = document.createElement("div");
    const label =
      {
        "audio-x-generic": "Music · FLAC",
        "video-x-generic": "Video · MP4",
        "package-x-generic": "ZIP · RAR",
      }[k] || labels[keys.indexOf(k)];
    const img = new Image();
    img.alt = "";
    img.src =
      raw && original[k] ? "data:image/png;base64," + images[k] : images[k];
    if (!original[k]) cell.classList.add("supplement");
    cell.classList.toggle("excluded", !chosen.includes(k));
    cell.title = label + (chosen.includes(k) ? "" : " · Off in All icons");
    cell.append(img, document.createTextNode(label));
    grid.append(cell);
  }
  detail.querySelector(".coverage").textContent =
    available.length + " of " + keys.length + " icons";
  detail.querySelector(".scopeNote").textContent = [
    files ? number(files) + " image files in archive" : "",
    fill.checked
      ? keys.length - Object.keys(original).length + " from Aurora"
      : "",
    chosen.length + " selected",
    new Set(available.map((k) => images[k])).size + " distinct images",
  ]
    .filter(Boolean)
    .join(" · ");
  const withheld = [
    ["folder", "Folders"],
    ["user-desktop", "Desktop"],
    ["drive-harddisk", "Hard drive"],
    ["package-x-generic", "RAR"],
    ["audio-x-generic", "Music"],
    ["video-x-generic", "Video"],
  ]
    .filter(([k]) => !chosen.includes(k))
    .map(([, l]) => l);
  detail.querySelector(".gaps").textContent = withheld.length
    ? "No override for " + withheld.join(", ") + "."
    : "";
  detail.querySelector(".confirm").disabled = !chosen.length;
  const selectedDisks = (state.drives || []).join(", ");
  if (selectedDisks && chosen.includes("drive-harddisk"))
    detail.querySelector(".gaps").textContent +=
      " Explorer drives · " + selectedDisks;
}
function details(p) {
  if (pending || restoring) return;
  const remote = !!p.key;
  const find = (q) => detail.querySelector(q);
  detail.dataset.id = p.id;
  detail.innerHTML = `
    <div class="row inspectorHead"><strong>Preview</strong><button aria-label="Close preview" onclick="detail.close()">×</button></div>
    <div class="inspectScroll">
      <h2 id="inspectTitle"></h2><button class="by"></button>
      <div class="wide"><img></div>
      <h3 class="coverage" role="status">Reading pack…</h3>
      <div class="scopeNote"></div><div class="gaps"></div>
      <label class="completePack" hidden><input type="checkbox">Fill missing icons with Aurora</label>
      <button class="tryAgain muted" hidden>Retry</button>
      <div class="iconGrid"></div>
      <details class="moreInfo"><summary>More info</summary><p class="stats"></p><p class="notes"></p><div class="stores"></div></details>
    </div>
    <div class="inspectorFoot"><button class="muted secondary"></button><button class="confirm" disabled>Apply</button></div>`;
  find("h2").textContent = p.name;
  find(".by").textContent = remote
    ? p.author + " · " + p.count + (p.count === 1 ? " pack" : " packs")
    : "";
  find(".by").hidden = !remote;
  find(".by").onclick = () => {
    detail.close();
    authorView(p);
  };
  find(".secondary").textContent = remote ? "Close" : "Customize";
  find(".secondary").onclick = () => {
    detail.close();
    if (!remote) edit(p);
  };
  if (remote) find(".secondary").replaceWith(downloadButton(p));
  find(".confirm").textContent = native ? "Apply" : "Simulate Apply";
  find(".confirm").onclick = () => {
    detail.close();
    const fill = find(".completePack input").checked;
    if (remote && fill && prepared.has(p.id)) {
      pending = p.id;
      installReady(p.id, prepared.get(p.id), true);
    } else if (remote) startDownload(p);
    else applyPack(p, fill);
  };
  find(".tryAgain").onclick = () => {
    find(".tryAgain").hidden = true;
    find(".coverage").textContent = "Reading pack…";
    readPack(p.id);
  };
  if (remote) {
    art(find(".wide img"), p, true);
    find(".stats").textContent = [
      number(p.downloads) + " downloads",
      p.score + "% score",
      p.date,
    ].join(" · ");
    find(".notes").textContent = [
      p.file,
      p.tags?.split(",").slice(0, 5).join(" · "),
    ]
      .filter(Boolean)
      .join(" · ");
    for (const [host, name] of Object.entries({
      gnome: "GNOME Look",
      kde: "KDE Store",
      pling: "Pling",
    })) {
      const b = document.createElement("button");
      b.textContent = name + " ↗";
      b.onclick = () => visit(p, host);
      find(".stores").append(b);
    }
  } else {
    find(".wide").hidden = true;
    find(".notes").textContent = p.origin
      ? packs[p.origin]?.authors || p.origin
      : builtin.includes(p)
        ? "Rusty Icons original"
        : "Saved on this device";
  }
  detail.showModal();
  if (!remote) return paintIcons(withFallbacks(p.images));
  const pack = prepared.get(p.id);
  if (pack) paintIcons(pack.images, pack.files, true);
  else readPack(p.id);
}
function downloadButton(p) {
  const b = document.createElement("button");
  b.className = "getPack";
  b.dataset.pack = p.id;
  b.disabled = state.saved.includes(p.id);
  b.textContent = b.disabled ? "Saved" : "Download";
  b.title = "Keep compatible icons in Downloaded without applying them";
  b.onclick = () => {
    detail.close();
    startDownload(p, true);
  };
  return b;
}
function previewButton(el, p) {
  const b = document.createElement("button");
  b.className = "seePack";
  b.textContent = "Preview";
  b.title =
    "Preview " +
    p.name +
    (p.key ? " · downloads the pack without applying it" : "");
  b.onclick = () => details(p);
  el.append(b);
}
detail.addEventListener("click", (e) => {
  if (e.target === detail && e.clientX < detail.getBoundingClientRect().left)
    detail.close();
});
function listing(p) {
  let el = document.createElement("article");
  el.className = "listing";
  el.dataset.id = p.id;
  el.classList.toggle("applied", state.current === p.id);
  el.innerHTML =
    '<button class="cover"><img class="scene"><span class="fallback"></span></button><button aria-label="Favorite" class="heart">' +
    svg("Favorites") +
    '</button><div class="meta"><button class="name"></button><button class="by"></button><div class="numbers"><span></span><span></span><time></time></div></div>';
  const find = (q) => el.querySelector(q);
  find(".fallback").textContent = p.name;
  art(find("img"), p);
  find(".name").textContent = p.name;
  find(".name").title = p.name;
  find(".name").onclick = find(".cover").onclick = () => details(p);
  const handle = document.createElement("span");
  handle.textContent = p.community ? "By "+p.author+" · Rusty Files" : p.author;
  find(".by").append(handle);
  find(".by").title = "View " + p.count + " packs by " + p.author;
  find(".by").onclick = () => authorView(p);
  const heart = find(".heart");
  heart.classList.toggle("on", state.fav.includes(p.id));
  heart.onclick = () => {
    toggle(p.id);
    heart.classList.toggle("on", state.fav.includes(p.id));
  };
  find(".numbers span").innerHTML = svg("Downloaded") + compact(p.downloads);
  find(".numbers span").title =
    (p.downloads ? number(p.downloads) : "Unknown") + " downloads";
  find(".numbers span:nth-child(2)").innerHTML =
    svg("Star") + Number(p.score) + "%";
  find(".numbers span:nth-child(2)").title = "OCS community score";
  find("time").textContent = p.date;
  find(".meta").append(directButton(p));
  previewButton(el, p);
  el.append(downloadButton(p));
  gallery.append(el);
}
function browseGrid() {
  const q = query.value.trim().toLowerCase();
  const words = q.split(/\s+/);
  const sorters = {
    Hot: (a, b) => b.hot - a.hot,
    Latest: (a, b) => b.date.localeCompare(a.date),
    "Most downloaded": (a, b) => b.downloads - a.downloads,
    "Top rated": (a, b) => b.score - a.score || b.downloads - a.downloads,
  };
  filtered = catalog
    .filter(p=>page!==0 || ranking!=="Community" || p.community)
    .filter((p) =>
      page === 1
        ? state.fav.includes(p.id)
        : creatorFilter
          ? p.author === creatorFilter
          : words.every((word) => p.search.includes(word)),
    )
    .sort((a, b) => {
      const exact = (p) =>
        !page && q && p.name.trim().toLowerCase() === q ? 1 : 0;
      return exact(b) - exact(a) || (!page && ranking==="Hot" && !q && Number(b.community)-Number(a.community)) || (sorters[ranking] || sorters.Hot)(a, b);
    });
  if (!page)
    matchCount.textContent = q ? number(filtered.length) + " results" : "";
  filtered.slice(0, limit).forEach(listing);
  more.hidden = filtered.length <= limit;
  more.textContent =
    "Show more  ·  " + number(Math.max(0, filtered.length - limit)) + " left";
  if (!filtered.length && !page)
    gallery.innerHTML =
      ranking==="Community" && !q
        ? '<div id="empty">No Rusty Files packs in this snapshot. Refresh or share yours.<button class="action" onclick="edit(null);sharePack.click()">Create a pack</button></div>'
        : '<div id="empty">No matches. Try a different title, creator or tag.</div>';
}
more.onclick = () => {
  const start = limit;
  limit += 18;
  filtered.slice(start, limit).forEach(listing);
  more.hidden = filtered.length <= limit;
  more.textContent =
    "Show more  ·  " + number(Math.max(0, filtered.length - limit)) + " left";
};
query.oninput = () => {
  creatorFilter = "";
  if (ranking === "Installed") ranking = "Hot";
  limit = 18;
  show(0);
};
for (const name of [
  "Hot",
  "Community",
  "Latest",
  "Most downloaded",
  "Top rated",
  "Installed",
]) {
  const button = document.createElement("button");
  button.textContent = name;
  if (name === "Hot") button.insertAdjacentHTML("afterbegin", svg("Flame"));
  if (name === "Hot")
    button.title =
      "Ranked locally using downloads, community score and how recently the pack was updated";
  if (name === "Installed") button.textContent = "Local packs";
  button.onclick = () => {
    ranking = name;
    limit = 18;
    if (name === "Installed" || name === "Community") {
      query.value = "";
      creatorFilter = "";
    }
    show(0);
  };
  button.dataset.order = name;
  sorting.append(button);
}
sync.onclick = () => {
  sync.disabled = true;
  sync.textContent = "Refreshing…";
  post("refresh");
};
sync.hidden = !native;

function loadState(s, disk) {
  if (s) state = s;
  if (Array.isArray(disk)) state.saved=[...new Set([...disk,...state.saved.filter(id=>!id.startsWith("ocs:"))])];
  // Preserve a custom selection from the 22-slot release.
  if (!state.scopeVersion && state.disabled?.length)
    state.disabled = [...new Set([...state.disabled, ...keys.slice(22)])];
  state.scopeVersion = 2;
  reportText.textContent = state.report || "";
  if (state.mode === "pixel")
    featuredIndex = builtin.findIndex((p) => p.id === "pixel");
  if (!native) setLook({ theme: "dark" }, false);
  if (native) post("folders", "status");
  updateScope();
  show(0);
}
function toggle(id) {
  if (state.fav.includes(id)) state.fav = state.fav.filter((x) => x !== id);
  else state.fav.push(id);
  persist();
  if (page === 1 || !id.startsWith("ocs:")) show(page);
}
let featuredIndex = builtin.length - 1;
function previewPack(step = 0) {
  const band = document.getElementById("spotlight");
  band.hidden =
    page !== 0 || ranking !== "Hot" || !!query.value || !!creatorFilter;
  if (band.hidden) return;
  featuredIndex = (featuredIndex + step + builtin.length) % builtin.length;
  const pack = builtin[featuredIndex];
  band.dataset.id = pack.id;
  band.classList.toggle("applied", state.current === pack.id);
  band.querySelector("h2").textContent = pack.name;
  band.querySelector("small").textContent =
    (pack.origin ? "Included" : "Rusty Original") +
    " · " +
    Object.keys(pack.images).length +
    " icons";
  const sample = band.querySelector("#sample");
  sample.classList.toggle("pixelArt", pack.id === "pixel");
  sample.replaceChildren(
    ...[0, 8, 1, 16, 10, 22]
      .filter((i) => pack.images[keys[i]])
      .map((i) => {
        const img = new Image();
        img.alt = img.title = labels[i];
        img.src = pack.images[keys[i]];
        return img;
      }),
  );
  band.querySelector("#tryPreview").onclick = () => details(pack);
  band.querySelector("#tryApply").onclick = () => applyPack(pack);
  band.querySelector("#customize").onclick = () => edit(pack);
}
function show(n) {
  if (n === 2) return edit(null);
  if (page !== n) document.querySelector("main").scrollTop = 0;
  page = n;
  previewPack();
  for (const button of dock.querySelectorAll("[data-page]")) {
    const active = Number(button.dataset.page) === n;
    button.setAttribute("aria-current", active ? "page" : "false");
    if (active) heading.textContent = n ? button.textContent : "Icon Store";
  }
  thumbQueue.disconnect();
  gallery.replaceChildren();
  totals.hidden = filters.hidden = searchbox.hidden = !!n;
  more.hidden = true;
  for (const b of sorting.children)
    b.classList.toggle("selected", b.dataset.order === ranking);
  if (n === 0 && ranking !== "Installed") {
    browseGrid();
    return;
  }
  if (n === 1) browseGrid();
  if (n === 3)
    for (const id of [...state.saved].reverse()) if(id.startsWith("ocs:")){
      const key=id.slice(4);
      listing(catalog.find(p=>p.id===id) || state.savedInfo?.[id] ||
        {key,id,name:"Saved pack "+key,author:"Local cache",count:1,date:"",downloads:0,score:0,thumb:"",tags:""});
    }
  const list = [...state.local, ...builtin].filter(
    (p) =>
      !n || (n === 1 ? state.fav.includes(p.id) : state.saved.includes(p.id)),
  );
  if (!list.length && !gallery.children.length)
    gallery.innerHTML =
      '<div id="empty">' +
      svg(heading.textContent) +
      "<p>" +
      (n === 1
        ? "Tap a heart to keep a favorite here."
        : "Applied and imported packs appear here.") +
      '</p><button class="muted" onclick="show(0)">Explore packs</button></div>';
  for (const p of list) {
    const el = document.createElement("article");
    el.innerHTML =
      '<button class="cover" title="Open pack studio"><img alt="" class="scene"><span class="icons"></span></button><button aria-label="Favorite" class="heart ' +
      (state.fav.includes(p.id) ? "on" : "") +
      '">' +
      svg("Favorites") +
      '</button><div class="row meta"><div><button class="name"></button><small>' +
      Object.keys(p.images).length +
      ' icons</small></div><button title="Install in Rusty Files and update supported Windows Explorer icons" class="action">Apply</button></div>';
    el.dataset.id = p.id;
    el.classList.toggle("pixelArt", p.id === "pixel");
    el.classList.toggle("applied", state.current === p.id);
    el.querySelector(".scene").src = p.thumb;
    let trio = [
      ["user-trash-full", "folder-downloads", "computer"],
      ["user-desktop", "folder-music", "image-x-generic"],
      ["computer", "folder-pictures", "user-trash-full"],
    ][builtin.indexOf(p) - 1];
    for (const src of trio
      ? trio.map((k) => p.images[k])
      : Object.values(p.images).slice(0, 3)) {
      let image = new Image();
      image.src = src;
      el.querySelector(".icons").append(image);
    }
    const [cover, heart, title, action] = el.querySelectorAll("button");
    title.textContent = p.name;
    title.onclick = cover.onclick = () => edit(p);
    heart.onclick = () => toggle(p.id);
    action.onclick = () => applyPack(p);
    previewButton(el, p);
    if(n===3 && state.local.includes(p)){
      el.querySelector("small").textContent+=" · By "+(p.author||"You")+" · Rusty Files";
      gallery.insertBefore(el,gallery.children[state.local.indexOf(p)]||null);
    }else gallery.append(el);
  }
}
function edit(p) {
  editing = p;
  selected = 0;
  angles = {};
  base = "";
  custom = {};
  if (p)
    keys.forEach((k, i) => {
      if (p.images[k]) custom[i] = p.images[k];
    });
  shareHelp.hidden=true;
  authorBox.value=p?.author||state.creator||"";
  titleBox.value = p ? (builtin.includes(p) ? p.name + " Remix" : p.name) : "";
  thumb.src = p?.thumb || builtin[2].thumb;
  notice.textContent = "Choose a slot to replace its icon, or import a pack.";
  render();
  editor.showModal();
}
function render() {
  slots.replaceChildren();
  keys.forEach((k, i) => {
    const b = document.createElement("button");
    let img = new Image();
    img.src = icon(i) || placeholder;
    img.style.filter = filter(i);
    b.append(img, labels[i]);
    b.onclick = () => {
      selected = i;
      render();
    };
    b.classList.toggle("active", i === selected);
    slots.append(b);
  });
  hue.value = angles[selected] || 0;
}
function resetOne() {
  custom[selected] = editing?.images[keys[selected]];
  delete angles[selected];
  render();
}
hue.oninput = () => {
  angles[selected] = +hue.value;
  slots.children[selected].firstChild.style.filter = filter(selected);
};
picture.onchange = async () => {
  let url = URL.createObjectURL(picture.files[0]);
  try {
    let image = new Image();
    image.src = url;
    await image.decode();
    const c = document.createElement("canvas");
    c.width = 800;
    c.height = 650;
    const s = Math.max(800 / image.width, 650 / image.height);
    c.getContext("2d").drawImage(
      image,
      (800 - image.width * s) / 2,
      (650 - image.height * s) / 2,
      image.width * s,
      image.height * s,
    );
    thumb.src = c.toDataURL("image/jpeg", 0.88);
  } catch {
    notice.textContent = "Choose another image.";
  } finally {
    URL.revokeObjectURL(url);
    picture.value = "";
  }
};
async function collect() {
  const images = {};
  for (let i = 0; i < keys.length; i++)
    if (icon(i)) images[keys[i]] = await raster(icon(i), filter(i));
  if (!Object.keys(images).length) throw Error("Add an icon first.");
  return {
    images,
    author: authorBox.value.trim()||"You",
    name: titleBox.value.trim() || "My icons",
    thumb: thumb.src,
    id: editing && !builtin.includes(editing) ? editing.id : String(Date.now()),
    origin: editing?.origin,
  };
}
async function savePack() {
  try {
    let p = await collect();
    state.creator=p.author;
    state.local = [p, ...state.local.filter((x) => x.id !== p.id)];
    if (!state.saved.includes(p.id)) state.saved.push(p.id);
    persist();
    editor.close();
    show(3);
  } catch (e) {
    notice.textContent = e.message;
  }
}
async function applyPack(p, fill = false) {
  if (pending || restoring) return;
  try {
    pending = p.id;
    progress("Applying " + p.name + "…");
    const chosen = Object.entries(
      selectedImages({
        ...(fill ? builtin[0].images : {}),
        ...withFallbacks(p.images),
      }),
    );
    if (!native) return simulate(Object.fromEntries(chosen));
    const images = {};
    for (const [k, v] of chosen) {
      const data = p.id === "pixel" ? v : await raster(v);
      images[k] = data.split(",")[1];
    }
    post("apply", images);
  } catch (e) {
    feedback(e.message, false);
  }
}
async function exportPack() {
  try {
    const p = await collect(),
      z = new JSZip(),
      dir = z.folder(p.name.replace(/[^A-Za-z0-9_-]/g, "_"));
    dir.file("RustyFiles.txt",p.name+"\nBy "+p.author+"\nMade with Rusty Icons for Rusty Files\n");
    dir.file(
      "index.theme",
      "[Icon Theme]\nName=" +
        p.name +
        "\nDirectories=256x256\n[256x256]\nSize=256\nType=Scalable\nMinSize=16\nMaxSize=256\nContext=Places\n",
    );
    for (const [k, v] of Object.entries(p.images))
      dir.file("256x256/" + k + ".png", v.split(",")[1], { base64: true });
    dir.file("thumbnail.jpg", p.thumb.split(",")[1], { base64: true });
    if (p.origin) {
      dir.file("COPYING", licenseText);
      dir.file(
        "AUTHORS",
        packs[p.origin].authors + "\nRendered and customized in Rusty Icons",
      );
      for (const [k, v] of Object.entries(packs[p.origin].icons))
        dir.file("source/" + k + ".svg", v.split(",")[1], { base64: true });
    }
    download(await z.generateAsync({ type: "blob" }), "RustyFiles-"+p.name.replace(/[^a-zA-Z0-9_-]/g,"-")+".zip");
  } catch (e) {
    notice.textContent = e.message;
  }
}
function updateScope() {
  const count = keys.length - (state.disabled || []).length;
  scopeButton.querySelector("span").textContent =
    count === keys.length ? "All icons" : count + " of " + keys.length;
}
let restoring = false;
function finishPicker(disabled) {
  state.disabled = disabled;
  persist();
  updateScope();
  feedback("Selection saved. Click Apply on a pack to use it.");
}
function chooseIcons() {
  if (pending || restoring) return;
  choices.replaceChildren();
  keys.forEach((k, i) => {
    const label = document.createElement("label"),
      check = document.createElement("input"),
      img = new Image();
    img.src = builtin[0].images[k];
    img.alt = "";
    check.type = "checkbox";
    check.value = k;
    check.checked = !(state.disabled || []).includes(k);
    check.onchange = scopeCount;
    label.append(img, document.createTextNode(labels[i]), check);
    choices.append(label);
  });
  scopeCount();
  scope.showModal();
}
function scopeCount() {
  let n = choices.querySelectorAll(":checked").length;
  saveChoice.disabled = !n;
  saveChoice.textContent = "Use " + n + (n === 1 ? " icon" : " icons");
}
function pick(mode) {
  for (const box of choices.querySelectorAll("input"))
    box.checked =
      mode === "all" || (mode === "folders" && keys.indexOf(box.value) < 8);
  scopeCount();
}
saveChoice.onclick = () => {
  const disabled = Array.from(
    choices.querySelectorAll("input:not(:checked)"),
    (b) => b.value,
  );
  scope.close();
  finishPicker(disabled);
};
function selectedImages(images) {
  const chosen = Object.fromEntries(
    Object.entries(images).filter(
      ([key]) => !(state.disabled || []).includes(key),
    ),
  );
  if (!Object.keys(chosen).length)
    throw Error(
      "No matching icons selected. Try another pack or change your selection.",
    );
  return chosen;
}

function restoreExplorer() {
  if (pending || restoring) return;
  restoring = true;
  progress("Restoring icons…");
  post("undo");
}
document.getElementById("clearSearch").onclick = () => {
  query.value = "";
  query.dispatchEvent(new Event("input"));
  query.focus();
};
document.addEventListener("keydown", (e) => {
  if (document.querySelector("dialog[open]") || !e.ctrlKey) return;
  if (e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (page !== 0) show(0);
    query.focus();
    query.select();
  }
  if (["1", "2", "3", "4"].includes(e.key)) {
    e.preventDefault();
    show(Number(e.key) - 1);
  }
});
// The standalone web preview has no desktop window to manage.
if (native) {
  const bar = document.getElementById("titlebar");
  const buttons = document.getElementById("caption");
  const maximize = buttons.querySelector('[data-action="maximize"]');
  const square = maximize.innerHTML;
  const send = (action) =>
    window.ipc.postMessage(action === "close" ? "close" : "frame:" + action);
  buttons.hidden = false;
  buttons.onclick = (e) => {
    const target = e.target.closest("button");
    if (target) send(target.dataset.action);
  };
  window.frameState = (maximized) => {
    document.body.classList.toggle("maximized", maximized);
    maximize.title = maximized ? "Restore window" : "Maximize";
    maximize.setAttribute("aria-label", maximize.title);
    maximize.innerHTML = maximized
      ? '<svg viewBox="0 0 16 16"><path d="M5 4V2h9v9h-2"/><rect x="2" y="5" width="9" height="9" rx="1.5"/></svg>'
      : square;
  };
  // Begin a native drag only after movement so clicks still reach dblclick.
  let origin;
  bar.onpointerdown = (e) => {
    if (e.button !== 0 || e.target.closest("button")) return;
    origin = [e.clientX, e.clientY];
    bar.setPointerCapture(e.pointerId);
  };
  bar.onlostpointercapture = () => {
    origin = null;
  };
  bar.onpointermove = (e) => {
    if (!origin || !(e.buttons & 1)) return;
    if (Math.hypot(e.clientX - origin[0], e.clientY - origin[1]) < 4) return;
    origin = null;
    bar.releasePointerCapture(e.pointerId);
    send("move");
  };
  bar.ondblclick = (e) => {
    if (!e.target.closest("button")) send("maximize");
  };
  for (const edge of ["n", "s", "w", "e", "nw", "ne", "sw", "se"]) {
    const grip = document.createElement("div");
    grip.className = "grip";
    grip.dataset.edge = edge;
    grip.style.cursor = edge + "-resize";
    grip.onpointerdown = (e) => {
      if (e.button === 0) send(edge);
    };
    document.body.append(grip);
  }
}
if (native) post("ready");
else {
  document.body.classList.add("preview");
  let s;
  try {
    s = JSON.parse(localStorage.rustyIcons);
  } catch {}
  acceptCatalog(window.previewCatalog || [], false);

  loadState(s);
}
