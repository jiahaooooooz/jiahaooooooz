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

  // The authorization row at y=689 is the entry point, with its own
  // short light pass and contact feedback just before the sheet opens.
  const entry = scene.layer(screen.querySelector(".ks-detail"), "ks-entry");
  const flash = entry.appendChild(document.createElement("i"));
  const touch = entry.appendChild(document.createElement("i"));
  animate(flash, [
    [0, {transform: "translateX(-100%)"}],
    [850, {transform: "translateX(-100%)"}, "ease-in-out"],
    [1930, {transform: "translateX(100%)"}],
    [duration, {transform: "translateX(100%)"}]
  ]);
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

  // Light only catches the stamped metal, never the text behind the mark.
  const seal = scene.layer(scroll, "ks-seal");
  const glint = seal.appendChild(document.createElement("i"));
  animate(glint, [
    [0, {transform: "translateX(-100%)"}],
    [3050, {transform: "translateX(-100%)"}, "ease-in-out"],
    [4320, {transform: "translateX(100%)"}],
    [duration, {transform: "translateX(100%)"}]
  ]);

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
