// Reads site data (games.json) on stdin and prints the page's own rankings, so the Python
// tests can check that the page groups Games exactly like the report does.
const app = require("../../src/chess_opening_lab/web/app.js");

let input = "";
process.stdin.on("data", (chunk) => (input += chunk));
process.stdin.on("end", () => {
  const { games } = JSON.parse(input);
  process.stdout.write(
    JSON.stringify({
      lineOpenings: Object.fromEntries(app.lineOpenings(games)),
      problemLines: app.problemLines(games),
      giftLines: app.giftLines(games),
      endgameRecord: app.endgameRecord(games, false),
      bulletRecord: app.endgameRecord(games, true),
      endgameKinds: app.endgameKinds(games),
    }),
  );
});
