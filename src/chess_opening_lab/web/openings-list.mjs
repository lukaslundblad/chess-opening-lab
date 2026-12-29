// The first page of My openings: the Favourite Openings, the other groups, by what the Player faces, and the Answer Sheet.
import { boardHtml } from "./board.mjs";
import { colourName, escapeHtml, markedMoves, plural } from "./html.mjs";
import { answersMet } from "./main-moves.mjs";
import { positionAfter, typicalMoves } from "./openings-model.mjs";

const GROUPS = [
  ["You play White", (colour) => colour === "white"],
  ["Black against 1.e4", (colour, first) => colour === "black" && first === "e4"],
  ["Black against 1.d4", (colour, first) => colour === "black" && first === "d4"],
  ["Black against the rest", (colour, first) => colour === "black" && first !== "e4" && first !== "d4"],
];

// The items that are not empty groups, as [title, items]. `firstOf` gives [colour, first move].
export function grouped(items, firstOf) {
  return GROUPS.map(([title, fits]) => [title, items.filter((item) => fits(...firstOf(item)))]).filter(
    ([, found]) => found.length,
  );
}

// What the Player saved comes first, and then what they play most.
const byUse = (a, b) => Boolean(a.games) - Boolean(b.games) || (b.games ?? 0) - (a.games ?? 0) || a.name.localeCompare(b.name);

// `favourites` are the ids of the Favourite Openings, which are listed first and only there.
export function rowsHtml(openings, favourites = []) {
  const isFavourite = (o) => favourites.includes(o.id);
  const row = (o) => {
    const board = boardHtml(positionAfter(typicalMoves(o)), {
      flipped: o.colour === "black", coordinates: false, kind: "mini",
    });
    const starred = isFavourite(o);
    // The other groups say the colour in their title.
    const about = `${starred ? `${colourName(o.colour)}, ` : ""}${plural(o.lines.length, "line")}, ${o.games ? plural(o.games, "Game") : "saved by you"}`;
    return `<li><a class="open" href="#${o.id}">${board}<span><b>${escapeHtml(o.name)}</b><small>${about}</small></span></a>
      <button type="button" class="quiet star" data-action="favourite" data-id="${o.id}" aria-pressed="${starred}" aria-label="Favourite: ${escapeHtml(o.name)}">${starred ? "★" : "☆"}</button>
      <button type="button" class="quiet" data-action="practise" data-id="${o.id}" ${o.lines.length ? "" : "disabled"}>Practise</button></li>`;
  };
  const sorted = [...openings].sort(byUse);
  const top = sorted.filter(isFavourite);
  const others = grouped(sorted.filter((o) => !isFavourite(o)), (o) => [o.colour, typicalMoves(o)[0]]);
  return [...(top.length ? [["Favourites", top]] : []), ...others]
    .map(([title, found]) => `<h2>${title}</h2><ul class="rows">${found.map(row).join("")}</ul>`)
    .join("");
}

// The Answer Sheet looks at the first moves, where the same positions come back.
const SHEET_PLIES = 9;
const MIN_MET = 3;
const MAX_ROWS = 12;

// For each group, the positions met most and what the lines answer: { moves, colour, met, answers }.
export function answerSheet(openings, games, since, mains) {
  const positions = answersMet(openings, games, since)
    .filter(({ moves, met }) => moves.length && moves.length <= SHEET_PLIES && met >= MIN_MET)
    .map(({ position, options, ...rest }) => {
      const main = options.some(({ san }) => san === mains[position]) && mains[position];
      return { ...rest, answers: main ? [main] : options.map(({ san }) => san) };
    });
  return grouped(positions, ({ colour, moves }) => [colour, moves[0]]).map(([title, rows]) => [
    title,
    rows.slice(0, MAX_ROWS),
  ]);
}

// The two texts above the tables: about the Player's own Games, or about an opponent's.
function sheetIntro({ opponent, games, met = [], problem }) {
  if (!opponent) {
    return `<h2 class="page-title">Answer sheet</h2>
      <p>The positions you meet most in the first moves, to look at before you play. Games are from the last year.</p>`;
  }
  const count = (outcome) => met.filter((o) => o === outcome).length;
  const history = met.length
    ? `You have met ${plural(met.length, "time")}: ${count("win")} won, ${count("loss")} lost and ${count("draw")} drawn.`
    : "You haven't met before.";
  return `<h2 class="page-title">Against ${escapeHtml(opponent)}</h2><p>${problem
    ? `<span class="bad">${escapeHtml(problem)}</span>`
    : `The positions of your lines that they reach most, from their ${plural(games, "newest game")} on chess.com. ${history}`}</p>`;
}

export function sheetHtml(sheet, about = {}) {
  const row = ({ moves, colour, met, answers }) => {
    const shown = answers.map((san) => markedMoves([san], colour, moves)).join(" or ");
    return `<tr><td>${markedMoves(moves, colour)}</td><td class="${answers.length > 1 ? "undecided" : "answer"}">${shown}</td><td>${met}</td></tr>`;
  };
  const tables = sheet.map(([title, rows]) => `<section><h2>${title}</h2><table>
    <thead><tr><th>After</th><th>You play</th><th>Games</th></tr></thead><tbody>${rows.map(row).join("")}</tbody></table></section>`);
  const undecided = sheet.some(([, rows]) => rows.some(({ answers }) => answers.length > 1));
  const empty = about.opponent ? "None of your lines came up in their games." : "There is nothing here yet. It fills with your lines and Games.";
  return `<p class="crumbs"><a href="${about.opponent ? "#sheet" : "#"}">← ${about.opponent ? "Answer sheet" : "My openings"}</a></p>
    ${sheetIntro(about)}
    <form data-form="opponent" class="lookup"><label>Look up an opponent on chess.com
      <input name="opponent" value="${escapeHtml(about.opponent ?? "")}" required maxlength="40" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
      <button type="submit" class="quiet">Look up</button></form>
    ${undecided ? '<p>Orange means that your lines have two answers. <a href="practise.html#main">Choose your main move</a>.</p>' : ""}
    <div class="sheet">${tables.join("") || (about.problem ? "" : `<p>${empty}</p>`)}</div>`;
}
