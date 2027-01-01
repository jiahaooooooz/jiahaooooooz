"use strict";

// Offline only. Source artwork stays untouched. Run with sharp 0.35.5.
const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const sharp = require("sharp");
const root = path.resolve(__dirname, "..");
const avif = { quality: 80, effort: 5, chromaSubsampling: "4:4:4" };
const ui = { ...avif, quality: 78 };
const lossless = { lossless: true, effort: 5 };
const fine = { nearLossless: true, quality: 90, effort: 5 };
const preview = { quality: 78, alphaQuality: 94, effort: 6, smartSubsample: true };
const pixelCards = ["dino", "alien", "burger", "earth", "jelly"];
// A zero width keeps the source resolution. Always encode from the master,
// including when making replacements for an older responsive WebP.
function screens(prefix, names, widths) {
  return names.flatMap(name => [...widths, 0].map(width =>
    [`insta360/connect/${prefix}-${name}.jpg`, width, ui]));
}
const sizes = [
  ...["kuaishou/mockup", "kuaishou/body/tommy", "insta360/camera/camera-icons-opt",
    "match/study/analysis", "match/study/questionnaire", "match/hand"]
    .map(name => [name + ".png", 0, lossless]),
  ["insta360/connect-room.jpg", 0, { ...avif, quality: 65 }],
  ["insta360/connect-panel.webp", 0, { ...avif, quality: 90 }],
  ["insta360/cover.png", 0, { ...avif, quality: 64 }],
  // Preserve the original responsive artwork and colour profiles. The same
  // full-size candidates are used by the posters and the animation layers.
  ...pixelCards.flatMap(card => [512, 1024, 2048].map(width =>
    [`23dpixel/${card}-${width}.webp`, 0, { ...avif, quality: 90 }])),
  ...["product", "assurance"].flatMap(screen => [828, 1242].map(width =>
    [`kuaishou/${screen}-${width}.webp`, 0, { ...avif, quality: 84 }])),
  ...["a", "b", "feed", "network"].map(name =>
    [`match/profile-${name}.webp`, 0, { ...avif, quality: 87 }]),
  ...["screening", "prototypes"].map(name =>
    [`match/study/${name}.webp`, 0, { ...avif, quality: 90 }]),
  ...screens("display", ["before", "after"], [640, 1200]),
  ...screens("remote", ["adjustment", "focus", "layout", "menu", "settings", "switch"], [960, 1600, 2560]),
  ...screens("tablet", ["drag", "drop", "overview", "result", "select"], [640, 1200]),
  ...screens("tablet", ["layout", "settings"], [960, 1600]),
  ["kuaishou/body/benefits.png", 0, { ...avif, quality: 91 }],
  ["kuaishou/body/benefits.png", 1472, avif],
  ["kuaishou/body/product.webp", 436, avif],
  ...["product", "panel"].map(name => [`kuaishou/body/${name}.webp`, 0, { ...avif, quality: 90 }]),
  ["insta360/camera/tone-comparison.webp", 1280, avif],
  ...["camera/tone-comparison", "delivery/connect-handoff", "camera/x5", "camera/luna-ultra"]
    .map(name => [`insta360/${name}.webp`, 0, { ...avif, quality: 95 }]),
  ["insta360/delivery/connect-handoff.webp", 1472, fine],
  ["insta360/camera/x5.webp", 1472, fine],
  ["insta360/camera/luna-ultra.webp", 1472, fine],
  ["kuaishou/mockup.png", 420, preview],
  ["kuaishou/product-828.webp", 216, preview],
  ["kuaishou/assurance-828.webp", 216, preview],
  ...pixelCards.map(name => [`23dpixel/${name}-512.webp`, 148, preview])
];

async function build() {
  const index = path.join(root, "index.html");
  const match = path.join(root, "match.css");
  let html = await fs.readFile(index, "utf8");
  let css = await fs.readFile(match, "utf8");
  const outputs = [];
  // Match git hash-object without spawning a process or piping large images.
  function update(text, url, bytes) {
    if (!text.includes(url + "?v=")) throw Error("Missing versioned reference to " + url);
    const version = createHash("sha1").update(`blob ${Buffer.byteLength(bytes)}\0`)
      .update(bytes).digest("hex").slice(0, 8);
    return text.replaceAll(new RegExp(url.replaceAll(".", "\\.") + "\\?v=[0-9a-f]{8}", "g"),
      url + "?v=" + version);
  }
  for (const [name, width, settings] of sizes) {
    const source = "assets/" + name;
    const format = settings.chromaSubsampling ? "avif" : "webp";
    const suffix = settings === preview ? "preview" : width;
    const file = width ? source.replace(/(-\d+)?\.\w+$/, `-${suffix}.${format}`)
      : source.replace(/\.\w+$/, "." + format);
    if (file === source) throw Error("Cannot replace original " + source);
    const input = await fs.readFile(path.join(root, source));
    const image = sharp(input);
    const meta = await image.metadata();
    if (width > meta.width) throw Error("Review the new source resolution of " + source);
    if (meta.hasProfile) image.keepIccProfile();
    if (width) image.resize({width, kernel: "lanczos3"});
    const data = await image.toFormat(format, settings).toBuffer();
    outputs.push([file, data]);
    if (process.argv.includes("--verbose")) console.log(file, data.length);
    if (name === "match/hand.png") {
      css = update(css, file, data);
    } else {
      if (html.includes(source + "?v=")) html = update(html, source, input);
      html = update(html, file, data);
    }
  }
  html = update(html, "match.css", css);
  for (const [file, data] of outputs) await fs.writeFile(path.join(root, file), data);
  await fs.writeFile(match, css);
  await fs.writeFile(index, html);
  console.log(`${outputs.length} responsive images, ${outputs.reduce((sum, [, b]) => sum + b.length, 0)} bytes`);
}

build().catch(error => { console.error(error); process.exitCode = 1; });
