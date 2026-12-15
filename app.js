/* ytmock — YouTube appearance simulator */
"use strict";

const $ = (s) => document.querySelector(s);

const stage = $("#stage");
const player = $("#player");
const videoBox = $("#videoBox");
const videoImg = $("#videoImg");
const thumbBox = $("#thumbBox");
const thumbImg = $("#thumbImg");
const tpPreview = $("#tpPreview");
const tpImg = $("#tpImg");
const cinemaSlot = $("#cinemaSlot");
const primarySlot = $("#primarySlot");
const fileInput = $("#fileInput");

const AR_MIN = 0.25;
const AR_MAX = 4;
const ZOOM_MAX = 8;

const state = {
  ar: 16 / 9,
  cinema: false,
};
let stageScale = 1;

const hasImg = () => document.body.classList.contains("has-img");
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/* ================= framing (zoom + pan) =================
   One framing state = { x, y, zoom }. x / y are 0–100 % of the
   overflow (how far the image is shifted within its box), zoom is a
   multiplier on top of "cover". Each framing can drive several views
   (the thumbnail has the sidebar box and the inspector preview). */

function makeFraming(views, scaleOf) {
  const f = { x: 50, y: 50, zoom: 1, views, scaleOf, onChange: null };

  f.geom = (cont) => {
    const img = views[0][0];
    const nw = img.naturalWidth;
    const nh = img.naturalHeight;
    const cw = cont.clientWidth;
    const ch = cont.clientHeight;
    const s = Math.max(cw / nw, ch / nh) * f.zoom;
    const dw = nw * s;
    const dh = nh * s;
    return { cw, ch, dw, dh, left: (-(dw - cw) * f.x) / 100, top: (-(dh - ch) * f.y) / 100 };
  };

  f.render = () => {
    if (!views[0][0].naturalWidth) return;
    for (const [img, cont] of views) {
      if (!cont.clientWidth) continue;
      const g = f.geom(cont);
      img.style.width = g.dw + "px";
      img.style.height = g.dh + "px";
      img.style.left = g.left + "px";
      img.style.top = g.top + "px";
    }
    if (f.onChange) f.onChange();
  };

  f.setZoom = (z) => {
    f.zoom = clamp(z, 1, ZOOM_MAX);
    f.render();
  };

  /* zoom keeping the point under the cursor fixed */
  f.zoomAt = (cont, z, mx, my) => {
    if (!views[0][0].naturalWidth) return;
    const g0 = f.geom(cont);
    const u = (mx - g0.left) / g0.dw;
    const v = (my - g0.top) / g0.dh;
    f.zoom = clamp(z, 1, ZOOM_MAX);
    const g1 = f.geom(cont);
    const ox = g1.dw - g1.cw;
    const oy = g1.dh - g1.ch;
    f.x = ox > 0.5 ? clamp(((u * g1.dw - mx) / ox) * 100, 0, 100) : 50;
    f.y = oy > 0.5 ? clamp(((v * g1.dh - my) / oy) * 100, 0, 100) : 50;
    f.render();
  };

  f.reset = () => {
    f.x = 50;
    f.y = 50;
    f.zoom = 1;
    f.render();
  };

  for (const [, cont] of views) {
    const scale = () => scaleOf(cont);
    let drag = null;
    cont.addEventListener("pointerdown", (e) => {
      if (!hasImg() || e.button !== 0) return;
      const g = f.geom(cont);
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: f.x, sy: f.y, ox: g.dw - g.cw, oy: g.dh - g.ch };
      cont.setPointerCapture(e.pointerId);
      cont.classList.add("panning");
      e.preventDefault();
    });
    cont.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = (e.clientX - drag.x) / scale();
      const dy = (e.clientY - drag.y) / scale();
      if (drag.ox > 1) f.x = clamp(drag.sx - (dx / drag.ox) * 100, 0, 100);
      if (drag.oy > 1) f.y = clamp(drag.sy - (dy / drag.oy) * 100, 0, 100);
      f.render();
    });
    const end = (e) => {
      if (drag && e.pointerId === drag.id) {
        drag = null;
        cont.classList.remove("panning");
      }
    };
    cont.addEventListener("pointerup", end);
    cont.addEventListener("pointercancel", end);
    cont.addEventListener(
      "wheel",
      (e) => {
        if (!hasImg()) return;
        e.preventDefault();
        const r = cont.getBoundingClientRect();
        const s = scale();
        const k = Math.exp(-e.deltaY * 0.0015);
        f.zoomAt(cont, f.zoom * k, (e.clientX - r.left) / s, (e.clientY - r.top) / s);
      },
      { passive: false }
    );
    cont.addEventListener("dblclick", () => {
      if (hasImg()) f.reset();
    });
  }
  return f;
}

const stageScaleOf = () => stageScale;
const video = makeFraming([[videoImg, videoBox]], stageScaleOf);
const thumb = makeFraming(
  [
    [thumbImg, thumbBox],
    [tpImg, tpPreview],
  ],
  (cont) => (cont === tpPreview ? 1 : stageScale)
);

/* zoom slider + % field bound to a framing */
function bindZoom(f, slider, num, resetBtn) {
  const sync = () => {
    const pct = Math.round(f.zoom * 100);
    slider.value = pct;
    if (document.activeElement !== num) num.value = pct;
  };
  f.onChange = sync;
  slider.addEventListener("input", () => f.setZoom(+slider.value / 100));
  num.addEventListener("change", () => {
    const v = parseFloat(num.value);
    f.setZoom(isFinite(v) ? v / 100 : 1);
    num.value = Math.round(f.zoom * 100);
  });
  resetBtn.addEventListener("click", f.reset);
}
bindZoom(video, $("#vZoom"), $("#vZoomNum"), $("#vReset"));
bindZoom(thumb, $("#tZoom"), $("#tZoomNum"), $("#tReset"));

/* copy the video framing's visible center + scale onto the 16:9 thumbnail */
$("#tFromVideo").addEventListener("click", () => {
  if (!videoImg.naturalWidth) return;
  const nw = videoImg.naturalWidth;
  const nh = videoImg.naturalHeight;
  const gv = video.geom(videoBox);
  // visible region of the video, in image pixels
  const cx = ((gv.cw / 2 - gv.left) / gv.dw) * nw;
  const cy = ((gv.ch / 2 - gv.top) / gv.dh) * nh;
  const visW = (gv.cw / gv.dw) * nw;
  const visH = (gv.ch / gv.dh) * nh;
  // pick a thumbnail zoom that shows about the same amount
  const cover = Math.max(16 / nw, 9 / nh);
  const want = Math.min(16 / visW, 9 / visH);
  thumb.zoom = clamp(want / cover, 1, ZOOM_MAX);
  const s = cover * thumb.zoom;
  const ox = nw * s - 16;
  const oy = nh * s - 9;
  thumb.x = ox > 0.001 ? clamp(((cx * s - 8) / ox) * 100, 0, 100) : 50;
  thumb.y = oy > 0.001 ? clamp(((cy * s - 4.5) / oy) * 100, 0, 100) : 50;
  thumb.render();
});

/* ================= aspect ratio ================= */

const arW = $("#arW");
const arH = $("#arH");
const arVal = $("#arVal");
const arSlider = $("#arSlider");

const arToSlider = (ar) => Math.round(((Math.log(ar) - Math.log(AR_MIN)) / (Math.log(AR_MAX) - Math.log(AR_MIN))) * 1000);
const sliderToAr = (v) => Math.exp(Math.log(AR_MIN) + (v / 1000) * (Math.log(AR_MAX) - Math.log(AR_MIN)));
const fmt = (n) => String(+n.toFixed(2));

/* source: "slider" | "fields" | "preset" */
function setAr(ar, source, w, h) {
  state.ar = clamp(ar, AR_MIN, AR_MAX);
  if (source !== "slider") arSlider.value = arToSlider(state.ar);
  if (source === "preset") {
    arW.value = w;
    arH.value = h;
  } else if (source === "slider") {
    if (state.ar >= 1) {
      arW.value = fmt(state.ar);
      arH.value = 1;
    } else {
      arW.value = 1;
      arH.value = fmt(1 / state.ar);
    }
  }
  arVal.textContent = state.ar.toFixed(2);
  document.querySelectorAll("#presets .chip").forEach((b) => {
    const v = b.dataset.w / b.dataset.h;
    b.classList.toggle("active", Math.abs(state.ar - v) / v < 0.005);
  });
  layoutBoxes();
}

function fromFields() {
  const w = parseFloat(arW.value);
  const h = parseFloat(arH.value);
  if (w > 0 && h > 0) setAr(w / h, "fields");
}
arW.addEventListener("input", fromFields);
arH.addEventListener("input", fromFields);
/* also accept "21:9" or "2.39" typed / pasted into the width field */
arW.addEventListener("paste", (e) => {
  const t = e.clipboardData.getData("text").trim();
  const m = t.match(/^([\d.]+)\s*[:x×/]\s*([\d.]+)$/);
  if (m) {
    e.preventDefault();
    arW.value = m[1];
    arH.value = m[2];
    fromFields();
  }
});
arSlider.addEventListener("input", () => setAr(sliderToAr(+arSlider.value), "slider"));
document.querySelectorAll("#presets .chip").forEach((b) => {
  b.addEventListener("click", () => setAr(b.dataset.w / b.dataset.h, "preset", b.dataset.w, b.dataset.h));
});

/* The player frame follows the aspect ratio like the real watch page:
   wider than 16:9 shrinks the frame height (no letterbox bands),
   taller than 16:9 keeps the 16:9 frame and pillarboxes the video.
   In cinema mode the full-width band shrinks the same way. */
function layoutBoxes() {
  player.style.height = "";
  const w = player.clientWidth;
  const maxH = state.cinema ? 870 : Math.round((w * 9) / 16);
  const h = Math.min(maxH, Math.round(w / state.ar));
  player.style.height = h + "px";

  let bw, bh;
  if (state.ar >= w / h) {
    bw = w;
    bh = w / state.ar;
  } else {
    bh = h;
    bw = h * state.ar;
  }
  videoBox.style.width = bw + "px";
  videoBox.style.height = bh + "px";
  video.render();
}

/* ================= image import ================= */

let imgName = "";

function loadFile(file) {
  if (!file || !file.type.startsWith("image/")) return;
  imgName = file.name || "貼り付けた画像";
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    for (const el of [videoImg, thumbImg, tpImg, $("#dropImg")]) el.src = url;
    // wait until the visible images have decoded so naturalWidth is set
    Promise.all([videoImg.decode(), thumbImg.decode()]).catch(() => {}).then(() => {
      stage.classList.add("has-img");
      document.body.classList.add("has-img");
      $("#dropTitle").textContent = imgName;
      $("#dropSub").textContent = img.naturalWidth + "×" + img.naturalHeight + " ・ クリックで差し替え";
      video.reset();
      thumb.reset();
    });
  };
  img.src = url;
}

$("#btnImport").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", (e) => {
  loadFile(e.target.files[0]);
  fileInput.value = "";
});
videoBox.addEventListener("click", () => {
  if (!hasImg()) fileInput.click();
});
tpPreview.addEventListener("click", () => {
  if (!hasImg()) fileInput.click();
});

/* drop anywhere on the window */
let dragDepth = 0;
addEventListener("dragenter", (e) => {
  if (![...e.dataTransfer.types].includes("Files")) return;
  dragDepth++;
  document.body.classList.add("dragging");
});
addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) document.body.classList.remove("dragging");
});
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", (e) => {
  e.preventDefault();
  dragDepth = 0;
  document.body.classList.remove("dragging");
  loadFile(e.dataTransfer.files[0]);
});
document.addEventListener("paste", (e) => {
  if (e.target === arW) return;
  for (const item of e.clipboardData.items) {
    if (item.type.startsWith("image/")) {
      loadFile(item.getAsFile());
      break;
    }
  }
});

/* ================= display options ================= */

function applyTheme(dark) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  stage.classList.toggle("dark", dark);
  stage.classList.toggle("light", !dark);
  $("#themeLabel").textContent = dark ? "ダーク" : "ライト";
}
$("#btnTheme").addEventListener("click", () => applyTheme(document.documentElement.dataset.theme !== "dark"));

$("#optCinema").addEventListener("change", (e) => {
  state.cinema = e.target.checked;
  (state.cinema ? cinemaSlot : primarySlot).appendChild(player);
  layoutBoxes();
});
$("#optSeek").addEventListener("change", (e) => stage.classList.toggle("seek", e.target.checked));

/* ================= text (inspector fields <-> stage) ================= */

function bindText(input, targets) {
  input.addEventListener("input", () => {
    for (const t of targets) t.textContent = input.value;
  });
  for (const t of targets) {
    t.contentEditable = "true";
    t.spellcheck = false;
    t.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        t.blur();
      }
    });
    t.addEventListener("input", () => {
      input.value = t.textContent;
      for (const o of targets) if (o !== t) o.textContent = t.textContent;
    });
  }
}
bindText($("#inTitle"), [$("#videoTitle"), $("#recTitle")]);
bindText($("#inViews"), [$("#viewCount")]);
bindText($("#inLikes"), [$("#likeCount")]);

/* ================= recommended list (solid, eye-friendly colors) ================= */

const REC_COLORS = ["#9db4a0", "#a3b6c6", "#c6b49d", "#b0a4c0", "#c0a4a8", "#9fbfb8", "#bfb89f", "#a8adb8"];
const REC_DUR = ["3:42", "10:15", "0:58", "24:30", "7:21", "1:05:44", "15:08", "4:56"];
const recList = $("#recList");
REC_COLORS.forEach((color, i) => {
  const item = document.createElement("div");
  item.className = "yt-rec";
  item.innerHTML =
    '<div class="yt-thumb solid"><div class="yt-thumb-fill"></div>' +
    '<span class="yt-dur">' + REC_DUR[i] + "</span></div>" +
    '<div class="yt-rec-info">' +
    '<span class="bar-line w' + (i % 2 ? 85 : 95) + '"></span>' +
    '<span class="bar-line w' + (i % 3 ? 55 : 70) + '"></span>' +
    '<span class="bar-line thin w60"></span>' +
    "</div>";
  item.querySelector(".yt-thumb-fill").style.background = color;
  recList.appendChild(item);
});

/* ================= stage scaling (fit any screen) ================= */

const stageOuter = $("#stageOuter");
const stageFrame = $("#stageFrame");

function fitStage() {
  const availW = stageOuter.clientWidth - 32;
  const availH = stageOuter.clientHeight - 32;
  stageScale = Math.max(0.05, Math.min(availW / 1920, availH / 1080));
  stage.style.transform = "scale(" + stageScale + ")";
  stageFrame.style.width = 1920 * stageScale + "px";
  stageFrame.style.height = 1080 * stageScale + "px";
}
addEventListener("resize", () => {
  fitStage();
  thumb.render();
});

/* ================= screenshot =================
   Two layers, composited on a canvas at 1x or 2x:
   1. the user's image, drawn directly with high-quality resampling
      (the browser's SVG <foreignObject> path downsamples images
      coarsely, which was the cause of the blurry/jagged output);
   2. the rest of the page rasterized through SVG <foreignObject>
      as vectors at the output resolution, with the images removed
      and their black backdrops made transparent. */

function cloneWithStyles(node) {
  const clone = node.cloneNode(true);
  const src = [node, ...node.querySelectorAll("*")];
  const dst = [clone, ...clone.querySelectorAll("*")];
  for (let i = 0; i < src.length; i++) {
    const cs = getComputedStyle(src[i]);
    let css = "";
    for (let j = 0; j < cs.length; j++) {
      const p = cs[j];
      css += p + ":" + cs.getPropertyValue(p) + ";";
    }
    dst[i].setAttribute("style", css);
    dst[i].removeAttribute("contenteditable");
  }
  return clone;
}

/* element rect in stage coordinates (unscaled 1920x1080) */
function stageRect(el) {
  const s = stage.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return {
    x: (r.left - s.left) / stageScale,
    y: (r.top - s.top) / stageScale,
    w: r.width / stageScale,
    h: r.height / stageScale,
  };
}

/* progressive halving keeps large downscales smooth */
function resampled(img, w, h) {
  let src = img;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  while (sw / 2 >= w && sh / 2 >= h) {
    const c = document.createElement("canvas");
    c.width = Math.round(sw / 2);
    c.height = Math.round(sh / 2);
    const x = c.getContext("2d");
    x.imageSmoothingQuality = "high";
    x.drawImage(src, 0, 0, c.width, c.height);
    src = c;
    sw = c.width;
    sh = c.height;
  }
  return src;
}

function drawFramed(ctx, k, img, cont, clipEl) {
  const cr = stageRect(cont);
  const clip = stageRect(clipEl);
  const radius = parseFloat(getComputedStyle(clipEl).borderTopLeftRadius) || 0;
  const g = { left: parseFloat(img.style.left), top: parseFloat(img.style.top), w: parseFloat(img.style.width), h: parseFloat(img.style.height) };

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(clip.x, clip.y, clip.w, clip.h, radius);
  ctx.clip();
  ctx.fillStyle = "#000";
  ctx.fillRect(clip.x, clip.y, clip.w, clip.h);
  ctx.beginPath();
  ctx.rect(cr.x, cr.y, cr.w, cr.h);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(resampled(img, g.w * k, g.h * k), cr.x + g.left, cr.y + g.top, g.w, g.h);
  ctx.restore();
}

async function screenshot() {
  const k = +$("#outScale").value;
  const png = $("#outFormat").value === "png";
  const W = 1920 * k;
  const H = 1080 * k;

  const clone = cloneWithStyles(stage);
  clone.style.transform = "none";
  clone.style.width = "1920px";
  clone.style.height = "1080px";
  clone.style.background = "transparent";
  clone.querySelector(".flash").remove();
  if (hasImg()) {
    for (const sel of ["#player", "#videoBox", "#thumbBox", ".yt-rec.user .yt-thumb"]) {
      clone.querySelector(sel).style.background = "transparent";
    }
    clone.querySelector("#videoImg").remove();
    clone.querySelector("#thumbImg").remove();
  }

  const wrap = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
  wrap.appendChild(clone);
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 1920 1080">' +
    '<foreignObject width="1920" height="1080">' +
    new XMLSerializer().serializeToString(wrap) +
    "</foreignObject></svg>";

  const overlay = new Image();
  await new Promise((resolve, reject) => {
    overlay.onload = resolve;
    overlay.onerror = reject;
    overlay.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.scale(k, k);
  ctx.fillStyle = getComputedStyle(stage).backgroundColor;
  ctx.fillRect(0, 0, 1920, 1080);
  if (hasImg()) {
    drawFramed(ctx, k, videoImg, videoBox, player);
    drawFramed(ctx, k, thumbImg, thumbBox, thumbBox.parentElement);
  }
  ctx.drawImage(overlay, 0, 0, 1920, 1080);

  const blob = await new Promise((r) => canvas.toBlob(r, png ? "image/png" : "image/jpeg", 0.98));
  const ts = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const name =
    "ytmock_" + ts.getFullYear() + pad(ts.getMonth() + 1) + pad(ts.getDate()) +
    "_" + pad(ts.getHours()) + pad(ts.getMinutes()) + pad(ts.getSeconds()) + (png ? ".png" : ".jpg");

  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);

  const flash = $("#flash");
  flash.classList.remove("on");
  void flash.offsetWidth;
  flash.classList.add("on");
}

const btnShot = $("#btnShot");
async function runShot() {
  if (btnShot.disabled) return;
  btnShot.disabled = true;
  $("#shotLabel").textContent = "保存中…";
  try {
    await screenshot();
    $("#shotLabel").textContent = "保存しました";
  } catch (err) {
    console.error("screenshot failed:", err);
    $("#shotLabel").textContent = "保存できませんでした";
  }
  setTimeout(() => {
    btnShot.disabled = false;
    $("#shotLabel").textContent = "画像を保存";
  }, 1200);
}
btnShot.addEventListener("click", runShot);
addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
    e.preventDefault();
    runShot();
  }
});

/* ================= init ================= */

fitStage();
setAr(16 / 9, "preset", 16, 9);
