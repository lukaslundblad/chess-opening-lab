// The Favourites: the Games the Player saved because they like them. A page marks the place for
// a Game's star button with favouritePlace from html.mjs, and this file, which the page loads,
// puts the button there and keeps it up to date.

const API = "api/favourites";

export class Favourites {
  constructor() {
    this.games = new Map();
    this.saving = new Set();
    this.loading = null;
    this.loaded = false;
  }

  // Whether the stored ones could be read. After a failure the next call tries again.
  load() {
    this.loading ??= fetch(API, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error())))
      .then(({ games }) => {
        this.games = new Map(games.map((game) => [game.number, game]));
        this.loaded = true;
        return true;
      })
      .catch(() => {
        this.loading = null;
        return false;
      });
    return this.loading;
  }

  has(number) {
    return this.games.has(number);
  }

  // Newest Game first.
  list() {
    return [...this.games.values()].sort((a, b) => b.time - a.time);
  }

  // Adds the Game or takes it away, and gives "" or what went wrong. `draw` shows the change
  // before it is stored, and again if it couldn't be.
  async toggle(game, draw = () => {}) {
    const { number } = game;
    if (this.saving.has(number)) return "";
    this.saving.add(number);
    try {
      if (!this.loaded) {
        await this.load();
        // The button didn't say yet that it is one already.
        if (this.has(number)) return "";
      }
      const before = this.games.get(number);
      const put = (value) => (value ? this.games.set(number, value) : this.games.delete(number));
      put(before ? null : game);
      draw();
      const init = before
        ? { method: "DELETE" }
        : { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(game) };
      const response = await fetch(`${API}/${encodeURIComponent(number)}`, init).catch(() => null);
      if (response?.ok) return "";
      put(before);
      const { message } = (await response?.json().catch(() => null)) ?? {};
      return message ?? "It couldn't be saved. Try again.";
    } finally {
      this.saving.delete(number);
      draw();
    }
  }
}

export const favourites = new Favourites();

const gameAt = (place) => JSON.parse(place.dataset.favourite);

// Puts the button in a place that has none, and otherwise only changes what is different, so
// that it keeps the keyboard and the observer below comes to rest.
function drawButton(place) {
  const { number, opponent } = gameAt(place);
  let button = place.querySelector("button");
  if (!button) {
    button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", `Favourite: the game against ${opponent}`);
    place.replaceChildren(button);
  }
  const pressed = String(favourites.has(number));
  if (button.getAttribute("aria-pressed") === pressed) return;
  button.setAttribute("aria-pressed", pressed);
  button.textContent = pressed === "true" ? "★ Favourite" : "☆ Favourite";
}

const drawAll = () => document.querySelectorAll("[data-favourite]").forEach(drawButton);

function say(place, text) {
  place.querySelector("[role=alert]")?.remove();
  if (!text) return;
  const alert = document.createElement("span");
  alert.setAttribute("role", "alert");
  alert.className = "bad";
  alert.textContent = text;
  place.append(alert);
}

function start() {
  document.addEventListener("click", async (event) => {
    const place = event.target.closest?.("[data-favourite]");
    if (!place || !event.target.closest("button")) return;
    say(place, await favourites.toggle(gameAt(place), drawAll));
  });
  new MutationObserver(drawAll).observe(document.querySelector("main"), { childList: true, subtree: true });
  drawAll();
  favourites.load().then(drawAll);
}

if (typeof document !== "undefined") start();
