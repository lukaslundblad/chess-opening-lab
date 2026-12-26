// Lessons: what Practice asks for in a line. The nightly report makes them (see lessons.py and
// docs/adr/0011): a Lesson begins where the moves the Player already knows end, and has the
// reason for each move and what the Player did there before. Only rules, without the page.
import { howMuchWorse } from "./move-judge.mjs";
import { isFrequent } from "./openings-frequent.mjs";
import { moveLabel, noteKey } from "./openings-model.mjs";
import { lineKeyOf } from "./practice-log.mjs";

// A usual move that costs less than this (centipawns) is as good as the Lesson's.
export const WORSE = 30;

export const lessonBook = (lessons) => new Map(lessons.map((lesson) => [`${lesson.colour}:${lesson.line}`, lesson]));

// Without them, such as without a connection, the lines are practised as they are.
export const loadLessons = () =>
  fetch("lessons.json", { cache: "no-cache" })
    .then((response) => (response.ok ? response.json() : []))
    .then(lessonBook)
    .catch(() => new Map());

const lessonOf = (colour, line, book) => book.get(`${colour}:${noteKey(line.moves)}`);

// What a line is called in the Practice Log.
export const practiceKey = (colour, line, book) => lessonOf(colour, line, book)?.key ?? lineKeyOf(colour, line.moves);

// A line as LinePractice takes it: { key, opening, line, lesson, learn }. The Player is shown
// the moves first (`learn`) when the Lesson is new to them. `from` starts it earlier than the
// Lesson does, for a move that the Player knows but got wrong.
export function practiceItem(opening, line, book, log, from = Infinity) {
  const lesson = lessonOf(opening.colour, line, book);
  const key = practiceKey(opening.colour, line, book);
  if (!lesson) return { key, opening, line: from < Infinity ? { ...line, start: from } : line };
  const start = Math.min(lesson.start, from);
  return { key, opening, lesson, line: { ...line, moves: lesson.moves, start }, learn: !log[key] };
}

// Every move of a frequent line is one the Player already plays, so there is nothing to
// practise in it without a Lesson. The same goes for a line that ends with a move they have
// just made their own.
export const teaches = (opening, line, book) =>
  (!book.size && !line.own) || !(line.own || isFrequent(opening)) || Boolean(lessonOf(opening.colour, line, book));

export const stepAt = (lesson, ply) => lesson?.steps.find((step) => step.ply === ply);
export const isWorse = (step) => Boolean(step?.usual) && step.cost >= WORSE;

// How much there is to win: what the Player's usual moves cost them in the last year.
export const costOf = (lesson) =>
  (lesson?.steps ?? []).filter(isWorse).reduce((sum, { times, cost }) => sum + times * cost, 0);

// "Slav Defense: after 3...Bf5", from the opponent's move that the Lesson first answers.
export function lessonTitle({ opening, line, lesson }) {
  const ply = lesson ? lesson.steps[0].ply - 1 : -1;
  return ply < 0 ? opening.name : `${opening.name}: after ${moveLabel(line.moves[ply], ply)}`;
}

const CHOSEN_BY = {
  line: "is the move in your line",
  you: "is what you usually play, and it is good",
  masters: "is a move that masters often play",
  stockfish: "is Stockfish's choice",
};

// "attacks the pawn on b7", or who chose the move when the board gives no Reason.
export const reasonOf = (step) => step.why || CHOSEN_BY[step.source];

// What the Player did here before, or nothing when it was the same.
export function beforeText(step) {
  if (!step?.usual) return "";
  const played = `You played ${step.usual} here in ${step.times} of ${step.games} games`;
  return isWorse(step) ? `${played}, and it is ${howMuchWorse(step.cost)}.` : `${played}.`;
}
