// The Practice log: how well the Player knows each line or exercise, and when it should come
// back. Every device shares it through the Worker's /api/practice (see docs/adr/0010).

const API = "api/practice";
// How many days after a result an entry of each level is due again.
const DAYS = [1, 1, 3, 7, 16, 35, 80];
const KNOWN = 3;

export const lineKeyOf = (colour, moves) => `line:${colour}:${moves.join(" ")}`;

// Calendar days, because "tomorrow" means the next morning and not 24 hours later.
const dayOf = (time) => {
  const date = new Date(time);
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
};

// Days until the entry should be practised again: 0 or less means it is due. An entry that was
// never practised is new, not due.
export const daysLeft = (entry, now) => dayOf(entry.at) + DAYS[entry.level] - dayOf(now);

export const isDue = (entry, now) => Boolean(entry) && daysLeft(entry, now) <= 0;

// "new", "learning" or "known".
export function knowledge(entry) {
  if (!entry) return "new";
  return entry.level >= KNOWN ? "known" : "learning";
}

// The entry after one more result. A level is only gained when the entry was due, so doing the
// same line five times in one evening counts once. What was right the first time starts higher.
export function afterResult(entry, ok, now) {
  const { level = 0, right = 0, wrong = 0 } = entry ?? {};
  // When it was first practised, to compare the Games before and after.
  const first = entry?.first ?? entry?.at ?? now;
  if (!ok) return { level: Math.max(0, level - 2), at: now, right, wrong: wrong + 1, first };
  if (!entry) return { level: 2, at: now, right: 1, wrong: 0, first };
  if (!isDue(entry, now)) return { ...entry, right: right + 1, first };
  return { level: Math.min(DAYS.length - 1, level + 1), at: now, right: right + 1, wrong, first };
}

export class PracticeLog {
  constructor() {
    this.entries = {};
    this.loading = null;
  }

  // The log can be missing, such as without a connection: then everything counts as new.
  load() {
    this.loading ??= fetch(API, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error())))
      .then(({ log }) => {
        this.entries = { ...log, ...this.entries };
        return true;
      })
      .catch(() => {
        this.loading = null;
        return false;
      });
    return this.loading;
  }

  get(key) {
    return this.entries[key];
  }

  record(key, ok, now = Date.now()) {
    return this.recordAll([[key, ok]], now);
  }

  // Takes [key, whether it went well] for each, and says whether the results were stored.
  // Without the earlier entries nothing is written over them.
  async recordAll(results, now = Date.now()) {
    if (!(await this.load())) return false;
    for (const [key, ok] of results) this.entries[key] = afterResult(this.entries[key], ok, now);
    const response = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.fromEntries(results.map(([key]) => [key, this.entries[key]]))),
    }).catch(() => null);
    return Boolean(response?.ok);
  }
}
