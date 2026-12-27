// The Favourites page: the Games the Player saved, each with the way to its Walkthrough. One that
// is taken away stays in the list until the page is left, so that a slip can be undone.
import { favourites } from "./favourites.mjs";
import { colourName, favouritePlace } from "./html.mjs";
import { gameRow } from "./walkthrough-view.mjs";

const HOW =
  'Press <b>☆ Favourite</b> next to a game in <a href="index.html#games">the report</a> or among ' +
  '<a href="walkthrough.html">your newest games</a>, or while you walk through it.';

export function favouritesHtml(games) {
  if (!games.length) return `<p>You have no favourite games yet. ${HOW}</p>`;
  const rows = games.map((game) =>
    gameRow(game, [game.opening, `as ${colourName(game.colour)}`, game.kind], {
      page: "walkthrough.html",
      year: true,
      extra: favouritePlace(game),
    }),
  );
  return `<ul class="checked favourites">${rows.join("")}</ul><p class="count">${HOW}</p>`;
}

async function openPage(app) {
  const loaded = await favourites.load();
  app.innerHTML = loaded
    ? favouritesHtml(favourites.list())
    : '<p class="bad" role="alert">Your favourite games couldn\'t be loaded. Load the page again.</p>';
}

if (typeof document !== "undefined") openPage(document.getElementById("favourites-app"));
