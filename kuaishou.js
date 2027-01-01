"use strict";

// Figma 216:11644 → 216:12195 → 216:12353. Only the contents of the
// 414 × 896 display move. Keep the hero image in place under the scrim.
window.buildKuaishouCover = function (scene) {
  scene.images = scene.cover.querySelector(".ks-device").querySelectorAll("img");
  const screen = scene.cover.querySelector(".ks-screen");
  const panel = screen.querySelector(".ks-panel");
  const scroll = panel.querySelector(".ks-scroll");
  const header = scene.layer(panel, "ks-pinned");
  const title = new Image();
  title.alt = "";
  title.fetchPriority = "high";
  title.src = "assets/kuaishou/title.webp?v=3fe4e320";
  header.append(title);

  scene.steps = 3;
  scene.interval = 4000;
  scene.stop = .25; // Preview at 1s, 5s and 9s, between gestures.
  const duration = scene.steps * scene.interval;
  function animate(node, keys) {
    scene.tracks.push([node, keys.map(([ms, props, easing = "linear"]) =>
      ({offset: ms / duration, ...props, easing}))]);
  }
  const y = value => ({transform: `translateY(${value}%)`});
  const shift = pixels => y(-100 * pixels / 1168);
  const rise = "cubic-bezier(.18,.85,.24,1)";
  const close = "cubic-bezier(.45,0,.76,.38)";
  const flick = "cubic-bezier(.19,.7,.26,1)";

  // The demo repeats each pass halfway through the cover loop. Reset the
  // highlight offscreen so the extra pass never sweeps backwards.
  function lightPass(host, name, start, end, passes = 1) {
    const layer = scene.layer(host, name);
    const light = layer.appendChild(document.createElement("i"));
    // A strip three times the entry width puts the midpoint one full
    // width outside each end. Its painted rectangle stays fixed.
    const [left, right] = name === "ks-entry"
      ? [{backgroundPosition: "100% 0%"}, {backgroundPosition: "0% 0%"}]
      : [{transform: "translateX(-100%)"}, {transform: "translateX(100%)"}];
    const cycle = duration / passes;
    const keys = [];
    for (let i = 0; i < passes; i++) {
      const offset = cycle * i;
      keys.push([offset, left], [offset + start, left, "ease-in-out"],
        [offset + end, right], [offset + cycle, right]);
    }
    animate(light, keys);
    return layer;
  }
  const authorization = (host, passes) => lightPass(host, "ks-entry", 850, 1930, passes);
  const seal = (host, passes) => lightPass(host, "ks-seal", 3050, 4320, passes);
  const entry = authorization(screen.querySelector(".ks-detail"));
  const touch = entry.appendChild(document.createElement("i"));
  animate(touch, [
    [0, {opacity: 0}], [1950, {opacity: 0, transform: "scale(.3)"}, "ease-out"],
    [2100, {opacity: .68, transform: "scale(.65)"}, "ease-out"],
    [2350, {opacity: 0, transform: "scale(1.5)"}], [duration, {opacity: 0}]
  ]);
  animate(screen.querySelector(".ks-scrim"), [
    [0, {opacity: 0}], [2190, {opacity: 0}, "ease-out"], [2640, {opacity: .5}],
    [11040, {opacity: .5}, "ease-in-out"], [11630, {opacity: 0}], [duration, {opacity: 0}]
  ]);
  animate(panel, [
    [0, y(101)], [2190, y(101), rise], [2880, y(0)],
    [11040, y(0), close], [11580, y(101)], [duration, y(101)]
  ]);

  seal(scroll);
  const screens = document.querySelector("#ks-flow .ks-screens");
  if (screens) {
    authorization(screens.querySelector(".ks-product-page"), 2);
    seal(screens.querySelector(".ks-flagship-sheet"), 2);
  }

  // Short reading stop on the credentials, then a second swipe to the
  // compensation steps. Reset the scroll position only while offscreen.
  animate(scroll, [
    [0, shift(0)], [5470, shift(0), "ease-in"], [5610, shift(56), flick],
    [6490, shift(293)], [7730, shift(293), "ease-in"], [7860, shift(335), flick],
    [8710, shift(494)], [11600, shift(494), "step-end"], [duration, shift(0)]
  ]);
  animate(header, [
    [0, {opacity: 0}], [5590, {opacity: 0}, "ease-out"], [5750, {opacity: 1}],
    [11600, {opacity: 1}, "step-end"], [duration, {opacity: 0}]
  ]);
};
