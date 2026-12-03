/* Region engine for the Astrenne border editor.
 * Pure and deterministic: the same state always gives the same borders, in the
 * browser and in Node (module.exports). No DOM, no Math.random.
 *
 * State (in memory):
 *  { v:1, nextId, params:{river,ridge,mountain,biome,sea,noise,noiseSeed,smooth},
 *    levels:[{name,target}], regions:{id:{i,l,p:[x,y,...],w?,n?,c?,a?,cu?,k?}},
 *    locks:[Map(cell->id) per level], walls:[{l,p:[x,y,...]}] }
 */
var Regions = (function () {
  "use strict";
  var LEVELS = 4;
  var NOISE_SCALE = [150, 70, 30, 14];

  function prepare(world) {
    var c = world.cells, n = c.x.length, W = world.width, H = world.height;
    var G = {
      n: n, W: W, H: H,
      x: Float32Array.from(c.x), y: Float32Array.from(c.y),
      h: Uint8Array.from(c.h), biome: Uint8Array.from(c.biome),
      water: Uint8Array.from(c.water), river: Int32Array.from(c.river),
      flux: Float32Array.from(c.flux), area: Float32Array.from(c.area),
      pop: Float32Array.from(c.pop),
      nbOff: Int32Array.from(c.nbOffset), nb: Int32Array.from(c.nb),
      biomes: world.biomes, kmPerTile: world.kmPerTile || 4,
      noise: null, noiseKey: null,
    };
    // spatial buckets for nearest-cell lookups
    var B = 16, BW = Math.ceil(W / B), BH = Math.ceil(H / B);
    var counts = new Int32Array(BW * BH + 1);
    var bk = new Int32Array(n);
    for (var i = 0; i < n; i++) {
      var bx = Math.min(BW - 1, Math.max(0, (G.x[i] / B) | 0));
      var by = Math.min(BH - 1, Math.max(0, (G.y[i] / B) | 0));
      bk[i] = by * BW + bx; counts[bk[i] + 1]++;
    }
    for (var k = 0; k < BW * BH; k++) counts[k + 1] += counts[k];
    var fill = counts.slice(), items = new Int32Array(n);
    for (i = 0; i < n; i++) items[fill[bk[i]]++] = i;
    G.grid = { B: B, BW: BW, BH: BH, start: counts, items: items };
    var land = 0; for (i = 0; i < n; i++) if (!G.water[i]) land++;
    G.landCount = land;
    return G;
  }

  // nearest cell to (px,py); filter(i) optional
  function nearestCell(G, px, py, filter) {
    var g = G.grid, bx = Math.floor(px / g.B), by = Math.floor(py / g.B);
    var best = -1, bd = Infinity;
    for (var r = 0; r < 200; r++) {
      for (var yy = by - r; yy <= by + r; yy++) {
        if (yy < 0 || yy >= g.BH) continue;
        for (var xx = bx - r; xx <= bx + r; xx++) {
          if (xx < 0 || xx >= g.BW) continue;
          if (r > 0 && Math.abs(xx - bx) < r && Math.abs(yy - by) < r) continue;
          var b = yy * g.BW + xx;
          for (var t = g.start[b]; t < g.start[b + 1]; t++) {
            var i = g.items[t];
            if (filter && !filter(i)) continue;
            var d = (G.x[i] - px) * (G.x[i] - px) + (G.y[i] - py) * (G.y[i] - py);
            if (d < bd) { bd = d; best = i; }
          }
        }
      }
      if (best >= 0 && bd < (r * g.B) * (r * g.B)) break;
    }
    return best;
  }
  function cellsInRadius(G, px, py, rad) {
    var g = G.grid, out = [], r2 = rad * rad;
    var x0 = Math.max(0, Math.floor((px - rad) / g.B)), x1 = Math.min(g.BW - 1, Math.floor((px + rad) / g.B));
    var y0 = Math.max(0, Math.floor((py - rad) / g.B)), y1 = Math.min(g.BH - 1, Math.floor((py + rad) / g.B));
    for (var yy = y0; yy <= y1; yy++) for (var xx = x0; xx <= x1; xx++) {
      var b = yy * g.BW + xx;
      for (var t = g.start[b]; t < g.start[b + 1]; t++) {
        var i = g.items[t];
        if ((G.x[i] - px) * (G.x[i] - px) + (G.y[i] - py) * (G.y[i] - py) <= r2) out.push(i);
      }
    }
    return out;
  }

  // ---- deterministic value noise ------------------------------------------
  function hash2(x, y, s) {
    var h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h = h ^ (h >>> 16);
    return (h >>> 0) / 4294967295;
  }
  function vnoise(x, y, s) {
    var xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    var u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    var a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
    return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
  }
  function fbm(x, y, s) {
    var t = 0, amp = 0.55, f = 1, norm = 0;
    for (var o = 0; o < 4; o++) { t += amp * vnoise(x * f, y * f, s + o * 101); norm += amp; amp *= 0.5; f *= 2.03; }
    return (t / norm) * 2 - 1;
  }
  function ensureNoise(G, seed) {
    if (G.noiseKey === seed) return;
    G.noise = [];
    for (var L = 0; L < LEVELS; L++) {
      var arr = new Float32Array(G.n), sc = NOISE_SCALE[L];
      for (var i = 0; i < G.n; i++) arr[i] = fbm(G.x[i] / sc, G.y[i] / sc, seed * 7919 + L * 131);
      G.noise.push(arr);
    }
    G.noiseKey = seed;
  }

  // ---- binary min-heap ------------------------------------------------------
  function Heap(cap) { this.k = new Float64Array(cap); this.c = new Int32Array(cap); this.r = new Int32Array(cap); this.n = 0; }
  Heap.prototype.grow = function () {
    var m = this.k.length * 2, k = new Float64Array(m), c = new Int32Array(m), r = new Int32Array(m);
    k.set(this.k); c.set(this.c); r.set(this.r); this.k = k; this.c = c; this.r = r;
  };
  Heap.prototype.push = function (key, cell, reg) {
    if (this.n >= this.k.length) this.grow();
    var i = this.n++, K = this.k, C = this.c, R = this.r;
    while (i > 0) { var p = (i - 1) >> 1; if (K[p] <= key) break; K[i] = K[p]; C[i] = C[p]; R[i] = R[p]; i = p; }
    K[i] = key; C[i] = cell; R[i] = reg;
  };
  Heap.prototype.pop = function () {
    var K = this.k, C = this.c, R = this.r;
    this.tk = K[0]; this.tc = C[0]; this.tr = R[0];
    var n = --this.n; if (n === 0) return;
    var key = K[n], cell = C[n], reg = R[n], i = 0;
    for (;;) {
      var l = 2 * i + 1; if (l >= n) break;
      var m = (l + 1 < n && K[l + 1] < K[l]) ? l + 1 : l;
      if (K[m] >= key) break;
      K[i] = K[m]; C[i] = C[m]; R[i] = R[m]; i = m;
    }
    K[i] = key; C[i] = cell; R[i] = reg;
  };

  function stepCost(G, P, L, a, b) {
    var dx = G.x[b] - G.x[a], dy = G.y[b] - G.y[a], d = Math.sqrt(dx * dx + dy * dy);
    if (G.water[b] || G.water[a]) return d * P.sea;
    var c = d, hb = G.h[b];
    if (hb >= 70) c *= 1 + P.mountain * 1.2; else if (hb >= 50) c *= 1 + P.mountain * 0.35;
    var climb = hb - G.h[a];
    if (climb > 0) c += P.ridge * climb * 0.6;
    var rb = G.river[b];
    if (rb && rb !== G.river[a]) c += d * P.river * (0.5 + 0.5 * Math.log(1 + G.flux[b]) / Math.LN10);
    if (G.biome[a] !== G.biome[b]) c += d * P.biome;
    return c * Math.exp(P.noise * 1.2 * G.noise[L][b]);
  }

  // segment intersection (proper or touching)
  function segX(ax, ay, bx, by, cx, cy, dx, dy) {
    var d1 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
    var d2 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
    var d3 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    var d4 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
    return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
  }
  function wallEdges(G, walls, L) {
    var set = new Set();
    for (var w = 0; w < walls.length; w++) {
      if (walls[w].l !== L) continue;
      var p = walls[w].p;
      for (var s = 0; s + 3 < p.length; s += 2) {
        var x0 = p[s], y0 = p[s + 1], x1 = p[s + 2], y1 = p[s + 3];
        var mx = (x0 + x1) / 2, my = (y0 + y1) / 2, rad = Math.hypot(x1 - x0, y1 - y0) / 2 + 14;
        var cand = cellsInRadius(G, mx, my, rad);
        for (var q = 0; q < cand.length; q++) {
          var a = cand[q];
          for (var t = G.nbOff[a]; t < G.nbOff[a + 1]; t++) {
            var b = G.nb[t];
            if (b < a) continue;
            if (segX(G.x[a], G.y[a], G.x[b], G.y[b], x0, y0, x1, y1)) { set.add(a * G.n + b); set.add(b * G.n + a); }
          }
        }
      }
    }
    return set;
  }

  function regionsAt(state, L) {
    var ids = [];
    for (var id in state.regions) if (state.regions[id].l === L) ids.push(id);
    ids.sort();
    return ids;
  }

  function landFilter(G) { return function (i) { return !G.water[i]; }; }

  /* compute(G, state, opts) -> res
   * res.levels[L] = { ids:[...], parentIdx:Int32Array, virt:[bool], owner:Int32Array(n) (-1 water),
   *                   src:Uint8Array, count, label, bbox, area, pop }
   * opts.upto: last level to compute; opts.prev + opts.from: reuse levels < from. */
  function compute(G, state, opts) {
    opts = opts || {};
    var P = state.params, upto = opts.upto == null ? LEVELS - 1 : opts.upto;
    ensureNoise(G, P.noiseSeed | 0);
    var res = { levels: [] };
    var from = opts.prev && opts.from != null ? opts.from : 0;
    for (var L0 = 0; L0 < from; L0++) res.levels.push(opts.prev.levels[L0]);
    var lf = landFilter(G);
    for (var L = from; L <= upto; L++) {
      var parent = L > 0 ? res.levels[L - 1] : null;
      var pOwn = parent ? parent.owner : null;
      var ids = regionsAt(state, L), regs = ids.map(function (id) { return state.regions[id]; });
      var nR = ids.length;
      var parentIdx = new Int32Array(nR).fill(-1);
      var seedCells = [];
      for (var r = 0; r < nR; r++) {
        var p = regs[r].p, cells = [];
        for (var s = 0; s + 1 < p.length; s += 2) {
          var c = nearestCell(G, p[s], p[s + 1], lf);
          if (c < 0) continue;
          if (pOwn) {
            if (s === 0) parentIdx[r] = pOwn[c];
            if (pOwn[c] !== parentIdx[r]) continue;
          }
          cells.push(c);
        }
        seedCells.push(cells);
      }
      // virtual children for parents that have none
      var virt = new Array(nR).fill(false);
      var allIds = ids.slice(), allParent = Array.from(parentIdx);
      if (parent) {
        var has = new Uint8Array(parent.ids.length);
        for (r = 0; r < nR; r++) if (parentIdx[r] >= 0) has[parentIdx[r]] = 1;
        for (var q = 0; q < parent.ids.length; q++) if (!has[q]) {
          allIds.push(parent.ids[q] + "~"); allParent.push(q); virt.push(true);
        }
      }
      var virtOf = new Int32Array(parent ? parent.ids.length : 0).fill(-1);
      for (var vi = nR; vi < allIds.length; vi++) virtOf[allParent[vi]] = vi;

      var n = G.n, owner = new Int32Array(n).fill(-1), dist = new Float64Array(n).fill(Infinity);
      var locked = new Int32Array(n).fill(-1), src = new Uint8Array(n);
      var weight = new Float64Array(allIds.length).fill(1);
      for (r = 0; r < nR; r++) weight[r] = Math.max(0.05, regs[r].w || 1);
      var heap = new Heap(1 << 16);
      var lockMap = state.locks[L], idIndex = {};
      for (r = 0; r < nR; r++) idIndex[ids[r]] = r;
      if (lockMap) lockMap.forEach(function (rid, cell) {
        var ri = idIndex[rid]; if (ri === undefined || G.water[cell]) return;
        if (pOwn && pOwn[cell] !== parentIdx[ri]) return;
        locked[cell] = ri;
      });
      for (var cell = 0; cell < n; cell++) {
        // painted cells are fixed to their region but do not grow: only seeds grow
        if (locked[cell] >= 0) { dist[cell] = 0; owner[cell] = locked[cell]; src[cell] = 1; }
      }
      for (r = 0; r < nR; r++) for (var t = 0; t < seedCells[r].length; t++) {
        c = seedCells[r][t];
        if (locked[c] >= 0 && locked[c] !== r) continue;
        if (dist[c] > 0) { dist[c] = 0; owner[c] = r; }
        src[c] = 1; heap.push(0, c, r);
      }
      // virtual children take their whole parent directly
      if (parent) for (c = 0; c < n; c++) if (pOwn[c] >= 0 && virtOf[pOwn[c]] >= 0) { owner[c] = virtOf[pOwn[c]]; dist[c] = 0; }
      var walls = wallEdges(G, state.walls || [], L);
      var hasWalls = walls.size > 0;
      while (heap.n > 0) {
        heap.pop();
        var a = heap.tc, ra = heap.tr, da = heap.tk;
        if (da > dist[a] || owner[a] !== ra) continue;
        for (t = G.nbOff[a]; t < G.nbOff[a + 1]; t++) {
          var b = G.nb[t];
          if (locked[b] >= 0 && locked[b] !== ra) continue;
          if (pOwn) { if (G.water[b] || pOwn[b] !== pOwn[a]) continue; }
          var cst = stepCost(G, P, L, a, b) / weight[ra];
          if (hasWalls && walls.has(a * n + b)) cst += 1e5;
          var nd = da + cst;
          if (nd < dist[b]) { dist[b] = nd; owner[b] = ra; heap.push(nd, b, ra); }
        }
      }
      // water never belongs to a region
      for (c = 0; c < n; c++) if (G.water[c]) owner[c] = -1;
      // unreached land: nearest owned cell with the same parent
      var miss = [];
      for (c = 0; c < n; c++) if (!G.water[c] && owner[c] < 0) miss.push(c);
      if (miss.length) {
        for (q = 0; q < miss.length; q++) {
          var m = miss[q], pm = pOwn ? pOwn[m] : -2;
          var nc = nearestCell(G, G.x[m], G.y[m], function (i) { return !G.water[i] && owner[i] >= 0 && (!pOwn || pOwn[i] === pm); });
          if (nc >= 0) owner[m] = owner[nc];
        }
      }
      cleanup(G, owner, src, pOwn, P.smooth == null ? 1 : P.smooth);
      res.levels.push(stats(G, { ids: allIds, parentIdx: Int32Array.from(allParent), virt: virt, owner: owner, src: src, nReal: nR }));
    }
    return res;
  }

  // drop stray fragments, then a light majority smoothing
  function cleanup(G, owner, src, pOwn, passes) {
    var n = G.n, comp = new Int32Array(n).fill(-1), stack = [], q;
    for (var s = 0; s < n; s++) {
      if (G.water[s] || comp[s] >= 0 || owner[s] < 0) continue;
      var o = owner[s], members = [s], hasSrc = !!src[s];
      comp[s] = s; stack.length = 0; stack.push(s);
      var border = {};
      while (stack.length) {
        var a = stack.pop();
        for (var t = G.nbOff[a]; t < G.nbOff[a + 1]; t++) {
          var b = G.nb[t];
          if (G.water[b]) continue;
          if (owner[b] === o) { if (comp[b] < 0) { comp[b] = s; members.push(b); if (src[b]) hasSrc = true; stack.push(b); } }
          else if (!pOwn || pOwn[b] === pOwn[a]) border[owner[b]] = (border[owner[b]] || 0) + 1;
        }
      }
      if (hasSrc) continue;
      var best = -1, bc = 0;
      for (var k in border) if (border[k] > bc) { bc = border[k]; best = +k; }
      if (best >= 0) for (q = 0; q < members.length; q++) owner[members[q]] = best;
    }
    for (var pass = 0; pass < passes; pass++) {
      var next = owner.slice();
      for (var c = 0; c < n; c++) {
        if (G.water[c] || src[c]) continue;
        var cnt = {}, tot = 0, top = -1, topc = 0;
        for (t = G.nbOff[c]; t < G.nbOff[c + 1]; t++) {
          b = G.nb[t];
          if (G.water[b] || (pOwn && pOwn[b] !== pOwn[c])) continue;
          tot++; var ob = owner[b]; cnt[ob] = (cnt[ob] || 0) + 1;
          if (cnt[ob] > topc) { topc = cnt[ob]; top = ob; }
        }
        if (top !== owner[c] && topc >= 4 && topc >= tot * 0.7) next[c] = top;
      }
      owner.set(next);
    }
  }

  function stats(G, lv) {
    var R = lv.ids.length, cnt = new Int32Array(R), sx = new Float64Array(R), sy = new Float64Array(R);
    var area = new Float64Array(R), pop = new Float64Array(R);
    var bb = new Float32Array(R * 4); for (var r = 0; r < R; r++) { bb[r * 4] = 1e9; bb[r * 4 + 1] = 1e9; bb[r * 4 + 2] = -1e9; bb[r * 4 + 3] = -1e9; }
    for (var c = 0; c < G.n; c++) {
      var o = lv.owner[c]; if (o < 0) continue;
      cnt[o]++; sx[o] += G.x[c]; sy[o] += G.y[c]; area[o] += G.area[c]; pop[o] += G.pop[c];
      var x = G.x[c], y = G.y[c];
      if (x < bb[o * 4]) bb[o * 4] = x; if (y < bb[o * 4 + 1]) bb[o * 4 + 1] = y;
      if (x > bb[o * 4 + 2]) bb[o * 4 + 2] = x; if (y > bb[o * 4 + 3]) bb[o * 4 + 3] = y;
    }
    // label cell: the member cell furthest inside, near the centroid
    var label = new Int32Array(R).fill(-1), ld = new Float64Array(R).fill(Infinity);
    for (c = 0; c < G.n; c++) {
      o = lv.owner[c]; if (o < 0) continue;
      var inner = 0;
      for (var t = G.nbOff[c]; t < G.nbOff[c + 1]; t++) if (lv.owner[G.nb[t]] === o) inner++;
      var mx = sx[o] / cnt[o], my = sy[o] / cnt[o];
      var d = (G.x[c] - mx) * (G.x[c] - mx) + (G.y[c] - my) * (G.y[c] - my);
      d *= inner >= (G.nbOff[c + 1] - G.nbOff[c]) ? 1 : 4;
      if (d < ld[o]) { ld[o] = d; label[o] = c; }
    }
    lv.count = cnt; lv.area = area; lv.pop = pop; lv.bbox = bb; lv.label = label;
    lv.cx = new Float32Array(R); lv.cy = new Float32Array(R);
    for (r = 0; r < R; r++) if (cnt[r]) { lv.cx[r] = sx[r] / cnt[r]; lv.cy[r] = sy[r] / cnt[r]; }
    lv.index = {}; for (r = 0; r < R; r++) lv.index[lv.ids[r]] = r;
    return lv;
  }

  // ---- auto subdivision -----------------------------------------------------
  var LEVEL_PREFIX = ["r", "d", "c", "b"];
  function newId(state, L) { return LEVEL_PREFIX[L] + (state.nextId++).toString(36); }

  /* Fill each listed parent (ids at level L-1, or all when null) with level-L
   * children of about `target` land cells. Manual children are kept; earlier
   * automatic children of those parents are replaced. Then relax (Lloyd). */
  function autoDivide(G, state, L, target, parentIds, iterations) {
    if (L < 1 || L >= LEVELS) return 0;
    var base = compute(G, state, { upto: L });
    var par = base.levels[L - 1], cur = base.levels[L];
    var want = parentIds ? new Set(parentIds) : null;
    var pick = new Uint8Array(par.ids.length);
    for (var q = 0; q < par.ids.length; q++) pick[q] = !want || want.has(par.ids[q]) || want.has(par.ids[q].replace(/~+$/, "")) ? 1 : 0;
    // remove old auto children in picked parents
    for (var r = 0; r < cur.nReal; r++) {
      var id = cur.ids[r], reg = state.regions[id];
      if (reg.a && cur.parentIdx[r] >= 0 && pick[cur.parentIdx[r]]) { delete state.regions[id]; dropLocks(state, id); }
    }
    // cells per parent
    var cellsOf = par.ids.map(function () { return []; });
    for (var c = 0; c < G.n; c++) { var o = par.owner[c]; if (o >= 0 && pick[o]) cellsOf[o].push(c); }
    var manualCells = par.ids.map(function () { return []; });
    var lf = landFilter(G);
    for (r = 0; r < cur.nReal; r++) {
      id = cur.ids[r]; reg = state.regions[id];
      if (!reg || reg.a) continue;
      var pi = cur.parentIdx[r]; if (pi < 0 || !pick[pi]) continue;
      var mc = nearestCell(G, reg.p[0], reg.p[1], lf); if (mc >= 0) manualCells[pi].push(mc);
    }
    var added = [];
    for (q = 0; q < par.ids.length; q++) {
      if (!pick[q]) continue;
      var cells = cellsOf[q]; if (!cells.length) continue;
      var total = Math.max(1, Math.round(cells.length / target));
      var k = total - manualCells[q].length;
      if (k <= 0) continue;
      if (total === 1 && manualCells[q].length === 0) {
        // a single child equals the parent; leave it virtual
        continue;
      }
      var chosen = manualCells[q].slice();
      var md = new Float64Array(cells.length).fill(Infinity);
      if (!chosen.length) {
        var bp = cells[0];
        for (var t = 1; t < cells.length; t++) if (G.pop[cells[t]] > G.pop[bp]) bp = cells[t];
        mk(state, bp); chosen.push(bp); k--;
      }
      for (var ci = 0; ci < chosen.length; ci++) spread(cells, md, chosen[ci]);
      while (k-- > 0) {
        var bi = 0, bv = -1;
        for (t = 0; t < cells.length; t++) {
          var v = md[t] * (0.85 + 0.3 * hash2(cells[t], 7, 3));
          if (v > bv) { bv = v; bi = t; }
        }
        mk(state, cells[bi]); spread(cells, md, cells[bi]);
      }
    }
    function spread(cells, md, cc) {
      for (var u = 0; u < cells.length; u++) {
        var dx = G.x[cells[u]] - G.x[cc], dy = G.y[cells[u]] - G.y[cc], d = dx * dx + dy * dy;
        if (d < md[u]) md[u] = d;
      }
    }
    function mk(st, cell) {
      var nid = newId(st, L);
      st.regions[nid] = { i: nid, l: L, p: [round1(G.x[cell]), round1(G.y[cell])], a: 1 };
      added.push(nid);
    }
    relax(G, state, L, new Set(added), iterations == null ? 3 : iterations);
    return added.length;
  }

  // move each listed automatic seed to the cell nearest its region's centre
  function relax(G, state, L, idSet, iterations) {
    if (!idSet.size) return;
    for (var it = 0; it < iterations; it++) {
      var res = compute(G, state, { upto: L }), lv = res.levels[L];
      var best = new Int32Array(lv.ids.length).fill(-1), bd = new Float64Array(lv.ids.length).fill(Infinity);
      for (var c = 0; c < G.n; c++) {
        var o = lv.owner[c]; if (o < 0 || o >= lv.nReal || !idSet.has(lv.ids[o])) continue;
        var dx = G.x[c] - lv.cx[o], dy = G.y[c] - lv.cy[o], d = dx * dx + dy * dy;
        if (d < bd[o]) { bd[o] = d; best[o] = c; }
      }
      for (var r = 0; r < lv.nReal; r++) if (best[r] >= 0) {
        var reg = state.regions[lv.ids[r]];
        reg.p = [round1(G.x[best[r]]), round1(G.y[best[r]])];
      }
    }
  }

  function dropLocks(state, id) {
    for (var L = 0; L < state.locks.length; L++) state.locks[L].forEach(function (v, k, m) { if (v === id) m.delete(k); });
  }
  function round1(v) { return Math.round(v * 10) / 10; }

  // ---- names ----------------------------------------------------------------
  var CULTURES = {
    hesperic: [["Val","Mont","Alba","Cas","Sant","Aure","Ri","Ter","Esc","Mar","Sol","Ped","Lu","Cor","Ver","Alc"],["rena","illa","oro","adas","ena","uz","ar","anza","ejo","ales","ona","eda","ira","encia"]],
    frankish: [["Beau","Mor","Roch","Ar","Ver","Mont","Char","Lan","Fau","Sau","Bel","Gron","Aum","Lis"],["val","lais","enne","ois","mont","ac","erre","ignac","ville","court","ange","ere"]],
    lodish: [["Eis","Hohen","Brenn","Wend","Dorn","Ost","Kalt","Alt","Lind","Stein","Rot","Grun","Schwarz","Wald","Hald"],["rode","ach","hausen","stadt","mund","bruck","berg","feld","heim","dorf","au","burg","rad"]],
    norse: [["Ulf","Hval","Skar","Thor","Kvi","Rau","Bjorn","Hrafn","Sig","Ey","Stav","Grim","Hal","Frey"],["nes","fjord","vik","heim","stad","dal","ey","berg","holm","sund","vag","land"]],
    suvantan: [["Kivi","Suo","Jarv","Metsa","Lahti","Vaara","Kos","Haa","Ilo","Paju","Ranta","Tuuli","Sulka"],["jarvi","la","niemi","lahti","salo","vaara","koski","maki","linna","saari","nen"]],
    serene: [["Calv","Port","Ser","Ver","Am","Fior","Lu","Monte","Ross","Bel","Cam","Pra","San","Vetr"],["arra","ena","ano","ello","ona","ia","ate","iglia","ezzo","ora","ina","aro"]],
    ommish: [["Brak","Dob","Om","Zwar","Lee","Hoog","Gro","Wester","Ooster","Delf","Zand","Veen"],["kenstee","belo","dijk","veen","wold","dam","rode","horst","meer","zijl","huizen","lo"]],
    kholmish: [["Vysh","Bel","Kholm","Dvin","Novo","Staro","Pol","Yar","Tver","Kras","Sosn","Gor","Ozer"],["gorod","ozersk","sk","ichi","ovo","inka","ets","avl","ograd","iche","nik"]],
    valdoran: [["Sur","Engi","Val","Scuol","Tschi","Ar","Mal","Brai","Zer","Pon","Sils","Lav"],["solva","adra","dora","ina","ogn","ein","ans","ura","etsch","illa","un"]],
    gzavetian: [["Mtsv","Kvar","Gza","Tbi","Sigh","Tel","Kakh","Ozur","Zug","Ambr","Lag","Rk"],["ari","eli","veti","eti","khi","uri","ani","neti","dza","ola","ina"]],
    kerdonic: [["Ker","Lok","Plou","Tre","Pen","Lan","Gwen","Mor","Kem","Dou","Bre"],["don","maria","gor","ven","ez","lan","ac","oet","ar","ell","ig"]],
    cymric: [["Llys","Caer","Nant","Cwm","Aber","Pen","Bryn","Tal","Glyn","Dol","Llan","Maen","Coed"],["wen","ddu","gwyn","derwen","ydd","arth","fawr","goch","ogwen","dyr","lyn","arian"]],
    varish: [["Var","Szek","Kis","Nagy","Feh","Bala","Eger","Tor","Sar","Csong","Ko","Gyor"],["hely","ra","var","falva","egyhaz","szeg","laka","haza","mezo","volgy","tol"]],
    argyran: [["Mesem","Akrit","Chryso","Argy","Thes","Pyr","Kalli","Neo","Hiera","Leuk","Mega","Ely"],["bria","ia","nesi","ra","polis","os","eia","kastro","thea","ike","genna"]],
    ostrish: [["Ostr","Raven","Kalten","Grau","Brod","Wolk","Zel","Dobr","Hrad","Lom"],["evel","sfurt","bruck","ice","ov","ec","stein","any","hof","in"]],
    orcish: [["Ur","Ghr","Krag","Zhul","Mag","Grob","Uk","Dra","Gor","Sha","Rak","Bur"],["zhak","ruz","ka","ash","gar","nuk","ok","dul","mog","rak","thul"]],
  };
  function genName(id, culture) {
    var t = CULTURES[culture] || CULTURES.hesperic, h = 0;
    for (var i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 2654435761) >>> 0;
    var a = t[0][h % t[0].length], b = t[1][(h >>> 8) % t[1].length];
    var s = a + b;
    if ((h >>> 20) % 9 === 0) s = a + t[1][(h >>> 12) % t[1].length].slice(0, 2) + b;
    return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  }

  // ---- packing for storage ---------------------------------------------------
  function packLocks(m) {
    var by = {};
    m.forEach(function (id, cell) { (by[id] = by[id] || []).push(cell); });
    var out = {};
    for (var id in by) {
      var a = by[id].sort(function (x, y) { return x - y; }), prev = 0, s = [];
      for (var i = 0; i < a.length; i++) { s.push((a[i] - prev).toString(36)); prev = a[i]; }
      out[id] = s.join(",");
    }
    return out;
  }
  function unpackLocks(o) {
    var m = new Map();
    for (var id in o || {}) {
      var prev = 0, parts = o[id] ? o[id].split(",") : [];
      for (var i = 0; i < parts.length; i++) { prev += parseInt(parts[i], 36); m.set(prev, id); }
    }
    return m;
  }
  function pack(state) {
    var levels = [[], [], [], []];
    for (var id in state.regions) {
      var r = state.regions[id], o = { i: r.i, p: r.p };
      if (r.w != null && r.w !== 1) o.w = r.w;
      if (r.n) o.n = r.n; if (r.c) o.c = r.c; if (r.a) o.a = 1; if (r.cu) o.cu = r.cu; if (r.k) o.k = r.k;
      levels[r.l].push(o);
    }
    return {
      meta: { v: 1, nextId: state.nextId, params: state.params, levels: state.levels, walls: state.walls },
      regions: levels.map(function (a) { return { list: a }; }),
      locks: { list: state.locks.map(packLocks) },
    };
  }
  function unpack(pk) {
    var st = { v: 1, nextId: pk.meta.nextId, params: pk.meta.params, levels: pk.meta.levels, walls: pk.meta.walls || [], regions: {}, locks: [] };
    for (var L = 0; L < LEVELS; L++) {
      var list = (pk.regions[L] && pk.regions[L].list) || [];
      for (var i = 0; i < list.length; i++) { var o = list[i]; var r = { i: o.i, l: L, p: o.p }; if (o.w != null) r.w = o.w; if (o.n) r.n = o.n; if (o.c) r.c = o.c; if (o.a) r.a = 1; if (o.cu) r.cu = o.cu; if (o.k) r.k = o.k; st.regions[o.i] = r; }
      st.locks.push(unpackLocks(pk.locks && pk.locks.list ? pk.locks.list[L] : null));
    }
    return st;
  }

  return {
    LEVELS: LEVELS, prepare: prepare, compute: compute, autoDivide: autoDivide, relax: relax,
    nearestCell: nearestCell, cellsInRadius: cellsInRadius, genName: genName, CULTURES: CULTURES,
    pack: pack, unpack: unpack, newId: newId, dropLocks: dropLocks, round1: round1,
  };
})();
if (typeof module !== "undefined") module.exports = Regions;
