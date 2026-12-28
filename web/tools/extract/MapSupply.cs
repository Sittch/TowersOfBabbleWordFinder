// How much wood, ore, and crystal each level's map holds, from the game's own map generator.
// The game skips a HOLD quest when the map holds less than its target. The map is fixed by the level word, but the
// BOUNTIFUL communal talent raises what every node holds, so the answer can depend on the talent's level.
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;

static class MapSupply
{
    const BindingFlags F = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static | BindingFlags.Instance;
    // MapManager's values in the game's scene (level0), which override the ones in its constructor.
    const float Width = 46f, Height = 21f, Cell = 0.5f, Spacing = 3f;
    const int Nodes = 14;
    static readonly string[] Types = { "wood", "ore", "crystal" };

    static MethodInfo terrainRng, rollKind, generate, bonusOf, rollNodes;
    static ConstructorInfo newGrid;
    static FieldInfo bounty, seeds;
    static object size;
    static float[] pcts; // what BOUNTIFUL adds with it off, then at levels 1 to 5

    public static void Init(Func<string, Type> type)
    {
        Type ctx = type("Meta.LevelContext"), map = type("Map.MapManager");
        terrainRng = ctx.GetMethod("TerrainRng", F); rollKind = ctx.GetMethod("RollTerrainKind", F);
        generate = type("Map.MapTerrain").GetMethod("GenerateData", F);
        bonusOf = map.GetMethod("BonusResources", F); rollNodes = map.GetMethod("RollResources", F);
        newGrid = type("Map.MapGrid").GetConstructors(F).First(c => c.GetParameters().Length == 2);
        size = Activator.CreateInstance(newGrid.GetParameters()[0].ParameterType, Width, Height);
        bounty = type("Net.CommunalFeed").GetField("_fetchedAt", F); bounty.GetValue(null);
        seeds = typeof(Random).GetField("SeedArray", F);
        Type talents = type("Meta.CommunalTalents");
        object def = talents.GetMethod("Find", F).Invoke(null, new object[] { "node_bounty" });
        pcts = new[] { 0f }.Concat((float[])def.GetType().GetField("Values", F).GetValue(def)).ToArray();
        if (pcts.Length != 6) throw new Exception("BOUNTIFUL no longer has 5 levels");
    }

    /// Totals by BOUNTIFUL level (0 to 5), then by type. LevelMods must already be set to this level.
    public static Dictionary<string, int>[] For(int seed)
    {
        object rng = terrainRng.Invoke(null, new object[] { seed }), kind = rollKind.Invoke(null, new[] { rng });
        object terrain = generate.Invoke(null, new[] { kind, size, rng }), bonus = bonusOf.Invoke(null, new[] { kind });
        return pcts.Select(p =>
        {
            bounty.SetValue(null, p / 100f);
            var sum = Types.ToDictionary(t => t, t => 0);
            foreach (object n in (IEnumerable)rollNodes.Invoke(null, new[] { Copy(rng), newGrid.Invoke(new[] { size, (object)Cell }), terrain, Nodes, Spacing, bonus }))
                sum[(string)n.GetType().GetField("Item1").GetValue(n)] += (int)n.GetType().GetField("Item3").GetValue(n);
            return sum;
        }).ToArray();
    }
    static object Copy(object rng)
    {
        object c = typeof(object).GetMethod("MemberwiseClone", F).Invoke(rng, null);
        seeds.SetValue(c, ((int[])seeds.GetValue(rng)).Clone());
        return c;
    }

    // -----------------------------------------------------------------------------------------------------------
    // Editing the temporary copy of Assembly-CSharp.dll so the generator runs outside Unity (ECMA-335, II.22-24)
    // -----------------------------------------------------------------------------------------------------------
    // Columns: digits = bytes, s/g/b = string/GUID/blob heap, #xx = row of table xx, others = coded index.
    static readonly string[] Schema = {
        "2 s g g g", "RS s s", "4 s s TD #04 #06", "#04", "2 s b", "#06", "4 2 2 s b #08", "#08", "2 2 s", "#02 TD", "MP s b", "2 HC b", "CA CT b", "FM b", "2 DS b", "2 4 #02",
        "4 #04", "b", "#02 #14", "#14", "2 s TD", "#02 #17", "#17", "2 s b", "2 #06 HS", "#02 MD MD", "s", "b", "2 MF s #1A", "4 #04", "4 4", "4",
        "4 2 2 2 2 4 b s s", "4", "4 4 4", "2 2 2 2 4 b s s b" };
    static readonly Dictionary<string, int[]> Coded = new Dictionary<string, int[]> { // first number = tag bits
        { "TD", new[] { 2, 0x02, 0x01, 0x1B } }, { "HC", new[] { 2, 0x04, 0x08, 0x17 } }, { "FM", new[] { 1, 0x04, 0x08 } }, { "DS", new[] { 2, 0x02, 0x06, 0x20 } },
        { "CA", new[] { 5, 0x06, 0x04, 0x01, 0x02, 0x08, 0x09, 0x0A, 0x00, 0x0E, 0x17, 0x14, 0x11, 0x1A, 0x1B, 0x20, 0x23, 0x26, 0x27, 0x28, 0x2A, 0x2C, 0x2B } },
        { "MP", new[] { 3, 0x02, 0x01, 0x1A, 0x06, 0x1B } }, { "HS", new[] { 1, 0x14, 0x17 } }, { "MD", new[] { 1, 0x06, 0x0A } }, { "MF", new[] { 1, 0x04, 0x06 } },
        { "CT", new[] { 3, 0x06, 0x0A } }, { "RS", new[] { 2, 0x00, 0x1A, 0x23, 0x01 } } };

    static byte[] d;
    static int strings;
    static readonly int[] rows = new int[64], at = new int[64], width = new int[64];
    static readonly int[][] cols = new int[64][];

    static int U2(int p) { return BitConverter.ToUInt16(d, p); }
    static int U4(int p) { return BitConverter.ToInt32(d, p); }
    static int Pos(int table, int row, int col) { return at[table] + (row - 1) * width[table] + cols[table].Take(col).Sum(); }
    static int Get(int table, int row, int col) { int p = Pos(table, row, col); return cols[table][col] == 2 ? U2(p) : U4(p); }
    static void Set(int table, int row, int col, int v) { Array.Copy(BitConverter.GetBytes(v), 0, d, Pos(table, row, col), cols[table][col]); }
    static string Name(int table, int row, int col) { int p = strings + Get(table, row, col), e = p; while (d[e] != 0) e++; return Encoding.UTF8.GetString(d, p, e - p); }
    static int Find(int table, int col, string name)
    {
        for (int r = 1; r <= rows[table]; r++) if (Name(table, r, col) == name) return r;
        throw new Exception(name + " not found in the game's code. The map generator probably changed: check MapSupply.cs");
    }
    /// The row a type's field or method has: its list runs until the next type's.
    static int Member(string type, string name, int listCol, int table)
    {
        for (int t = Find(2, 1, type), r = Get(2, t, listCol), end = t < rows[2] ? Get(2, t + 1, listCol) : rows[table] + 1; r < end; r++)
            if (Name(table, r, table == 4 ? 1 : 3) == name) return r;
        throw new Exception(type + "." + name + " not found in the game's code");
    }

    public static void Patch(string dll)
    {
        d = File.ReadAllBytes(dll);
        int pe = U4(60), sections = U2(pe + 6), opt = pe + 24, first = opt + U2(pe + 20);
        Func<int, int> file = rva =>
        {
            for (int s = first; s < first + 40 * sections; s += 40) if (rva >= U4(s + 12) && rva < U4(s + 12) + U4(s + 16)) return rva - U4(s + 12) + U4(s + 20);
            throw new Exception("Bad address in " + dll);
        };
        int cli = file(U4(opt + (U2(opt) == 0x20b ? 112 : 96) + 14 * 8)), meta = file(U4(cli + 8)), h = meta + 16 + U4(meta + 12), tables = 0;
        for (int n = U2(h + 2), p = h + 4; n > 0; n--)
        {
            int e = p + 8; while (d[e] != 0) e++;
            string name = Encoding.ASCII.GetString(d, p + 8, e - p - 8);
            if (name == "#~") tables = meta + U4(p);
            if (name == "#Strings") strings = meta + U4(p);
            p = p + 8 + ((e - p - 8) / 4 + 1) * 4;
        }
        long valid = BitConverter.ToInt64(d, tables + 8);
        int heaps = d[tables + 6], q = tables + 24;
        for (int t = 0; t < 64; t++) if ((valid >> t & 1) != 0) { rows[t] = U4(q); q += 4; }
        for (int t = 0; t < Schema.Length; t++)
        {
            cols[t] = Schema[t].Split(' ').Select(c => c == "s" ? ((heaps & 1) != 0 ? 4 : 2) : c == "g" ? ((heaps & 2) != 0 ? 4 : 2) : c == "b" ? ((heaps & 4) != 0 ? 4 : 2)
                : c[0] == '#' ? (rows[Convert.ToInt32(c.Substring(1), 16)] < 65536 ? 2 : 4)
                : Coded.ContainsKey(c) ? (Coded[c].Skip(1).Max(x => rows[x]) < 1 << (16 - Coded[c][0]) ? 2 : 4) : int.Parse(c)).ToArray();
            width[t] = cols[t].Sum(); at[t] = q; q += rows[t] * width[t];
        }
        int shim = Find(1, 1, "UnityNamedPipe");
        // Native calls -> UnityShim.cs
        foreach (string call in new[] { "PerlinNoise", "PropertyToID" }) Set(0x0A, Find(0x0A, 1, call), 0, shim << 3 | 1);
        // Stack<T> -> the shim, which forwards it to where Windows' .NET has it
        Set(1, Find(1, 1, "Stack`1"), 0, Get(1, shim, 0));
        // CommunalTalents.NodeBountyPct -> return CommunalFeed._fetchedAt, a static number set for each talent level
        int field = Member("CommunalFeed", "_fetchedAt", 4, 4), getter = Member("CommunalTalents", "get_NodeBountyPct", 5, 6), body = file(Get(6, getter, 0));
        Set(4, field, 0, Get(4, field, 0) & ~7 | 6);
        if ((d[body] & 3) != 2 || d[body] >> 2 < 6) throw new Exception("CommunalTalents.NodeBountyPct changed: check MapSupply.cs");
        d[body + 1] = 0x7E; BitConverter.GetBytes(0x04000000 | field).CopyTo(d, body + 2); for (int i = 6; i <= d[body] >> 2; i++) d[body + i] = 0x2A;
        File.WriteAllBytes(dll, d);
    }
}
