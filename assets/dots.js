/* Scroll + mouse driver and a dot renderer shared by the five prototypes. */
(function () {
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => { t = clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };
  function rng(s) { return () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  /* start(root, make): root scrolls, holds one <canvas> and [data-scene] sections.
     S.p = scene position (2 = resting on scene 2, 2.5 = half way to scene 3), S.q = progress through a rest. */
  function start(root, make) {
    const canvas = root.querySelector('canvas'), secs = [...root.querySelectorAll('[data-scene]')];
    const texts = secs.map(e => [...e.querySelectorAll('[data-text]')]);
    const nav = root.querySelector('nav');
    const rm = matchMedia('(prefers-reduced-motion: reduce)');
    const S = { root, canvas, w: 0, h: 0, d: 1, p: 0, q: 0, mx: 0, my: 0, px: -9999, py: -9999, on: 0, t: 0, still: rm.matches };
    let draw = null, raf = 0, dead = false, last = 0, seen = true, g = -1, busy = 0, tmx = 0, tmy = 0, ton = 0;
    const raw = () => {
      const y = root.scrollTop, v = root.clientHeight;
      for (let i = 0; i < secs.length; i++) {
        const a = secs[i].offsetTop, e = a + secs[i].offsetHeight - v;
        if (i === secs.length - 1) return 2 * i + clamp((y - a) / Math.max(1, e - a), 0, 1) * .999;
        if (y <= e) return 2 * i + clamp((y - a) / Math.max(1, e - a), 0, 1);
        if (y < e + v) return 2 * i + 1 + (y - e) / v;
      }
      return 0;
    };
    const size = () => {
      const w = root.clientWidth, h = root.clientHeight; if (!w || !h) return;
      const d = Math.min(window.devicePixelRatio || 1, S.maxD || 2);
      if (w === S.w && h === S.h && d === S.d) return;
      S.w = w; S.h = h; S.d = d; canvas.width = Math.round(w * d); canvas.height = Math.round(h * d);
      if (S.onsize) S.onsize(); wake();
    };
    const frame = now => {
      raf = 0; if (dead) return;
      const dt = Math.min(.05, (now - last) / 1000 || .016); last = now;
      const target = raw();
      if (g < 0 || S.still) g = target; else g += (target - g) * (1 - Math.exp(-dt * 8));
      if (Math.abs(target - g) < .0004) g = target; else busy = now + 400;
      const i = Math.floor(g / 2), f = g - 2 * i;
      S.q = f <= 1 ? f : 1; S.p = f <= 1 ? i : i + f - 1;
      if (!S.still) S.t += dt;
      const k = 1 - Math.exp(-dt * 6); S.mx += (tmx - S.mx) * k; S.my += (tmy - S.my) * k; S.on += (ton - S.on) * k;
      texts.forEach((a, i) => { const o = clamp(1.45 - Math.abs(S.p - i) * 2.9, 0, 1); a.forEach(e => { e.style.opacity = o; }); });
      canvas.parentElement.style.opacity = S.w < 760 ? clamp(Math.abs(S.p - (secs.length - 2)) * 3 - .6, 0, 1) : 1;
      if (nav) { const o = clamp(Math.abs(S.p - (secs.length - 2)) * 4 - 1, 0, 1); nav.style.opacity = o; nav.style.pointerEvents = o < .5 ? 'none' : ''; }
      draw(S);
      if (seen && !document.hidden && now < busy) raf = requestAnimationFrame(frame);
    };
    function wake() { if (dead || !draw || !S.w) return; busy = performance.now() + (S.still ? 100 : 25000); if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
    const move = e => { if (S.still || e.pointerType === 'touch') return; const r = root.getBoundingClientRect(), z = r.width / root.clientWidth || 1; S.px = (e.clientX - r.left) / z; S.py = (e.clientY - r.top) / z; tmx = S.px / S.w * 2 - 1; tmy = S.py / S.h * 2 - 1; ton = 1; wake(); };
    const leave = () => { tmx = tmy = ton = 0; wake(); };
    const motion = () => { S.still = rm.matches; leave(); };
    S.wake = wake; S.goto = i => { root.scrollTop = secs[i].offsetTop; };
    draw = make(S); size();
    const ro = new ResizeObserver(size); ro.observe(root);
    const io = new IntersectionObserver(en => { seen = en[0].isIntersecting; if (seen) wake(); }); io.observe(root);
    root.addEventListener('scroll', wake, { passive: true }); root.addEventListener('pointermove', move); root.addEventListener('pointerleave', leave);
    document.addEventListener('visibilitychange', wake); rm.addEventListener('change', motion);
    wake();
    return () => { dead = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); root.removeEventListener('scroll', wake); root.removeEventListener('pointermove', move); root.removeEventListener('pointerleave', leave); document.removeEventListener('visibilitychange', wake); rm.removeEventListener('change', motion); };
  }

  /* dots(S, n): buf holds x, y, diameter, opacity, accent (0-1) per dot, in CSS px. */
  function dots(S, n, ink, accent) {
    const buf = new Float32Array(n * 5), c = S.canvas;
    const gl = c.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: true });
    if (gl) {
      const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
      const pr = gl.createProgram();
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec4 a;attribute float k;uniform vec3 r;varying float s,o,h,q;void main(){q=floor(k*.5)*.01;float z=a.z*r.z;s=max(z,1.6);o=a.w*min(1.,z*z/2.56);h=mod(k,2.);gl_Position=vec4(a.x/r.x*2.-1.,1.-a.y/r.y*2.,0.,1.);gl_PointSize=s+2.;}'));
      gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying float s,o,h,q;uniform vec3 i,j;void main(){float d=length(gl_PointCoord-.5)*(s+2.);float a=o*(q>.02?1.-smoothstep(s*.5*(1.-q),s*.5+.5,d):clamp(s*.5-d+.5,0.,1.));if(a<.002)discard;gl_FragColor=vec4(mix(i,j,h)*a,a);}'));
      gl.linkProgram(pr); gl.useProgram(pr);
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, buf.byteLength, gl.DYNAMIC_DRAW);
      const A = gl.getAttribLocation(pr, 'a'), K = gl.getAttribLocation(pr, 'k');
      gl.enableVertexAttribArray(A); gl.vertexAttribPointer(A, 4, gl.FLOAT, false, 20, 0); gl.enableVertexAttribArray(K); gl.vertexAttribPointer(K, 1, gl.FLOAT, false, 20, 16);
      gl.uniform3f(gl.getUniformLocation(pr, 'i'), ink[0] / 255, ink[1] / 255, ink[2] / 255); gl.uniform3f(gl.getUniformLocation(pr, 'j'), accent[0] / 255, accent[1] / 255, accent[2] / 255);
      const I = gl.getUniformLocation(pr, 'i'); const R = gl.getUniformLocation(pr, 'r'); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.clearColor(0, 0, 0, 0);
      return { buf, ink(v) { gl.uniform3f(I, v[0] / 255, v[1] / 255, v[2] / 255); }, flush(m) { gl.viewport(0, 0, c.width, c.height); gl.clear(gl.COLOR_BUFFER_BIT); gl.uniform3f(R, S.w, S.h, S.d); gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf); gl.drawArrays(gl.POINTS, 0, m || n); } };
    }
    const x = c.getContext('2d');
    return { buf, ink(v) { ink = v.map(Math.round); }, flush(m) {
      x.setTransform(S.d, 0, 0, S.d, 0, 0); x.clearRect(0, 0, S.w, S.h);
      for (let i = 0, o = 0; i < (m || n); i++, o += 5) { const a = buf[o + 3]; if (a < .01) continue; const h = buf[o + 4] % 2, r = buf[o + 2] / 2;
        x.globalAlpha = Math.min(1, a); x.fillStyle = h > .5 ? `rgb(${accent})` : `rgb(${ink})`;
        if (r < 1.4) x.fillRect(buf[o] - r, buf[o + 1] - r, r * 2, r * 2); else { x.beginPath(); x.arc(buf[o], buf[o + 1], r, 0, 7); x.fill(); } }
      x.globalAlpha = 1; } };
  }

  /* a network on a ball: node positions and nearest-neighbour links */
  function network(n, seed, jitter) {
    const r = rng(seed), P = [], E = [], had = new Set();
    for (let i = 0; i < n; i++) { const y = 1 - 2 * (i + .5) / n, a = i * 2.39996, q = Math.sqrt(1 - y * y), m = 1 - r() * jitter; P.push([Math.cos(a) * q * m, y * m, Math.sin(a) * q * m]); }
    P.forEach((p, i) => P.map((o, j) => [j, Math.hypot(o[0] - p[0], o[1] - p[1], o[2] - p[2])]).filter(o => o[0] !== i).sort((a, b) => a[1] - b[1]).slice(0, 3 + (r() * 2 | 0)).forEach(([j]) => { const k = Math.min(i, j) + '-' + Math.max(i, j); if (!had.has(k)) { had.add(k); E.push([i, j]); } }));
    return { P, E };
  }
  window.Stage = { start, dots, rng, clamp, lerp, ease, network };
})();
/* One dot, refined: four states that morph into each other. mode: 'pick' (names), 'tap' (the dot), 'snap' (short scroll). */
(function () {
  function mount(root, mode, opt = {}) {
    const { dots, rng, lerp, ease, clamp, network } = window.Stage, N = 24000, TAU = Math.PI * 2, r = rng(7), $ = q => [...root.querySelectorAll(q)];
    const canvas = root.querySelector('canvas'), rm = matchMedia('(prefers-reduced-motion: reduce)'), S = { root, canvas, w: 0, h: 0, d: 1 };
    const G = () => r() + r() + r() + r() - 2;
    const shape = f => { const a = new Float32Array(N * 3); for (let i = 0; i < N; i++) a.set(f(i), i * 3); return a; };
    const swarm = shape(() => { const u = r() * 2 - 1, a = r() * TAU, q = Math.sqrt(1 - u * u), m = Math.pow(r(), .42) * 1.18; let x = Math.cos(a) * q * m, y = u * m, z = Math.sin(a) * q * m;
      x += .3 * Math.sin(3.1 * y + 1) + .12 * Math.sin(7 * z); y += .22 * Math.sin(2.7 * z + 2) + .1 * Math.sin(8 * x); z += .3 * Math.sin(2.9 * x); return [x * 1.25, y * .92, z]; });
    const sheets = shape(i => { const l = i % 6, k = i / 6 | 0; return [((k % 80) / 79 - .5) * 2.3, (l - 2.5) * .27 - .06, ((k / 80 | 0) / 49 - .5) * 1.7]; });
    const point = shape(() => [G() * .01, G() * .01, G() * .01]);
    const wide = 2.3, pg = Array.from({ length: 60 }, () => [(r() - .5) * wide, (r() - .5) * 1.4 + .1, (r() - .5) * 2.2, (r() - .5) * 1.3, (r() - .5) * .5]), K = pg.map((c, i) => [Math.abs(c[0] - .5) + Math.abs(c[1]) + Math.abs(c[2] + .7), i]).sort((a, b) => a[0] - b[0])[0][1];
    const ends = Array.from({ length: 960 }, (_, k) => k % 5 === 4 ? .3 + r() * .4 : .86 + r() * .14);
    const papers = shape(i => { const k = i % 60, j = i / 60 | 0, ln = j % 16, c = pg[k], x = ((j / 16 | 0) / 24 * ends[k * 16 + ln] - .5) * .44, y = (ln / 15 - .5) * .58, Z = x * Math.sin(c[3]); return [x * Math.cos(c[3]) + c[0], y * Math.cos(c[4]) - Z * Math.sin(c[4]) + c[1], y * Math.sin(c[4]) + Z * Math.cos(c[4]) + c[2]]; });
    const ball = m => { const u = r() * 2 - 1, a = r() * TAU, q = Math.sqrt(1 - u * u), k = m * Math.cbrt(r()); return [Math.cos(a) * q * k, u * k, Math.sin(a) * q * k]; };
    const net = network(84, 5, .35), at = p => [p[0] * 1.2, p[1] * 1.05, p[2] * 1.2];
    const graph = shape(i => { if (i < 7000) { const p = at(net.P[i % 84]), b = ball(i % 84 % 7 ? .037 : .07); return [p[0] + b[0], p[1] + b[1], p[2] + b[2]]; } const e = net.E[i % net.E.length], t = r(), a = at(net.P[e[0]]), b = at(net.P[e[1]]); return [0, 1, 2].map(k => lerp(a[k], b[k], t)); });
    const five = shape(i => { const k = i % 5, a = k / 5 * TAU - 1.1, b = ball(.27 + (k % 3) * .05); return [Math.cos(a) * .85 + b[0], Math.sin(a) * .76 + b[1], Math.sin(a * 2) * .3 + b[2]]; });
    /* High Peak: mixed documents separate into topics */
    const tc = [[-.95, -.55], [-.2, -.8], [.75, -.6], [-1.05, .3], [-.25, .05], [.5, .1], [1.1, .35], [-.55, .8], [.3, .78]], mix = shape(() => [(r() + r() - 1) * 1.35, (r() + r() - 1) * 1.05, (r() + r() - 1) * .8]);
    const topics = shape(i => { const k = i % 9, c = tc[k], a = k * 1.3, u = G() * .115, v = G() * .062; return [c[0] + u * Math.cos(a) - v * Math.sin(a), c[1] + u * Math.sin(a) + v * Math.cos(a), G() * .06 + (k % 3 - 1) * .22]; });
    /* InnoQuest: the prize, twice */
    const word = (rows, W) => { const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }); c.width = 900; c.height = 560; x.textAlign = 'center'; rows.forEach(([t, px, y]) => { x.font = `700 ${px}px 'Inter Tight', Inter, Arial, sans-serif`; x.fillText(t, 450, y); }); const D = x.getImageData(0, 0, 900, 560).data, on = []; for (let y = 0; y < 560; y += 2) for (let q = 0; q < 900; q += 2) if (D[(y * 900 + q) * 4 + 3] > 128) on.push([q, y]); return shape(() => { const p = on[r() * on.length | 0]; return [(p[0] + r() * 2 - 450) / 450 * W, (p[1] + r() * 2 - 280) / 450 * W, (r() - .5) * .16]; }); };
    const prize = opt.lite ? five : word([['$1,500', 262, 235], ['$1,500', 262, 485]], 1.32);
    /* Off the clock: a square sheet with crease lines folds into a crane */
    const tri = (T, edge) => { const A = T.map(([a, b, c]) => { const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]); return Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]); }), sum = A.reduce((a, b) => a + b, 0); return shape(() => { let z = r() * sum, k = 0; while (k < A.length - 1 && (z -= A[k]) > 0) k++; const t = T[k]; if (r() < edge) { const e = r() * 3 | 0, a = t[e], b = t[(e + 1) % 3], q = r(); return a.map((v, i) => lerp(v, b[i], q) + G() * .003); } let u = r(), v = r(); if (u + v > 1) { u = 1 - u; v = 1 - v; } return t[0].map((a, i) => a + (t[1][i] - a) * u + (t[2][i] - a) * v); }); };
    const sq = .98, C0 = [0, 0, 0], q4 = [[-sq, -sq, 0], [0, -sq, 0], [sq, -sq, 0], [sq, 0, 0], [sq, sq, 0], [0, sq, 0], [-sq, sq, 0], [-sq, 0, 0]], paper = tri(q4.map((p, i) => [C0, p, q4[(i + 1) % 8]]), .3);
    const nF = [-.3, .16, 0], nB = [.34, .16, 0], keel = [.02, .62, 0], hip = z => [.02, .2, z], head = [-1.02, -.5, 0], beak = [-1.3, -.24, 0], tail = [1.18, -.62, 0];
    const wing = z => [[[-.3, .12, .06 * z], [.02, .02, .12 * z], [.2, -.86, 1.02 * z]], [[.02, .02, .12 * z], [.36, .14, .06 * z], [.2, -.86, 1.02 * z]]];
    const crane = tri([[nF, keel, hip(.15)], [nB, keel, hip(.15)], [nF, keel, hip(-.15)], [nB, keel, hip(-.15)], [[-.34, .1, .03], [-.12, .38, 0], head], [[-.34, .1, -.03], [-.12, .38, 0], head], [head, [-.93, -.4, .02], beak], [head, [-.93, -.4, -.02], beak], [[.36, .1, .03], [.16, .38, 0], tail], [[.36, .1, -.03], [.16, .38, 0], tail], ...wing(1), ...wing(-1)], .34);
    const floor = shape(i => [((i % 200) / 199 - .5) * 7.5, 1.12, ((i / 200 | 0) / 119 - .5) * 3.4]);
    const INK = [17, 18, 20], QUILL = [0, 114, 187], IU = [153, 0, 0], TEAL = [11, 110, 105], GOLD = [150, 94, 0], PLUM = [134, 24, 78], big = 132;
    /* rx, ry, opacity, dot size, spin, home of the orange dot, dot diameter, colour */
    const V = { intro: [swarm, .1, .2, .62, 1.9, 1, [.5, -.1, -.5], 17, INK], sheets: [sheets, .42, .62, .7, 1.75, .12, [.35, -.18, .3], 17, QUILL], price: [point, .3, .9, 0, 1.6, 0, [0, 0, 0], big, QUILL], papers: [papers, .06, 0, .74, 1.7, .12, pg[K], 17, IU], map: [graph, .16, .35, .7, 1.75, 1, at(net.P[42]), 26, IU],
      mix: [mix, .1, .3, .6, 1.8, .8, [.2, -.1, -.4], 17, TEAL], topics: [topics, .05, .25, .72, 1.7, .5, [.5, .1, -.05], 24, TEAL], prizeA: [swarm, .1, .2, .6, 1.8, 1, [.4, 0, -.4], 17, GOLD], prize: [prize, .02, .05, .8, 1.7, .3, [0, -.98, 0], 26, GOLD], paper: [paper, .5, .5, .7, 1.7, .2, [0, 0, 0], 17, PLUM], crane: [crane, .16, -.5, .78, 1.7, .55, beak, 22, PLUM],
      more: [five, .1, .2, .6, 1.7, .6, [0, 0, 0], 26, INK], end: [point, .1, 0, 0, 1.5, 0, [0, 0, 0], 15, INK] };
    const STEPS = opt.steps || [['intro'], ['sheets', 'price'], ['papers', 'map'], ['mix', 'topics'], ['prizeA', 'prize'], ['more'], ['paper', 'crane']], count = STEPS.length;
    const R = dots(S, N, INK, INK), dot = root.querySelector('[data-dot]'), hit = root.querySelector('[data-hit]'), per = root.querySelector('[data-period]');
    const seed = Float32Array.from({ length: N }, () => r()), nx = Float32Array.from({ length: N }, () => r() * TAU), ny = Float32Array.from({ length: N }, G);
    const P = new Float32Array(swarm), F = new Float32Array(swarm); let from = V.intro.slice(), to = V.intro, now = V.intro.slice(), t0 = -1e9, step = 0, beat = 0, timer = 0, raf = 0, last = 0, busy = 0, dead = false, T = 0, mx = 0, my = 0, tx = 0, ty = 0, on = 0, ton = 0, px = -9999, py = -9999, seen = true, dx0 = 0, dy0 = 0;
    const DUR = 1500, wake = () => { if (dead || !S.w) return; busy = performance.now() + (rm.matches ? 100 : 25000); if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
    const morph = name => { F.set(P); from = now.slice(); to = V[name]; t0 = rm.matches ? -1e9 : performance.now(); wake(); };
    const ui = () => {
      $('[data-for]').forEach(e => { const ok = +e.dataset.for === step && (!e.dataset.beat || +e.dataset.beat === beat); e.toggleAttribute('data-on', ok); });
      $('[data-go]').forEach(e => { if (+e.dataset.go === step) e.setAttribute('aria-current', 'step'); else e.removeAttribute('aria-current'); });
    };
    const settle = b => { beat = b; ui(); morph(STEPS[step][b]); };
    function go(i) { i = clamp(i, 0, count - 1); if (i === step) return; step = i; clearTimeout(timer); const two = STEPS[i].length > 1; if (two && !rm.matches) { settle(0); if (opt.onStep) opt.onStep(step); timer = setTimeout(() => settle(1), 2700); } else settle(two ? 1 : 0); if (opt.onStep) opt.onStep(step); if (mode === 'snap') { const y = i * root.clientHeight; if (Math.abs(root.scrollTop - y) > root.clientHeight * .6) root.scrollTo({ top: y, behavior: rm.matches ? 'auto' : 'smooth' }); } }
    const size = () => { const w = root.clientWidth, h = root.clientHeight, d = Math.min(devicePixelRatio || 1, 2); if (!w || !h || (w === S.w && h === S.h && d === S.d)) return; S.w = w; S.h = h; S.d = d; canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); wake(); };
    function frame(t) {
      raf = 0; if (dead) return; const dt = Math.min(.05, (t - last) / 1000 || .016); last = t; if (!rm.matches) T += dt;
      const kk = 1 - Math.exp(-dt * 6); mx += (tx - mx) * kk; my += (ty - my) * kk; on += (ton - on) * kk;
      const f = clamp((performance.now() - t0) / DUR, 0, 1), e = ease(f), { w, h } = S, nar = w < 760, A = to[0], b = R.buf;
      for (let i = 1; i < 6; i++) now[i] = lerp(from[i], to[i], e); now[7] = lerp(from[7], to[7], e); now[6] = [0, 1, 2].map(i => lerp(from[6][i], to[6][i], e)); now[8] = [0, 1, 2].map(i => lerp(from[8][i], to[8][i], e));
      const pick = mode === 'pick', hero = mode === 'hero', U = hero ? Math.min(h * .37, w * .3) : pick ? (nar ? Math.min(h * .118, w * .27) : Math.min(h * .32, w * .195)) : Math.min(h * .262, w * .3), cx = pick && !nar ? w * .735 : w / 2, cy = hero ? h * .5 : pick ? (nar ? h * .205 : h * .47) : h * (nar ? .6 : .625);
      const ay = now[2] + Math.sin(T * .16) * .5 * now[5] + mx * .22, ax = now[1] + my * .12, cY = Math.cos(ay), sY = Math.sin(ay), cX = Math.cos(ax), sX = Math.sin(ax), live = now[5], wave = false ? e : 0, list = false ? 1 - e : 1;
      const fade = to[3] === 0 ? 1 - ease((f - .55) / .45) : from[3] < .01 && f < 1 ? ease(f / .35) : 1, op = (to[3] === 0 ? Math.max(from[3], .5) : lerp(Math.max(from[3], .3), to[3], e)) * fade * list, hide = to[3] === 0 && f >= 1 ? 0 : op, burst = to[3] === 0 ? .1 : .3, r2 = 105;
      for (let i = 0, o = 0, j = 0; i < N; i++, o += 5, j += 3) {
        const m = f >= 1 ? 1 : ease(f * 1.55 - seed[i] * .55), arc = f >= 1 ? 0 : Math.sin(m * Math.PI) * burst;
        let x = F[j] + (A[j] - F[j]) * m + Math.cos(nx[i]) * arc * (1 + ny[i]), y = F[j + 1] + (A[j + 1] - F[j + 1]) * m + Math.sin(nx[i]) * arc * (1 + ny[i]), z = F[j + 2] + (A[j + 2] - F[j + 2]) * m + ny[i] * arc;
        P[j] = x; P[j + 1] = y; P[j + 2] = z; y += Math.sin(T * .8 + nx[i]) * .012 * live + wave * .05 * Math.sin(x * 2.2 + T * .9) * Math.cos(z * 2.4 - T * .5);
        const X = x * cY + z * sY, Z = -x * sY + z * cY, Y = y * cX - Z * sX, Q = y * sX + Z * cX, s = 4.4 / (4.4 + Q); let u = cx + X * U * s, v = cy + Y * U * s;
        if (on > .02) { const dx = u - px, dy = v - py, d = Math.hypot(dx, dy); if (d < r2) { const g = (1 - d / r2) ** 2 * 40 * on; u += dx / (d + 1) * g; v += dy / (d + 1) * g; } }
        b[o] = u; b[o + 1] = v; b[o + 2] = now[4] * s * s * (nar ? .8 : 1); b[o + 3] = hide * clamp(1.15 - Q * .42, .12, 1);
      }
      R.ink(now[8]); R.flush();
      const q = now[6], X = q[0] * cY + q[2] * sY, Z = -q[0] * sY + q[2] * cY, Y = q[1] * cX - Z * sX, s = 4.4 / (4.4 + q[1] * sX + Z * cX); let dx = cx + X * U * s, dy = cy + Y * U * s, D = now[7] * (nar ? .72 : 1);
      const pe = to === V.end ? e : from === null ? 0 : (false ? 1 - e : 0);
      if (per && pe > 0) { const z = root.getBoundingClientRect(), p = per.getBoundingClientRect(), k = z.width / w || 1; dx = lerp(dx, (p.left - z.left + p.width / 2) / k, pe); dy = lerp(dy, (p.top - z.top + p.height / 2) / k, pe); D = lerp(D, p.width / k, pe); }
      if (f >= 1) was = to === V.end;
      const beatS = hit && step === 0 && !rm.matches ? 1 + .12 * Math.sin(T * 3) : 1; dot.style.opacity = list; dot.style.transform = `translate(${dx}px, ${dy}px) scale(${D * beatS / 100})`;
      if (hit) { const H = Math.max(64, D + 20); hit.style.transform = `translate(${dx - H / 2}px, ${dy - H / 2}px)`; hit.style.width = hit.style.height = H + 'px'; const lab = hit.querySelector('[data-label]'); if (lab) lab.style.opacity = step === 0 ? 1 : 0; hit.style.visibility = list < .5 ? 'hidden' : 'visible'; }
      if (seen && !document.hidden && t < busy) raf = requestAnimationFrame(frame);
    }
    let was = false;
    const L = [], add = (o, e, f, p) => { o.addEventListener(e, f, p); L.push(() => o.removeEventListener(e, f, p)); };
    add(root, 'click', e => { const g = e.target.closest('[data-go]'); if (g) return go(+g.dataset.go === step ? 0 : +g.dataset.go); if (e.target.closest('[data-hit]')) go(step + 1); });
    add(root, 'keydown', e => { if (mode !== 'pick' || e.target.closest('a')) return; const k = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 }[e.key]; if (k) { e.preventDefault(); go(step + k); } });
    add(root, 'pointermove', e => { if (rm.matches || e.pointerType === 'touch') return; const q = root.getBoundingClientRect(), z = q.width / root.clientWidth || 1; px = (e.clientX - q.left) / z; py = (e.clientY - q.top) / z; tx = px / S.w * 2 - 1; ty = py / S.h * 2 - 1; ton = 1; wake(); });
    add(root, 'pointerleave', () => { tx = ty = ton = 0; wake(); });
    if (mode === 'snap') add(root, 'scroll', () => go(Math.round(root.scrollTop / root.clientHeight)), { passive: true });
    else if (mode === 'pick') { let lock = 0, sum = 0, sx = 0, sy = 0; const inList = e => { const b = e.target.closest('[data-scroll]'); return b && b.scrollHeight > b.clientHeight + 4; };
      add(root, 'wheel', e => { if (e.ctrlKey || inList(e)) return; e.preventDefault(); const n = performance.now(); if (n < lock) { lock = Math.max(lock, n + 120); return; } sum += e.deltaY; if (Math.abs(sum) > 30) { go(step + Math.sign(sum)); sum = 0; lock = n + 700; } }, { passive: false });
      add(root, 'touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
      add(root, 'touchend', e => { if (inList(e)) return; const c = e.changedTouches[0], a = c.clientX - sx, b = c.clientY - sy, m = Math.abs(a) > Math.abs(b) ? a : b; if (Math.abs(m) > 50) go(step - Math.sign(m)); }, { passive: true }); }
    add(document, 'visibilitychange', wake); add(rm, 'change', wake);
    const ro = new ResizeObserver(size); ro.observe(root); const io = new IntersectionObserver(n => { seen = n[0].isIntersecting; if (seen) wake(); }); io.observe(root); size(); ui();
    if (opt.start) go(opt.start); if (mode === 'hero') { morph(STEPS[0][0]); if (STEPS[0].length > 1) timer = setTimeout(() => morph(STEPS[0][1]), rm.matches ? 0 : 2200); }
    root.__go = go;
    return () => { dead = true; clearTimeout(timer); cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); L.forEach(f => f()); };
  }
  window.OneDot = { mount };
})();
