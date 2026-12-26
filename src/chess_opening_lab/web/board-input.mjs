// Moving the pieces on a board from board.mjs: a piece can be dragged, or pressed and then its
// square pressed. Used by My openings and the exercises on the Practise tab.
import { PIECES } from "./board.mjs";

const DRAG_PX = 6;

// `root` holds the board, which is drawn again by `render`. `state()` is the page's own object,
// where the input keeps the `selected` square and a `promotion` that waits for its piece.
// `position()` is the chess.js game on the board, and `play(san)` gets every legal move.
export class BoardInput {
  constructor(root, { state, position, render, play }) {
    Object.assign(this, { root, state, position, render, play });
    // `drag.wasSelected` tells a press that picked the piece up from one that puts it down.
    this.drag = null;
    root.addEventListener("pointerdown", (event) => this.press(event));
    // A click without a pointer press comes from the keyboard.
    root.addEventListener("click", (event) => {
      const target = event.target.closest(".playable [data-square]");
      if (target && event.detail === 0) this.pressSquare(target.dataset.square);
    });
    window.addEventListener("pointermove", (event) => this.move(event));
    window.addEventListener("pointerup", (event) => this.release(event));
    window.addEventListener("pointercancel", () => {
      if (!this.drag) return;
      this.drag = null;
      this.render();
    });
  }

  // The options of boardHtml for a board to play on.
  marks(chess) {
    const { selected } = this.state();
    const legal = selected ? chess.moves({ square: selected, verbose: true }) : [];
    return { playable: true, selected, targets: new Set(legal.map((m) => m.to)) };
  }

  // The pieces to choose from while a pawn waits to promote. The page passes the choice on to
  // `promote`, from a button with data-action="promote" and data-piece.
  promotionHtml() {
    if (!this.state().promotion) return "";
    const buttons = ["q", "r", "b", "n"].map(
      (p) => `<button type="button" class="quiet" data-action="promote" data-piece="${p}">${PIECES[p]}</button>`,
    );
    return `<div class="controls">${buttons.join("")}</div>`;
  }

  promote(piece) {
    const { from, to } = this.state().promotion;
    this.tryMove(from, to, piece);
  }

  tryMove(from, to, promotion) {
    const state = this.state();
    const legal = this.position().moves({ square: from, verbose: true }).filter((m) => m.to === to);
    if (!legal.length) return false;
    state.selected = null;
    if (legal.length > 1 && !promotion) {
      state.promotion = { from, to };
      this.render();
      return true;
    }
    state.promotion = null;
    this.play((legal.find((m) => m.promotion === promotion) || legal[0]).san);
    return true;
  }

  pressSquare(square) {
    const state = this.state();
    if (state.selected && state.selected !== square && this.tryMove(state.selected, square)) return;
    const chess = this.position();
    const piece = chess.get(square);
    const own = piece && piece.color === chess.turn();
    state.selected = own && state.selected !== square ? square : null;
    this.render();
  }

  press(event) {
    const target = event.target.closest(".playable [data-square]");
    if (!target || event.button) return;
    event.preventDefault();
    const { square } = target.dataset;
    const wasSelected = this.state().selected === square;
    if (!wasSelected) this.pressSquare(square);
    if (this.state().selected !== square) return;
    this.drag = { square, wasSelected, x: event.clientX, y: event.clientY, moved: false };
  }

  move(event) {
    const { drag } = this;
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_PX) return;
    drag.moved = true;
    const piece = this.root.querySelector(`[data-square="${drag.square}"] svg`);
    if (!piece) return;
    piece.classList.add("dragged");
    piece.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  release(event) {
    if (!this.drag) return;
    const { square, wasSelected, moved } = this.drag;
    this.drag = null;
    const over = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-square]");
    if (moved && over && over.dataset.square !== square && this.tryMove(square, over.dataset.square)) return;
    if (moved) this.render();
    else if (wasSelected) this.pressSquare(square);
  }
}
