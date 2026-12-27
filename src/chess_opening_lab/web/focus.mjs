// Keeps the keyboard's place and speaks to screen readers on the pages that draw themselves
// again after every change. Without it, the button that was just pressed is gone, and Tab
// starts from the top of the page.

// What takes the place of a button that goes away when it is pressed: the first of these that is
// there.
const BOARD = '.board [data-square][tabindex="0"]';
const actions = (...names) => names.map((name) => `[data-action="${name}"]`);
const NEXT = {
  "ask-delete": actions("keep"),
  keep: actions("ask-delete"),
  // In a Model Game, and Sparring.
  along: actions("tell"),
  "next-key": actions("first"),
  first: actions("next-key"),
  tell: actions("next-key"),
  better: actions("leave"),
  leave: actions("better"),
  show: actions("stop-showing", "again"),
  "show-aloud": actions("stop-showing"),
  "stop-showing": actions("show", "tell", "first"),
  again: actions("show"),
  // In Quick moves, where the time runs at once.
  begin: [BOARD],
  "next-quick": [BOARD],
  "again-quick": [BOARD],
  "more-quick": [BOARD],
  // In the list of what the Player follows.
  player: ['[name="opening"]'],
  remove: ['[name="opening"]'],
};

// Where the keyboard was when a page was drawn, if that place is still to be found.
const waiting = new WeakMap();

// How many of the data attributes of `wanted` an element also has, or -1 when it is another
// kind of thing.
export function likeness(wanted, { tag, name, href, data }) {
  if (tag !== wanted.tag || name !== wanted.name || data.action !== wanted.data.action) return -1;
  if (wanted.data.square !== data.square || wanted.data.keep !== data.keep) return -1;
  // A link is known by where it goes, and a button without an action by nothing.
  if (!wanted.data.action && !wanted.data.square && !wanted.data.keep && !wanted.name && (!wanted.href || href !== wanted.href)) return -1;
  return Object.keys(wanted.data).filter((key) => data[key] === wanted.data[key]).length;
}

const describe = (element) => ({
  tag: element.tagName,
  name: element.getAttribute("name") ?? "",
  href: element.getAttribute("href") ?? "",
  // What opens and closes a part of the page is known by the part.
  data: { ...element.dataset, ...(element.matches("summary") && element.parentElement.dataset) },
});

function closest(app, wanted) {
  let best = null;
  let most = -1;
  for (const element of app.querySelectorAll(wanted.tag)) {
    // Nothing in a part that is closed can have the keyboard.
    if (element.checkVisibility?.() === false) continue;
    const alike = likeness(wanted, describe(element));
    if (alike > most) [best, most] = [element, alike];
  }
  if (!best?.disabled) return best;
  // At the first or last move, the button that was pressed is turned off. The nearest one that
  // isn't takes its place.
  const row = [...best.parentElement.querySelectorAll("button")];
  const distance = (button) => Math.abs(row.indexOf(button) - row.indexOf(best));
  return row.filter((button) => !button.disabled).sort((a, b) => distance(a) - distance(b))[0] ?? null;
}

// The form to save a line that was found comes with every line that is looked at, and shouldn't
// take the keyboard away from the list.
const formsOf = (app) => [...app.querySelectorAll('form[data-form]:not([data-form="found"])')].map((form) => form.dataset.form);

// Where the keyboard is in `app`, or null when it is somewhere else.
export function spotOf(app) {
  const element = document.activeElement;
  if (!element || !app.contains(element)) return null;
  // The page itself holds the place while there was nothing else to hold it.
  if (element === app) return waiting.get(app) ?? { ...describe(element), forms: [] };
  const typed = element.matches("input, textarea") ? element.selectionStart : null;
  return { ...describe(element), typed, byKeyboard: element.matches(":focus-visible"), forms: formsOf(app) };
}

// Goes back to a place after `app` was drawn again, or else to what is new there: a form that
// was opened, or the page's title.
export function returnTo(app, spot) {
  if (!spot || (app.contains(document.activeElement) && document.activeElement !== app)) return;
  waiting.delete(app);
  const next = NEXT[spot.data.action] ?? [];
  const opened = spot.byKeyboard && formsOf(app).find((form) => !spot.forms.includes(form));
  let found = opened
    ? app.querySelector(`form[data-form="${opened}"] :is(input, textarea)`)
    : closest(app, spot) ?? next.map((selector) => app.querySelector(selector)).find(Boolean);
  if (!found) {
    found = app.querySelector("h2, h3");
    // Nothing yet, such as while the page loads: `app` holds the place until there is.
    if (!found) {
      waiting.set(app, spot);
      found = app;
    }
    found.tabIndex = -1;
  }
  found.focus({ preventScroll: !spot.byKeyboard || Boolean(spot.data.square) });
  if (spot.typed !== null && spot.typed !== undefined && found.matches("input, textarea")) {
    try {
      found.setSelectionRange(spot.typed, spot.typed);
    } catch {
      // Not a field with text.
    }
  }
}

let region = null;
let said = "";
let lastMove = "";

// Says something through a screen reader. The place it is written in never goes away, because
// many screen readers only hear changes in one that was there before.
export function announce(text) {
  if (text === said) return;
  said = text;
  region.textContent = text;
}

// The move that was played on the board and what the page says about it, if either is new. That is
// the part marked with `data-say`, or else the page's message.
function announceChanges(app) {
  const move = app.querySelector(".board[data-last]")?.dataset.last ?? "";
  const status = (app.querySelector("[data-say]") ?? app.querySelector(".status"))?.textContent.replace(/\s+/g, " ").trim() ?? "";
  const text = [move !== lastMove && move ? `${move}.` : "", status].filter(Boolean).join(" ");
  if (move === lastMove && status && said.endsWith(status)) return;
  lastMove = move;
  announce(text);
}

// Draws `app` again with `draw`.
export function redraw(app, draw) {
  const spot = spotOf(app);
  draw();
  returnTo(app, spot);
  announceChanges(app);
}

if (typeof document !== "undefined") {
  region = document.createElement("div");
  region.className = "unseen";
  region.setAttribute("role", "status");
  document.body.append(region);
}
