// window.TFDraw(name, el, props): hands el to the React screen `name` when the built app has loaded React
// (window.TFReact.draw) and returns true; otherwise returns false and the caller writes its own HTML as before.
// A screen whose React view throws once is drawn by the old code for the rest of the visit.
// Callers listen for "tf:react-screens" on window to draw again with React once its file has arrived.
(function (root) {
  "use strict";
  var off = {};
  root.TFDraw = function (name, el, props) {
    var R = root.TFReact;
    if (!el || off[name] || !R || typeof R.draw !== "function") return false;
    try {
      return R.draw(name, el, props) === true;
    } catch (e) {
      off[name] = true;
      if (root.console) root.console.warn("React view '" + name + "' failed, using the built-in one", e);
      el.textContent = "";
      return false;
    }
  };
})(window);
