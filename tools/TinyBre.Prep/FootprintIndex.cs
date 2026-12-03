namespace TinyBre.Prep;

/// <summary>Coarse grid index over building footprints for fast point-in-footprint tests.</summary>
public sealed class FootprintIndex
{
    const double Cell = 50;
    readonly Dictionary<(int, int), List<List<P2>>> _grid = [];

    public FootprintIndex(IEnumerable<List<P2>> footprints)
    {
        foreach (var f in footprints)
        {
            if (f.Count < 3) continue;
            int x0 = (int)Math.Floor(f.Min(p => p.X) / Cell), x1 = (int)Math.Floor(f.Max(p => p.X) / Cell);
            int y0 = (int)Math.Floor(f.Min(p => p.Y) / Cell), y1 = (int)Math.Floor(f.Max(p => p.Y) / Cell);
            for (var x = x0; x <= x1; x++)
                for (var y = y0; y <= y1; y++)
                {
                    if (!_grid.TryGetValue((x, y), out var list)) _grid[(x, y)] = list = [];
                    list.Add(f);
                }
        }
    }

    public bool Covers(P2 p) =>
        _grid.TryGetValue(((int)Math.Floor(p.X / Cell), (int)Math.Floor(p.Y / Cell)), out var list)
        && list.Any(f => Geometry.PointInRing(p, f));
}
