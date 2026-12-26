// Only in the Demo, and before any other script of a page: sets the clock to the day the Demo
// takes place on, and answers the page's requests to the Worker in the browser itself, because
// the Demo has no server (see docs/adr/0014).
"use strict";

const DEMO_PREFIX = "chess-opening-lab-demo:";
// The Demo's clock runs on for this long, so a visitor who comes back sees what is due again,
// and the made-up Games of the last week don't grow old.
const DEMO_MAX_DAYS = 5;

// How far the Demo's clock is from the real one, in milliseconds.
function demoOffset(demoNow, started, now) {
  const elapsed = Math.min(Math.max(now - started, 0), DEMO_MAX_DAYS * 86_400_000);
  return demoNow + elapsed - now;
}

// The path below the Demo's folder when a request is for the Worker, or else null.
function workerPath(address, base) {
  const url = new URL(address, base);
  const folder = new URL(".", base);
  if (url.origin !== folder.origin || !url.pathname.startsWith(`${folder.pathname}api/`)) return null;
  return `/${url.pathname.slice(folder.pathname.length)}${url.search}`;
}

function startDemo(script) {
  const RealDate = Date;
  const realNow = RealDate.now();
  let started = realNow;
  try {
    started = Number(localStorage.getItem(`${DEMO_PREFIX}started`)) || realNow;
    localStorage.setItem(`${DEMO_PREFIX}started`, started);
  } catch {
    // Without storage, every page starts on the Demo's first day.
  }
  const offset = demoOffset(Number(script.dataset.now), started, realNow);
  window.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [RealDate.now() + offset]));
    }
    static now() {
      return RealDate.now() + offset;
    }
  };

  const realFetch = window.fetch.bind(window);
  const base = script.src;
  window.fetch = async (input, init) => {
    const path = workerPath(input instanceof Request ? input.url : String(input), document.baseURI);
    if (path === null) return realFetch(input, init);
    const { answer } = await import(new URL("demo-api.mjs", base));
    return answer(path, init);
  };

  document.addEventListener("click", (event) => {
    if (!event.target.closest("[data-demo-reset]")) return;
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(DEMO_PREFIX)) localStorage.removeItem(key);
    }
    location.reload();
  });
}

if (typeof module !== "undefined") module.exports = { demoOffset, workerPath };
else startDemo(document.currentScript);
