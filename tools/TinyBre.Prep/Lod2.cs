// Converts the Bremen LoD2 CityGML buildings in the model area into a compact indexed mesh
// (buildings.bin/.json).
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

using System.Text;
using System.Xml;

namespace TinyBre.Prep;

/// <summary>
/// Turns the LoD2 CityGML buildings of the State of Bremen that lie in the model area into one
/// compact indexed mesh for the frontend.
/// </summary>
public static partial class Lod2 {
   /// <summary>The state-wide LoD2 archive (about 400 MB); only the needed tiles are read from it.</summary>
   public const string Url = "https://gdi2.geo.bremen.de/inspire/download/LoD/data/LOD2_CITYGML_HB.zip";

   /// <summary>Tile names (2 km grid, UTM km of the south-west corner) intersecting the model extent.</summary>
   public static IEnumerable<(int E, int N)> TilesForArea() {
      var corners = new[] { (Area.Box.MinX, Area.Box.MinY), (Area.Box.MaxX, Area.Box.MaxY), (Area.Box.MinX, Area.Box.MaxY), (Area.Box.MaxX, Area.Box.MinY) }
         .Select(c => { var (lat, lon) = TinyBre.Server.Geo.LocalProjection.ToWgs84(c.Item1, c.Item2); return Utm.FromWgs84(lat, lon); }).ToList();
      int e0 = (int)Math.Floor(corners.Min(c => c.E) / 2000) * 2, e1 = (int)Math.Floor(corners.Max(c => c.E) / 2000) * 2;
      int n0 = (int)Math.Floor(corners.Min(c => c.N) / 2000) * 2, n1 = (int)Math.Floor(corners.Max(c => c.N) / 2000) * 2;
      for (var e = e0; e <= e1; e += 2) {
         for (var n = n0; n <= n1; n += 2) {
            yield return (e, n);
         }
      }
   }

   /// <summary>Downloads the required tiles (cached) and returns their paths.</summary>
   public static async Task<List<string>> FetchTilesAsync(HttpClient http, string cache) {
      var dir = Directory.CreateDirectory(Path.Combine(cache, "lod2")).FullName;
      var wanted = TilesForArea().Select(t => $"LoD2_32_{t.E}_{t.N}_2_HB.gml").ToHashSet();
      var paths = new List<string>();
      RemoteZip? zip = null;
      foreach (var name in wanted.Order()) {
         var path = Path.Combine(dir, name);
         if (!File.Exists(path)) {
            if (zip is null) { zip = new RemoteZip(http, Url); await zip.OpenAsync(); }
            var entry = zip.Entries.FirstOrDefault(e => e.Name.EndsWith("/" + name));
            if (entry is null) { Console.WriteLine($"  {name}: not in archive (outside Bremen)"); continue; }
            Console.WriteLine($"  {name}: downloading {entry.CompressedSize / 1e6:F1} MB …");
            await File.WriteAllBytesAsync(path, await zip.ReadEntryAsync(entry));
         }
         paths.Add(path);
      }
      return paths;
   }

   /// <summary>Summary of a <see cref="Build"/> run.</summary>
   /// <param name="VertexCount">Vertices written to buildings.bin.</param>
   /// <param name="IndexCount">Triangle indices written to buildings.bin.</param>
   /// <param name="Buildings">Number of buildings converted.</param>
   /// <param name="Footprints">Ground footprints of the buildings, used to skip OSM buildings that LoD2 already covers.</param>
   public record Result(int VertexCount, int IndexCount, int Buildings, List<List<P2>> Footprints);

   /// <summary>
   /// Colour categories for the frontend, by index. Each vertex stores <c>index · 2 + roof</c>,
   /// where roof is 1 for roof surfaces.
   /// </summary>
   public static readonly string[] Categories = ["residential", "small", "work", "public", "transport", "unknown"];

   static int Category(string? function) {
      if (function is null) return 5;
      if (function.StartsWith("51009_")) return 1;                  // canopies, carports
      var code = int.TryParse(function.Split('_').Last(), out var c) ? c : 9998;
      return code switch {
         1312 or 1313 or 2463 or 2523 => 1,                       // garden shed, arbour, garage, transformer
         >= 1000 and < 2000 => 0,
         >= 2700 and < 2800 => 4,                                  // transport buildings (incl. aviation)
         >= 2000 and < 3000 => 2,
         >= 3000 and < 4000 => 3,
         _ => 5,
      };
   }

   /// <summary>
   /// Converts all LoD2 buildings in the model extent into one compact indexed mesh.
   /// buildings.bin layout: Int16[3·V] (x,y,h in 0.1 m) | Uint8[V] (category·2 + roof) | pad | Uint32[I]
   /// </summary>
   public static Result Build(IEnumerable<string> files, string outDir) {
      var pos = new List<short>();
      var kinds = new List<byte>();
      var idx = new List<uint>();
      var footprints = new List<List<P2>>();
      var count = 0;
      var seen = new HashSet<string>();

      foreach (var file in files) {
         using var r = XmlReader.Create(file, new XmlReaderSettings { IgnoreWhitespace = true });
         string? id = null, function = null, surface = null;
         var interior = false;
         var polys = new List<(bool Roof, bool Ground, List<(double E, double N, double Z)> Pts)>();

         while (r.Read()) {
            if (r.NodeType == XmlNodeType.EndElement) {
               if (r.LocalName == "Building" && id is not null) {
                  if (seen.Add(id) && Emit(polys, Category(function), function, pos, kinds, idx, footprints)) count++;
                  id = null; function = null; polys.Clear();
               } else if (r.LocalName is "RoofSurface" or "WallSurface" or "GroundSurface" or "ClosureSurface") {
                  surface = null;
               } else if (r.LocalName == "interior") {
                  interior = false;
               }
               continue;
            }
            if (r.NodeType != XmlNodeType.Element) continue;
            switch (r.LocalName) {
               case "Building": id = r.GetAttribute("gml:id") ?? Guid.NewGuid().ToString(); break;
               case "function" when id is not null: function = r.ReadElementContentAsString(); break;
               case "RoofSurface" or "WallSurface" or "GroundSurface" or "ClosureSurface": surface = r.LocalName; break;
               case "interior": if (!r.IsEmptyElement) interior = true; break;
               case "posList" when surface is not null && !interior && surface != "ClosureSurface":
                  var nums = r.ReadElementContentAsString().Split((char[])[' ', '\n', '\r', '\t'], StringSplitOptions.RemoveEmptyEntries)
                     .Select(s => double.Parse(s, System.Globalization.CultureInfo.InvariantCulture)).ToArray();
                  var pts = new List<(double, double, double)>(nums.Length / 3);
                  for (var i = 0; i + 2 < nums.Length; i += 3) pts.Add((nums[i], nums[i + 1], nums[i + 2]));
                  if (pts.Count > 3 && pts[0] == pts[^1]) pts.RemoveAt(pts.Count - 1);
                  if (pts.Count >= 3) polys.Add((surface == "RoofSurface", surface == "GroundSurface", pts));
                  break;
            }
         }
      }

      var vCount = kinds.Count;
      using (var fs = File.Create(Path.Combine(outDir, "buildings.bin")))
      using (var bw = new BinaryWriter(fs)) {
         foreach (var s in pos) bw.Write(s);
         foreach (var k in kinds) bw.Write(k);
         while (fs.Position % 4 != 0) bw.Write((byte)0);
         foreach (var i in idx) bw.Write(i);
      }
      File.WriteAllText(Path.Combine(outDir, "buildings.json"), System.Text.Json.JsonSerializer.Serialize(new {
         source = "LoD2 Land Bremen, Landesamt GeoInformation Bremen",
         scale = 0.1,
         vertexCount = vCount,
         indexCount = idx.Count,
         buildings = count,
         categories = Categories,
      }));
      return new Result(vCount, idx.Count, count, footprints);
   }

   const double MaxOverhang = 30; // metres a building may reach beyond the model extent

   static bool Emit(List<(bool Roof, bool Ground, List<(double E, double N, double Z)> Pts)> polys, int cat, string? function,
      List<short> pos, List<byte> kinds, List<uint> idx, List<List<P2>> footprints) {
      if (polys.Count == 0) return false;
      var ground = polys.Where(p => p.Ground).SelectMany(p => p.Pts).ToList();
      var baseZ = (ground.Count > 0 ? ground : polys.SelectMany(p => p.Pts)).Min(p => p.Z);

      // Keep only buildings whose centroid lies inside the model extent and that do not reach far
      // beyond it (long structures such as the A 281 deck would hang over the diorama edge)
      var all = polys.SelectMany(p => p.Pts).Select(p => Area.FromUtm(p.E, p.N)).ToList();
      var c = new P2(all.Average(p => p.X), all.Average(p => p.Y));
      var b = Area.Box;
      if (!b.Contains(c)) return false;
      var overhang = all.Max(p => Math.Max(Math.Max(b.MinX - p.X, p.X - b.MaxX), Math.Max(b.MinY - p.Y, p.Y - b.MaxY)));
      if (overhang > MaxOverhang) return false;
      var span = Math.Max(all.Max(p => p.X) - all.Min(p => p.X), all.Max(p => p.Y) - all.Min(p => p.Y));
      var height = polys.SelectMany(p => p.Pts).Max(p => p.Z) - baseZ;
      // Traffic structures (51001_*: bridge decks, viaducts) and other large flat decks without a
      // building function are not buildings; bridges are drawn from OSM instead
      if (function?.StartsWith("51001_") == true) return false;
      if (cat == 5 && span > 200 && height < 4) return false;

      var ground2d = polys.Where(p => p.Ground).Select(g => g.Pts.Select(p => Area.FromUtm(p.E, p.N)).ToList()).ToList();
      footprints.AddRange(ground2d);

      foreach (var poly in polys.Where(p => !p.Ground)) {
         var local = poly.Pts.Select(p => { var l = Area.FromUtm(p.E, p.N); return (l.X, l.Y, H: p.Z - baseZ); }).ToList();

         // Newell normal → project onto the plane with the largest extent
         double nx = 0, ny = 0, nz = 0;
         for (int i = 0, j = local.Count - 1; i < local.Count; j = i++) {
            nx += (local[j].Y - local[i].Y) * (local[j].H + local[i].H);
            ny += (local[j].H - local[i].H) * (local[j].X + local[i].X);
            nz += (local[j].X - local[i].X) * (local[j].Y + local[i].Y);
         }
         var ax = Math.Abs(nx); var ay = Math.Abs(ny); var az = Math.Abs(nz);
         var proj = az >= ax && az >= ay ? local.Select(p => new P2(p.X, p.Y))
                  : ax >= ay ? local.Select(p => new P2(p.Y, p.H))
                  : local.Select(p => new P2(p.X, p.H));
         var tris = Geometry.Triangulate(proj.ToList());
         if (tris.Count == 0) continue;

         // Outward normal: the LoD2 buildings are closed solids whose rings run counter-clockwise
         // seen from outside, so the Newell normal of the original vertex order already points
         // out (checked: 99.4 % agreement wherever a footprint probe gives a clear answer).
         // Guessing it instead fails for walls inside the footprint, e.g. between a high and a
         // low building part, which then got back-face culled. Roofs are only kept facing up.
         if (poly.Roof && nz < 0) { nx = -nx; ny = -ny; nz = -nz; } // nz = vertical component

         // Triangulate returns triangles that are CCW in the projection plane.
         // What that means in 3D depends on which plane we projected onto.
         var projSign = az >= ax && az >= ay ? Math.Sign(nz) : ax >= ay ? Math.Sign(nx) : -Math.Sign(ny);
         var start = (uint)kinds.Count;
         foreach (var p in local) {
            pos.Add(Q(p.X)); pos.Add(Q(p.Y)); pos.Add(Q(p.H));
            kinds.Add((byte)(cat * 2 + (poly.Roof ? 1 : 0)));
         }
         for (var i = 0; i < tris.Count; i += 3) {
            idx.Add(start + (uint)tris[i]);
            if (projSign >= 0) { idx.Add(start + (uint)tris[i + 1]); idx.Add(start + (uint)tris[i + 2]); } else { idx.Add(start + (uint)tris[i + 2]); idx.Add(start + (uint)tris[i + 1]); }
         }
      }
      return true;
   }

   static short Q(double v) => (short)Math.Clamp(Math.Round(v * 10), short.MinValue, short.MaxValue);

   /// <summary>
   /// Diagnostic for the <c>lod2-inspect</c> command: prints the tiles of the model area and the
   /// most frequent XML elements and building functions of the first tile.
   /// </summary>
   public static async Task InspectAsync(HttpClient http, string cache) {
      Console.WriteLine("Tiles: " + string.Join(", ", TilesForArea()));
      var paths = await FetchTilesAsync(http, cache);
      var funcs = new Dictionary<string, int>();
      var elems = new Dictionary<string, int>();
      foreach (var p in paths.Take(1)) {
         using var r = XmlReader.Create(p, new XmlReaderSettings { IgnoreWhitespace = true });
         while (r.Read()) {
            if (r.NodeType != XmlNodeType.Element) continue;
            elems[r.Name] = elems.GetValueOrDefault(r.Name) + 1;
            if (r.LocalName == "function") { var f = r.ReadElementContentAsString(); funcs[f] = funcs.GetValueOrDefault(f) + 1; }
         }
      }
      Console.WriteLine("Elements: " + string.Join(", ", elems.OrderByDescending(x => x.Value).Take(40).Select(x => $"{x.Key}={x.Value}")));
      Console.WriteLine("Functions: " + string.Join(", ", funcs.OrderByDescending(x => x.Value).Take(40).Select(x => $"{x.Key}={x.Value}")));
   }
}
