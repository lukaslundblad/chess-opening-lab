// Tests for going through a Model Game.
import test from "node:test";
import assert from "node:assert/strict";
import { guessedText, keyOf, ModelGame, readRecallKey, recallPuzzle } from "../../src/chess_opening_lab/web/model-game.mjs";

const MOVES = ["e4", "e6", "d4", "d5", "exd5", "exd5", "Nf3", "Nc6"];
const GAME = {
  id: "AbCd1234", opening: "My French", colour: "black", white: "Ann White", black: "Bo Black", names: ["White", "Black"],
  ratings: [2650, 2600], event: "Some <Open>", date: "2026-12-01", url: "https://lichess.org/x", moves: MOVES,
  scores: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.6],
  kinds: ["good", "good", "good", "best", "mistake", "best", "best", "strong"],
  notes: {
    1: { text: "It prepares ...d5.", rare: "A rare choice: 1 of the <20>.", you: "You usually play 1...c5 here." },
    4: { text: "Better was 3.Nc3 Nf6 4.Bg5, and not 3.Nd2!", line: { title: "What was better", from: 4, moves: ["Nc3", "Nf6"] } },
    7: { text: "The end." },
  },
  keys: [1, 4, 7], guesses: [{ ply: 5, answer: "exd5", also: ["Qxd5"] }],
  intro: ["Look at the centre."], lessons: ["Take back with the pawn."], habits: ["You seldom castle."], known: 4, written: false,
};
const input = { marks: (_, playable = true) => ({ playable }), promotionHtml: () => "" };
const settle = () => new Promise((resolve) => { setImmediate(resolve); });

function open(compare = async () => null) {
  const done = [];
  const game = new ModelGame(GAME, { redraw: () => {}, onDone: ({ id }) => done.push(id), compare });
  return { game, done, page: () => game.html(input, () => "THE END") };
}

test("the game starts with what it is about and says what to expect", () => {
  const { page } = open();
  assert.match(page(), /Look at it as Black.*Look at the centre\..*first 2 moves.*At 1 moment the game stops.*automatic/s);
  assert.match(page(), /Some &#60;Open&#62;, 1 December 2026/);
  assert.equal(keyOf(GAME), "model:AbCd1234");
});

test("the key moments come one after the other, with a stop before a move to guess", () => {
  const { game, done, page } = open();
  const places = [];
  while (game.at < game.length) {
    game.actions["next-key"]();
    places.push(game.at);
  }
  // The guess is asked right after 3.exd5, which is a key moment too. Going on shows its answer.
  assert.deepEqual(places, [2, 5, 6, 8]);
  assert.deepEqual(done, ["AbCd1234"]);
  assert.match(page(), /What to take with you.*Take back with the pawn.*openings\.html#add-black=1\.\S+.*THE END/s);
  game.go(3);
  game.go(8);
  assert.equal(done.length, 1);
});

test("a move of the game shows its comment and what the Player does", () => {
  const { game, page } = open();
  game.go(2);
  assert.match(page(), /Black played 1\.\.\.e6.*It prepares \.\.\.d5\..*A rare choice: 1 of the &#60;20&#62;\..*And you\?.*1\.\.\.c5/s);
});

test("the answer to a guess isn't given away", () => {
  const { game, page } = open();
  game.go(5);
  assert.match(page(), /What would you play as Black\?/);
  assert.match(page(), /data-at="6"[^>]*>\?</);
  assert.doesNotMatch(page(), /mistake">\?<\/b>.*data-at="6"[^>]*>exd5/s);
  game.play("exd5");
  assert.equal(game.at, 6);
  assert.match(page(), /You found it\. Black played the same\./);
  assert.match(page(), /data-at="6"[^>]*>exd5</);
});

test("another guess is compared before anything is said about it", async () => {
  const say = async (verdict, san = "h6") => {
    const { game, page } = open(async () => verdict);
    game.go(5);
    game.play(san);
    await settle();
    assert.equal(game.at, 6);
    return page();
  };
  assert.match(await say(null, "Qxd5"), /Qxd5 is just as good\. Black chose exd5\./);
  assert.match(await say({ good: true }), /h6 is good too, says Stockfish/);
  assert.match(await say({ good: false }), /You chose h6\. exd5 is better/);
  assert.match(await say(null), /You chose h6, and Black chose exd5\./);
});

test("going on while Stockfish compares leaves the guess alone", async () => {
  let answer;
  const { game } = open(() => new Promise((resolve) => { answer = resolve; }));
  game.go(5);
  game.play("h6");
  assert.match(game.html(input), /Checking h6 with Stockfish/);
  game.go(2);
  answer({ good: true });
  await settle();
  assert.equal(game.at, 2);
  assert.ok(game.isOpen(5));
});

test("a better line can be stepped through and left again", () => {
  const { game, page } = open();
  game.go(4);
  game.actions.on();
  game.told.set(5, "");
  game.actions.better();
  assert.match(page(), /What was better/);
  assert.match(game.position().fen(), /^rnbqkbnr\/ppp2ppp\/4p3\/3p4\/3PP3\/2N5/);
  game.actions.on();
  game.actions.on();
  assert.equal(game.side.at, 2);
  assert.ok(game.key("ArrowLeft"));
  assert.equal(game.side.at, 1);
  assert.ok(!game.key("Enter"));
  game.actions.leave();
  assert.equal(game.at, 5);
});

test("moves in a comment can be pointed at, also when a line goes on after some words", () => {
  const { game } = open();
  const marked = game.marked("Better was 3.Nc3 Nf6 4.Bg5, and not 3.Nd2! In 9.Qh8 nothing.", 4);
  assert.match(marked, /<span data-before="e4 e6 d4 d5" data-colour="black">3\.Nc3 Nf6 4\.Bg5<\/span>/);
  assert.match(marked, /<span data-before="e4 e6 d4 d5" data-colour="black">3\.Nd2<\/span>/);
  assert.match(marked, /In 9\.Qh8 nothing\./);
  const apart = game.marked("3.Nc3 Nf6 is good: 4.Bg5 pins it.", 4);
  assert.match(apart, /data-before="e4 e6 d4 d5 Nc3 Nf6" data-colour="black">4\.Bg5</);
});

const LONG = { ...GAME, moves: [...MOVES, "Bd3", "Bd6", "O-O", "Nge7", "Re1", "O-O"], habits: ["You seldom castle."], known: 4, guesses: [],
  kinds: [...GAME.kinds, "best", "best", "best", "inaccuracy", "best", "best"], scores: Array(15).fill(0.5) };

test("the Player can play along and guess every good move of the one with their colour", async () => {
  const done = [];
  const game = new ModelGame(LONG, { redraw: () => {}, onDone: () => done.push(1), compare: async (_, __, san) => ({ good: san === "Nf6" }) });
  const page = () => game.html(input);
  assert.match(page(), /Play along: guess 4 of Black's moves/); // 3...exd5, 4...Nc6, 5...Bd6 and 7...O-O
  game.actions.along();
  assert.equal(game.at, 5);
  assert.doesNotMatch(page(), /4\.\.\.Nc6/);
  await game.play("exd5");
  game.actions["next-key"]();
  assert.equal(game.at, 7);
  await game.play("Nf6");
  game.actions["next-key"]();
  await game.play("a6");
  assert.match(page(), /You chose a6\. Bd6 is better/);
  game.actions["next-key"]();
  assert.equal(game.at, 13);
  game.actions.tell();
  assert.equal(done.length, 1);
  assert.match(page(), /Of 3 moves that you guessed, 1 was the one played, and 1 was just as good\./);
  game.go(0);
  assert.doesNotMatch(page(), /Play along/);
});

test("a short game has nothing to play along with", () => {
  const { page } = open();
  assert.doesNotMatch(page(), /Play along/);
});

test("the moves that were guessed are kept, and can be asked again on another day", async () => {
  const guessed = open().game;
  guessed.go(5);
  await guessed.play("Qxd5");
  guessed.go(8);
  assert.deepEqual(guessed.results, [["model:AbCd1234", true], ["guess:AbCd1234-5", true]]);
  const shown = open().game;
  shown.go(5);
  shown.actions.tell();
  assert.deepEqual(shown.results.at(-1), ["guess:AbCd1234-5", false]);
  // A move that the Player went past from the list says nothing.
  assert.equal(open().game.results.length, 1);
  assert.deepEqual(readRecallKey("guess:AbCd1234-5"), { id: "AbCd1234", ply: 5 });
  assert.equal(readRecallKey("model:AbCd1234"), null);
  const puzzle = recallPuzzle(GAME, 5);
  assert.equal(puzzle.key, "guess:AbCd1234-5");
  assert.equal(puzzle.colour, "black");
  assert.match(puzzle.fen, / b KQkq /);
  assert.deepEqual([puzzle.answers, puzzle.line], [["exd5", "Qxd5"], ["exd5", "Nf3", "Nc6"]]);
  assert.equal(recallPuzzle(GAME, 6), null);
});

test("the page says how many moves were found in all games, once there were a few", () => {
  const entries = {
    "guess:abcdefgh-20": { right: 1, wrong: 0 },
    "guess:abcdefgh-31": { right: 2, wrong: 1 },
    "model:abcdefgh": { right: 9, wrong: 0 },
  };
  assert.equal(guessedText(entries), "");
  entries["guess:ijklmnop-12"] = { right: 0, wrong: 2 };
  assert.equal(guessedText(entries), "You have found 3 of the 6 moves you had to guess in all these games (50%).");
});
