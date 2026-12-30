"use strict";
/* Word mastery (game update of December 2026).
 *
 * In the game you master a word by finishing its three mastery goals. From then on, whenever you make it, the game
 * (WordMastery.Apply) boosts the tower or harvester before letter upgrades and run bonuses:
 *   - every stat better than the default unit of its kind is pushed 40% further from that default:
 *       up:   default + (value - default) * 1.4   (HP, armor, damage, range, harvest amount, harvest range)
 *       down: max(0.05, default - (default - value) * 1.4)   (attack interval, harvest interval)
 *   - every special effect value is multiplied by 1.4.
 * Mods are not affected. The game saves goal progress in save.json as `sns_mastery_v3`: "word:bits,word:bits",
 * one bit per goal, so 7 means mastered.
 *
 * The goals (WordMastery.GoalsFor) are the same for everyone: clear one level with only this word in the loadout, reach
 * a score on a second, and finish the major quest of a third. data/mastery.bin.gz holds the three levels of every word
 * (web/tools/extract/MasteryGoals.cs); the texts below are the game's.
 */

const MASTERY_KEY = "tob-word-finder:mastery";
const MASTERY_MULT = 1.4;
const MASTERY_ALL = 7; // all three goals
// The "__default__" units in units.json (before the game's range scale, like the word data here).
const MASTERY_DEFAULTS = {
  TOWER: { damage: 5, range: 4, attackInterval: 1, health: 100, armor: 1 },
  HARVESTER: { health: 120, armor: 0, harvestAmount: 2, harvestInterval: 3.2, harvestRange: 3 },
};
const MASTERY_UP = { TOWER: ["health", "armor", "damage", "range"], HARVESTER: ["health", "armor", "harvestAmount", "harvestRange"] };
const MASTERY_DOWN = { TOWER: ["attackInterval"], HARVESTER: ["harvestInterval"] };

/** word -> goal bits (1..7). */
const masteryGoals = (() => {
  const m = new Map();
  try {
    const raw = JSON.parse(localStorage.getItem(MASTERY_KEY) || "{}");
    if (raw && typeof raw === "object") for (const [w, v] of Object.entries(raw)) { const n = v | 0; if (w && n > 0) m.set(w.toLowerCase(), n & MASTERY_ALL); }
  } catch { /* ignore */ }
  return m;
})();

function saveMastery() {
  try { localStorage.setItem(MASTERY_KEY, JSON.stringify(Object.fromEntries([...masteryGoals].sort()))); } catch { /* ignore */ }
}

const isMasteredWord = (w) => masteryGoals.get(w) === MASTERY_ALL;
/** Whether the stats shown include the bonus: the word is mastered, or the setting to show every word as mastered is on. */
const showsMastered = (w) => state.allMastered || isMasteredWord(w);
const masteredWords = () => [...masteryGoals].filter(([, v]) => v === MASTERY_ALL).map(([w]) => w).sort();
const masteryGoalsDone = (w) => { let v = masteryGoals.get(w) || 0, n = 0; while (v) { n += v & 1; v >>= 1; } return n; };

/** A copy of a raw unit with the mastery bonus applied. */
function masteredUnit(u, kind) {
  const d = MASTERY_DEFAULTS[kind];
  const out = { ...u };
  for (const f of MASTERY_UP[kind]) {
    const v = u[f];
    if (v != null && Number(v) > d[f]) out[f] = d[f] + (Number(v) - d[f]) * MASTERY_MULT;
  }
  for (const f of MASTERY_DOWN[kind]) {
    const v = u[f];
    if (v != null && Number(v) < d[f]) out[f] = Math.max(0.05, d[f] - (d[f] - Number(v)) * MASTERY_MULT);
  }
  out.specials = (u.specials || []).map((s) => ({ name: s.name, value: Number(s.value ?? 0) * MASTERY_MULT }));
  return out;
}

/** The raw unit a record was built from (its own stats, without upgrades or bonuses). */
function rawUnitOf(r) {
  if (r._unmastered) return r._unmastered;
  const s = r._snapshot ? Object.fromEntries(SNAPSHOT_FIELDS.map((f, i) => [f, r._snapshot[i]])) : r;
  const u = {
    word: r.word, kind: r.kind, scrabble: r.scrabble,
    specials: s.specials.map(([name, value]) => ({ name, value })),
    deltas: s.deltas.map(([stat, op, value]) => ({ stat, op, value })),
  };
  if (r.isCursed) { u.isCursed = true; u.curseEffects = r.curseEffects.slice(); }
  if (r.kind === "TOWER") Object.assign(u, { damage: s.damage, range: s.range, attackInterval: r.attackInterval, health: s.health, armor: s.armor });
  else if (r.kind === "HARVESTER") {
    Object.assign(u, {
      health: s.health, armor: s.armor, harvestAmount: s.harvestAmount, harvestInterval: s.harvestInterval,
      harvestTypes: r.harvestTypes, harvestRange: s.harvestRange, harvestResources: r.harvestResources.slice(),
    });
  }
  for (const k of Object.keys(u)) if (u[k] === null || u[k] === undefined) delete u[k];
  return u;
}

/** Rebuild the towers and harvesters whose mastery changed, then refresh everything that depends on them. */
function applyMastery() {
  let changed = 0;
  for (const list of [DB.base, DB.extra]) {
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if ((r.kind === "TOWER" || r.kind === "HARVESTER") && !!r.mastered !== showsMastered(r.word)) {
        list[i] = new UnitRecord(rawUnitOf(r));
        changed++;
      }
    }
  }
  if (changed) DB.refresh();
  return changed;
}

function masteryChanged() {
  saveMastery();
  applyMastery();
  renderMasterySettings();
  syncControls();
  runSearch(false);
}

function setMastered(word, on) {
  const w = String(word || "").trim().toLowerCase();
  if (!w) return;
  if (on) masteryGoals.set(w, MASTERY_ALL); else masteryGoals.delete(w);
  masteryChanged();
}

/** Show every word as if it were mastered, to compare their stats that way. Which words you have mastered stays as it is. */
function setAllMastered(on) {
  state.allMastered = on;
  savePrefs();
  applyMastery();
  syncControls();
  runSearch(true);
}

/** Mastery goal progress from a save.json, or null if the file has none. */
function masteryFromSave(text) {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{")) return null;
  let blob;
  try { blob = JSON.parse(trimmed); } catch { return null; }
  const keys = blob && blob.keys, values = blob && blob.values;
  if (!Array.isArray(keys) || !Array.isArray(values)) return null;
  const i = keys.indexOf("sns_mastery_v3");
  if (i < 0 || typeof values[i] !== "string") return null;
  const m = new Map();
  for (const part of values[i].split(",")) {
    const at = part.lastIndexOf(":");
    if (at <= 0) continue;
    const w = part.slice(0, at).trim().toLowerCase(), n = parseInt(part.slice(at + 1), 10) & MASTERY_ALL;
    if (w && n > 0) m.set(w, n);
  }
  return m;
}

/** Replace mastery progress with the game's. Returns the number of mastered words. */
function importMastery(m) {
  masteryGoals.clear();
  for (const [w, n] of m) masteryGoals.set(w, n);
  masteryChanged();
  return masteredWords().length;
}

function renderMasterySettings() {
  const list = document.getElementById("mastery-list");
  if (!list) return;
  const words = masteredWords();
  document.getElementById("mastery-total").textContent = `${words.length} mastered word${words.length === 1 ? "" : "s"}`;
  document.getElementById("btn-clear-mastery").disabled = !words.length;
  const count = document.getElementById("set-mastery-count");
  if (count) { count.textContent = words.length; count.hidden = !words.length; }
  list.innerHTML = words.map((w) => {
    const r = DB.byWord.get(w);
    const cls = r ? r.meta.cls : "muted";
    return `<span class="mastery-chip"><span class="c-${cls}">★ ${escapeHtml(w.toUpperCase())}</span><button type="button" data-unmaster="${escapeHtml(w)}" title="Not mastered" aria-label="Remove ${escapeHtml(w)} from mastered words">✕</button></span>`;
  }).join("");
}

function addMasteryFromInput() {
  const inp = document.getElementById("inp-mastery");
  const w = inp.value.trim().toLowerCase();
  if (!w) return;
  const r = DB.byWord.get(w);
  if (!r) { toast(`${w.toUpperCase()} is not a word in the game's list`, "err"); return; }
  if (r.kind === "MOD") { toast(`${w.toUpperCase()} is a mod; mastery only boosts towers and harvesters`, "err"); return; }
  inp.value = "";
  if (isMasteredWord(w)) return;
  setMastered(w, true);
  toast(`${w.toUpperCase()} is mastered: its stats now include the mastery bonus`, "ok");
}

function bindMastery() {
  $("chk-all-mastered").addEventListener("change", (e) => setAllMastered(e.target.checked));
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-goal-level]");
    if (b) showGoalLevel(b.dataset.goalLevel);
  });
  document.getElementById("btn-mastery-add").addEventListener("click", addMasteryFromInput);
  document.getElementById("inp-mastery").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addMasteryFromInput(); } });
  document.getElementById("mastery-list").addEventListener("click", (e) => {
    const b = e.target.closest("[data-unmaster]");
    if (b) setMastered(b.dataset.unmaster, false);
  });
  document.getElementById("btn-clear-mastery").addEventListener("click", () => {
    const n = masteredWords().length;
    if (!n || !confirm(`Forget all ${n} mastered words?`)) return;
    for (const w of masteredWords()) masteryGoals.delete(w);
    masteryChanged();
  });
}

/** ★ after a mastered word's name. */
const masteryMark = (rec) => (rec.mastered && isMasteredWord(rec.word) ? `<span class="mastery-mark" title="Mastered: its stats include the +40% mastery bonus">★</span>` : "");

/** The mastery line in a tower's or harvester's details. */
function masteryDetailsHtml(rec) {
  if (rec.kind !== "TOWER" && rec.kind !== "HARVESTER") return "";
  const on = isMasteredWord(rec.word), done = masteryGoalsDone(rec.word);
  const note = rec.mastered
    ? `Stats above include the mastery bonus${on ? "" : ", because Settings shows every word as mastered"}: every stat better than a plain ${rec.kind.toLowerCase()} is 40% further ahead, and special effects are 40% stronger.`
    : done ? `${done} of 3 mastery goals done in the game.` : "Mastering this word in the game would make it stronger.";
  return `<hr><div class="row wrap gap-sm mastery-row"><button type="button" class="mini mastery-btn${on ? " on" : ""}" data-action="master" aria-pressed="${on}" title="${on ? "Click if you haven't mastered this word" : "Click if you have mastered this word in the game"}">${on ? "★ MASTERED" : "☆ MARK MASTERED"}</button>${hasGoals(rec) ? goalsButtonHtml(rec.word, 'data-action="goals"') : ""}<span class="tiny muted">${escapeHtml(note)}</span></div>${hasGoals(rec) ? goalsHtml(rec.word) : ""}`;
}

// ---------------------------------------------------------------------------
// Mastery goals
// ---------------------------------------------------------------------------
let GOALS = null, goalsLoading = null, goalsError = "";
const goalsOpen = new Set(); // words whose goals are shown

/** The game gives goals to towers and harvesters of 3 letters or more, except cursed words. */
const hasGoals = (rec) => !!rec && (rec.kind === "TOWER" || rec.kind === "HARVESTER") && !rec.isCursed && rec.length >= 3;

function parseGoals(buf) {
  const bytes = new Uint8Array(buf), view = new DataView(buf);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== "TOBM") throw new Error("Unknown mastery data format");
  const len = view.getUint32(4, true), meta = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + len))), n = meta.count;
  if (n !== LEVELS.n || bytes.length !== 8 + len + 9 * n) throw new Error("The mastery data doesn't match the level data");
  return {
    scores: meta.scores,
    /** The levels of word i's three goals, as places in LEVELS.words (-1 = none). */
    levels: (i) => [0, 1, 2].map((k) => { const p = 8 + len + 3 * n * k, v = view.getUint16(p + 2 * i, true) | (bytes[p + 2 * n + i] << 16); return v < n ? v : -1; }),
  };
}

function loadGoals() {
  if (GOALS) return Promise.resolve(GOALS);
  if (!goalsLoading) {
    goalsError = "";
    goalsLoading = Promise.all([
      fetch("data/mastery.bin.gz").then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); }).then(gunzipIfNeeded),
      loadLevels(),
    ]).then(([buf]) => (GOALS = parseGoals(buf))).catch((e) => { goalsError = e.message; }).finally(() => { goalsLoading = null; });
  }
  return goalsLoading;
}

const goalsButtonHtml = (word, attrs) => `<button type="button" class="mini mastery-btn" ${attrs} aria-expanded="${goalsOpen.has(word)}" title="The three goals that master ${word.toUpperCase()} in the game">${goalsOpen.has(word) ? "HIDE" : "SHOW"} MASTERY GOALS</button>`;

/** Show or hide a word's goals, loading them the first time. */
function toggleGoals(word, redraw) {
  if (goalsOpen.has(word)) goalsOpen.delete(word);
  else {
    goalsOpen.add(word);
    if (!GOALS) loadGoals().then(redraw);
  }
  redraw();
}

/** The word's three goals, in the game's words, with the ones your game save has done checked off. */
function goalsHtml(word) {
  if (!goalsOpen.has(word)) return "";
  if (!GOALS) return `<div class="goals small">${goalsError ? `<span class="err-text bold">Could not load the mastery goals: ${escapeHtml(goalsError)}</span>` : `<span class="row muted"><span class="spinner tiny-spin"></span>Loading mastery goals (about 3 MB, only once)…</span>`}</div>`;
  const at = LEVELS.index.get(word), levels = at === undefined ? [-1, -1, -1] : GOALS.levels(at);
  if (levels.some((i) => i < 0)) return `<div class="goals small muted">The game has no mastery goals for this word.</div>`;
  const bits = masteryGoals.get(word) || 0, W = `<b>${escapeHtml(word.toUpperCase())}</b>`;
  const rows = levels.map((i, k) => {
    const lw = LEVELS.words[i], tier = TIERS[LEVELS.tier[i]], done = (bits >> k) & 1;
    const L = `<button type="button" class="goal-level" data-goal-level="${lw}" title="Find ${lw.toUpperCase()} in Level select">${lw.toUpperCase()}</button> (<b style="color:${ink(DIFFICULTY_COLORS[tier])}">${tier}</b>)`;
    const major = k === 2 && !isHidden("quest_order") ? levelMajor(LEVELS.info(i)) : null;
    const text = k === 0 ? `Clear ${L} using only ${W} in the loadout`
      : k === 1 ? `Score <b>${GOALS.scores[LEVELS.tier[at]]}</b> or more on ${L} using ${W} and any other words in the loadout`
        : `Complete the major quest${major ? ` (${escapeHtml(questLabel(major))})` : ""} and clear ${L} using ${W} and any other words in the loadout`;
    return `<li class="${done ? "done" : ""}"><span class="goal-box" role="img" aria-label="${done ? "Done" : "Not done yet"}">${done ? "✓" : ""}</span><span>${text}</span></li>`;
  });
  return `<ol class="goals small" aria-label="Mastery goals for ${escapeHtml(word.toUpperCase())}">${rows.join("")}</ol>`;
}

/** Open Level select on one level, with no other filters in the way. */
function showGoalLevel(word) {
  clearLevelFilters();
  lv.text = $("lv-text").value = word.toUpperCase();
  if ($("dlg-level").open) { renderLevelFilters(); renderLevelResults(); $("dlg-level").scrollTop = $("lv-results").scrollTop = 0; } else openLevelSelect();
}
