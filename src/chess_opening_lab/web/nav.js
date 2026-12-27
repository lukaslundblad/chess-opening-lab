// The navigation on every page: marks the section being read, and keeps the overview's
// filters when moving between the tabs.
"use strict";

// The index of the section being read: the last one whose heading has passed `line`, both
// measured from the top of the window. At the bottom of the page it is the last section,
// whose heading may never get that far up. -1 is above the first section.
function currentSection(tops, line, atBottom) {
  if (atBottom) return tops.length - 1;
  return tops.filter((top) => top <= line).length - 1;
}

// The overview's address with the filters it had when it was last left.
function overviewAddress(filters) {
  return `index.html${filters || ""}`;
}

function markSections(bar) {
  const links = [...bar.querySelectorAll("a")];
  const headings = links.map((a) => document.getElementById(a.getAttribute("href").slice(1)));
  let marked = -1;
  const mark = () => {
    // While the report loads, its sections are hidden and none of them is being read.
    const shown = (h) => h.getClientRects().length > 0;
    const tops = headings.map((h) => (shown(h) ? h.getBoundingClientRect().top : Infinity));
    const atBottom =
      headings.every(shown) &&
      window.scrollY > 0 &&
      window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
    const now = currentSection(tops, bar.offsetHeight + 24, atBottom);
    if (now === marked) return;
    links[marked]?.removeAttribute("aria-current");
    marked = now;
    if (!links[now]) return;
    links[now].setAttribute("aria-current", "true");
    // Keep the marked link in view where the bar is wider than the screen.
    const row = links[now].parentElement;
    row.scrollLeft = links[now].offsetLeft - (row.clientWidth - links[now].offsetWidth) / 2;
  };
  window.addEventListener("scroll", mark, { passive: true });
  window.addEventListener("resize", mark);
  mark();
}

// A table that is wider than the screen can be scrolled with the arrow keys once Tab stops at it.
// One that fits, or has something else to stop at, needs no stop of its own.
function needsStop({ scrollWidth, clientWidth }, hasStops) {
  return scrollWidth > clientWidth + 1 && !hasStops;
}

function markWideTables() {
  for (const table of document.querySelectorAll("main table")) {
    const hasStops = Boolean(table.querySelector("a, button, [tabindex]"));
    if (needsStop(table, hasStops)) table.tabIndex = 0;
    else table.removeAttribute("tabindex");
  }
}

function watchTables() {
  let asked = false;
  const soon = () => {
    if (asked) return;
    asked = true;
    requestAnimationFrame(() => {
      asked = false;
      markWideTables();
    });
  };
  window.addEventListener("resize", soon);
  new MutationObserver(soon).observe(document.querySelector("main"), { childList: true, subtree: true });
  soon();
}

function startNavigation() {
  watchTables();
  const bar = document.querySelector(".sections");
  if (bar) markSections(bar);

  const own = document.querySelector('.tabs a[aria-current="page"]');
  // Pressing the tab of the page you are on goes to its top, without loading it again.
  own?.addEventListener("click", (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    if (location.hash) location.hash = "";
    window.scrollTo(0, 0);
  });

  if (own?.getAttribute("href") === "index.html") {
    window.addEventListener("pagehide", () => sessionStorage.setItem("filters", location.search));
  } else {
    const links = document.querySelectorAll('.tabs a[href="index.html"], a.back[href="index.html"]');
    // Also when the browser's back button shows a page it had kept.
    window.addEventListener("pageshow", () => {
      for (const a of links) a.setAttribute("href", overviewAddress(sessionStorage.getItem("filters")));
    });
  }
}

if (typeof document !== "undefined") startNavigation();
if (typeof module !== "undefined") module.exports = { currentSection, needsStop, overviewAddress };
