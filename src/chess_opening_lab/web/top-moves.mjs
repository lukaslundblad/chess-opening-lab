// Exploring a Watch: every move that top players tried in the opening in the last year, next to
// what the Player does in the same position. The Move Tree comes from top_moves.py. It is shown
// by the page of the top players' games, in the same way as a Model Game.
import { boardHtml } from "./board.mjs";
import { colourName, escapeHtml, markedMoves, movesText, plural } from "./html.mjs";
import { day } from "./model-game.mjs";
import { moveLabel, positionAfter } from "./openings-model.mjs";

const SHOWN_MOVES = 8;
const SHOWN_GAMES = 5;
const SHOWN_OWN = 3;
const ROOT = 1;
export const percent = (share) => (share > 0 && share < 0.005 ? "<1%" : `${Math.round(100 * share)}%`);
const times = (n) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);

// "#moves/<file>/<moves>" is the address of a position in a tree.
export const treeAddress = (tree, moves) =>
  `#moves/${tree.replace(/^top-moves-|\.json$/g, "")}${moves ? `/${encodeURIComponent(moves.join(" "))}` : ""}`;

export function readTreeAddress(hash) {
  const found = /^#moves\/([0-9a-f]{10})(?:\/(.*))?$/.exec(hash);
  if (!found) return null;
  let moves = null;
  try {
    moves = found[2] === undefined ? null : decodeURIComponent(found[2]).split(" ").filter(Boolean);
  } catch {
    // A damaged address opens the tree at its start.
  }
  return { file: `top-moves-${found[1]}.json`, moves };
}

// "You play 4...Ng8 in 4 of 7 games here. None of the 347 top games went there: they play
// 4...Nfd7 (100%)."
export function differenceText({ moves, you, youTop, top }) {
  const [san, n, all] = you;
  const [other, most, total] = top;
  const ply = moves.length;
  const never = youTop ? `Only ${youTop} of the ${total} top games had that` : `None of the ${total} top games had that`;
  return `You play ${moveLabel(san, ply)} here, in ${n} of your ${all} games. ${never}. ${most === total ? "They all" : `${percent(most / total)}`} chose ${moveLabel(other, ply)}.`;
}

// The moves that open the tree where one of the Player's own newest Games left it.
export const ownGameMoves = ({ moves, next }) => [...moves.split(" "), ...(next ? [next] : [])];

// "You were with them for 4 moves. Then your opponent played 5.h3." for one of the Player's own
// newest Games.
export function ownGameText({ same, next }, colour) {
  const together = `You were with them for ${plural(Math.ceil(same / 2), "move")}`;
  if (!next) return `${together}, as far as the games are followed.`;
  const mine = same % 2 === (colour === "white" ? 0 : 1);
  return `${together}. Then ${mine ? "you" : "your opponent"} played ${moveLabel(next, same)}.`;
}

// With fewer games of top players than this in a position, a move of the Player's isn't compared.
const COMPARED_GAMES = 5;

// What top players did in the positions of a Game, until it leaves the tree for good: for each
// move, how many games were there, how many had the same move, and the most played one. Null
// where there is too little to say, also in between, when another move order comes back later.
export function topPlayersIn(tree, moves) {
  const walk = new TopMoves(tree, { moves: [] });
  let together = 0;
  let on = true;
  const found = moves.map((san, ply) => {
    const { next, number } = walk;
    const games = on ? next.reduce((sum, move) => sum + move.games, 0) : 0;
    if (games) together = ply + 1;
    on = (on && walk.enter(san)) || walk.join(moves.slice(0, ply + 1));
    if (games < COMPARED_GAMES || tree.before.includes(number)) return null;
    return { games, same: next.find((move) => move.san === san)?.games ?? 0, most: next[0] };
  });
  return found.slice(0, together);
}

// "None of the 120 top games here had this move. 55% had 5.Nf3." for one move of a Game.
export function topPlayersText({ games, same, most }, san, ply) {
  if (san === most.san) return `This is also the most played move in top games: ${percent(same / games)} of the ${games} that came here.`;
  if (same === most.games) return `${percent(same / games)} of the ${games} top games here had this move, and as many had ${moveLabel(most.san, ply)}.`;
  const had = same ? `${percent(same / games)} of the ${games} top games here had this move` : `None of the ${games} top games here had this move`;
  return `${had}. ${most.games === games ? "They all" : percent(most.games / games)} had ${moveLabel(most.san, ply)}.`;
}

// The same for every order of the same moves, which nearly always lead to the same position.
const orderless = (moves) =>
  [0, 1].map((side) => moves.filter((_, ply) => ply % 2 === side).map((san) => san.replace(/[+#]$/, "")).sort().join(" ")).join("/");

function boardAfter(moves) {
  try {
    return positionAfter(moves).fen().split(" ")[0];
  } catch {
    return null; // an address can hold moves that can't be played
  }
}

export class TopMoves {
  // `onMove` hears about every new position, to keep it in the address.
  // `extra` is what the page adds to a game in the list.
  constructor(tree, { moves, onMove = () => {}, extra = () => "" }) {
    Object.assign(this, { data: tree, onMove, extra, selected: null, promotion: null, said: "" });
    this.path = [];
    this.games = tree.games.map((game) => ({ ...game, moves: game.moves.split(" ") }));
    // The places where the games are now: [game, how many moves it has played].
    this.places = this.games.map((game) => [game, 0]);
    this.trail = [this.places];
    const all = moves ?? tree.start;
    let left = null; // the move that no top player followed
    all.forEach((san, ply) => {
      const on = (left === null && this.enter(san)) || this.join(all.slice(0, ply + 1));
      left = on ? null : left ?? ply;
    });
    if (left !== null) {
      this.said = `The game went on with ${moveLabel(all[left], left)}. No top player was in that position in the last year.`;
    }
    this.later = []; // the moves that were taken back
  }

  position() {
    return positionAfter(this.path);
  }

  get number() {
    const [game, at] = this.places[0];
    return this.path.length ? game.at[at] : ROOT;
  }

  // The moves of the games that go on from here, the most played first.
  get next() {
    const found = new Map();
    for (const [game, at] of this.places) {
      const san = game.moves[at];
      if (!san) continue;
      const move = found.get(san) ?? { san, games: 0, points: 0 };
      move.games += 1;
      move.points += game.score;
      found.set(san, move);
    }
    return [...found.values()].sort((a, b) => b.games - a.games || b.points - a.points);
  }

  // What the Player's own Games did here: { san: [times, score] }.
  get own() {
    return this.data.own[this.number] ?? {};
  }

  enter(san) {
    const on = this.places.filter(([game, at]) => game.moves[at] === san);
    if (!on.length) return this.join([...this.path, san]);
    const [game, at] = on[0];
    const number = game.at[at + 1];
    // Games that came to this position with another move order are here too.
    const places = number
      ? this.games.flatMap((other) => {
        const place = other.at.indexOf(number);
        return place < 0 ? [] : [[other, place]];
      })
      : on.map(([one, before]) => [one, before + 1]);
    this.path = [...this.path, san];
    this.places = places;
    this.trail.push(places);
    return true;
  }

  // Goes to the position after these moves when games came to it with another move order. The
  // path is then the one of such a game, so that taking a move back stays with the games.
  join(moves) {
    this.orders ??= new Map(
      this.games.flatMap((game) => game.at.flatMap((number, at) => (number ? [[orderless(game.moves.slice(0, at)), game.moves.slice(0, at)]] : []))),
    );
    const other = this.orders.get(orderless(moves));
    if (!other || boardAfter(other) !== boardAfter(moves)) return false;
    Object.assign(this, { path: [], places: this.trail[0], trail: [this.trail[0]] });
    return other.every((san) => this.enter(san));
  }

  go(san) {
    Object.assign(this, { selected: null, promotion: null, said: "" });
    if (!this.enter(san)) {
      this.said = `No top player went for ${moveLabel(san, this.path.length)} here in the last year.`;
      return;
    }
    this.later = this.later[0] === san ? this.later.slice(1) : [];
    this.onMove(this.path);
  }

  back() {
    if (!this.path.length) return;
    this.later = [this.path.at(-1), ...this.later];
    this.path = this.path.slice(0, -1);
    this.trail.pop();
    this.places = this.trail.at(-1);
    Object.assign(this, { selected: null, promotion: null, said: "" });
    this.onMove(this.path);
  }

  on() {
    const san = this.later[0] ?? this.next[0]?.san;
    if (san) this.go(san);
  }

  // For the board, where the Player moves the pieces (see board-input.mjs).
  play(san) {
    this.go(san);
  }

  stop() {}

  drawn() {}

  key(name) {
    if (name === "ArrowLeft") this.back();
    else if (name === "ArrowRight") this.on();
    else return false;
    return true;
  }

  actions = {
    back: () => this.back(),
    on: () => this.on(),
    move: ({ san }) => this.go(san),
  };

  // -------------------------------------------------------------------------------------
  // The page

  html(input) {
    const { data, path } = this;
    const chess = this.position();
    const board = boardHtml(chess, { flipped: data.colour === "black", ...input.marks(chess) });
    const step = (action, label, name, off) =>
      `<button type="button" class="quiet" data-action="${action}" aria-label="${name}" ${off ? "disabled" : ""}>${label}</button>`;
    return `<div class="workspace walk top-moves"><div><div>${board}${input.promotionHtml()}</div>
        <div class="controls">${step("back", "◀", "One move back", !path.length)}${step("on", "▶", "One move on", !this.next.length)}</div></div>
      <div><p class="path">${path.length ? markedMoves(path, data.colour) : "The first move"}</p>
        <p class="status" role="status">${escapeHtml(this.said)}</p>
        ${this.movesHtml()}${gamesFrom(this.places.map(([game]) => game), data.colour, this.extra)}
        <div class="actions"><a class="button quiet" href="openings.html#add-${data.colour}=${encodeURIComponent(movesText(path))}" ${path.length ? "" : "hidden"}>Add these moves to My openings</a></div></div></div>`;
  }

  movesHtml() {
    const { next, own, path, data } = this;
    const played = this.places.length;
    if (!next.length) return "<p>The games aren't followed further than this.</p>";
    const mine = path.length % 2 === (data.colour === "white" ? 0 : 1);
    const all = next.reduce((sum, { games }) => sum + games, 0);
    const ownAll = Object.values(own).reduce((sum, [n]) => sum + n, 0);
    // What only the Player has seen comes last.
    const shown = next.slice(0, SHOWN_MOVES);
    const others = Object.entries(own).filter(([san]) => !shown.some((move) => move.san === san)).slice(0, SHOWN_OWN);
    const rows = [
      ...shown.map(({ san, games, points }) => {
        const share = games / all;
        return `<tr><th scope="row"><button type="button" class="quiet" data-action="move" data-san="${escapeHtml(san)}">${escapeHtml(moveLabel(san, path.length))}</button></th>
          <td><span class="share" style="--share:${Math.round(100 * share)}%">${escapeHtml(percent(share))}</span> <small>${plural(games, "game")}</small></td>
          <td>${percent(points / games)}</td><td>${ownText(own[san], ownAll)}</td></tr>`;
      }),
      ...others.map(([san, entry]) => {
        const rest = next.find((move) => move.san === san);
        return `<tr><th scope="row">${escapeHtml(moveLabel(san, path.length))}</th><td><small>${rest ? plural(rest.games, "game") : "nobody"}</small></td><td></td><td>${ownText(entry, ownAll)}</td></tr>`;
      }),
    ];
    const hidden = next.slice(SHOWN_MOVES).filter(({ san }) => !others.some(([other]) => other === san)).length;
    return `<h3 class="plain">${mine ? "What top players chose with your colour" : "What their opponents chose"}</h3>
      <table><thead><tr><th scope="col">Move</th><th scope="col">Top players</th><th scope="col">${colourName(data.colour)} got</th><th scope="col">${mine ? "You" : "You met it"}</th></tr></thead>
        <tbody>${rows.join("")}</tbody></table>
      <p class="count">${plural(played, "game")} of top players came here${ownAll ? `, and you ${times(ownAll)}, in the last year` : " in the last year. You didn't"}.${hidden ? ` ${plural(hidden, "rarer move")} left out.` : ""}
        ${data.before.includes(this.number) ? `Games that never got into your ${escapeHtml(data.name)} aren't counted, so some moves are played more often than it looks here.` : ""}</p>`;
  }
}

// The games of a tree that came to a position, from the strongest on. `extra` is what the page
// adds to each.
export function gamesFrom(games, colour, extra, title = games.length > SHOWN_GAMES ? "The strongest games from here" : "The games from here") {
  const rows = games.slice(0, SHOWN_GAMES).map(({ id, url, white, black, ratings, date, score }) => {
    const result = score === 0.5 ? "draw" : `${colourName((score === 1) === (colour === "white") ? "white" : "black")} won`;
    return `<li><a href="${escapeHtml(url)}">${escapeHtml(white)} against ${escapeHtml(black)}</a> <small>${ratings.join(" and ")}, ${result}, ${day(date)}</small> ${extra(id)}</li>`;
  });
  return `${title && `<h3 class="plain">${title}</h3>`}<ul class="from-here">${rows.join("")}</ul>`;
}

function ownText(entry, all) {
  if (!entry) return "";
  const [n, score] = entry;
  return `${escapeHtml(percent(n / all))} <small>${plural(n, "game")}, got ${percent(score)}</small>`;
}
