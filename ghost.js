/*
 * Ghost himself, as the Ghost app draws him (hood, face, the way he floats and blinks): the body code is the Ghost Music
 * app's (ghostdj.js) without the decks and headphones. Drawn on a canvas in a 100 x 116 box, scaled to the canvas.
 * ghost.mood: 'idle' (floating, looking about), 'watch' (eyes half shut, settled: a film is on), 'wait' (loading).
 */
(function () {
  'use strict';
  var Sky = '#6BB8FF', Blue = '#3F8CFF', Deep = '#2A5FD6', Mint = '#5EF0D0', Face = '#EAF6FF', Ink = '#0B1B3F', Blush = '#FF8FB3',
    Violet = '#A78BFF', Teal = '#27C4E8', Rose = '#FF9BD2';
  var sin = Math.sin, cos = Math.cos, PI = Math.PI, abs = Math.abs;

  function hex(c) { return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]; }
  function mix(a, b, f) { var x = hex(a), y = hex(b); return [0, 1, 2].map(function (i) { return Math.round(x[i] + (y[i] - x[i]) * f); }); }
  function rgba(c, a) { var v = typeof c === 'string' ? hex(c) : c; return 'rgba(' + v[0] + ',' + v[1] + ',' + v[2] + ',' + a + ')'; }

  function blink(t) {
    var a = t % 4.1, b = (t + 1.3) % 9.7;
    function shut(at) { return at < 0.16 ? abs(at - 0.08) / 0.08 : 1; }
    return Math.min(shut(a), shut(b)) * 0.92 + 0.08;
  }

  function leaf(g, x, y, r) {
    var angles = [0, 34, -34, 68, -68, 102, -102], lengths = [1, 0.88, 0.88, 0.66, 0.66, 0.40, 0.40];
    g.beginPath();
    for (var i = 0; i < 7; i++) {
      var a = angles[i] * PI / 180, l = lengths[i] * r, w = 0.17 * l;
      var px = function (u, v) { return x + u * cos(a) - v * sin(a); }, py = function (u, v) { return y + u * sin(a) + v * cos(a); };
      g.moveTo(x, y);
      g.bezierCurveTo(px(w * 1.3, -l * 0.18), py(w * 1.3, -l * 0.18), px(w * 1.2, -l * 0.72), py(w * 1.2, -l * 0.72), px(0, -l), py(0, -l));
      g.bezierCurveTo(px(-w * 1.2, -l * 0.72), py(-w * 1.2, -l * 0.72), px(-w * 1.3, -l * 0.18), py(-w * 1.3, -l * 0.18), x, y);
      g.closePath();
    }
  }

  function radial(g, x, y, r, c, a) {
    var gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, rgba(c, a)); gr.addColorStop(1, rgba(c, 0));
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 2 * PI); g.fill();
  }

  /** The hooded body and face (as in the app), at time t; nod = head tilt for the beat. */
  function body(g, t, beat) {
    var wave = function (n) { return 4.5 * sin(t * 2.4 + n * 1.7); };
    var shape = new Path2D();
    shape.moveTo(50, 5);
    shape.bezierCurveTo(70, 5, 83, 19, 83, 38); shape.bezierCurveTo(83, 50, 79, 56, 78, 62); shape.bezierCurveTo(84, 70, 86, 80, 85, 92);
    shape.quadraticCurveTo(76, 103 + wave(0), 67, 93); shape.quadraticCurveTo(58, 104 + wave(1), 50, 94);
    shape.quadraticCurveTo(42, 104 + wave(2), 33, 93); shape.quadraticCurveTo(24, 103 + wave(3), 15, 92);
    shape.bezierCurveTo(14, 80, 16, 70, 22, 62); shape.bezierCurveTo(21, 56, 17, 50, 17, 38); shape.bezierCurveTo(17, 19, 30, 5, 50, 5);
    shape.closePath();
    var breath = 5 * sin(t * 1.3);
    var top = mix(Sky, Violet, (0.5 + 0.5 * sin(t * 0.43)) * 0.6), mid = mix(Blue, Teal, (0.5 + 0.5 * sin(t * 0.31 + 2.1)) * 0.55),
      low = mix(Mint, Rose, (0.5 + 0.5 * sin(t * 0.27 + 4)) * 0.4), sway = 24 * sin(t * 0.5);
    var lg = g.createLinearGradient(50 + sway, 5, 50 - sway, 104);
    lg.addColorStop(0, rgba(top, 1)); lg.addColorStop(0.4, rgba(mid, 1)); lg.addColorStop(0.64 + breath / 100, rgba(mid, 0.5));
    lg.addColorStop(0.86, rgba(low, 0.16)); lg.addColorStop(1, rgba(low, 0));
    g.fillStyle = lg; g.fill(shape);
    g.save(); g.clip(shape);
    [Violet, Mint, Sky, Rose].forEach(function (c, n) {
      var x = 50 + 27 * sin(t * (0.5 + 0.13 * n) + n * 2.1), y = 50 + 36 * sin(t * (0.37 + 0.11 * n) + n * 1.3), r = 24 + 6 * sin(t * 0.9 + n);
      radial(g, x, y, r, c, ((n === 3 ? 0.16 : 0.3) + 0.15 * beat) * (1 - (y / 116) * 0.6));
    });
    radial(g, 34, 20, 36, '#FFFFFF', 0.4);
    radial(g, 74, 78, 40, Ink, 0.22);
    for (var n = 0; n < 3; n++) {
      var y = 110 - ((t * 16 + n * 38) % 114), bg = g.createLinearGradient(0, y - 8, 0, y + 8);
      bg.addColorStop(0, 'rgba(255,255,255,0)'); bg.addColorStop(0.5, 'rgba(255,255,255,0.2)'); bg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = bg; g.fillRect(0, y - 8, 100, 16);
    }
    var pocket = new Path2D(); pocket.moveTo(35, 80); pocket.quadraticCurveTo(50, 73, 65, 80); pocket.lineTo(62, 89); pocket.quadraticCurveTo(50, 86, 38, 89); pocket.closePath();
    g.fillStyle = rgba(Deep, 0.16); g.fill(pocket); g.strokeStyle = rgba(Deep, 0.4); g.lineWidth = 0.9; g.stroke(pocket);
    leaf(g, 50, 88.2, 8.4); g.fillStyle = rgba(Mint, 0.88); g.fill();
    g.restore();
    var edge = g.createLinearGradient(20, 8, 80, 96); edge.addColorStop(0, 'rgba(255,255,255,0.65)'); edge.addColorStop(1, 'rgba(255,255,255,0)');
    g.strokeStyle = edge; g.lineWidth = 1.1; g.stroke(shape);
    g.strokeStyle = rgba(Deep, 0.45); g.lineWidth = 0.9; g.lineCap = 'round'; g.beginPath(); g.moveTo(50, 5.5); g.lineTo(50, 16.5); g.stroke();

    // the face inside the hood
    g.fillStyle = rgba(Deep, 0.55); g.beginPath(); g.ellipse(50, 39, 24.5, 23.5, 0, 0, 2 * PI); g.fill();
    var rim = g.createLinearGradient(30, 18, 70, 62); rim.addColorStop(0, 'rgba(255,255,255,0.85)'); rim.addColorStop(1, rgba(Sky, 0.5));
    g.strokeStyle = rim; g.lineWidth = 1.6; g.stroke();
    var face = new Path2D(); face.ellipse(50, 39, 21.5, 20.5, 0, 0, 2 * PI);
    var fg = g.createRadialGradient(44, 32, 0, 44, 32, 30); fg.addColorStop(0, '#FFFFFF'); fg.addColorStop(0.6, Face); fg.addColorStop(1, '#A9D2FF');
    g.fillStyle = fg; g.fill(face);
    g.save(); g.clip(face);
    var sh = g.createLinearGradient(0, 16, 0, 34); sh.addColorStop(0, rgba(Deep, 0.3)); sh.addColorStop(1, rgba(Deep, 0));
    g.fillStyle = sh; g.beginPath(); g.ellipse(50, 21, 28, 15, 0, 0, 2 * PI); g.fill();
    g.restore();
    // eyes: half-shut and happy in the music, with a blink now and then
    var look = { x: 1.5 * sin(t * 0.6), y: 0.9 * cos(t * 0.45) }, b = Math.min(blink(t), 0.55 + 0.45 * (1 - beat));
    [-1, 1].forEach(function (side) {
      var ex = 50 + side * 9 + look.x, ey = 38 + look.y;
      g.fillStyle = Ink; g.beginPath(); g.ellipse(ex, ey, 4.3, Math.max(0.4, 6.2 * b), 0, 0, 2 * PI); g.fill();
      if (b > 0.5) { g.fillStyle = '#fff'; g.beginPath(); g.arc(ex - 1.3, ey - 2.6, 1.9, 0, 2 * PI); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.8)'; g.beginPath(); g.arc(ex + 1.5, ey + 2.2, 0.9, 0, 2 * PI); g.fill(); }
      g.fillStyle = rgba(Blush, 0.46 + 0.08 * sin(t * 1.3)); g.beginPath(); g.ellipse(50 + side * 15, 47.5, 4.5, 2.5, 0, 0, 2 * PI); g.fill();
    });
    // a big grin while the music plays
    var grin = 0.55 + 0.35 * beat;
    g.beginPath(); g.moveTo(44 + look.x, 48.5); g.quadraticCurveTo(50 + look.x, 53.5 + grin * 2, 56 + look.x, 48.5);
    g.quadraticCurveTo(50 + look.x, 48.5 - grin * 1.5, 44 + look.x, 48.5); g.closePath(); g.fillStyle = Ink; g.fill();
    g.strokeStyle = Ink; g.lineWidth = 1.5; g.stroke();
  }


  function Ghost(canvas) { this.c = canvas; this.g = canvas.getContext('2d'); this.t0 = performance.now(); this.running = false; this.mood = 'idle'; this.fps = 15; }
  Ghost.prototype.draw = function () {
    var c = this.c, g = this.g, dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W = c.clientWidth, H = c.clientHeight;
    if (!W || !H) return;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    var t = (performance.now() - this.t0) / 1000, beat = this.mood === 'wait' ? 0.5 + 0.5 * sin(t * 4) : 0;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
    var unit = Math.min(c.width / 124, c.height / 124);
    g.setTransform(unit, 0, 0, unit, (c.width - 100 * unit) / 2, (c.height - 104 * unit) / 2);
    var th = window.GhostTheme, gp = th ? th.rgb('p') : hex(Blue), ga = th ? th.rgb('a') : hex(Mint), gf = 0.5 + 0.5 * sin(t * 0.37);
    radial(g, 50, 52, 62 * (1 + 0.05 * beat), [0, 1, 2].map(function (i) { return Math.round(gp[i] + (ga[i] - gp[i]) * gf); }), 0.28 + 0.15 * beat);
    g.save(); g.translate(0, sin(t * 2) * 2.2);
    var sway = 3 * sin(t * 1.1);
    g.translate(50, 60); g.rotate(sway * PI / 180 * 0.6); g.translate(-50, -60);
    body(g, t, this.mood === 'watch' ? 0.1 : beat);
    g.restore();
  };
  Ghost.prototype.start = function () {
    var self = this; if (this.running) return; this.running = true;
    (function loop() { if (!self.running) return; self.draw(); setTimeout(function () { if (self.running) requestAnimationFrame(loop); }, 1000 / self.fps); })();
  };
  Ghost.prototype.stop = function () { this.running = false; };
  window.Ghost = Ghost;
})();
