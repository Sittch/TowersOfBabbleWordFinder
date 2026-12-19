"use strict";
/* Live level data: which levels nobody has cleared yet, and the communal quests. Loaded after extras.js.

   The game reads these from its developer's server. This site never calls that server: a GitHub Actions job
   (.github/workflows/live-data.yml) asks it once every 30 minutes, about what one player's game does, and
   publishes live.json on the repository's live-data branch. Visitors read that file from GitHub, at most
   once every 15 minutes per open page.

   cleared.bits is base64, one bit per level, lowest bit first, in the order of the level list (A to Z, the same
   as data/levels.bin.gz). As in the game (UIWordMap.SyncCleared), it is ignored when its count doesn't match. */

const LIVE_URL = "https://raw.githubusercontent.com/Sittch/TowersOfBabbleWordFinder/live-data/live.json";
const LIVE_RECHECK = 15 * 60 * 1000;
const LIVE_STALE = 3 * 60 * 60 * 1000; // older than this, say how old it is
const live = { data: null, bits: null, at: 0, loading: null, error: "", uncleared: -1 };

/** Fetch live.json from GitHub if we haven't lately. Calls back once when new data arrives. */
function loadLive(onNew) {
  if (live.loading || Date.now() - live.at < LIVE_RECHECK) return live.loading || Promise.resolve(live.data);
  live.loading = fetch(LIVE_URL, { cache: "no-cache" })
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((d) => {
      if (!d || !d.cleared || typeof d.cleared.bits !== "string") throw new Error("Unknown live data");
      const raw = atob(d.cleared.bits), bits = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bits[i] = raw.charCodeAt(i);
      const fresh = !live.data || live.data.fetchedAt !== d.fetchedAt;
      Object.assign(live, { data: d, bits, at: Date.now(), error: "", uncleared: -1 });
      if (fresh && onNew) onNew();
      return d;
    })
    .catch((e) => { live.error = e.message; live.at = Date.now(); return live.data; })
    .finally(() => { live.loading = null; });
  return live.loading;
}

/** Whether the cleared map can be used with the level list that's loaded. */
const liveClearedOk = () => !!(live.bits && LEVELS && live.data.cleared.count === LEVELS.n);
/** true: nobody has cleared level i yet; false: someone has; null: not known. */
function levelUncleared(i) {
  if (!liveClearedOk() || i === undefined || i === null || i < 0) return null;
  return ((live.bits[i >> 3] >> (i & 7)) & 1) === 0;
}
function unclearedCount() {
  if (!liveClearedOk()) return 0;
  if (live.uncleared < 0) { let n = 0; for (let i = 0; i < LEVELS.n; i++) if (levelUncleared(i)) n++; live.uncleared = n; }
  return live.uncleared;
}
const levelUnclearedByWord = (w) => (LEVELS ? levelUncleared(LEVELS.index.get(w)) : null);

/** "12 min ago" for when the shared copy was made. */
function liveAge() {
  const t = live.data && Date.parse(live.data.fetchedAt);
  if (!t) return "";
  const min = Math.max(0, Math.round((Date.now() - t) / 60000));
  return min < 1 ? "just now" : min < 90 ? `${min} min ago` : min < 48 * 60 ? `${Math.round(min / 60)} hours ago` : `${Math.round(min / 1440)} days ago`;
}
const liveIsStale = () => { const t = live.data && Date.parse(live.data.fetchedAt); return !t || Date.now() - t > LIVE_STALE; };

const unclearedTag = (on) => (on ? `<span class="uncleared-tag" title="Nobody has cleared this level yet, as of ${escapeHtml(liveAge())}. Clear it first and it's your brick">NOT YET CLEARED</span>` : "");

/** The live line under Level select's filters. */
function liveLevelNote() {
  if (!live.data) return live.error ? `Live data isn't available right now (${live.error}).` : "Checking which levels are still uncleared…";
  if (!liveClearedOk()) return "The live data is for a different version of the game's levels, so it isn't shown.";
  return `${fmtInt(unclearedCount())} of ${fmtInt(LEVELS.n)} levels not yet cleared by anyone · updated ${liveAge()}${liveIsStale() ? " (it may be out of date)" : ""}`;
}

/** Live communal quests and talent levels, above the communal talent picks. */
function liveCommunalHtml() {
  const c = live.data && live.data.communal;
  if (!c) return `<p class="small muted">${live.error ? `Live communal quests aren't available right now (${escapeHtml(live.error)}).` : "Loading the live communal quests…"}</p>`;
  if (c.enabled === false) return `<p class="small muted">Communal quests are switched off in the game right now.</p>`;
  const talentName = (id) => { const t = COMMUNAL_TALENTS.find((x) => x[0] === id); return t ? t[1] : prettyName(id); };
  const quests = (c.quests || []).map((q) => {
    const target = Math.max(1, +q.target || 1), got = Math.min(target, +q.progress || 0), pct = (100 * got) / target;
    const reward = q.rewardTalent ? `${q.rewardKind === "unlock" ? "Unlocks" : "Upgrades"} ${talentName(q.rewardTalent)}` : "";
    return `<div class="live-quest"><div class="row between wrap gap-sm"><span><b>${escapeHtml(q.title || "Quest")}</b>${q.blurb ? ` <span class="muted small">${escapeHtml(q.blurb)}</span>` : ""}</span><span class="small bold">${fmtInt(got)} / ${fmtInt(target)}</span></div>
      <div class="live-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${target}" aria-valuenow="${got}"><span style="width:${pct.toFixed(1)}%"></span></div>
      ${reward ? `<div class="tiny muted">Reward: ${escapeHtml(reward)}</div>` : ""}</div>`;
  }).join("");
  return `<div class="live-box"><div class="row between wrap gap-sm"><span class="field-lbl">Communal quests, live</span><span class="tiny muted">updated ${escapeHtml(liveAge())}${liveIsStale() ? " (may be out of date)" : ""}</span></div>
    ${quests || `<p class="small muted">No communal quests right now.</p>`}</div>`;
}
/** The level each communal talent has in the game right now, or 0. */
const liveTalentLevel = (id) => { const t = live.data && (live.data.communal.talents || []).find((x) => x.id === id); return t ? +t.level || 0 : 0; };
const liveHasTalents = () => !!(live.data && Array.isArray(live.data.communal.talents));
