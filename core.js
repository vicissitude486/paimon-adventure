/*
 * core.js ——《围住派蒙》核心逻辑（不碰页面，纯计算）
 * 浏览器里通过 <script src="core.js"> 直接用全局变量 Core
 * Node 里可以直接 require('./core.js') 跑求解器/测试
 *
 * 坐标系：尖顶六边形（pointy-top），轴向坐标 (q, r)
 *   x = A * (q + r/2)，y = C * r，A 是横向格距，C = 1.5 * R
 *
 * 六个邻居方向（顺序固定，就是「距离一样时」的裁决顺序）
 *   0 东  1 东北  2 西北  3 西  4 西南  5 东南
 *
 * ── 走位规则（照着「游戏参考视频.mp4」逐帧还原）──────────────────
 * 视频第 14 关 7 次真实落子、7 次派蒙位移，用下面的规则 7/7 全部复现：
 *   1. 先算一张「每个格子离最外圈还有几步」的距离图（石头当墙）；
 *   2. 每放一块石头，派蒙必定走到六个邻格里「距离最小」的那一格；
 *   3. 距离一样时按关卡固定的方向顺序裁决 —— 同一局面永远是同一步，
 *      可背板、不会随机乱飘；
 *   4. 她一旦踩上最外圈，就是从棋盘边缘钻出去了 —— 玩家输；
 *   5. 只有她六个方向全都被石头或棋盘边界堵死、一步都走不了，才算被围住
 *      —— 玩家赢。光是「摸不到最外圈」不算赢，她还会继续在里头绕。
 *
 * 「最外圈」用「从棋盘外面灌水」求出来：只有与外部连通的空位相邻的
 * 格子才算边缘，被地块包在里面的水洞不算出口（这是和旧版最大的区别）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DIRS = [
    [1, 0],    // 0 东
    [1, -1],   // 1 东北
    [0, -1],   // 2 西北
    [-1, 0],   // 3 西
    [-1, 1],   // 4 西南
    [0, 1]     // 5 东南
  ];

  function key(q, r) { return q + ',' + r; }

  /* 把关卡里的字符地图解析成格子集合
   * '#' 可走空地  '.' 没有格子（洞）  'P' 派蒙起点  'X' 关卡自带的石头
   */
  function parseMap(rows) {
    var cells = new Set();
    var start = null;
    var blocks = new Set();
    rows.forEach(function (line, r) {
      for (var c = 0; c < line.length; c++) {
        var ch = line[c];
        if (ch === '.' || ch === ' ') continue;
        // 奇数行向右偏移，所以 q = c - floor(r/2)
        var q = c - Math.floor(r / 2);
        cells.add(key(q, r));
        if (ch === 'P') start = { q: q, r: r };
        if (ch === 'X') blocks.add(key(q, r));
      }
    });
    return { cells: cells, start: start, blocks: blocks };
  }

  /* 一个格子的六个邻居里，哪些还在地图上 */
  function neighborsIn(cells, q, r) {
    var out = [];
    for (var i = 0; i < 6; i++) {
      var nq = q + DIRS[i][0], nr = r + DIRS[i][1];
      if (cells.has(key(nq, nr))) out.push({ q: nq, r: nr, dir: i });
    }
    return out;
  }

  /* 旧口径：只要有一个方向外面没有格子就算边缘（会把内部水洞也算进去） */
  function boundarySet(cells) {
    var set = new Set();
    cells.forEach(function (k) {
      var p = k.split(',');
      var q = +p[0], r = +p[1];
      for (var i = 0; i < 6; i++) {
        if (!cells.has(key(q + DIRS[i][0], r + DIRS[i][1]))) { set.add(k); return; }
      }
    });
    return set;
  }

  /* 真正的最外圈：从棋盘外部做一次 flood fill，
   * 只有挨着「能连到画面外的空位」的地块才是出口。
   * 被地块围住的内部水洞不算出口。 */
  function outerRing(cells) {
    var pts = [];
    cells.forEach(function (k) { var p = k.split(','); pts.push([+p[0], +p[1]]); });
    if (!pts.length) return new Set();
    var minQ = Infinity, maxQ = -Infinity, minR = Infinity, maxR = -Infinity;
    pts.forEach(function (p) {
      if (p[0] < minQ) minQ = p[0];
      if (p[0] > maxQ) maxQ = p[0];
      if (p[1] < minR) minR = p[1];
      if (p[1] > maxR) maxR = p[1];
    });
    var Q0 = minQ - 3, Q1 = maxQ + 3, R0 = minR - 3, R1 = maxR + 3;
    var outside = new Set(), queue = [];
    for (var r = R0; r <= R1; r++) {
      for (var q = Q0; q <= Q1; q++) {
        var k = key(q, r);
        if (cells.has(k)) continue;
        if (q === Q0 || q === Q1 || r === R0 || r === R1) { outside.add(k); queue.push(k); }
      }
    }
    for (var h = 0; h < queue.length; h++) {
      var p = queue[h].split(','), a = +p[0], b = +p[1];
      for (var i = 0; i < 6; i++) {
        var nk = key(a + DIRS[i][0], b + DIRS[i][1]);
        if (cells.has(nk) || outside.has(nk)) continue;
        var np = nk.split(','), nq = +np[0], nr = +np[1];
        if (nq < Q0 || nq > Q1 || nr < R0 || nr > R1) continue;
        outside.add(nk); queue.push(nk);
      }
    }
    var ring = new Set();
    cells.forEach(function (k) {
      var p = k.split(','), q = +p[0], r = +p[1];
      for (var i = 0; i < 6; i++) {
        if (outside.has(key(q + DIRS[i][0], r + DIRS[i][1]))) { ring.add(k); return; }
      }
    });
    return ring;
  }

  /* 从起点做 BFS，返回 每个可达格子 -> 到起点要走几步 */
  function bfs(cells, blocks, start) {
    var dist = new Map();
    var sk = key(start.q, start.r);
    dist.set(sk, 0);
    var queue = [start], head = 0;
    while (head < queue.length) {
      var cur = queue[head++], d = dist.get(key(cur.q, cur.r));
      for (var i = 0; i < 6; i++) {
        var nk = key(cur.q + DIRS[i][0], cur.r + DIRS[i][1]);
        if (!cells.has(nk) || (blocks && blocks.has(nk)) || dist.has(nk)) continue;
        dist.set(nk, d + 1);
        queue.push({ q: cur.q + DIRS[i][0], r: cur.r + DIRS[i][1] });
      }
    }
    return dist;
  }

  /* 派蒙还有没有路能走到最外圈。
   * 只留给旧的开发脚本查兼容性，正式胜负判定已经不用它：
   * 现在赢 = 六向全堵，输 = 踩最外圈。 */
  function hasEscape(cells, blocks, boundary, start) {
    var dist = multiBFS(cells, boundary || outerRing(cells), blocks);
    return dist.has(key(start.q, start.r));
  }

  /* 多源 BFS：返回 每个格子 -> 到最近一个源的步数（源本身为 0） */
  function multiBFS(cells, sources, blocks) {
    var dist = new Map(), queue = [], head = 0;
    sources.forEach(function (k) {
      if (cells.has(k) && !(blocks && blocks.has(k))) { dist.set(k, 0); queue.push(k); }
    });
    while (head < queue.length) {
      var ck = queue[head++], d = dist.get(ck);
      var p = ck.split(','), q = +p[0], r = +p[1];
      for (var i = 0; i < 6; i++) {
        var nk = key(q + DIRS[i][0], r + DIRS[i][1]);
        if (!cells.has(nk) || dist.has(nk)) continue;
        if (blocks && blocks.has(nk)) continue;
        dist.set(nk, d + 1);
        queue.push(nk);
      }
    }
    return dist;
  }

  /* 派蒙下一步往哪走
   *
   * gates：这一关的「出口集合」。传最外圈（正式版）就用整圈；
   *        传 null 会自己算 outerRing；开发脚本也可以传几个指定缺口。
   * prev  : 保留参数，兼容旧的开发脚本；新规则是纯 BFS，不用历史轨迹。
   *
   * 返回 null 只有一个含义：六个邻格全都走不了 —— 她被围住了。
   * 「离最外圈的距离」只用来决定她往哪边走，不用来判胜负：
   * 就算整片区域都连不到最外圈（edge 里所有邻格都是 99），
   * 只要还有空邻格，她照样会按方向顺序迈过去。
   */
  function nextStep(cells, blocks, gates, start, prio, prev) {
    var order = prio || [0, 1, 2, 3, 4, 5];
    var ring = (gates && gates.size) ? gates : outerRing(cells);
    var edge = multiBFS(cells, ring, blocks);   // 格子 -> 离最外圈几步

    var best = null, bestD = Infinity;
    for (var k = 0; k < order.length; k++) {
      var i = order[k];
      var nq = start.q + DIRS[i][0], nr = start.r + DIRS[i][1];
      var nk = key(nq, nr);
      if (!cells.has(nk) || (blocks && blocks.has(nk))) continue;
      var d = edge.has(nk) ? edge.get(nk) : 99;
      if (d < bestD) { bestD = d; best = { q: nq, r: nr }; }
    }
    return best;   // null = 六个方向全堵死 = 被围住
  }

  /* 按关卡 seed 生成一个固定的优先级顺序（同一个关卡每次都一样 => 可背板） */
  function priorityFor(seed) {
    var order = [0, 1, 2, 3, 4, 5];
    var s = seed * 9301 + 49297;
    for (var i = order.length - 1; i > 0; i--) {
      s = (s * 9301 + 49297) % 233280;
      var j = Math.floor((s / 233280) * (i + 1));
      var t = order[i]; order[i] = order[j]; order[j] = t;
    }
    return order;
  }

  /* 她还能不能走：六个邻格里只要还有一个能落脚就返回 true。
   * 返回 false 就是「周围完全没有可以再走的格子」= 玩家赢。 */
  function canMove(cells, blocks, start, prio) {
    return nextStep(cells, blocks, null, start, prio, null) !== null;
  }

  return {
    DIRS: DIRS,
    canMove: canMove,
    key: key,
    parseMap: parseMap,
    neighborsIn: neighborsIn,
    boundarySet: boundarySet,
    outerRing: outerRing,
    bfs: bfs,
    hasEscape: hasEscape,
    nextStep: nextStep,
    multiBFS: multiBFS,
    priorityFor: priorityFor
  };
});
