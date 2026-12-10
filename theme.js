/*
 * The Ghost app's look on the TV, ported from its own code (Theme.kt, Glass.kt, Leaf.kt):
 *  - Room Glow's colours (glowPalette), here from the album cover's colours instead of the lights;
 *  - Blue Java's background (Backdrop): the dark tint, three drifting lights, the giant faint leaf, smoke, sparks;
 *  - the colours glide to a new album's as the app's do (about a second).
 * Sets the page's CSS colours (--bg, --bg2, --p, --a, --tx, --tx2, --on) as it goes.
 */
(function () {
  'use strict';
  // ---- colours (Compose's Color.hsv / lerp)
  function hsv2rgb(h, s, v) { h = ((h % 360) + 360) % 360; var c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c, r, g, b;
    if (h < 60) { r = c; g = x; b = 0; } else if (h < 120) { r = x; g = c; b = 0; } else if (h < 180) { r = 0; g = c; b = x; } else if (h < 240) { r = 0; g = x; b = c; } else if (h < 300) { r = x; g = 0; b = c; } else { r = c; g = 0; b = x; }
    return [r + m, g + m, b + m]; }
  function rgb2hsv(c) { var r = c[0], g = c[1], b = c[2], mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h = 0;
    if (d) { h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
    return [h, mx ? d / mx : 0, mx]; }
  function lerp(a, b, k) { return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; }
  function lum(c) { function f(x) { return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); } return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); }
  function hex(n) { return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; }

  /** Room Glow (Theme.kt glowPalette): [lights] the colours, brightest first (0..1 rgb). */
  function glowPalette(lights) {
    if (!lights.length) return { bg: hex(0x06070A), bg2: hex(0x11131A), p: hex(0x7D8AA6), a: hex(0x98A4BE), tx: hex(0xDFE4EE), tx2: hex(0x7C8498), on: hex(0x06070A) };
    var first = rgb2hsv(lights[0]);
    function apart(a, b) { var d = Math.abs(a - b); return d > 180 ? 360 - d : d; }
    var other = lights.slice(1).map(rgb2hsv).filter(function (o) { return apart(o[0], first[0]) > 28 || Math.abs(o[1] - first[1]) > 0.4; })[0];
    var p = hsv2rgb(first[0], Math.min(first[1], 0.82), 0.97);
    var a = other ? hsv2rgb(other[0], Math.min(other[1], 0.80), 1) : hsv2rgb((first[0] + 38) % 360, Math.min(first[1] * 0.9, 0.75), 1);
    var tint = Math.min(0.62, Math.max(0.12, first[1]));
    return { bg: hsv2rgb(first[0], tint, 0.065), bg2: hsv2rgb(first[0], tint * 0.92, 0.18), p: p, a: a, tx: hex(0xF3F4F8),
      tx2: lerp(p, hex(0xA6ACBC), 0.72), on: lum(p) > 0.5 ? hex(0x0A0A10) : [1, 1, 1] };
  }
  var BLUE_DREAM = { bg: hex(0x050d1e), bg2: hex(0x0d2253), p: hex(0x4da3ff), a: hex(0x5ef0d0), tx: hex(0xeaf3ff), tx2: hex(0x8aa4c9), on: hex(0x04101f) };

  var cur = JSON.parse(JSON.stringify(BLUE_DREAM)), want = cur, root = document.documentElement.style;
  function css(c) { return 'rgb(' + Math.round(c[0] * 255) + ',' + Math.round(c[1] * 255) + ',' + Math.round(c[2] * 255) + ')'; }
  function rgba(c, al) { return 'rgba(' + Math.round(c[0] * 255) + ',' + Math.round(c[1] * 255) + ',' + Math.round(c[2] * 255) + ',' + al + ')'; }
  function apply() {
    root.setProperty('--bg', css(cur.bg)); root.setProperty('--bg2', css(cur.bg2)); root.setProperty('--p', css(cur.p)); root.setProperty('--a', css(cur.a));
    root.setProperty('--tx', css(cur.tx)); root.setProperty('--tx2', css(cur.tx2)); root.setProperty('--on', css(cur.on));
    root.setProperty('--p35', rgba(cur.p, 0.35)); root.setProperty('--p20', rgba(cur.p, 0.2)); root.setProperty('--pa', css(lerp(cur.p, cur.a, 0.6)));
  }
  apply();
  var last = performance.now();
  function glide() {
    var now = performance.now(), dt = Math.min(0.25, (now - last) / 1000); last = now;
    var k = 1 - Math.exp(-3.2 * dt), moved = false;
    ['bg', 'bg2', 'p', 'a', 'tx', 'tx2', 'on'].forEach(function (f) {
      var n = lerp(cur[f], want[f], k);
      if (Math.abs(n[0] - want[f][0]) + Math.abs(n[1] - want[f][1]) + Math.abs(n[2] - want[f][2]) > 0.004) moved = true; else n = want[f].slice();
      cur[f] = n;
    });
    apply();
    if (moved) setTimeout(glide, 40); else glide.on = false;
  }
  /** The album's colours (Music Assistant's palette: rgb 0..255 arrays), brightest first, become the theme. */
  window.GhostTheme = {
    album: function (pal) {
      var cols = [];
      if (pal) ['accent', 'primary', 'on_dark'].forEach(function (k) { var v = pal[k]; if (v && v.length === 3) cols.push([v[0] / 255, v[1] / 255, v[2] / 255]); });
      // the more colourful first, as Room Glow puts the brightest light first
      cols.sort(function (x, y) { var a = rgb2hsv(x), b = rgb2hsv(y); return b[1] * b[2] - a[1] * a[2]; });
      // a cover with no real colour in it (black and white, grey) keeps his Blue Dream strain rather than going grey
      var colourful = cols.some(function (c) { var h = rgb2hsv(c); return h[1] > 0.22 && h[2] > 0.18; });
      want = colourful ? glowPalette(cols) : BLUE_DREAM;
      if (!glide.on) { glide.on = true; last = performance.now(); glide(); }
    },
    /** Room Glow from lights (or any colours, 0..1 rgb, brightest first); none = Blue Dream. */
    lights: function (list) { want = list && list.length ? glowPalette(list) : BLUE_DREAM; if (!glide.on) { glide.on = true; last = performance.now(); glide(); } },
    now: function () { return cur; },
    rgb: function (k) { return cur[k].map(function (x) { return Math.round(x * 255); }); }
  };

  // ---- the background (Glass.kt Backdrop), 20 frames a second
  var OUTLINE = new Path2D('M12 22v-4 M7 12c-1.5 0-4.5 1.5-5 3 3.5 1.5 6 1 6 1-1.5 1.5-2 3.5-2 5 2.5 0 4.5-1.5 6-3 1.5 1.5 3.5 3 6 3 ' +
    '0-1.5-.5-3.5-2-5 0 0 2.5.5 6-1-.5-1.5-3.5-3-5-3 1.5-1 4-4 4-6-2.5 0-5.5 1.5-7 3 0-2.5-.5-5-2-7-1.5 2-2 4.5-2 7-1.5-1.5-4.5-3-7-3 0 2 2.5 5 4 6');
  function fraction(v) { var x = (Math.sin(v) * 43758.547) % 1; return x < 0 ? x + 1 : x; }
  function light(g, x, y, r, flat, c, al) {
    g.save(); g.translate(x, y); g.scale(1, flat);
    var gr = g.createRadialGradient(0, 0, 0, 0, 0, r); gr.addColorStop(0, rgba(c, al)); gr.addColorStop(1, rgba(c, 0));
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, 6.2832); g.fill(); g.restore();
  }
  function Backdrop(canvas) { this.c = canvas; this.g = canvas.getContext('2d'); this.t0 = performance.now(); }
  Backdrop.prototype.draw = function () {
    var c = this.c, g = this.g, w = 1280, h = 720, p = cur, big = Math.max(w, h), u = big / 1920;
    if (c.width !== 640) { c.width = 640; c.height = 360; }
    g.setTransform(0.5, 0, 0, 0.5, 0, 0);
    var t = (performance.now() - this.t0) / 1000 + 40;
    var bgr = g.createLinearGradient(0, 0, 0, h); bgr.addColorStop(0, css(lerp(p.bg2, p.bg, 0.3))); bgr.addColorStop(1, css(p.bg));
    g.fillStyle = bgr; g.fillRect(0, 0, w, h);
    light(g, w * 0.16 + Math.sin(t * 0.07) * w * 0.12, h * 0.22 + Math.cos(t * 0.05) * h * 0.06, big * 0.52, 0.73, p.p, 0.22);
    light(g, w * 0.86 + Math.cos(t * 0.06) * w * 0.10, h * 0.78 + Math.sin(t * 0.045) * h * 0.05, big * 0.55, 0.73, p.a, 0.12);
    light(g, w * 0.52 + Math.sin(t * 0.04) * w * 0.16, h * 1.04, big * 0.62, 0.4, p.p, 0.16);
    // the giant faint leaf
    var ls = (880 + Math.sin(t * 0.3) * 14) * u, lx = w * 0.80, ly = h * 0.54 + Math.sin(t * 0.2) * 10 * u, k = ls / 24;
    g.save(); g.translate(lx - ls / 2, ly - ls / 2); g.scale(k, k); g.strokeStyle = rgba(p.p, 0.042); g.lineWidth = 2; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(OUTLINE); g.restore();
    var smoke = lerp([0.85, 1, 0.9], p.p, 0.25);
    for (var i = 0; i < 9; i++) {
      var a = fraction(i * 91.7 + 3), b = fraction(i * 47.3 + 7), cc = fraction(i * 23.1 + 11);
      var up = (((b - t * (0.004 + 0.008 * cc)) % 1) + 1) % 1, r = (200 + 220 * fraction(i * 61.9)) * u;
      light(g, a * w + Math.sin(t * 0.22 + cc * 6.28) * 70 * u, up * (h + 500 * u) - 250 * u, r, 0.8, smoke, 0.055 * Math.sin(up * Math.PI));
    }
    var spark = lerp(p.p, [1, 1, 1], 0.6);
    for (var j = 0; j < 30; j++) {
      var a2 = fraction(j * 12.9898), b2 = fraction(j * 78.233), c2 = fraction(j * 37.719);
      var tw = 0.5 + 0.5 * Math.sin(c2 * 6.28 + t * (0.4 + a2 * 1.2)); tw = tw * tw * tw;
      var x = (a2 * w + t * 6 * (0.4 + 1.2 * b2)) % w, y = b2 * h + Math.sin(t * 0.3 + c2 * 6.28) * 14, rr = (1.4 + c2 * 2) * 3.6 * 0.7;
      var sg = g.createRadialGradient(x, y, 0, x, y, rr); sg.addColorStop(0, rgba(spark, 0.7 * tw)); sg.addColorStop(1, rgba(spark, 0));
      g.fillStyle = sg; g.beginPath(); g.arc(x, y, rr, 0, 6.2832); g.fill();
    }
    var edge = lerp(p.bg, [0, 0, 0], 0.8);
    var top = g.createLinearGradient(0, 0, 0, 110); top.addColorStop(0, rgba(edge, 0.55)); top.addColorStop(1, rgba(edge, 0)); g.fillStyle = top; g.fillRect(0, 0, w, 110);
    var bot = g.createLinearGradient(0, h - 130, 0, h); bot.addColorStop(0, rgba(edge, 0)); bot.addColorStop(1, rgba(edge, 0.7)); g.fillStyle = bot; g.fillRect(0, h - 130, w, 130);
  };
  Backdrop.prototype.start = function () { var s = this; (function loop() { s.draw(); setTimeout(function () { requestAnimationFrame(loop); }, 83); })(); };
  window.Backdrop = Backdrop;

  /** Blue Java's hexagon (Glass.kt HexShape), as an SVG path for a w x h box (corners eased off). */
  window.hexPath = function (w, h) {
    var P = [[w / 2, 0], [w, h * 0.25], [w, h * 0.75], [w / 2, h], [0, h * 0.75], [0, h * 0.25]], d = '';
    P.forEach(function (c, i) {
      var be = P[(i + 5) % 6], af = P[(i + 1) % 6];
      var a = [c[0] + (be[0] - c[0]) * 0.2, c[1] + (be[1] - c[1]) * 0.2], b = [c[0] + (af[0] - c[0]) * 0.2, c[1] + (af[1] - c[1]) * 0.2];
      d += (i ? 'L' : 'M') + a[0].toFixed(1) + ' ' + a[1].toFixed(1) + 'Q' + c[0].toFixed(1) + ' ' + c[1].toFixed(1) + ' ' + b[0].toFixed(1) + ' ' + b[1].toFixed(1);
    });
    return d + 'Z';
  };
})();
