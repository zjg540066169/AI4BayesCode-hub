/* Line breaks around inline code and hyphenated words.

   style.css keeps inline code on one line (white-space: nowrap). When a code does not fit at the end of
   a line, the browser moves the whole code to the next line, and the line before it ends early with a
   long empty stretch. This script finds each code that causes such a stretch and splits it at its most
   natural break point, so the line before it is filled. A space is preferred, then a break after
   / ( , = [ or ::. A break after . or _ is used only when the stretch is very long. A code is never
   split at a hyphen, and neither piece may be punctuation alone. A code that leaves only a short
   stretch stays whole.

   Hyphenated words in the text (natural-language, re-run) follow the same rule. Each one stays on one
   line, unless that leaves a long empty stretch on the line before it. Then the browser may break it
   after a hyphen again.

   The script changes only the markup: two pieces of a code joined by the original space or by a <wbr>,
   and a <span> around each hyphenated word. Copied text is unchanged. The script runs again after the
   fonts load, when the window width changes, and when content is added or shown on the page. */
(function () {
  'use strict';

  var CODE_SELECTOR = 'p code, li code';
  var WORD_CLASS = 'cw-hy';           // a hyphenated word, kept on one line (style.css)
  var WORD_FREE = 'cw-hy-free';       // a hyphenated word that may break after a hyphen
  var GAP_MIN_PX = 96;                // a shorter empty stretch looks like normal ragged text
  var GAP_MIN_RATIO = 0.14;           // the stretch must also exceed this share of the line
  var LONG_GAP_PX = 160;              // a break after . or _ needs a stretch at least this long
  var LONG_GAP_RATIO = 0.2;           // and at least this share of the line
  var LEVEL_PENALTY = [0, 40, 140];   // px added to the leftover stretch: space, then / ( , = [ ::, then . _
  var HYPHEN_WORD = /[A-Za-z0-9À-ɏ]+(?:-[A-Za-z0-9À-ɏ]+)+/g;
  var SKIP_TEXT = 'code, pre, script, style, textarea, select, option, svg, math, .katex, .' + WORD_CLASS;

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

  // Left-aligned text with ordinary wrapping. Centered and balanced text has short lines on purpose.
  function raggedRight(bcs) {
    if (!/^(start|left)$/.test(bcs.textAlign)) return false;
    return bcs.textWrapStyle !== 'balance' && bcs.textWrap !== 'balance';
  }

  // Right edge and width of the lines in a block.
  function lineBox(block, bcs) {
    var br = block.getBoundingClientRect();
    var right = br.right - px(bcs.paddingRight) - px(bcs.borderRightWidth);
    return { right: right, width: right - (br.left + px(bcs.paddingLeft) + px(bcs.borderLeftWidth)) };
  }

  // Right edge of the last line above an element, or null when earlier text shares the element's line
  // (then the element was not moved) or when the element starts the block.
  function previousLineRight(el, block, elRect) {
    var range = document.createRange();
    range.setStart(block, 0);
    range.setEndBefore(el);
    var rects = range.getClientRects();
    var elMid = (elRect.top + elRect.bottom) / 2;
    var bestMid = -Infinity, bestRight = null;
    for (var i = 0; i < rects.length; i++) {
      var rc = rects[i];
      if (rc.width < 0.5) continue;
      var mid = (rc.top + rc.bottom) / 2;
      if (Math.abs(mid - elMid) < elRect.height / 2) return null;
      if (mid > elMid) continue;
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
    return out.filter(function (c) {
      var head = t.slice(0, c.cut), tail = t.slice(c.cut + c.skip);
      return head.length >= 2 && tail.length >= 2 && /[A-Za-z0-9]/.test(head) && /[A-Za-z0-9]/.test(tail);
    });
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
    var words = document.querySelectorAll('.' + WORD_FREE);
    for (var j = 0; j < words.length; j++) words[j].classList.remove(WORD_FREE);
  }

  // Put each hyphenated word of the page text in a <span class="cw-hy">. Text that already has one is skipped.
  function wrapWords() {
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    var nodes = [], n;
    while ((n = walker.nextNode())) {
      if (n.data.indexOf('-') < 0 || /[\\$]/.test(n.data)) continue;  // \ or $: TeX that KaTeX has not rendered
      if (!n.parentElement || n.parentElement.closest(SKIP_TEXT)) continue;
      HYPHEN_WORD.lastIndex = 0;
      if (HYPHEN_WORD.test(n.data)) nodes.push(n);
    }
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i], text = node.data, last = 0, m;
      var frag = document.createDocumentFragment();
      HYPHEN_WORD.lastIndex = 0;
      while ((m = HYPHEN_WORD.exec(text))) {
        if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
        var s = document.createElement('span');
        s.className = WORD_CLASS;
        s.textContent = m[0];
        frag.appendChild(s);
        last = m.index + m[0].length;
      }
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
      node.parentNode.replaceChild(frag, node);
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
    if (!raggedRight(bcs)) return;
    var box = lineBox(block, bcs), right = box.right, width = box.width;
    var r = rects[0];
    if (r.width > width + 1) { code.classList.add('cw-free'); return; }  // wider than the whole line
    var prevRight = previousLineRight(code, block, r);
    if (prevRight === null) return;
    var gap = right - prevRight;
    if (gap < Math.max(GAP_MIN_PX, GAP_MIN_RATIO * width)) return;
    var longGap = gap >= Math.max(LONG_GAP_PX, LONG_GAP_RATIO * width);

    var t = code.textContent;
    var room = gap - textWidth(' ', bcs) - 1;
    var pad = px(cs.paddingLeft) + px(cs.paddingRight) + px(cs.borderLeftWidth) + px(cs.borderRightWidth);
    var points = breakPoints(t), best = null;
    for (var i = 0; i < points.length; i++) {
      if (points[i].level === 2 && !longGap) continue;
      var w = pad + textWidth(t.slice(0, points[i].cut), cs);
      if (w > room) continue;
      var score = room - w + LEVEL_PENALTY[points[i].level];
      if (!best || score < best.score) best = { point: points[i], score: score, left: room - w };
    }
    if (best && best.left < gap - 40) split(code, t, best.point);
  }

  function fixWord(word) {
    var rects = word.getClientRects();
    if (rects.length !== 1) return;
    var block = blockOf(word);
    var bcs = getComputedStyle(block);
    var box = lineBox(block, bcs);
    var r = rects[0];
    if (r.width > box.width + 1) { word.classList.add(WORD_FREE); return; }  // wider than the whole line
    if (!raggedRight(bcs)) return;
    var prevRight = previousLineRight(word, block, r);
    if (prevRight === null) return;
    if (box.right - prevRight >= Math.max(GAP_MIN_PX, GAP_MIN_RATIO * box.width)) word.classList.add(WORD_FREE);
  }

  function run() {
    if (observer) observer.disconnect();
    reset();
    wrapWords();
    // Document order, because each fix moves the text that follows it.
    var items = document.querySelectorAll(CODE_SELECTOR + ', .' + WORD_CLASS);
    for (var i = 0; i < items.length; i++) {
      if (items[i].tagName === 'CODE') fixCode(items[i]);
      else fixWord(items[i]);
    }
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
          if (n.nodeType === 3 && /\w-\w/.test(n.data)) return true;
          if (n.nodeType === 1 && (n.tagName === 'CODE' || n.querySelector('code') || /\w-\w/.test(n.textContent))) return true;
        }
      } else if (m.target.querySelector && m.target.querySelector('code, .' + WORD_CLASS)) {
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
