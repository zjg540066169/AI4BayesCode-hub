/* Line breaks around inline code.

   style.css keeps inline code on one line (white-space: nowrap). When a code does not fit at the end of
   a line, the browser moves the whole code to the next line, and the line before it ends early with a
   long empty stretch. This script finds each code that causes such a stretch and splits it at its most
   natural break point, so the line before it is filled. A space is preferred, then a break after
   / ( , = [ or ::, and only as a last resort a break after . or _. A code is never split at a hyphen.
   A code that leaves only a short stretch stays whole.

   The split changes only the markup inside the <code> element: two pieces joined by the original space
   or by a <wbr>. Copied text is unchanged. The script runs again after the fonts load, when the window
   width changes, and when content is added or shown on the page. */
(function () {
  'use strict';

  var CODE_SELECTOR = 'p code, li code';
  var GAP_MIN_PX = 96;          // a shorter empty stretch looks like normal ragged text
  var GAP_MIN_RATIO = 0.14;     // the stretch must also exceed this share of the line
  var LEVEL_PENALTY = [0, 40, 90]; // px added to the leftover stretch: space, then / ( , = [ ::, then . _

  var original = new WeakMap();
  var measure = document.createElement('canvas').getContext('2d');
  var observer = null;
  var timer = 0;
  var lastWidth = 0;

  function px(v) { return parseFloat(v) || 0; }

  function fontOf(cs) {
    return cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
  }

  function textWidth(text, cs) {
    measure.font = fontOf(cs);
    return measure.measureText(text).width;
  }

  // The nearest ancestor that lays out lines (a paragraph, list item, table cell, ...).
  function blockOf(el) {
    for (var p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      var d = getComputedStyle(p).display;
      if (d !== 'inline' && d !== 'contents') return p;
    }
    return document.body;
  }

  // Right edge of the last line above the code, or null when earlier text shares the code's line
  // (then the code was not moved) or when the code starts the block.
  function previousLineRight(code, block, codeRect) {
    var range = document.createRange();
    range.setStart(block, 0);
    range.setEndBefore(code);
    var rects = range.getClientRects();
    var codeMid = (codeRect.top + codeRect.bottom) / 2;
    var bestMid = -Infinity, bestRight = null;
    for (var i = 0; i < rects.length; i++) {
      var rc = rects[i];
      if (rc.width < 0.5) continue;
      var mid = (rc.top + rc.bottom) / 2;
      if (Math.abs(mid - codeMid) < codeRect.height / 2) return null;
      if (mid > codeMid) continue;
      if (mid > bestMid + 2) { bestMid = mid; bestRight = rc.right; }
      else if (mid > bestMid - 2) bestRight = Math.max(bestRight, rc.right);
    }
    return bestRight;
  }

  // Break points in a code's text. cut = length of the first piece, skip = 1 when the break replaces a space.
  function breakPoints(t) {
    var out = [];
    for (var k = 1; k < t.length; k++) {
      var a = t.charAt(k - 1), b = t.charAt(k);
      if (b === ' ' && a !== ' ') { out.push({ cut: k, skip: 1, level: 0 }); continue; }
      if (a === ' ' || b === ' ') continue;
      if ('/(,=['.indexOf(a) >= 0 && !(a === '/' && b === '/')) out.push({ cut: k, skip: 0, level: 1 });
      else if (a === ':' && t.charAt(k - 2) === ':') out.push({ cut: k, skip: 0, level: 1 });
      else if ((a === '.' || a === '_') && /\w/.test(b)) out.push({ cut: k, skip: 0, level: 2 });
    }
    return out.filter(function (c) { return c.cut >= 2 && t.length - c.cut - c.skip >= 2; });
  }

  function piece(text) {
    var s = document.createElement('span');
    s.className = 'cw';
    s.textContent = text;
    return s;
  }

  function split(code, t, c) {
    original.set(code, t);
    code.textContent = '';
    code.appendChild(piece(t.slice(0, c.cut)));
    code.appendChild(c.skip ? document.createTextNode(' ') : document.createElement('wbr'));
    code.appendChild(piece(t.slice(c.cut + c.skip)));
    code.classList.add('cw-split');
  }

  function reset() {
    var done = document.querySelectorAll('code.cw-split, code.cw-free');
    for (var i = 0; i < done.length; i++) {
      var code = done[i];
      if (original.has(code)) code.textContent = original.get(code);
      code.classList.remove('cw-split', 'cw-free');
    }
  }

  function fixCode(code) {
    if (code.children.length || code.closest('pre')) return;
    var cs = getComputedStyle(code);
    if (cs.display !== 'inline' || cs.whiteSpace !== 'nowrap') return;
    var rects = code.getClientRects();
    if (rects.length !== 1) return;
    var block = blockOf(code);
    var bcs = getComputedStyle(block);
    if (!/^(start|left)$/.test(bcs.textAlign)) return;
    var br = block.getBoundingClientRect();
    var right = br.right - px(bcs.paddingRight) - px(bcs.borderRightWidth);
    var width = right - (br.left + px(bcs.paddingLeft) + px(bcs.borderLeftWidth));
    var r = rects[0];
    if (r.width > width + 1) { code.classList.add('cw-free'); return; }  // wider than the whole line
    var prevRight = previousLineRight(code, block, r);
    if (prevRight === null) return;
    var gap = right - prevRight;
    if (gap < Math.max(GAP_MIN_PX, GAP_MIN_RATIO * width)) return;

    var t = code.textContent;
    var room = gap - textWidth(' ', bcs) - 1;
    var pad = px(cs.paddingLeft) + px(cs.paddingRight) + px(cs.borderLeftWidth) + px(cs.borderRightWidth);
    var points = breakPoints(t), best = null;
    for (var i = 0; i < points.length; i++) {
      var w = pad + textWidth(t.slice(0, points[i].cut), cs);
      if (w > room) continue;
      var score = room - w + LEVEL_PENALTY[points[i].level];
      if (!best || score < best.score) best = { point: points[i], score: score, left: room - w };
    }
    if (best && best.left < gap - 40) split(code, t, best.point);
  }

  function run() {
    if (observer) observer.disconnect();
    reset();
    var codes = document.querySelectorAll(CODE_SELECTOR);
    for (var i = 0; i < codes.length; i++) fixCode(codes[i]);
    if (observer) {
      observer.takeRecords();
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'open', 'style'] });
    }
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(run, 120);
  }

  function relevant(mutations) {
    for (var i = 0; i < mutations.length; i++) {
      var m = mutations[i];
      if (m.type === 'childList') {
        for (var j = 0; j < m.addedNodes.length; j++) {
          var n = m.addedNodes[j];
          if (n.nodeType === 1 && (n.tagName === 'CODE' || n.querySelector('code'))) return true;
        }
      } else if (m.target.querySelector && m.target.querySelector('code')) {
        return true;
      }
    }
    return false;
  }

  function start() {
    lastWidth = window.innerWidth;
    if (window.MutationObserver) {
      observer = new MutationObserver(function (mutations) { if (relevant(mutations)) schedule(); });
    }
    run();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(run);
    window.addEventListener('load', run);
    window.addEventListener('resize', function () {
      if (window.innerWidth === lastWidth) return;
      lastWidth = window.innerWidth;
      schedule();
    });
    document.addEventListener('toggle', schedule, true);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
