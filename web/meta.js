/* Meta words, and the stats and secret classes of placed buildings. Loaded after board.js, before app.js.

   A meta word is spelled by the first letters of 3+ buildings side by side in an unbroken row (left to right)
   or column (top to bottom), following the game's MetaWords.CollectRun. Every building in it gets 50% of
   what the word itself is better at than a plain building (MetaWords.MakeSource).

   state.run.meta = [{ id, w, on: [building ids, in letter order] }]; an id of 0 is a building you plan to make */

const META_MIN = 3;
function readMeta(raw, made) {
  const ids = new Set(made.map((m) => m.id)), out = [];
  for (const m of Array.isArray(raw) ? raw : []) {
    if (!m || typeof m.w !== "string" || !/^[a-z]{3,}$/.test(m.w) || !Array.isArray(m.on) || m.on.length !== m.w.length) continue;
    const real = m.on.filter((id) => id !== 0);
    if (real.every((id) => ids.has(id)) && new Set(real).size === real.length) out.push({ id: out.length + 1, w: m.w, on: m.on.slice() });
  }
  return out;
}
const metaWhole = (m) => m.on.every((id) => { const b = boardItem(id); return b && !b.gone; });
const metaPlanned = (m) => m.on.includes(0);
const liveMeta = () => state.run.meta.filter(metaWhole);
const metaOn = (b) => liveMeta().filter((m) => m.on.includes(b.id));
/** What one line of buildings counts as: MIRRORED also reads it backwards. */
function metaReads(m) {
  const back = [...m.w].reverse().join("");
  return state.run.relics.includes("mirrored") && DB.byWord.has(back) ? [m.w, back] : [m.w];
}

// ---------------------------------------------------------------------------
// Stats of a placed building: its word, upgrades, mods, meta words, and the auras you said reach it
// ---------------------------------------------------------------------------
/** [stat, "add" | "mult" | "grant", amount] that a meta word gives each of its buildings. */
function metaGives(word) {
  const raw = DB.byWord.get(word);
  if (!raw) return [];
  const r = plainRecord(raw), run = state.run, out = [];
  const eloquent = run.talentsOn && run.talents.some((p, i) => p >= 0 && TALENT_ROWS[i][p][0] === "ELOQUENT");
  const k = 0.5 * (eloquent ? 1.25 : 1);
  const give = (stat, op, v) => { if (v >= 0.005) out.push([stat, op, v]); };
  if (r.kind === "MOD") {
    for (const [stat, op, v] of r.deltas) give(stat, op, (op === "mult" ? v - 1 : v) * k);
    return out;
  }
  const tower = r.kind === "TOWER", D = tower ? T : H, over = (f) => ((r[f] ?? D[f]) - (D[f] ?? 0)) * k;
  if (tower) {
    give("damage", "add", over("damage"));
    give("range", "add", over("range"));
    give("attack_speed", "add", (attacksPerSecondFrom(r.attackSpeed ?? T.attackSpeed) - attacksPerSecondFrom(T.attackSpeed)) * k);
  } else {
    give("harvest_amount", "add", over("harvestAmount"));
    give("harvest_speed", "add", ((H.harvestInterval / Math.max(0.01, r.harvestInterval ?? H.harvestInterval) - 1) / 1.2) * k);
    give("harvest_range", "add", over("harvestRange"));
  }
  give("toughness", "add", over("health"));
  give("armor", "add", over("armor"));
  for (const [name, v] of r.specials) give(name, "grant", v * k);
  return out;
}
const PLAIN_STATS = new Set(["damage", "range", "attack_speed", "harvest_amount", "harvest_speed", "harvest_range", "toughness", "armor", "harvest_reduce"]);

// ---------------------------------------------------------------------------
// Auras from other buildings (GameController.TickBuffAuras). There is no map, so you pick which buildings'
// auras reach each one. Each aura in range adds, from its building's own aura value v:
//   damage +0.24 * v / 12 (at most +200%), attack speed +0.35 * v / 12 (at most +200%), armor +2 * v / 12 (flat),
//   harvest amount and speed +0.2 * v / 12 (at most +200%, harvesters only). AURAL makes them 1.5x, a SUPPORT
//   building's armor aura is up to 2.5x, and RECEPTIVE gives 1.5x to buildings with no aura of their own.
//   Heal, burn and slow auras work in combat, but a heal aura still counts for SYNERGISTIC.
// ---------------------------------------------------------------------------
const AURA_BUFFS = ["dmg_buff_aura", "firerate_buff_aura", "armor_buff_aura", "heal_aura", "harvest_aura"];
/** What one building's auras give a building in range, or null if it has none of them. */
function auraFrom(src) {
  const r = buildingRecord(src, null, null, true);
  if (!r) return null;
  const v = (k) => { for (const [n, x] of r.specials) if (n === k) return x; return 0; };
  if (!AURA_BUFFS.some((k) => v(k) > 0)) return null;
  const k = state.run.relics.includes("aural") ? 1.5 : 1;
  const support = r.classes.includes("support") ? 1 + 1.5 * Math.min(1, Math.max(0, r.kind === "HARVESTER" ? r.harvestAmount / 10 : r.damage / 100)) : 1;
  return {
    dmg: Math.min(2, (0.24 * v("dmg_buff_aura") / 12) * k), atk: Math.min(2, (0.35 * v("firerate_buff_aura") / 12) * k),
    armor: ((2 * v("armor_buff_aura")) / 12) * k * support, harv: Math.min(2, (0.2 * v("harvest_aura") / 12) * k),
    has: Object.fromEntries(AURA_BUFFS.map((n) => [n, v(n) > 0])),
  };
}
/** SUPERSTAR: last wave's top tower, if you've marked one that's still on the board. */
function superstarTop() {
  if (!state.run.relics.includes("superstar") || !state.run.top) return null;
  const t = boardItem(state.run.top);
  return t && !t.gone && (DB.byWord.get(t.w) || {}).kind === "TOWER" ? t : null;
}
/** What the auras that reach building b add up to. With SUPERSTAR and a top tower, the damage, attack speed, and
    armor auras reach only that tower, twice as strong (TickBuffAuras). */
function aurasOn(b) {
  const out = { dmg: 0, atk: 0, armor: 0, harv: 0, count: 0, from: [] };
  const harvester = (DB.byWord.get(b.w) || {}).kind === "HARVESTER";
  const top = superstarTop(), star = top ? (top.id === b.id ? 2 : 0) : 1;
  for (const id of b.near || []) {
    const s = boardItem(id);
    if (!s || s.gone || s.id === b.id || isModWord(s.w)) continue;
    const a = auraFrom(s);
    if (!a) continue;
    out.from.push(s);
    out.dmg += a.dmg * star; out.atk += a.atk * star; out.armor += a.armor * star;
    out.count += (star ? a.has.dmg_buff_aura + a.has.firerate_buff_aura + a.has.armor_buff_aura : 0) + a.has.heal_aura;
    if (harvester && a.has.harvest_aura) { out.harv += a.harv; out.count++; }
  }
  return out;
}
const auraText = (a, harvester) => [
  a.dmg ? `+${fmtNum(a.dmg * 100, 1)}% damage` : "", a.atk ? `+${fmtNum(a.atk * 100, 1)}% attack speed` : "",
  a.armor ? `+${fmtNum(a.armor, 2)} armor` : "", harvester && a.harv ? `+${fmtNum(a.harv * 100, 1)}% harvest` : "",
  a.has && a.has.heal_aura ? "heals" : "",
].filter(Boolean).join(", ");

// ---------------------------------------------------------------------------
// Boost pads and the relics that depend on where a building stands
// ---------------------------------------------------------------------------
const padMult = () => (state.run.relics.includes("exe") ? 4 : 2);
/** Whether a pad with this stat works for this building (Building.PadEffective): armor and HP for any building,
    damage and attack speed for towers, range for both, harvest stats for harvesters, and a special only if it has it. */
function padApplies(stat, kind, specials) {
  if (stat === "armor" || stat === "toughness" || stat === "range") return true;
  if (stat === "damage" || stat === "attack_speed") return kind === "TOWER";
  if (stat === "harvest_amount" || stat === "harvest_speed") return kind === "HARVESTER";
  return specials.some(([k, v]) => k === stat && v > 0);
}
/** Boost pad, and LONESOME, EXCITED, and SUPERSTAR when you have them. */
function boostLineHtml(b) {
  const r = buildingRecord(b);
  if (!r) return "";
  const has = (id) => state.run.relics.includes(id), tower = r.kind === "TOWER";
  const opts = PAD_STATS.filter(([k]) => k === b.pad || padApplies(k, r.kind, r.specials));
  const parts = [`<label class="b-pad small">Boost pad <select data-pad aria-label="Boost pad under ${b.w.toUpperCase()}"><option value="">none</option>${opts.map(([k, l]) => `<option value="${k}"${k === b.pad ? " selected" : ""}>${l} ${padMult()}x</option>`).join("")}</select></label>`];
  const toggle = (act, label, on, tip) => `<button type="button" class="pill toggle small-pill${on ? " on" : ""}" data-act="${act}" aria-pressed="${on}" title="${tip}">${label}</button>`;
  if (tower && has("lonesome")) parts.push(toggle("lonely", "LONESOME", b.lonely, "Fewer than 3 other towers in its range: +5 attack speed"));
  if (tower && has("superstar")) parts.push(toggle("top", "★ TOP TOWER", state.run.top === b.id, "Did the most damage last wave. With SUPERSTAR, damage, attack speed, and armor auras only reach this tower, twice as strong"));
  if (!tower && has("excited")) parts.push(`<span class="b-nodes small">Nodes in range <button type="button" class="mini" data-act="nodes-" aria-label="One fewer node"${b.nodes ? "" : " disabled"}>−</button><b>${b.nodes}</b><button type="button" class="mini" data-act="nodes+" aria-label="One more node">+</button> <span class="muted tiny">EXCITED: +${b.nodes * 25}% harvest speed</span></span>`);
  return `<div class="b-line b-boosts">${parts.join("")}</div>`;
}

/** The buildings with auras, to say which ones reach the picked building. */
function auraLineHtml(b) {
  const harvester = (DB.byWord.get(b.w) || {}).kind === "HARVESTER";
  const top = superstarTop(), star = top ? (top.id === b.id ? 2 : 0) : 1;
  const chips = boardBuildings().filter((s) => s.id !== b.id).map((s) => {
    const a0 = auraFrom(s);
    if (!a0) return "";
    const a = { ...a0, dmg: a0.dmg * star, atk: a0.atk * star, armor: a0.armor * star };
    const on = b.near.includes(s.id), what = auraText(a, harvester) || "no effect on it";
    return `<button type="button" class="b-aura${on ? " on" : ""}" data-near="${s.id}" aria-pressed="${on}" title="${on ? `${s.w.toUpperCase()}'s auras reach ${b.w.toUpperCase()}. Click if they don't` : `Click if ${s.w.toUpperCase()}'s auras reach ${b.w.toUpperCase()}`}">◎ ${s.w.toUpperCase()} <span class="b-aura-v">${escapeHtml(what)}</span></button>`;
  }).filter(Boolean);
  return chips.length ? `<div class="b-line"><span class="small muted">Auras that reach it:</span>${chips.join("")}</div>` : "";
}
/** The picked building's main stats, with what the auras add. */
function statLineHtml(b) {
  const r = buildingRecord(b), bare = b.near.length ? buildingRecord(b, null, null, true) : null;
  if (!r) return "";
  const part = (label, v, base, d = 2, unit = "") => {
    if (v === null || v === undefined) return "";
    const diff = base !== null && base !== undefined ? v - base : 0;
    return `<span><span class="bold">${fmtNum(v, d)}${unit}</span> ${label}${Math.abs(diff) >= 0.005 ? ` <span class="pos tiny">(${diff > 0 ? "+" : ""}${fmtNum(diff, d)} auras)</span>` : ""}</span>`;
  };
  const g = (f) => (bare ? bare[f] : null);
  const parts = r.kind === "TOWER"
    ? [part("damage", r.damage, g("damage")), part("attack speed", r.attackSpeed, g("attackSpeed")), part("DPS", r.dps, g("dps")), part("range", r.range, null), part("HP", r.health, g("health"), 0), part("armor", r.armor, g("armor"))]
    : [part("harvest", r.harvestAmount, g("harvestAmount")), part("harvest interval", r.harvestInterval, g("harvestInterval"), 3, "s"), part("range", r.harvestRange, null), part("HP", r.health, g("health"), 0), part("armor", r.armor, g("armor"))];
  return `<div class="b-line b-stats">${parts.filter(Boolean).join('<span class="dot">·</span>')}</div>`;
}

/** Everything on one building, for applyRunBonuses. noAura leaves out the auras of other buildings. */
function buildingExtras(b, plusMod = null, plusSem = null, noAura = false) {
  const mods = modsOn(b), x = { add: {}, mult: {}, grant: {}, harvAdd: 0, harvMult: 1, sem: 0, mods: 0, aura: null };
  if (!noAura && b.near && b.near.length) x.aura = aurasOn(b);
  const kind = (DB.byWord.get(b.w) || {}).kind, relic = (id) => state.run.relics.includes(id);
  x.pad = b.pad ? [b.pad, padMult()] : null; // checked against the building's stats in applyRunBonuses
  x.lonely = kind === "TOWER" && b.lonely && relic("lonesome");
  x.nodes = kind === "HARVESTER" && relic("excited") ? b.nodes : 0;
  x.deforested = kind === "HARVESTER" && relic("deforested") && boardBuildings().filter((s) => !s.gone && (DB.byWord.get(s.w) || {}).kind === "HARVESTER").length >= 8;
  const add = (k, v) => { x.add[k] = (x.add[k] || 0) + v; }, mult = (k, v) => { x.mult[k] = (x.mult[k] || 1) * v; };
  const grant = (k, v) => { x.grant[k] = (x.grant[k] || 0) + v; };
  for (const m of plusMod && plusMod.on !== b.id ? [...mods, plusMod] : mods) {
    const rec = m.up ? madeRecord(m) : DB.byWord.get(m.w); // a mod you're only considering gets the upgrades you have now
    if (!rec) continue;
    if (m.up) applyRunBonuses(rec, runContext(true), null, m.up);
    x.mods++;
    x.sem += (m === plusMod && plusSem !== null ? plusSem : boardSem(m.w, b.w, true)) / 100;
    for (const [stat, op, v] of rec.deltas) {
      if (stat === "harvest_speed") { if (op === "mult") x.harvMult *= 1 + (v - 1) * 1.5; else x.harvAdd += v * 1.5; }
      else if (op === "mult") mult(stat, v);
      else if (PLAIN_STATS.has(stat)) add(stat, v);
      else grant(stat, v);
    }
  }
  const words = metaOn(b).flatMap(metaReads);
  const k = words.length >= 2 && state.run.relics.includes("cruciverbalist") ? 3 : 1, metaMult = {};
  for (const w of words) for (const [stat, op, v] of metaGives(w)) {
    if (op === "mult") metaMult[stat] = (metaMult[stat] || 1) * (1 + v);
    else if (stat === "harvest_speed") x.harvAdd += v * k;
    else if (op === "add" && PLAIN_STATS.has(stat)) add(stat, v * k);
    else grant(stat, v * k);
  }
  for (const [stat, v] of Object.entries(metaMult)) { const f = 1 + (v - 1) * k; if (stat === "harvest_speed") x.harvMult *= f; else mult(stat, f); }
  return x;
}
/** A copy of the word's record with this building's own stats and classes, or null. */
function buildingRecord(b, plusMod, plusSem, noAura = false) {
  const r = madeRecord(b);
  if (!r || r.kind === "MOD") return null;
  applyRunBonuses(r, runContext(true), buildingExtras(b, plusMod, plusSem, noAura), lettersOf(b));
  r.classes = classesWithArmor(r, classReqScale());
  return r;
}
const classNames = (ids) => ids.map((id) => CLASS_BY_ID[id][1]);
/** The class this building is nearest to, when at least one of its needs is already met or it's most of the way. */
function nextClass(r) {
  const scale = classReqScale(), side = r.kind === "TOWER" ? "T" : "H";
  let best = null;
  for (const [id, name, who, reqs] of SECRET_CLASSES) {
    if ((who !== "B" && who !== side) || r.classes.includes(id)) continue;
    const parts = reqs.map(([key, need]) => {
      const v = classValue(r, key), n = key === "harvest_interval" ? need / scale : need * scale;
      return key === "harvest_interval" ? { key, part: Math.min(1, n / v), short: v - n } : { key, part: Math.max(0, Math.min(1, v / n)), short: n - v };
    });
    const part = parts.reduce((s, p) => s + p.part, 0) / parts.length;
    if (part >= 0.6 && (!best || part > best.part)) best = { name, part, miss: parts.filter((p) => p.short > 0) };
  }
  if (!best) return "";
  const up = (v) => fmtNum(Math.ceil(v * 100 - 1e-6) / 100, 2);
  return `${best.name} needs ${listText(best.miss.map((p) => (p.key === "harvest_interval" ? `${up(p.short)}s less Harvest Interval` : `${up(p.short)} more ${REQ_NAMES[p.key] || prettyName(p.key)}`)))}`;
}

// ---------------------------------------------------------------------------
// Finding mods for the picked building: ones that add a secret class, or have a semantic bonus on it
// ---------------------------------------------------------------------------
const find = { cls: false, sem: false };
let findHits = new Map(), findKey = "", findCache = { key: "", got: new Map() }; // mod -> { cls: [ids], sem }

function findFor() {
  const b = !spell && (find.cls || find.sem) ? boardItem(boardPick) : null;
  return b && !b.gone && !isModWord(b.w) && freeSlots(b) ? b : null;
}
/** Keep the mods that help this building. Words that do both come first (see runSearch). */
function findMods(list, b) {
  const sems = DB.semanticState === "ready" ? new Map(DB.semantic.bonusesForHost(b.w)) : new Map();
  const useCls = find.cls && !isHidden("classes"), useSem = find.sem && !isHidden("semantic");
  const key = JSON.stringify([DB.revision, DB.semanticState, b.id, b.w, lettersOf(b), modsOn(b).map((m) => [m.w, m.up]), metaOn(b).map((m) => m.w), state.run.relics, state.run.talentsOn && state.run.talents]);
  if (findCache.key !== key) findCache = { key, got: new Map() };
  const had = useCls ? buildingRecord(b).classes : [];
  findHits = new Map();
  return list.filter((r) => {
    if (r.kind !== "MOD") return false;
    const sem = semPct(sems.get(r.word) || 0);
    let cls = NO_CLASSES;
    if (useCls) {
      cls = findCache.got.get(r.word);
      if (!cls) findCache.got.set(r.word, cls = buildingRecord(b, { w: r.word, on: 0 }, sem).classes.filter((c) => !had.includes(c)));
    }
    if (!cls.length && !(useSem && sem)) return false;
    findHits.set(r.word, { cls, sem });
    return true;
  });
}
const findBoth = (r) => { const h = findHits.get(r.word); return h && h.cls.length && h.sem ? 1 : 0; };
function findFlagsHtml(r) {
  const b = findFor(), h = b && findHits.get(r.word);
  return h ? h.cls.map((id) => `<span class="cflag gained" title="${escapeHtml(`Makes ${b.w.toUpperCase()} a ${CLASS_BY_ID[id][1]}: ${CLASS_BY_ID[id][4]}`)}">◆ +${CLASS_BY_ID[id][1]}</span>`).join("") : "";
}
function findButtonsHtml(b, rules) {
  if (!freeSlots(b, rules)) return "";
  const btn = (k, label, tip) => `<button type="button" class="pill toggle small-pill${find[k] ? " on" : ""}" data-find="${k}" aria-pressed="${find[k]}" title="${tip} ${b.w.toUpperCase()}">${label}</button>`;
  const html = (isHidden("classes") ? "" : btn("cls", "◆ ADDS A CLASS", "Only list mods that would add a secret class to")) + (isHidden("semantic") ? "" : btn("sem", "⚭ SEMANTIC BONUS", "Only list mods with a semantic bonus on"));
  return html ? `<div class="b-line"><span class="small muted">Find mods for it:</span>${html}</div>` : "";
}
/** Search again when what we're finding mods for changed. Letting go of the building turns it off. */
function syncFind() {
  const cur = boardItem(boardPick);
  if (!cur || isModWord(cur.w)) find.cls = find.sem = false;
  if (seek && !planFor()) seek = null;
  const b = findFor(), p = b ? null : planFor(), key = b ? `${b.id} ${find.cls} ${find.sem}` : p ? `plan ${p.m.id} ${p.at}` : "", note = $("find-note");
  note.hidden = !b && !p;
  if (p) note.textContent = `${p.ch.toUpperCase()} buildings for ${p.m.w.toUpperCase()} ✕`;
  if (b) note.textContent = `Mods for ${b.w.toUpperCase()} ✕`;
  if (key === findKey) return;
  findKey = key;
  queueMicrotask(() => runSearch(true));
}

// ---------------------------------------------------------------------------
// Spelling one: the Words made box in META mode
// ---------------------------------------------------------------------------
let spell = null; // null, or [{ ch, id }] in the order they stand; id 0 is a new building
let spellRun = null; // the state.run it belongs to: picking a level starts over
let spellEdit = 0; // id of the meta word being changed, 0 = a new one
let spellFront = false; // clicked buildings and letters go before the first letter, not after the last
let metaPick = 0;

const initial = (b) => b.w[0];
const metaText = () => spell.map((s) => s.ch).join("");
/** Finished meta words, without the one being changed. */
const otherMeta = () => liveMeta().filter((m) => !spell || m.id !== spellEdit);
/** Buildings that can still join a meta word: each can be in one row and one column. */
const metaFree = () => { const n = new Map(); for (const m of otherMeta()) for (const id of m.on) n.set(id, (n.get(id) || 0) + 1); return boardBuildings().filter((b) => (n.get(b.id) || 0) < 2); };

/** Why the spelled word can't be added, or "". */
function spellProblem() {
  const text = metaText();
  const ids = new Set(spell.map((s) => s.id)), clash = otherMeta().find((m) => m.on.filter((id) => id && ids.has(id)).length > 1);
  return clash ? `This uses two buildings from ${clash.w.toUpperCase()}. A row and a column can share only one`
    : text.length >= META_MIN && !DB.byWord.has(text) ? `${text.toUpperCase()} isn't a word. Add or change letters` : "";
}
const spellReady = () => spell.length >= META_MIN && !spellProblem();

function setSpell(on) {
  spell = on ? [] : null;
  spellRun = state.run;
  spellEdit = boardPick = metaPick = 0;
  spellFront = false;
  $("inp-made").value = "";
  renderBoard();
  if (!on || matchMedia("(hover: hover)").matches) $("inp-made").focus(); // on a phone the keyboard would cover the buildings
}
/** Change a meta word you already have. Letters whose building is gone become planned ones. */
function editMeta(m, front) {
  spell = m.on.map((id, i) => { const b = id && boardItem(id); return { ch: m.w[i], id: b && !b.gone ? id : 0 }; });
  spellRun = state.run;
  spellEdit = m.id;
  spellFront = front;
  boardPick = metaPick = 0;
  $("inp-made").value = metaText();
  renderBoard();
  const box = $("inp-made"), at = front ? 0 : box.value.length;
  box.focus();
  box.setSelectionRange(at, at);
}
/** Letters typed in the box: the ones that didn't change keep their buildings, and new ones are planned. */
function typeSpell() {
  const text = $("inp-made").value.toLowerCase().replace(/[^a-z]/g, ""), old = spell;
  let a = 0, z = 0;
  while (a < old.length && a < text.length && old[a].ch === text[a]) a++;
  while (z < old.length - a && z < text.length - a && old[old.length - 1 - z].ch === text[text.length - 1 - z]) z++;
  addTyping = true;
  spell = [...old.slice(0, a), ...[...text.slice(a, text.length - z)].map((ch) => ({ ch, id: 0 })), ...old.slice(old.length - z)];
  metaPick = 0;
  renderBoard();
  addTyping = false;
}
function putLetter(s) {
  if (spellFront) spell.unshift(s); else spell.push(s);
}
function syncMetaMode() {
  const can = !isHidden("meta_words");
  $("made-mode").hidden = !can;
  for (const b of $("made-mode").children) { const on = (b.dataset.mode === "meta") === !!spell; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); }
  $("inp-made").placeholder = spell ? "Type or click…" : "Add by hand…";
  $("inp-made").setAttribute("aria-label", spell ? "Meta word: type it, or click buildings" : "Add words made on this level");
  $("btn-made-add").textContent = spell && spellEdit ? "SAVE" : "ADD";
  syncAdd();
}
/** Words in the box that the game doesn't have. */
const unknownWords = () => (DB.byWord.size ? [...new Set($("inp-made").value.toLowerCase().match(/[a-z]+/g) || [])].filter((w) => !DB.byWord.has(w)) : []);
function addProblem() {
  if (spell) return spellProblem();
  const bad = unknownWords().map((w) => w.toUpperCase());
  return bad.length ? `${listText(bad.slice(0, 5))} ${bad.length > 1 ? "aren't words" : "isn't a word"} in the game` : "";
}
let addTyping = false, addTimer = 0;
/** The ADD button and the note under it. While you type, a problem waits for a pause, so half a word isn't flagged. */
function syncAdd() {
  clearTimeout(addTimer);
  const why = addProblem(), wait = why && addTyping, btn = $("btn-made-add"), note = $("add-note"), ready = spell && spellReady();
  if (wait) addTimer = setTimeout(syncAdd, 600);
  btn.classList.toggle("bad", !!why && !wait);
  btn.disabled = !!spell && !ready && !why;
  btn.title = why && !wait ? why : "";
  const text = why ? (wait ? "" : `${why}.`)
    : !spell ? ""
    : ready ? `${metaText().toUpperCase()} gives each building ${givesText(metaText())}.`
    : spell.length ? "Meta words need 3 or more letters."
    : "Type a word to plan it, or click buildings and letters in the order they'd stand on the map.";
  note.className = `add-note${why && !wait ? " bad" : ready ? " ok" : ""}`;
  note.textContent = text || (spell ? "…" : ""); // in META mode the line stays, so the buildings below don't jump
  note.hidden = !note.textContent;
}
/** Before drawing: drop a spelled word that belongs to another level, and buildings that are gone. */
function checkSpell() {
  if (spell && (isHidden("meta_words") || spellRun !== state.run)) { spell = null; $("inp-made").value = ""; }
  if (!spell) { spellEdit = 0; return; }
  if (spellEdit && !state.run.meta.some((m) => m.id === spellEdit)) spellEdit = 0;
  for (const s of spell) { const b = s.id && boardItem(s.id); if (s.id && (!b || b.gone)) s.id = 0; }
}
function spellClick(b) {
  const at = spell.findIndex((s) => s.id === b.id), open = spell.find((s) => !s.id && s.ch === initial(b));
  if (at >= 0) spell.splice(at, 1);
  else if (!metaFree().includes(b)) return toast(`${b.w.toUpperCase()} is already in two meta words, one across and one down`, "err");
  else if (open) open.id = b.id; // a planned letter this building can stand for
  else putLetter({ ch: initial(b), id: b.id });
  metaPick = 0;
  $("inp-made").value = metaText();
  renderBoard();
}
function addMeta() {
  const why = spellProblem();
  if (why || !spellReady()) return syncAdd();
  const list = state.run.meta, w = metaText(), on = spell.map((s) => s.id), was = list.find((x) => x.id === spellEdit);
  const m = was ? Object.assign(was, { w, on }) : { id: list.reduce((n, x) => Math.max(n, x.id), 0) + 1, w, on };
  if (!was) list.push(m);
  spell = was ? null : []; // after a new one, stay ready for the next
  spellEdit = 0;
  spellFront = false;
  metaPick = metaPlanned(m) ? m.id : 0; // a plan shows what it still needs
  $("inp-made").value = "";
  boardChanged();
  toast(`${w.toUpperCase()} ${metaPlanned(m) ? "planned" : was ? "saved" : "added to your meta words"}`, "ok");
}

// ---------------------------------------------------------------------------
// Planning: letters in a meta word for buildings you haven't made yet
// ---------------------------------------------------------------------------
let seek = null; // { id, at }: the planned letter results are narrowed to
let startsCache = { key: "", n: new Map() };

/** First letter -> how many buildings starting with it your available letters can make. */
function rackStarts() {
  const letters = cleanRack($("inp-letters").value), run = state.run;
  if (!letters.length) return new Map();
  const key = JSON.stringify([letters, DB.revision, state.includeTwo, run.levelFilter && run.level && run.level.word, run.made.length]);
  if (startsCache.key !== key) {
    const n = new Map(), check = run.levelFilter ? levelChecker(false) : () => "";
    for (const r of DB.search({ letters, kinds: new Set(["TOWER", "HARVESTER"]), contains: "", starts: "", ends: "", includeTwo: state.includeTwo, minLen: null, maxLen: null })) if (!check(r)) n.set(r.word[0], (n.get(r.word[0]) || 0) + 1);
    startsCache = { key, n };
  }
  return startsCache.n;
}
function newLettersHtml() {
  const n = rackStarts(), text = metaText();
  const chips = [...n.keys()].sort().map((ch) => {
    const word = spellFront ? ch + text : text + ch, done = word.length >= META_MIN && DB.byWord.has(word);
    return `<button type="button" class="b-new${done ? " done" : ""}" data-new="${ch}" title="${fmtInt(n.get(ch))} ${n.get(ch) === 1 ? "building" : "buildings"} you can make start with ${ch.toUpperCase()}${done ? `. Completes ${word.toUpperCase()}` : ""}">+${ch.toUpperCase()}</button>`;
  }).join("");
  return `<div class="b-row"><span class="field-lbl">Plan a new building</span>${chips || `<span class="small muted">${cleanRack($("inp-letters").value).length ? "Your letters can't make a building. You can still type any letter above." : "Type the word above, or enter your available letters below to pick from them here."}</span>`}</div>`;
}
function planFor() {
  const m = seek && metaPick === seek.id ? state.run.meta.find((x) => x.id === seek.id) : null;
  return m && m.on[seek.at] === 0 ? { m, at: seek.at, ch: m.w[seek.at] } : null;
}
function fillPlan(m, at, id) {
  if (!metaFree().some((b) => b.id === id)) return toast(`${boardItem(id).w.toUpperCase()} is already in two meta words, one across and one down`, "err");
  const ids = new Set([...m.on, id]), clash = liveMeta().find((x) => x.on.filter((i) => ids.has(i)).length > 1);
  if (clash) return toast(`${m.w.toUpperCase()} would share two buildings with ${clash.w.toUpperCase()}`, "err");
  m.on[at] = id;
  seek = null;
  if (!metaPlanned(m)) { metaPick = 0; toast(`${m.w.toUpperCase()} is complete`, "ok"); }
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------
const givesText = (w) => metaGives(w).map(([stat, op, v]) => `${op === "mult" ? `×${fmtNum(1 + v, 2)}` : `+${fmtNum(v, 2)}`} ${stat === "toughness" ? "HP" : prettyName(stat)}`).join(", ") || "no stat bonus";

/** A ◆ per class on a card; with a mod picked, also what it would add. */
function classPips(r, then) {
  if (!r || isHidden("classes")) return "";
  const n = r.classes.length, plus = then ? then.classes.filter((c) => !r.classes.includes(c)) : [];
  if (!n && !plus.length) return "";
  const tip = [n ? `Secret classes: ${classNames(r.classes).join(", ")}` : "", plus.length ? `This would add ${listText(classNames(plus))}` : ""].filter(Boolean).join("\n");
  return `<span class="b-cls${n >= 3 ? " triple" : ""}" title="${escapeHtml(tip)}">${"◆".repeat(n)}${plus.length ? `<b>+${"◆".repeat(plus.length)}</b>` : ""}</span>`;
}
function classLine(r) {
  if (!r || isHidden("classes")) return "";
  const have = r.classes.map((id) => `<span class="cflag" title="${escapeHtml(CLASS_BY_ID[id][4])}">◆ ${CLASS_BY_ID[id][1]}</span>`).join("");
  const next = r.classes.length < 3 ? nextClass(r) : "";
  return have || next ? `<div class="b-line">${have}${next ? `<span class="small muted">Closest: ${next}</span>` : ""}</div>` : "";
}
function metaRowHtml() {
  const list = state.run.meta;
  if (!list.length || isHidden("meta_words")) return "";
  return `<div class="b-row"><span class="field-lbl">Meta words</span>${list.map((m) => {
    const plan = metaPlanned(m), ok = metaWhole(m), tip = ok || plan ? `${plan ? "Planned. " : ""}Each building gets ${metaReads(m).map(givesText).join(", ")}` : "Broken: one of its buildings is gone";
    const tiles = m.on.map((id, i) => { if (!id) return `<i class="todo">${m.w[i].toUpperCase()}</i>`; const b = boardItem(id), r = DB.byWord.get(b.w); return `<i class="c-${r ? r.meta.cls : "tower"}${b.gone ? " lost" : ""}">${m.w[i].toUpperCase()}</i>`; }).join("");
    return `<button type="button" class="b-meta${m.id === metaPick ? " picked" : ""}${ok || plan ? "" : " broken"}" data-meta="${m.id}" aria-pressed="${m.id === metaPick}" aria-label="Meta word ${m.w.toUpperCase()}${ok ? "" : plan ? ", planned" : ", broken"}" title="${escapeHtml(tip)}">${tiles}</button>`;
  }).join("")}</div>`;
}
function metaActionsHtml() {
  const m = state.run.meta.find((x) => x.id === metaPick);
  if (!m || isHidden("meta_words")) return "";
  const names = m.on.map((id, i) => (id ? boardItem(id).w.toUpperCase() : `${m.w[i].toUpperCase()}…`)).join(" · "), p = planFor();
  const find = m.on.map((id, i) => (id ? "" : `<button type="button" class="pill toggle small-pill${p && p.at === i ? " on" : ""}" data-seek="${i}" aria-pressed="${!!p && p.at === i}" title="List the ${m.w[i].toUpperCase()} buildings you can make. USE puts one here">FIND ${m.w[i].toUpperCase()} BUILDINGS</button>`)).join("");
  const line = metaPlanned(m) || metaWhole(m) ? `Each gets ${escapeHtml(metaReads(m).map(givesText).join(", "))}` : "Broken: one of its buildings is gone.";
  return `<div class="b-row b-actions"><b class="small">${m.w.toUpperCase()}</b><button type="button" class="mini" data-extend="front" title="Add letters before ${m.w[0].toUpperCase()}">+ START</button><button type="button" class="mini" data-extend="end" title="Add letters after ${m.w[m.w.length - 1].toUpperCase()}">+ END</button><button type="button" class="mini ghost" data-unmeta="${m.id}">REMOVE</button><span class="small muted">${names}</span><span class="small">${line}</span>${find ? `<div class="b-line"><span class="small muted">Still needs:</span>${find}${spell ? "" : `<span class="small muted">or click one you've already made.</span>`}</div>` : ""}</div>`;
}
function spellHtml() {
  if (!spell.length && !spellEdit) return "";
  const side = (front, label) => `<button type="button" class="${spellFront === front ? "on" : ""}" data-side="${front ? "front" : "end"}" aria-pressed="${spellFront === front}">${label}</button>`;
  const sides = `<span class="small muted">Clicks add to the</span><span class="seg" role="group" aria-label="Where clicked buildings and letters go">${side(true, "START")}${side(false, "END")}</span>`;
  const was = state.run.meta.find((m) => m.id === spellEdit);
  const fill = spell.some((s) => !s.id) && boardBuildings().length ? `<span class="small muted">Click a building to use it for a planned letter.</span>` : `<span class="small muted">Click one again to take it out.</span>`;
  return `<div class="b-row b-actions">${was ? `<b class="small">Changing ${was.w.toUpperCase()}</b>` : ""}${sides}${was ? `<button type="button" class="mini ghost" data-cancel-meta>CANCEL</button>` : ""}${fill}</div>`;
}

function bindMeta() {
  $("find-note").addEventListener("click", () => { find.cls = find.sem = false; seek = null; renderBoard(); });
  $("made-mode").addEventListener("click", (e) => { const b = e.target.closest("[data-mode]"); if (b && (b.dataset.mode === "meta") !== !!spell) setSpell(!spell); });
  $("inp-made").addEventListener("input", () => {
    if (spell) return typeSpell();
    addTyping = true;
    syncAdd();
    addTyping = false;
  });
  $("board").addEventListener("click", (e) => {
    const b = e.target.closest("[data-meta], [data-unmeta], [data-find], [data-new], [data-unplan], [data-seek], [data-extend], [data-side], [data-cancel-meta]");
    if (!b) return;
    if (b.dataset.extend) { const m = state.run.meta.find((x) => x.id === metaPick); return m && editMeta(m, b.dataset.extend === "front"); }
    if (b.dataset.side) { spellFront = b.dataset.side === "front"; return renderBoard(); }
    if (b.dataset.cancelMeta !== undefined) return setSpell(false);
    if (b.dataset.new || b.dataset.unplan) {
      if (b.dataset.new) putLetter({ ch: b.dataset.new, id: 0 }); else spell.splice(+b.dataset.unplan, 1);
      metaPick = 0;
      $("inp-made").value = metaText();
      return renderBoard();
    }
    if (b.dataset.seek) { const at = +b.dataset.seek, p = planFor(); seek = p && p.at === at ? null : { id: metaPick, at }; state.applied = formSnapshot(); updatePending(); return renderBoard(); }
    if (b.dataset.find) { find[b.dataset.find] = !find[b.dataset.find]; return renderBoard(); }
    if (b.dataset.unmeta) { state.run.meta = state.run.meta.filter((m) => m.id !== +b.dataset.unmeta); metaPick = 0; return boardChanged(); }
    metaPick = metaPick === +b.dataset.meta ? 0 : +b.dataset.meta;
    boardPick = 0;
    renderBoard();
  });
}
