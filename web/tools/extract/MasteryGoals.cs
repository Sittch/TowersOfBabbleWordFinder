// The three levels each word's mastery goals are on (the game's WordMastery.PickLevels, rewritten to run on every
// core: the game compares the word with every level of its difficulty). Pass "check" to compare a sample with the
// game's own WordMastery.GoalsFor.
//
// How the game picks them: the 150 levels of the word's difficulty closest to it in meaning, shuffled with a seed made
// from the word, then the whole difficulty shuffled the same way. The first three that aren't spelled too much like the
// word or each other are taken. One the word can't start on is replaced by the next that fits, from an easier
// difficulty if it comes to that.
//
// mastery.bin.gz: 'TOBM' u32(json_len) json, then for each goal, for each level word (the order of levels.bin.gz):
// the goal's level as u16 low bits, followed by a u8 of high bits for each word. 0xFFFFFF = none.
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

class MasteryGoals
{
    const BindingFlags F = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static | BindingFlags.Instance;
    const int BandK = 150, Goals = 3, Salt = 192985, None = 0xFFFFFF;

    /// What a level asks of the word you start with (LevelMods.StarterWordAllowed and WordMastery.Playable).
    struct Rule { public bool SameEnds, Vowel, Double, Unique, NoHarvesters, NoTowers; public int MaxLen; public char First; }

    readonly string[] words; readonly bool[] harvester, playable; readonly int[] tier, vec; readonly Rule[] rules;
    readonly int[][] tiers; readonly sbyte[] q; readonly int dims;

    static int Tier(string w, int score) { float v = score + 1.5f * w.Length; int t = 0; foreach (float x in new[] { 13f, 17f, 21f, 26f, 31f, 36f, 42f }) if (v >= x) t++; return t; }

    MasteryGoals(string[] words, Dictionary<string, string> kinds, HashSet<string> cursed, Func<string, int> scrabble, object[] mods, Type lmT, Dictionary<string, int> index, sbyte[] q, int dims)
    {
        this.words = words; this.q = q; this.dims = dims;
        int n = words.Length;
        harvester = words.Select(w => kinds[w] == "HARVESTER").ToArray();
        playable = words.Select(w => !cursed.Contains(w)).ToArray();
        tier = words.Select(w => Tier(w, scrabble(w))).ToArray();
        vec = words.Select(w => { int i; return index.TryGetValue(w, out i) ? i : -1; }).ToArray();
        Func<string, Func<object, object>> get = f => { var x = lmT.GetField(f, F); if (x == null) throw new Exception("LevelMods." + f + " is gone"); return o => x.GetValue(o); };
        var se = get("StartersSameEnds"); var sv = get("StartersStartVowel"); var sd = get("StartersDoubleLetter"); var su = get("StartersUniqueLetters");
        var nt = get("RemoveNonTowerStarters"); var nh = get("RemoveNonHarvesterStarters"); var ml = get("StartersMaxLen"); var fl = get("StartersFirstLetter");
        rules = mods.Select(m => new Rule { SameEnds = (bool)se(m), Vowel = (bool)sv(m), Double = (bool)sd(m), Unique = (bool)su(m), NoHarvesters = (bool)nt(m), NoTowers = (bool)nh(m), MaxLen = (int)ml(m), First = char.ToLowerInvariant((char)fl(m)) }).ToArray();
        tiers = Enumerable.Range(0, 8).Select(t => Enumerable.Range(0, n).Where(i => playable[i] && tier[i] == t).ToArray()).ToArray();
    }

    bool Allowed(int level, int word)
    {
        Rule r = rules[level]; string w = words[word];
        if (r.SameEnds && w[0] != w[w.Length - 1]) return false;
        if (r.Vowel && "aeiou".IndexOf(w[0]) < 0) return false;
        if (r.First != '\0' && w[0] != r.First) return false;
        if (r.MaxLen > 0 && w.Length > r.MaxLen) return false;
        if (r.Double && !Enumerable.Range(1, w.Length - 1).Any(i => w[i] == w[i - 1])) return false;
        if (r.Unique && w.Distinct().Count() != w.Length) return false;
        return !(r.NoHarvesters && harvester[word]) && !(r.NoTowers && !harvester[word]);
    }

    static bool TooSimilar(string a, string b)
    {
        if (a == b || a.StartsWith(b, StringComparison.Ordinal) || b.StartsWith(a, StringComparison.Ordinal) || a.EndsWith(b, StringComparison.Ordinal) || b.EndsWith(a, StringComparison.Ordinal)) return true;
        int min = Math.Min(a.Length, b.Length), p = 0;
        while (p < min && a[p] == b[p]) p++;
        if (p >= 5 || (p >= 4 && p >= min - 1)) return true;
        // At most one letter added, removed, or changed: what is left after the common start must match to the end.
        if (Math.Abs(a.Length - b.Length) > 1) return false;
        int i = a.Length >= b.Length ? p + 1 : p, j = b.Length >= a.Length ? p + 1 : p;
        return a.Length - i == b.Length - j && string.CompareOrdinal(a, i, b, j, a.Length) == 0;
    }

    static int StableSeed(string w) { uint h = 2166136261; foreach (char c in w) h = (h ^ (byte)(c - 32)) * 16777619; return (int)h; }

    static int[] Shuffled(string word, int tier, int[] from)
    {
        var a = (int[])from.Clone(); if (a.Length == 0) return a;
        var rng = new Random((StableSeed(word) ^ Salt * (tier + 1)) & int.MaxValue);
        for (int i = a.Length - 1; i > 0; i--) { int j = rng.Next(i + 1), t = a[j]; a[j] = a[i]; a[i] = t; }
        return a;
    }

    /// The levels of a difficulty closest to the word in meaning. Whole-number dot products order everything but ties;
    /// the game's float sums (repeated here step by step) then settle those, and the alphabet the rest.
    int[] Band(int word, int t)
    {
        if (vec[word] < 0) return new int[0];
        int[] list = tiers[t]; int hv = vec[word] * dims; var a = new short[dims]; var axis = new float[dims];
        for (int x = 0; x < dims; x++) { a[x] = q[hv + x]; axis[x] = (float)q[hv + x] / 127f; }
        var dot = new int[list.Length]; var hist = new int[1 << 16];
        for (int k = 0; k < list.Length; k++)
        {
            int v = vec[list[k]]; if (v < 0) { dot[k] = int.MinValue; continue; }
            int s = 0, o = v * dims, x = 0;
            for (; x + 3 < dims; x += 4) s += a[x] * q[o + x] + a[x + 1] * q[o + x + 1] + a[x + 2] * q[o + x + 2] + a[x + 3] * q[o + x + 3];
            for (; x < dims; x++) s += a[x] * q[o + x];
            dot[k] = s; hist[Math.Min(65535, Math.Max(0, s + 32768))]++;
        }
        // Words spelled like this one don't count towards the 150, so lower the bar until enough others are over it.
        string w = words[word]; int bar = 65536, have = 0; var pick = new List<KeyValuePair<float, int>>();
        while (pick.Count < BandK && bar > 0)
        {
            int top = bar, want = have + BandK - pick.Count;
            while (bar > 0 && have < want) have += hist[--bar];
            for (int k = 0; k < list.Length; k++)
            {
                if (dot[k] == int.MinValue) continue;
                int b = Math.Min(65535, Math.Max(0, dot[k] + 32768));
                if (b < bar || b >= top || TooSimilar(w, words[list[k]])) continue;
                float sum = 0f; int o = vec[list[k]] * dims;
                for (int x = 0; x < dims; x++) { float m = (float)((float)q[o + x] * axis[x]); sum = (float)(sum + m); }
                pick.Add(new KeyValuePair<float, int>((float)(sum / 127f), list[k]));
            }
        }
        return pick.OrderByDescending(p => p.Key).ThenBy(p => p.Value).Take(BandK).Select(p => p.Value).ToArray();
    }

    IEnumerable<int> Candidates(string word, int t, int[] band)
    {
        foreach (int i in Shuffled(word, t, band)) yield return i;
        foreach (int i in Shuffled(word, t, tiers[t])) yield return i;
    }

    int[] Pick(int word)
    {
        string w = words[word]; int[] slots = { None, None, None }, band = Band(word, tier[word]);
        Func<int, bool> distinct = c => !TooSimilar(w, words[c]) && slots.All(s => s == None || !TooSimilar(words[s], words[c]));
        int n = 0;
        foreach (int c in Candidates(w, tier[word], band)) { if (n >= Goals) break; if (distinct(c)) slots[n++] = c; }
        for (int i = 0; i < Goals; i++) if (slots[i] != None && !Allowed(slots[i], word)) slots[i] = None;
        for (int t = tier[word]; t >= 0 && slots.Contains(None); t--)
            foreach (int c in Candidates(w, t, t == tier[word] ? band : Band(word, t)))
            {
                int hole = Array.IndexOf(slots, None); if (hole < 0) break;
                if (distinct(c) && Allowed(c, word)) slots[hole] = c;
            }
        return slots;
    }

    public static void Run(Func<string, Type> T, string[] words, Dictionary<string, string> kinds, HashSet<string> cursed, byte[] vectors, string outDir, bool check, Action<string, byte[]> save)
    {
        Type lmT = T("Meta.LevelMods"), wm = T("Meta.WordMastery"), sdb = T("Data.SemanticDB"), setT = sdb.GetNestedType("VectorSet", F);
        foreach (var kv in new Dictionary<string, object> { { "BandK", BandK }, { "GoalCount", Goals } })
            if (!wm.GetField(kv.Key, F).GetRawConstantValue().Equals(kv.Value)) throw new Exception("WordMastery." + kv.Key + " changed");
        bool flags = vectors[3] == (byte)'2'; int n = BitConverter.ToInt32(vectors, 4), dims = BitConverter.ToInt32(vectors, 8), p = 12;
        var index = new Dictionary<string, int>(n); var q = new sbyte[n * dims]; var ws = new string[n]; var fl = new byte[n];
        for (int i = 0; i < n; i++)
        {
            int l = vectors[p++]; ws[i] = Encoding.UTF8.GetString(vectors, p, l); p += l;
            if (flags) fl[i] = vectors[p++];
            Buffer.BlockCopy(vectors, p, q, i * dims, dims); p += dims; index[ws[i]] = i;
        }
        MethodInfo forM = lmT.GetMethod("For", F), scr = lmT.GetMethod("Scrabble", F), target = wm.GetMethod("ScoreTarget", F), tierOf = wm.GetMethod("TierOfWord", F);
        lmT.GetField("_cacheTut", F).SetValue(null, false);
        object[] mods = words.Select(w => forM.Invoke(null, new object[] { w.ToUpperInvariant() })).ToArray();
        var g = new MasteryGoals(words, kinds, cursed, w => (int)scr.Invoke(null, new object[] { w }), mods, lmT, index, q, dims);
        for (int i = 0; i < words.Length; i++) if (Convert.ToInt32(tierOf.Invoke(null, new object[] { words[i] })) != g.tier[i]) throw new Exception("Difficulty of " + words[i] + " differs");
        Console.WriteLine("mastery: " + g.playable.Count(x => x) + " words, vectors for " + g.vec.Count(v => v >= 0) + ", " + dims + " dims");

        if (check)
        {
            object set = Activator.CreateInstance(setT, true);
            foreach (var kv in new Dictionary<string, object> { { "_words", ws }, { "_q", q }, { "_flags", flags ? fl : null }, { "_index", index }, { "_count", n }, { "_dims", dims } }) setT.GetField(kv.Key, F).SetValue(set, kv.Value);
            sdb.GetField("_main", F).SetValue(null, set);
            MethodInfo goalsFor = wm.GetMethod("GoalsFor", F); FieldInfo level = null; int bad = 0, done = 0; var rnd = new Random(1);
            var clock = System.Diagnostics.Stopwatch.StartNew(); var seen = new int[8];
            while (clock.Elapsed.TotalSeconds < 45)
            {
                int[] pool = g.tiers[done % 8]; if (pool.Length == 0) { done++; continue; }
                int i = pool[rnd.Next(pool.Length)]; var arr = (Array)goalsFor.Invoke(null, new object[] { words[i] });
                if (level == null) level = arr.GetValue(0).GetType().GetField("level", F);
                string a = string.Join(" ", arr.Cast<object>().Select(x => ((string)level.GetValue(x) ?? "-").ToLowerInvariant())), b = string.Join(" ", g.Pick(i).Select(x => x == None ? "-" : words[x]));
                if (a != b) { bad++; if (bad < 20) Console.WriteLine("  DIFFERENT " + words[i] + ": game " + a + " / here " + b); }
                seen[done % 8]++; done++;
            }
            Console.WriteLine("Checked " + seen.Sum() + " words against the game (" + string.Join(", ", seen) + " by difficulty): " + bad + " different");
            if (bad > 0) throw new Exception("Mastery goals differ from the game's");
            return;
        }

        var res = new int[words.Length][]; int count = 0;
        Parallel.For(0, words.Length, i =>
        {
            res[i] = g.playable[i] ? g.Pick(i) : new[] { None, None, None };
            int c = Interlocked.Increment(ref count); if (c % 20000 == 0) Console.WriteLine("  " + c);
        });
        var body = new MemoryStream(); var w2 = new BinaryWriter(body);
        for (int k = 0; k < Goals; k++) { foreach (var r in res) w2.Write((ushort)r[k]); foreach (var r in res) w2.Write((byte)(r[k] >> 16)); }
        byte[] j = Encoding.UTF8.GetBytes("{\"version\":1,\"count\":" + words.Length + ",\"scores\":[" + string.Join(",", Enumerable.Range(0, 8).Select(t => target.Invoke(null, new object[] { t }))) + "]}");
        var o = new MemoryStream(); var ow = new BinaryWriter(o);
        ow.Write(Encoding.ASCII.GetBytes("TOBM")); ow.Write(j.Length); ow.Write(j); ow.Write(body.ToArray());
        Console.WriteLine(res.Count(r => r.Contains(None)) - g.playable.Count(x => !x) + " words with fewer than three goals");
        save(Path.Combine(outDir, "mastery.bin.gz"), o.ToArray());
    }
}
