// 2D geometry helpers: bounding boxes, ring area and orientation, point-in-polygon, clipping and
// triangulation.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

namespace TinyBre.Prep;

/// <summary>A 2D point in local metres.</summary>
/// <param name="X">Metres east of the origin.</param>
/// <param name="Y">Metres north of the origin.</param>
public readonly record struct P2(double X, double Y);

/// <summary>2D geometry helpers for the data preparation.</summary>
public static class Geometry {
   /// <summary>An axis-aligned box in local metres.</summary>
   /// <param name="MinX">West edge.</param>
   /// <param name="MinY">South edge.</param>
   /// <param name="MaxX">East edge.</param>
   /// <param name="MaxY">North edge.</param>
   public record Box(double MinX, double MinY, double MaxX, double MaxY) {
      /// <summary>Whether the point lies inside the box or on its edge.</summary>
      public bool Contains(P2 p) => p.X >= MinX && p.X <= MaxX && p.Y >= MinY && p.Y <= MaxY;
      /// <summary>Whether the bounding box of the points overlaps this box.</summary>
      public bool Intersects(IEnumerable<P2> pts) {
         double x0 = double.MaxValue, y0 = double.MaxValue, x1 = double.MinValue, y1 = double.MinValue;
         foreach (var p in pts) { x0 = Math.Min(x0, p.X); y0 = Math.Min(y0, p.Y); x1 = Math.Max(x1, p.X); y1 = Math.Max(y1, p.Y); }
         return x1 >= MinX && x0 <= MaxX && y1 >= MinY && y0 <= MaxY;
      }
   }

   /// <summary>Sutherland–Hodgman: clip a polygon (start point not repeated) against an axis-aligned box.</summary>
   public static List<P2> ClipPolygon(List<P2> poly, Box b) {
      var output = poly;
      foreach (var edge in new Func<P2, bool>[] { p => p.X >= b.MinX, p => p.X <= b.MaxX, p => p.Y >= b.MinY, p => p.Y <= b.MaxY }) {
         if (output.Count == 0) break;
         var input = output;
         output = new List<P2>(input.Count + 4);
         for (var i = 0; i < input.Count; i++) {
            var cur = input[i];
            var prev = input[(i + input.Count - 1) % input.Count];
            var curIn = edge(cur); var prevIn = edge(prev);
            if (curIn) {
               if (!prevIn) output.Add(Intersect(prev, cur, b, edge));
               output.Add(cur);
            } else if (prevIn) {
               output.Add(Intersect(prev, cur, b, edge));
            }
         }
      }
      return output;
   }

   static P2 Intersect(P2 a, P2 c, Box b, Func<P2, bool> inside) {
      // Bisection is robust enough here and independent of which edge is being tested
      P2 lo = inside(a) ? a : c, hi = inside(a) ? c : a;
      for (var i = 0; i < 40; i++) {
         var mid = new P2((lo.X + hi.X) / 2, (lo.Y + hi.Y) / 2);
         if (inside(mid)) lo = mid; else hi = mid;
      }
      return lo;
   }

   /// <summary>Clip a polyline against the box; may return several pieces.</summary>
   public static List<List<P2>> ClipLine(List<P2> line, Box b) {
      var result = new List<List<P2>>();
      List<P2>? cur = null;
      for (var i = 0; i < line.Count - 1; i++) {
         var seg = ClipSegment(line[i], line[i + 1], b);
         if (seg is null) { cur = null; continue; }
         if (cur is null || cur[^1] != seg.Value.A) { cur = [seg.Value.A]; result.Add(cur); }
         cur.Add(seg.Value.B);
      }
      return result.Where(l => l.Count >= 2).ToList();
   }

   // Liang–Barsky
   static (P2 A, P2 B)? ClipSegment(P2 p0, P2 p1, Box b) {
      double t0 = 0, t1 = 1, dx = p1.X - p0.X, dy = p1.Y - p0.Y;
      foreach (var (p, q) in new[] { (-dx, p0.X - b.MinX), (dx, b.MaxX - p0.X), (-dy, p0.Y - b.MinY), (dy, b.MaxY - p0.Y) }) {
         if (p == 0) { if (q < 0) return null; continue; }
         var r = q / p;
         if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
      }
      var a = t0 == 0 ? p0 : new P2(p0.X + t0 * dx, p0.Y + t0 * dy);
      var c = t1 == 1 ? p1 : new P2(p0.X + t1 * dx, p0.Y + t1 * dy);
      return (a, c);
   }

   /// <summary>Shoelace area; positive for counter-clockwise rings.</summary>
   public static double SignedArea(IReadOnlyList<P2> ring) {
      double s = 0;
      for (int i = 0, j = ring.Count - 1; i < ring.Count; j = i++) {
         s += (ring[j].X - ring[i].X) * (ring[j].Y + ring[i].Y);
      }
      return s / 2;
   }

   /// <summary>Even-odd point-in-polygon test; the result for points on the boundary is arbitrary.</summary>
   /// <param name="p">The point to test.</param>
   /// <param name="ring">Polygon ring, start point not repeated.</param>
   public static bool PointInRing(P2 p, IReadOnlyList<P2> ring) {
      var inside = false;
      for (int i = 0, j = ring.Count - 1; i < ring.Count; j = i++) {
         if ((ring[i].Y > p.Y) != (ring[j].Y > p.Y) &&
            p.X < (ring[j].X - ring[i].X) * (p.Y - ring[i].Y) / (ring[j].Y - ring[i].Y) + ring[i].X) {
            inside = !inside;
         }
      }
      return inside;
   }

   /// <summary>
   /// Ear clipping for simple 2D polygons. Returns index triangles (CCW).
   /// Good enough for LoD2 roof and wall surfaces, which are nearly always simple polygons.
   /// </summary>
   public static List<int> Triangulate(IReadOnlyList<P2> pts) {
      var tris = new List<int>();
      var n = pts.Count;
      if (n < 3) return tris;
      var idx = Enumerable.Range(0, n).ToList();
      if (SignedArea(pts) < 0) idx.Reverse(); // normalise to counter-clockwise (SignedArea > 0 means CCW)

      // Drop duplicate and collinear vertices (LoD2 walls often have extra points along an edge):
      // they are never ears, and too many of them stall the ear clipping, which then falls back
      // to a fan that can contain back-facing triangles.
      for (var changed = true; changed && idx.Count > 3;) {
         changed = false;
         for (var i = 0; i < idx.Count && idx.Count > 3; i++) {
            P2 a = pts[idx[(i + idx.Count - 1) % idx.Count]], b = pts[idx[i]], c = pts[idx[(i + 1) % idx.Count]];
            var ab = Math.Sqrt((b.X - a.X) * (b.X - a.X) + (b.Y - a.Y) * (b.Y - a.Y));
            var bc = Math.Sqrt((c.X - b.X) * (c.X - b.X) + (c.Y - b.Y) * (c.Y - b.Y));
            if (ab < 1e-6 || bc < 1e-6 || Math.Abs(Cross(a, b, c)) <= 1e-4 * ab * bc) {
               idx.RemoveAt(i--);
               changed = true;
            }
         }
      }

      var guard = 0;
      while (idx.Count > 3 && guard++ < 10000) {
         var found = false;
         for (var i = 0; i < idx.Count; i++) {
            int a = idx[(i + idx.Count - 1) % idx.Count], b = idx[i], c = idx[(i + 1) % idx.Count];
            if (Cross(pts[a], pts[b], pts[c]) <= 1e-12) continue; // reflex or degenerate
            var ear = true;
            foreach (var k in idx) {
               if (k == a || k == b || k == c) continue;
               if (InTriangle(pts[k], pts[a], pts[b], pts[c])) { ear = false; break; }
            }
            if (!ear) continue;
            tris.AddRange([a, b, c]);
            idx.RemoveAt(i);
            found = true;
            break;
         }
         if (!found) break; // degenerate polygon: fan-triangulate the rest
      }
      if (idx.Count >= 3) {
         for (var i = 1; i < idx.Count - 1; i++) tris.AddRange([idx[0], idx[i], idx[i + 1]]);
      }
      return tris;
   }

   static double Cross(P2 a, P2 b, P2 c) => (b.X - a.X) * (c.Y - a.Y) - (b.Y - a.Y) * (c.X - a.X);

   static bool InTriangle(P2 p, P2 a, P2 b, P2 c) =>
      Cross(a, b, p) > 0 && Cross(b, c, p) > 0 && Cross(c, a, p) > 0;
}
