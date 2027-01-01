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
  pending = null;
const paths = {
  Explore:
    "M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12M16 8L13.5 13.5L8 16L10.5 10.5Z",
  Favorites: "M12 21L3 12C-2 4 7 0 12 6C17 0 26 4 21 12Z",
  Upload: "M4 15V20H20V15M12 15V3M6 9L12 3L18 9",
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
function folderStatus(dirs, connected) {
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
    ? "RustyIcons is selected. If a previous pack still appears, switch to Windows and back to RustyIcons."
    : "After Apply, open Settings → Appearance → File and folder icons in Rusty Files and choose RustyIcons.";
}
function openFolders() {
  if (pending || controlsMode || restoring) return;
  if (native) post("folders", "status");
  else folderStatus([], false);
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
  if (native) window.ipc.postMessage(JSON.stringify({ op, data }));
  else if (op === "browse")
    window.open(
      "https://www.gnome-look.org/browse?cat=132&ord=latest",
      "_blank",
      "noopener",
    );
  else if (op === "save") {
    try {
      localStorage.rustyIcons = JSON.stringify(data);
    } catch {}
  } else if (op === "apply" || op === "undo")
    feedback("Open the Windows add-on to change Explorer.", false);
}
function persist() {
  post("save", state);
}
function feedback(msg, ok = true) {
  restoring = false;
  toast.classList.remove("working");
  document.body.classList.remove("busy");
  if (ok && pending) {
    reportText.textContent = msg;
    state.report = msg;
    state.current = pending;
    document
      .querySelectorAll("[data-id]")
      .forEach((el) =>
        el.classList.toggle("applied", el.dataset.id === pending),
      );
  }
  if (ok && pending) {
    if (!state.saved.includes(pending)) state.saved.push(pending);
    persist();
  }
  if (ok && msg === "Restored Explorer icons. Select Windows in Rusty Files.") {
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
function packError(reason) {
  if (reason.includes("429"))
    reason =
      "The store is rate-limiting downloads. Try again later or choose a saved pack.";
  feedback(reason, false);
}
function startDownload(p) {
  if (pending || controlsMode || restoring) return;
  if (!native) {
    feedback("Use the Windows add-on to download and apply this pack.", false);
    return;
  }
  pending = p.id;
  progress(
    (state.saved.includes(p.id) ? "Loading " : "Downloading ") + p.name + "…",
  );
  post("download", p.key);
}
async function receivePack(data) {
  if (pending !== "ocs:" + data.id) return;
  try {
    const images = data.png || {};
    if (!data.png) {
      progress("Preparing icons…");
      for (const [k, url] of Object.entries(data.images)) {
        if (!keys.includes(k)) continue;
        try {
          images[k] = (await raster(url)).split(",")[1];
        } catch {}
      }
    }
    if (!Object.keys(images).length)
      throw Error("No usable icons were found. Your theme is unchanged.");
    for (const k of [
      "folder-downloads",
      "folder-pictures",
      "folder-documents",
      "folder-music",
      "folder-videos",
      "user-desktop",
    ]) {
      if (!images[k] && images.folder) images[k] = images.folder;
    }
    if (!images["user-trash-full"] && images["user-trash"])
      images["user-trash-full"] = images["user-trash"];
    progress("Applying to Explorer and Rusty Files…");
    post("install", {
      id: data.id,
      images,
      enabled: Object.keys(selectedImages(images)),
    });
  } catch (err) {
    packError(err.message);
  }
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
        name,
        author,
        downloads,
        score,
        comments,
        date,
        thumb,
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
function art(img, p) {
  img.referrerPolicy = "no-referrer";
  img.loading = "lazy";
  img.decoding = "async";
  img.alt = p.name;
  img.onerror = () => {
    img.onerror = null;
    img.removeAttribute("src");
    img.hidden = true;
    img.parentElement.classList.add("missing");
  };
  if (/^https:\/\/images\.pling\.com\//.test(p.thumb)) img.src = p.thumb;
}
function authorView(p) {
  creatorFilter = p.author;
  query.value = p.author;
  ranking = "Hot";
  limit = 18;
  show(0);
  document.querySelector("main").scrollTop = 0;
}
function details(p) {
  detail.replaceChildren();
  detail.innerHTML =
    '<div class="row"><h2></h2><button onclick="detail.close()">Close</button></div><button class="by"></button><div class="wide"><img></div><p class="stats"></p><p class="details"></p><div class="row stores"></div><p>Apply downloads the pack here and updates supported Windows Explorer icons. The store links are optional.</p><button class="muted">Import local pack</button>';
  const find = (q) => detail.querySelector(q);
  find("h2").textContent = p.name;
  find(".by").textContent =
    p.author + "  ·  " + p.count + (p.count === 1 ? " pack" : " packs") + "  ›";
  find(".by").onclick = () => {
    detail.close();
    authorView(p);
  };
  art(find("img"), p);
  find(".stats").textContent =
    (p.downloads ? number(p.downloads) : "—") +
    " downloads   ·   " +
    p.score +
    "% score   ·   " +
    (p.comments || "—") +
    " comments";
  find(".details").textContent =
    "Updated " +
    p.date +
    "  ·  " +
    p.file +
    "  ·  " +
    p.tags.split(",").slice(0, 5).join(" · ");
  for (const [host, name] of Object.entries({
    gnome: "GNOME Look",
    kde: "KDE Store",
    pling: "Pling",
  })) {
    const b = document.createElement("button");
    b.className = "action";
    b.textContent = name + " ↗";
    b.onclick = () => visit(p, host);
    find(".stores").append(b);
  }
  find(".muted").onclick = () => {
    detail.close();
    edit(null);
    titleBox.value = p.name.slice(0, 40);
    upload.click();
  };
  find(".stores").prepend(directButton(p));
  detail.showModal();
}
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
  handle.textContent = p.author;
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
  gallery.append(el);
}
function browseGrid() {
  const q = query.value.trim().toLowerCase();
  const sorters = {
    Hot: (a, b) => b.hot - a.hot,
    Latest: (a, b) => b.date.localeCompare(a.date),
    "Most downloaded": (a, b) => b.downloads - a.downloads,
    "Top rated": (a, b) => b.score - a.score || b.downloads - a.downloads,
  };
  filtered = catalog
    .filter((p) =>
      page === 1
        ? state.fav.includes(p.id)
        : creatorFilter
          ? p.author === creatorFilter
          : q
              .split(/\s+/)
              .every((word) =>
                (p.name + " " + p.author + " " + p.tags)
                  .toLowerCase()
                  .includes(word),
              ),
    )
    .sort((a, b) => {
      const exact = (p) =>
        !page && q && p.name.trim().toLowerCase() === q ? 1 : 0;
      return exact(b) - exact(a) || (sorters[ranking] || sorters.Hot)(a, b);
    });
  if (!page)
    matchCount.textContent = q ? number(filtered.length) + " results" : "";
  filtered.slice(0, limit).forEach(listing);
  more.hidden = filtered.length <= limit;
  more.textContent =
    "Show more  ·  " + number(Math.max(0, filtered.length - limit)) + " left";
  if (!filtered.length && !page)
    gallery.innerHTML =
      '<div id="empty">No matches. Try a different title, creator or tag.</div>';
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
    if (name === "Installed") {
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

function loadState(s) {
  if (s) state = s;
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
  if (step && !matchMedia("(prefers-reduced-motion: reduce)").matches)
    sample.animate(
      [
        { opacity: 0, transform: "translateX(" + step * 24 + "px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 310, easing: "ease-out" },
    );
  band.querySelector("#tryApply").onclick = () => applyPack(pack);
  band.querySelector("#customize").onclick = () => edit(pack);
}
function show(n) {
  if (n === 2) return edit(null);
  if (page !== n) document.querySelector("main").scrollTop = 0;
  page = n;
  previewPack();
  for (const [i, b] of Array.from(dock.children).entries())
    b.setAttribute("aria-current", i === n ? "page" : "false");
  heading.textContent = n ? Object.keys(dockArt)[n] : "Icon Store";
  gallery.replaceChildren();
  [...dock.children].forEach((el, i) =>
    el.classList.toggle("active", i === page),
  );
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
    for (const p of catalog) if (state.saved.includes(p.id)) listing(p);
  const list = [...builtin, ...state.local].filter(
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
    gallery.append(el);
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
    name: titleBox.value.trim() || "My icons",
    thumb: thumb.src,
    id: editing && !builtin.includes(editing) ? editing.id : String(Date.now()),
    origin: editing?.origin,
  };
}
async function savePack() {
  try {
    let p = await collect();
    state.local = [p, ...state.local.filter((x) => x.id !== p.id)];
    if (!state.saved.includes(p.id)) state.saved.push(p.id);
    persist();
    editor.close();
    show(3);
  } catch (e) {
    notice.textContent = e.message;
  }
}
async function applyPack(p) {
  if (pending || controlsMode || restoring) return;
  try {
    pending = p.id;
    progress("Applying " + p.name + "…");
    const chosen = Object.entries(selectedImages(p.images));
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
    download(await z.generateAsync({ type: "blob" }), "RustyIcons.zip");
  } catch (e) {
    notice.textContent = e.message;
  }
}
function updateScope() {
  const count = keys.length - (state.disabled || []).length;
  scopeButton.querySelector("span").textContent =
    count === keys.length ? "All icons" : count + " of " + keys.length;
}
let controlsMode = null,
  restoring = false;
function fallbackControls(mode) {
  if (mode === "guide") guide.showModal();
  else chooseIcons();
}
function launchControls(mode) {
  if (controlsMode || pending || restoring) return;
  if (!native) return fallbackControls(mode);
  controlsMode = mode;
  const mask = keys.reduce(
    (bits, k, i) => (state.disabled?.includes(k) ? bits | (1 << i) : bits),
    0,
  );
  post("controls", { mode, mask });
}
function finishPicker(disabled) {
  const mode = controlsMode;
  controlsMode = null;
  if (disabled === false) return fallbackControls(mode);
  if (!Array.isArray(disabled)) return;
  state.disabled = disabled;
  persist();
  updateScope();
  feedback("Selection saved. Click Apply on a pack to use it.");
}
function chooseIcons() {
  if (pending || controlsMode || restoring) return;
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
  if (pending || controlsMode || restoring) return;
  restoring = true;
  progress("Restoring icons…");
  post("undo");
}
document.getElementById("clearSearch").onclick = () => {
  query.value = "";
  query.dispatchEvent(new Event("input"));
  query.focus();
};
// The four dock illustrations are separate from the monochrome toolbar glyphs.
const dockArt = {
  Explore: `
    <defs>
      <linearGradient id="dial" x2=".3" y2="1"><stop stop-color="#51eaff"/><stop offset=".6" stop-color="#1586ff"/><stop offset="1" stop-color="#254edb"/></linearGradient>
    </defs>
    <circle cx="24" cy="24" r="22" fill="#e3f3ff" stroke="#fff"/>
    <circle cx="24" cy="24" r="20" fill="url(#dial)"/>
    <circle cx="24" cy="24" r="17.5" fill="none" stroke="#e0ffff" stroke-width="2.6" stroke-dasharray=".85 2.585"/>
    <path d="M10 39L20 20L38 11L28 29Z" fill="#00308b" opacity=".4"/>
    <path d="M10 38L20 20L28 28Z" fill="white"/><path d="M38 10L28 28L20 20Z" fill="#ff4449"/>
    <path d="M10 38L24 24L28 28Z" fill="#b7dcf7"/><path d="M38 10L28 28L24 24Z" fill="#de1743"/>`,
  Favorites: `
    <defs>
      <radialGradient id="berry" cx=".35" cy=".08" r=".93"><stop stop-color="#ffa0b8"/><stop offset=".52" stop-color="#ff4877"/><stop offset="1" stop-color="#c40849"/></radialGradient>
    </defs>
    <path d="M24 44C18 40 2 29 2 17C2 4 17 1 24 11C31 1 46 4 46 17C46 29 30 40 24 44Z" fill="url(#berry)" stroke="#ff89ac" stroke-width="1.2"/>
    <path d="M6 17C6 9 15 6 20 12C14 10 9 14 8 20Q6 21 6 17M28 12Q36 4 42 14Q35 10 28 12" fill="#fff" opacity=".62"/>`,
  Upload: `
    <defs>
      <linearGradient id="cloud" x2=".2" y2="1"><stop stop-color="white"/><stop offset=".52" stop-color="#e0f6ff"/><stop offset="1" stop-color="#81bbff"/></linearGradient>
    </defs>
    <path d="M12 39a11 11 0 0 1-2-22a14 14 0 0 1 27-1a12 12 0 0 1-1 23Z" fill="url(#cloud)" stroke="#ecfaff"/>
    <path d="M24 32V16M17 23L24 16L31 23" fill="none" stroke="#236be8" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`,
  Downloaded: `
    <defs>
      <linearGradient id="mint" x2=".1" y2="1"><stop stop-color="#65fbe3"/><stop offset="1" stop-color="#00a487"/></linearGradient>
    </defs>
    <path d="M3 35V11Q3 6 8 6H18L23 11H40Q45 11 45 16V35Z" fill="#00a892" stroke="#82eed9"/>
    <rect x="6" y="14" width="36" height="18" rx="3" fill="white"/>
    <rect x="2" y="17" width="44" height="25" rx="5" fill="url(#mint)" stroke="#94f9e6"/>
    <path d="M24 22V35M18 29L24 35L30 29" fill="none" stroke="white" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>`,
};
Object.keys(dockArt).forEach((k, i) => {
  let b = document.createElement("button");
  b.setAttribute("aria-label", k);
  b.innerHTML = `<svg viewBox="0 0 48 48" aria-hidden="true">${dockArt[k]}</svg><span>${k}</span>`;
  b.onclick = () => show(i);
  dock.append(b);
});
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
