// Switch cards. A click on a button shows the commands of that button and hides the others.
// All cards of one group follow the same choice: a click on Python in one R/Python card
// switches every R/Python card on the page to Python, and a click on Codex in Step 1 or
// Step 3 switches both cards to Codex. A card without the chosen button keeps its choice.
(function () {
  var boxes = document.querySelectorAll('[data-switch]');
  // Browsers with scroll anchoring keep the page still when a card above the window changes
  // height. In other browsers, the clicked button is kept in place by hand.
  var anchoring = window.CSS && CSS.supports && CSS.supports('overflow-anchor', 'auto');

  function choose(group, key) {
    boxes.forEach(function (box) {
      if (box.getAttribute('data-switch') !== group) return;
      if (!box.querySelector('[data-switch-btn="' + key + '"]')) return;
      box.querySelectorAll('[data-switch-btn]').forEach(function (b) {
        var on = b.getAttribute('data-switch-btn') === key;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      box.querySelectorAll('[data-switch-panel]').forEach(function (p) {
        p.classList.toggle('is-hidden', p.getAttribute('data-switch-panel') !== key);
      });
    });
  }

  boxes.forEach(function (box) {
    box.querySelectorAll('[data-switch-btn]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var top = btn.getBoundingClientRect().top;
        choose(box.getAttribute('data-switch'), btn.getAttribute('data-switch-btn'));
        if (!anchoring) window.scrollBy(0, btn.getBoundingClientRect().top - top);
      });
    });
  });
})();
