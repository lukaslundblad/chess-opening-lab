// Previews, on every page: while the mouse rests on a move, the board shows the position after
// it, and shows its own position again once the mouse leaves. Moves without a board in view
// get a small one next to them. On a touch screen, tapping a move does the same until the next
// tap.
//
// With the keyboard, Tab goes to the first move of each table, list or paragraph, and the arrow
// keys left and right to the others in it. The move with the focus has its Preview, and Escape
// takes it away.
//
// The moves are marked in the page as <span data-before="d4 c5">2.d5 e6</span>: the moves in
// the text are played after those in `data-before`, from the starting position or from
// `data-fen`. A mark that is a `.move` itself, such as the name of an Opening, shows the
// position after `data-before`. `data-colour="black"` shows the board from Black's side.

const FLOATING_SIZE = 240;
const GAP = 10;
// The board diagrams are 390 units wide, with a margin of 15 around the squares.
const DIAGRAM_MARGIN = 15 / 390;

// The move in a word such as "2.d5", "1...c5" or "e6".
export const bareMove = (word) => word.trim().replace(/^\d+\.+/, "");

// The position after the last of `moves`, or null if they can't be played.
export function previewPosition(Chess, { before = "", fen }, moves) {
  try {
    const chess = fen ? new Chess(fen) : new Chess();
    for (const san of [...before.split(" ").filter(Boolean), ...moves]) chess.move(san);
    return chess;
  } catch {
    return null;
  }
}

// Where a floating board goes: under the move, or above it if there is no room.
export function floatingPlace(move, size, view) {
  const below = move.bottom + GAP;
  const top = below + size <= view.height ? below : Math.max(GAP, move.top - GAP - size);
  const left = Math.max(GAP, Math.min(move.left, view.width - size - GAP));
  return { top, left };
}

// Makes the words of a marked text elements of their own, and gives its moves.
function movesOf(line) {
  if (line.matches(".move")) return [line];
  if (!line.querySelector(".move")) {
    const words = line.textContent.trim().split(/\s+/);
    line.replaceChildren(
      ...words.flatMap((word, i) => {
        const move = document.createElement("span");
        move.className = "move";
        move.textContent = word;
        return i ? [" ", move] : [move];
      }),
    );
  }
  return [...line.querySelectorAll(".move")];
}

// The move under a point.
function moveAt(x, y) {
  const line = document.elementFromPoint(x, y)?.closest("[data-before]");
  if (!line || line.matches(".move")) return line;
  movesOf(line);
  return document.elementFromPoint(x, y)?.closest(".move");
}

// Which of `count` moves the arrow keys go to from the one at `index`.
export function moveAfter(index, key, count) {
  const to = index + { ArrowLeft: -1, ArrowRight: 1 }[key];
  return Math.max(0, Math.min(count - 1, to));
}

// A move that is a button or in a link already shows its position when pressed.
const GROUPS = "table, ul, ol, p, h2, h3, figure";
const ownLines = (root) => [...root.querySelectorAll("[data-before]")].filter((line) => !line.closest("button, a, .moves"));
const groupOf = (line) => line.closest(GROUPS) ?? line;

// Lets Tab stop at the first move of every group that it can't stop in yet.
function addStops() {
  const seen = new Set();
  for (const line of ownLines(document)) {
    const group = groupOf(line);
    if (seen.has(group)) continue;
    seen.add(group);
    const has = group.matches("[data-stop]") ? group : group.querySelector("[data-stop]");
    if (!has) setStop(line);
  }
}

function setStop(element) {
  element.tabIndex = 0;
  element.dataset.stop = "";
}

function clearStop(element) {
  element.removeAttribute("tabindex");
  delete element.dataset.stop;
}

function startKeyboard({ show, hide }) {
  const focusMove = (move) => {
    const group = groupOf(move);
    for (const old of group.querySelectorAll("[data-stop]")) clearStop(old);
    if (group.matches("[data-stop]")) clearStop(group);
    setStop(move);
    move.focus();
  };
  document.addEventListener("focusin", ({ target }) => {
    if (!target.matches("[data-stop]") || !target.matches(":focus-visible")) return;
    const [first] = target.matches(".move") ? [target] : movesOf(target);
    if (first === target) show(first);
    else focusMove(first);
  });
  document.addEventListener("focusout", ({ target }) => {
    if (target.matches(".move")) hide();
  });
  // Before the page's own arrow keys, which step through a line.
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") return hide();
    if (!["ArrowLeft", "ArrowRight"].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    const move = document.activeElement?.closest(".move[data-stop]");
    if (!move) return;
    event.preventDefault();
    event.stopPropagation();
    const group = groupOf(move);
    const moves = ownLines(group === move ? move.parentElement : group).flatMap(movesOf);
    focusMove(moves[moveAfter(moves.indexOf(move), event.key, moves.length)]);
  }, { capture: true });
  // Most pages draw their moves later, and draw them again.
  let asked = false;
  new MutationObserver(() => {
    if (asked) return;
    asked = true;
    requestAnimationFrame(() => {
      asked = false;
      addStops();
    });
  }).observe(document.body, { childList: true, subtree: true });
  addStops();
}

function inView(element) {
  const { top, bottom, height } = element.getBoundingClientRect();
  return height > 0 && top > -height / 5 && bottom < window.innerHeight + height / 5;
}

function place(board, move) {
  const own = move.closest(".workspace")?.querySelector(".board");
  if (own && inView(own)) {
    own.append(board);
    return;
  }
  // The diagram beside the text, the one right under its table, or the one it is the caption of.
  const near =
    move.closest(".row") ||
    move.closest("table")?.nextElementSibling ||
    move.closest("p")?.previousElementSibling;
  const diagram = near?.querySelector("img");
  if (diagram && inView(diagram)) {
    const margin = diagram.offsetWidth * DIAGRAM_MARGIN;
    const size = diagram.offsetWidth - 2 * margin;
    diagram.parentElement.style.position = "relative";
    Object.assign(board.style, {
      inset: "auto",
      left: `${diagram.offsetLeft + margin}px`,
      top: `${diagram.offsetTop + margin}px`,
      width: `${size}px`,
    });
    diagram.parentElement.append(board);
    return;
  }
  const view = { width: document.documentElement.clientWidth, height: window.innerHeight };
  const { top, left } = floatingPlace(move.getBoundingClientRect(), FLOATING_SIZE, view);
  board.classList.add("floating");
  Object.assign(board.style, { top: `${top}px`, left: `${left}px`, width: `${FLOATING_SIZE}px` });
  document.body.append(board);
}

function startPreviews() {
  let shown = null; // { move, board }
  let mouse = null;

  const hide = () => {
    shown?.board?.remove();
    shown?.move.classList.remove("previewed");
    shown = null;
  };

  const show = async (move) => {
    if (move === shown?.move) return;
    hide();
    if (!move) return;
    const mine = { move, board: null };
    shown = mine;
    // Only fetched once a move is pointed at.
    const [{ Chess }, { boardHtml }] = await Promise.all([import("./chess.mjs"), import("./board.mjs")]);
    if (shown !== mine || !move.isConnected) return;
    const line = move.closest("[data-before]");
    const moves = [...line.querySelectorAll(".move")];
    const played = moves.slice(0, moves.indexOf(move) + 1).map((m) => bareMove(m.textContent));
    const chess = previewPosition(Chess, line.dataset, played);
    if (!chess) return;
    const holder = document.createElement("template");
    const inDiagram = !move.closest(".workspace");
    holder.innerHTML = boardHtml(chess, {
      flipped: line.dataset.colour === "black",
      coordinates: !inDiagram,
      kind: "preview",
    });
    mine.board = holder.content.firstElementChild;
    move.classList.add("previewed");
    place(mine.board, move);
  };

  // Browsers also send this when the page changes under a mouse that lies still. That isn't
  // pointing at a move: stepping through a line with the arrow keys must not be covered.
  document.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch") return;
    const { clientX: x, clientY: y } = event;
    if (mouse && mouse.x === x && mouse.y === y) return;
    mouse = { x, y };
    show(event.buttons ? null : moveAt(x, y));
  });
  document.documentElement.addEventListener("pointerleave", (event) => {
    if (event.pointerType !== "touch") hide();
  });
  document.addEventListener("pointerup", (event) => {
    if (event.pointerType !== "touch") return;
    const move = moveAt(event.clientX, event.clientY);
    // A move that is a button already shows its position when pressed.
    show(move && move !== shown?.move && !move.closest("button, a") ? move : null);
  });
  // A move that the keyboard goes to can make the page scroll, and keeps its Preview.
  window.addEventListener("scroll", () => {
    if (shown && shown.move !== document.activeElement) hide();
  }, { passive: true, capture: true });
  startKeyboard({ show, hide });
}

if (typeof document !== "undefined") startPreviews();
