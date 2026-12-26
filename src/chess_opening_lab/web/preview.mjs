// Previews, on every page: while the mouse rests on a move, the board shows the position after
// it, and shows its own position again once the mouse leaves. Moves without a board in view
// get a small one next to them. On a touch screen, tapping a move does the same until the next
// tap.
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

// The move under a point. The words of a marked text become elements of their own first.
function moveAt(x, y) {
  const line = document.elementFromPoint(x, y)?.closest("[data-before]");
  if (!line || line.matches(".move")) return line;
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
  return document.elementFromPoint(x, y)?.closest(".move");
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
  window.addEventListener("scroll", hide, { passive: true, capture: true });
}

if (typeof document !== "undefined") startPreviews();
