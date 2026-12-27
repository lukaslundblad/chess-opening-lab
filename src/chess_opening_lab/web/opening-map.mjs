// The Opening Map: what happened in the Player's Games of the last year, move by move. Each
// column is one move, each block is as high as the number of Games that went there, and its
// colour compares the score with Par. The address holds where it starts: "#white/d4 d5".
import { boardHtml } from "./board.mjs";
import { redraw } from "./focus.mjs";
import { colourName, escapeHtml, movesText, plural } from "./html.mjs";
import { positionAfter } from "./openings-model.mjs";

const POINTS = { win: 1, draw: 0.5, loss: 0 };
const YEAR_SECONDS = 365 * 86_400;
export const COLUMNS = 4;
const HEIGHT = 480;
const LEAST_HEIGHT = 9;
// A lower block is hard to hit with a finger, so it is only shown (24 px, as WCAG 2.2 asks, and
// the gap between two blocks).
const LEAST_LINK = 26;
// Less than this says little, and a difference this small (of the score) is as good as none.
const FEW_GAMES = 10;
const DIFFERENCE = 0.06;

// The Games of one colour as a tree of moves, each: { san, games, score, par, children }.
export function buildTree(games, colour, since) {
  const root = { san: "", games: 0, points: 0, promised: 0, next: new Map() };
  for (const [time, side, outcome, , , text, , , par] of games) {
    if (time < since || side !== colour[0] || !text) continue;
    let node = root;
    for (const san of [null, ...text.split(" ")]) {
      if (san) {
        if (!node.next.has(san)) node.next.set(san, { san, games: 0, points: 0, promised: 0, next: new Map() });
        node = node.next.get(san);
      }
      node.games += 1;
      node.points += POINTS[outcome];
      node.promised += par / 100;
    }
  }
  const finish = ({ san, games: n, points, promised, next }) => ({
    san,
    games: n,
    score: n ? points / n : 0,
    par: n ? promised / n : 0,
    children: [...next.values()].map(finish).sort((a, b) => b.games - a.games),
  });
  return finish(root);
}

// The node after some moves, or as far along them as Games went.
export function nodeAt(root, moves) {
  let node = root;
  const path = [];
  for (const san of moves) {
    const next = node.children.find((child) => child.san === san);
    if (!next) break;
    node = next;
    path.push(san);
  }
  return { node, path };
}

export function lookOf({ games, score, par }) {
  if (games < FEW_GAMES) return "few";
  if (score - par >= DIFFERENCE) return "above";
  return par - score >= DIFFERENCE ? "below" : "level";
}

// The blocks to draw after a node: { path, column, top, height, node }, in shares of the height.
export function layOut(start, startPath) {
  const blocks = [];
  const place = (parent, path, column, top, height) => {
    let y = top;
    for (const node of parent.children) {
      const own = (height * node.games) / parent.games;
      if (own * HEIGHT < LEAST_HEIGHT) break; // the rest is smaller
      blocks.push({ path: [...path, node.san], column, top: y, height: own, node });
      if (column + 1 < COLUMNS) place(node, [...path, node.san], column + 1, y, own);
      y += own;
    }
  };
  place(start, startPath, 0, 0, 1);
  return blocks;
}

const percent = (share) => `${Math.round(share * 100)}%`;
const SIGNS = { above: "▲", below: "▼", level: "", few: "" };
const addressOf = (colour, path) => `#${colour}/${encodeURIComponent(path.join(" "))}`;
const result = ({ score, par }) => `You score ${percent(score)}, and the ratings promise ${percent(par)}.`;
const summary = (node) => `${plural(node.games, "Game")}. ${result(node)}`;

function blockHtml({ path, column, top, height, node }, colour) {
  const px = height * HEIGHT;
  const look = lookOf(node);
  const move = movesText([node.san], path.length - 1);
  const shown = [
    px >= 18 && move,
    px >= 38 && plural(node.games, "Game"),
    px >= 58 && node.games >= FEW_GAMES && percent(node.score),
  ].filter(Boolean);
  const lines = shown.map((text, i) => (i ? `<span>${text}</span>`
    : `<b>${escapeHtml(text)}${SIGNS[look] && ` <span aria-hidden="true">${SIGNS[look]}</span>`}</b>`));
  // What the block shows is in its name in the same words, so that saying them presses it.
  const text = [movesText(path.slice(0, -1)), move].filter(Boolean).join(" ");
  const about = `${plural(node.games, "Game")}${shown.length > 2 ? ` ${shown[2]}` : ""}. ${result(node)}`;
  const name = `aria-label="${escapeHtml(`${text}: ${about}`)}"`;
  const [tag, attributes] = px < LEAST_LINK
    ? ["div", `role="img" ${name}`]
    : ["a", `href="${addressOf(colour, path)}" ${name}`];
  return `<${tag} class="block ${look}" ${attributes}
    style="left:${(column * 100) / COLUMNS}%;top:${(top * HEIGHT).toFixed(1)}px;height:${(px - 2).toFixed(1)}px">${lines.join(" ")}</${tag}>`;
}

export function mapHtml(root, colour, wanted) {
  const { node, path } = nodeAt(root, wanted);
  const tab = (c) =>
    `<a class="button ${c === colour ? "" : "quiet"}" ${c === colour ? 'aria-current="page"' : ""} href="${addressOf(c, [])}">You are ${colourName(c)}</a>`;
  const blocks = layOut(node, path).map((block) => blockHtml(block, colour));
  const back = path.length ? `<a class="button quiet" href="${addressOf(colour, path.slice(0, -1))}">One move back</a>` : "";
  return `<div class="actions">${tab("white")}${tab("black")}</div>
    <div class="map-page"><div class="here">
      ${boardHtml(positionAfter(path), { flipped: colour === "black", coordinates: false })}
      <div><h2>${path.length ? escapeHtml(movesText(path)) : `Your Games as ${colourName(colour)}`}</h2>
        <p>${node.games ? summary(node) : "There are no Games in the last year."}</p>${back}</div></div>
    <div><div class="map" style="height:${blocks.length ? HEIGHT : 60}px">${blocks.join("") || "<p>No Game went further than this.</p>"}</div>
      <ul class="key"><li><i class="above"></i>▲ Better than the ratings promise</li><li><i class="below"></i>▼ Worse</li>
        <li><i class="level"></i>As expected</li><li><i class="few"></i>Fewer than ${FEW_GAMES} Games, too few to say</li></ul>
      <p class="small-print">Each column is one move, and a higher block means more Games. Tap a block to go there. The lowest ones can be tapped once you have gone to the move before them. A small coloured block can still be luck.</p></div></div>`;
}

const app = globalThis.document?.getElementById("map-app");

async function start() {
  let games;
  try {
    const response = await fetch("game-moves.json", { cache: "no-cache" });
    if (!response.ok) throw new Error();
    games = await response.json();
  } catch {
    app.innerHTML = "<p>The Games couldn't be loaded. Check your connection and try again.</p>";
    return;
  }
  const since = Date.now() / 1000 - YEAR_SECONDS;
  const trees = { white: buildTree(games, "white", since), black: buildTree(games, "black", since) };
  const show = () => {
    const [side, moves = ""] = location.hash.slice(1).split("/");
    const colour = side === "black" ? "black" : "white";
    redraw(app, () => {
      app.innerHTML = mapHtml(trees[colour], colour, decodeURIComponent(moves).split(" ").filter(Boolean));
    });
  };
  window.addEventListener("hashchange", show);
  show();
}

if (app) start();
