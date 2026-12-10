// Grid index over building footprints for fast point-in-footprint tests.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

namespace TinyBre.Prep;

/// <summary>Coarse grid index over building footprints for fast point-in-footprint tests.</summary>
public sealed class FootprintIndex {
   const double Cell = 50;
   readonly Dictionary<(int, int), List<List<P2>>> m_grid = [];

   /// <summary>Indexes the given footprints; rings with fewer than three points are skipped.</summary>
   /// <param name="footprints">Footprint rings in local metres, start point not repeated.</param>
   public FootprintIndex(IEnumerable<List<P2>> footprints) {
      foreach (var f in footprints) {
         if (f.Count < 3) continue;
         int x0 = (int)Math.Floor(f.Min(p => p.X) / Cell), x1 = (int)Math.Floor(f.Max(p => p.X) / Cell);
         int y0 = (int)Math.Floor(f.Min(p => p.Y) / Cell), y1 = (int)Math.Floor(f.Max(p => p.Y) / Cell);
         for (var x = x0; x <= x1; x++) {
            for (var y = y0; y <= y1; y++) {
               if (!m_grid.TryGetValue((x, y), out var list)) m_grid[(x, y)] = list = [];
               list.Add(f);
            }
         }
      }
   }

   /// <summary>Whether the point lies inside any of the footprints.</summary>
   public bool Covers(P2 p) =>
      m_grid.TryGetValue(((int)Math.Floor(p.X / Cell), (int)Math.Floor(p.Y / Cell)), out var list)
      && list.Any(f => Geometry.PointInRing(p, f));

   /// <summary>
   /// Share (0…1) of a polygon's area that lies inside indexed footprints, estimated on a
   /// sample grid (~100 samples). Robust for courtyard blocks, whose centroid lies in the yard.
   /// </summary>
   public double CoveredShare(List<P2> ring) {
      double x0 = ring.Min(p => p.X), x1 = ring.Max(p => p.X), y0 = ring.Min(p => p.Y), y1 = ring.Max(p => p.Y);
      var step = Math.Max(1.0, Math.Sqrt((x1 - x0) * (y1 - y0) / 100));
      int inside = 0, covered = 0;
      for (var x = x0 + step / 2; x < x1; x += step) {
         for (var y = y0 + step / 2; y < y1; y += step) {
            var p = new P2(x, y);
            if (!Geometry.PointInRing(p, ring)) continue;
            inside++;
            if (Covers(p)) covered++;
         }
      }
      if (inside == 0) { // tiny or sliver polygon: fall back to its vertex average
         return Covers(new P2(ring.Average(p => p.X), ring.Average(p => p.Y))) ? 1 : 0;
      }
      return (double)covered / inside;
   }
}
