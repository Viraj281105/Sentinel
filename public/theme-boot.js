// Runs before the first paint so the window never flashes the wrong theme. It is a separate
// file because the Content Security Policy forbids inline scripts. The rules are those of
// src/lib/appearance.ts; src/lib/appearance.test.ts fails if the two drift apart.
(function () {
  var saved = {};
  try {
    var parsed = JSON.parse(localStorage.getItem("sentinel.appearance"));
    if (parsed && typeof parsed === "object") saved = parsed;
  } catch {
    // No readable settings: use the defaults.
  }
  function asks(query) {
    return typeof window.matchMedia === "function" ? window.matchMedia(query).matches : null;
  }
  function oneOf(value, allowed) {
    return allowed.indexOf(value) === -1 ? allowed[0] : value;
  }
  var theme = oneOf(saved.theme, ["glass", "light", "system"]);
  if (theme === "system") theme = asks("(prefers-color-scheme: dark)") === false ? "light" : "glass";
  var root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.accent = oneOf(saved.accent, ["emerald", "cyan", "azure", "violet", "pink"]);
  root.dataset.motion = saved.reduceMotion === true || asks("(prefers-reduced-motion: reduce)") ? "reduced" : "full";
  root.dataset.transparency =
    saved.reduceTransparency === true || asks("(prefers-reduced-transparency: reduce)") ? "reduced" : "full";
  root.style.colorScheme = theme === "light" ? "light" : "dark";
})();
