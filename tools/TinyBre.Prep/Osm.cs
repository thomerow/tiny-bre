// Fetches the OpenStreetMap features via Overpass, classifies and clips them and writes
// airport.json.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace TinyBre.Prep;

/// <summary>
/// Fetches all OSM features relevant for the comic ground via Overpass, classifies them,
/// assembles multipolygons, clips them to the model extent and writes airport.json.
/// </summary>
public static class Osm {
   /// <summary>A classified area, clipped to the model extent.</summary>
   /// <param name="Kind">Ground class used for colour and layer in the frontend, e.g. <c>"apron"</c>.</param>
   /// <param name="Rings">Outer and inner rings in local metres.</param>
   /// <param name="Tags">The OSM tags.</param>
   public record AreaFeature(string Kind, List<List<P2>> Rings, Dictionary<string, string> Tags);

   /// <summary>A classified line (road, runway, railway, waterway …), clipped to the model extent.</summary>
   /// <param name="Kind">Line class used for style and width in the frontend, e.g. <c>"taxiway"</c>.</param>
   /// <param name="Width">Width in metres, from the tags or a default per class.</param>
   /// <param name="Pts">Polyline in local metres.</param>
   /// <param name="Tags">The OSM tags.</param>
   public record LineFeature(string Kind, double Width, List<P2> Pts, Dictionary<string, string> Tags);

   /// <summary>A classified point feature such as a stand, airfield light, tree or mast.</summary>
   /// <param name="Kind">Point class, e.g. <c>"stand"</c> or <c>"navaid"</c>.</param>
   /// <param name="P">Position in local metres.</param>
   /// <param name="Tags">The OSM tags.</param>
   public record PointFeature(string Kind, P2 P, Dictionary<string, string> Tags);

   /// <summary>An OSM building footprint, clipped to the model extent.</summary>
   /// <param name="Ring">Footprint in local metres.</param>
   /// <param name="Height">Height in metres from <c>height</c> or <c>building:levels</c>, else a default per building type.</param>
   /// <param name="Kind">Value of the <c>building</c> tag.</param>
   /// <param name="Tags">The OSM tags.</param>
   public record BuildingFeature(List<P2> Ring, double Height, string Kind, Dictionary<string, string> Tags);

   /// <summary>
   /// Downloads all relevant features of the model area from Overpass into
   /// <c>overpass.json</c> in the cache directory, unless it is already there.
   /// </summary>
   /// <param name="http">Client with an identifying User-Agent.</param>
   /// <param name="cache">Cache directory.</param>
   /// <param name="refresh">Query Overpass again even if a cached download exists.</param>
   /// <returns>Path of the downloaded JSON.</returns>
   /// <exception cref="HttpRequestException">Overpass answered with an error status.</exception>

   public static async Task<string> FetchAsync(HttpClient http, string cache, bool refresh) {
      var path = Path.Combine(cache, "overpass.json");
      if (File.Exists(path) && !refresh) return path;

      var (s, w, n, e) = Area.LatLonBox();
      var bbox = string.Create(CultureInfo.InvariantCulture, $"{s:F6},{w:F6},{n:F6},{e:F6}");
      var query = $"""
         [out:json][timeout:180][bbox:{bbox}];
         (
         nwr["aeroway"];
         nwr["area:aeroway"];
         nwr["landuse"];
         nwr["natural"];
         nwr["leisure"];
         nwr["water"];
         way["waterway"];
         way["highway"];
         way["railway"];
         nwr["amenity"="parking"];
         nwr["building"];
         way["man_made"="bridge"];
         node["man_made"~"^(mast|tower|water_tower)$"];
         );
         out geom qt;
         """;
      Console.WriteLine("Querying Overpass …");
      using var resp = await http.PostAsync("https://overpass-api.de/api/interpreter",
         new FormUrlEncodedContent([new("data", query)]));
      resp.EnsureSuccessStatusCode();
      await File.WriteAllBytesAsync(path, await resp.Content.ReadAsByteArrayAsync());
      return path;
   }

   /// <summary>
   /// Reads an Overpass JSON download, classifies the elements into areas, lines, points and
   /// buildings, assembles multipolygons and clips everything to the model extent.
   /// </summary>
   /// <param name="path">Path of the Overpass JSON.</param>
   public static (List<AreaFeature> Areas, List<LineFeature> Lines, List<PointFeature> Points, List<BuildingFeature> Buildings) Parse(string path) {
      var areas = new List<AreaFeature>();
      var lines = new List<LineFeature>();
      var points = new List<PointFeature>();
      var buildings = new List<BuildingFeature>();
      var box = Area.Box;

      using var doc = JsonDocument.Parse(File.ReadAllBytes(path));
      foreach (var el in doc.RootElement.GetProperty("elements").EnumerateArray()) {
         var type = el.GetProperty("type").GetString();
         var tags = el.TryGetProperty("tags", out var t)
            ? t.EnumerateObject().ToDictionary(p => p.Name, p => p.Value.GetString() ?? "")
            : [];

         if (type == "node") {
            var p = Area.FromLatLon(el.GetProperty("lat").GetDouble(), el.GetProperty("lon").GetDouble());
            var pk = PointKind(tags);
            if (pk is not null && box.Contains(p)) points.Add(new PointFeature(pk, p, tags));
            continue;
         }

         List<List<P2>> rings;
         List<P2>? open = null;
         if (type == "way") {
            var pts = Geom(el.GetProperty("geometry"));
            if (pts.Count < 2) continue;
            var closed = pts.Count >= 4 && pts[0] == pts[^1];
            if (closed) { pts.RemoveAt(pts.Count - 1); rings = [pts]; } else { rings = []; open = pts; }
         } else if (type == "relation") {
            if (tags.GetValueOrDefault("type") is not ("multipolygon" or "boundary")) continue;
            rings = AssembleRings(el);
            if (rings.Count == 0) continue;
         } else {
            continue;
         }

         // OSM buildings – only used as a fallback outside LoD2 coverage
         if (tags.ContainsKey("building") && rings.Count > 0) {
            var ring = rings.OrderByDescending(r => Math.Abs(Geometry.SignedArea(r))).First();
            if (!box.Intersects(ring)) continue;
            var clipped = Geometry.ClipPolygon(ring, box);
            if (clipped.Count >= 3) buildings.Add(new BuildingFeature(clipped, BuildingHeight(tags), tags["building"], tags));
            continue;
         }

         // Areas
         var ak = AreaKind(tags, rings.Count > 0);
         if (ak is not null && rings.Count > 0) {
            var clippedRings = rings.Where(r => box.Intersects(r)).Select(r => Geometry.ClipPolygon(r, box)).Where(r => r.Count >= 3).ToList();
            if (clippedRings.Count > 0) areas.Add(new AreaFeature(ak, clippedRings, tags));
         }

         // Lines (open ways, plus closed roads/taxiways without area=yes)
         var lk = LineKind(tags);
         if (lk is not null && (open is not null || (type == "way" && tags.GetValueOrDefault("area") != "yes"))) {
            var pts = open ?? [.. rings[0], rings[0][0]];
            foreach (var part in Geometry.ClipLine(pts, box)) {
               lines.Add(new LineFeature(lk.Value.Kind, LineWidth(tags, lk.Value.Kind, lk.Value.Width), part, tags));
            }
         }
      }
      lines = DropCoveredWaterLines(lines, areas);
      return (areas, lines, points, buildings);
   }

   /// <summary>
   /// River and canal centre lines are left out where OSM maps the water itself as areas: a line
   /// of guessed width would paint over the real banks (and over bridges spanning the real river).
   /// </summary>
   static List<LineFeature> DropCoveredWaterLines(List<LineFeature> lines, List<AreaFeature> areas) {
      // even-odd over all rings: works for holes and for multipolygons with several outer rings
      var water = areas.Where(a => a.Kind == "water").Select(a => (Box: BoundsOf(a.Rings.SelectMany(r => r).ToList()), a.Rings)).ToList();
      bool InWater(P2 p) => water.Any(w => p.X >= w.Box.MinX && p.X <= w.Box.MaxX && p.Y >= w.Box.MinY && p.Y <= w.Box.MaxY
         && w.Rings.Count(r => Geometry.PointInRing(p, r)) % 2 == 1);
      return lines.Where(l => {
         if (l.Kind is not ("river" or "canal")) return true;
         var samples = new List<P2>();
         for (var i = 0; i < l.Pts.Count - 1; i++) {
            for (var t = 0.0; t < 1; t += 0.25) {
               samples.Add(new P2(l.Pts[i].X + (l.Pts[i + 1].X - l.Pts[i].X) * t, l.Pts[i].Y + (l.Pts[i + 1].Y - l.Pts[i].Y) * t));
            }
         }
         return samples.Count(InWater) < samples.Count * 0.8;
      }).ToList();
   }

   static Geometry.Box BoundsOf(List<P2> ring) => new(ring.Min(p => p.X), ring.Min(p => p.Y), ring.Max(p => p.X), ring.Max(p => p.Y));

   static List<P2> Geom(JsonElement geometry) {
      var list = new List<P2>();
      foreach (var g in geometry.EnumerateArray()) {
         if (g.ValueKind == JsonValueKind.Object) list.Add(Area.FromLatLon(g.GetProperty("lat").GetDouble(), g.GetProperty("lon").GetDouble()));
      }
      return list;
   }

   /// <summary>Stitches the member ways of a multipolygon relation into closed rings (outer first).</summary>
   static List<List<P2>> AssembleRings(JsonElement rel) {
      var outer = new List<List<P2>>(); var inner = new List<List<P2>>();
      if (!rel.TryGetProperty("members", out var members)) return [];
      foreach (var m in members.EnumerateArray()) {
         if (m.GetProperty("type").GetString() != "way" || !m.TryGetProperty("geometry", out var g)) continue;
         var pts = Geom(g);
         if (pts.Count < 2) continue;
         (m.GetProperty("role").GetString() == "inner" ? inner : outer).Add(pts);
      }
      return [.. Stitch(outer), .. Stitch(inner)];
   }

   static List<List<P2>> Stitch(List<List<P2>> parts) {
      var rings = new List<List<P2>>();
      var pool = parts.Select(p => p.ToList()).ToList();
      static bool Near(P2 a, P2 b) => Math.Abs(a.X - b.X) < 0.01 && Math.Abs(a.Y - b.Y) < 0.01;
      while (pool.Count > 0) {
         var cur = pool[0]; pool.RemoveAt(0);
         var guard = 0;
         while (!Near(cur[0], cur[^1]) && guard++ < 10000) {
            var i = pool.FindIndex(p => Near(p[0], cur[^1]) || Near(p[^1], cur[^1]));
            if (i < 0) break;
            var next = pool[i]; pool.RemoveAt(i);
            if (!Near(next[0], cur[^1])) next.Reverse();
            cur.AddRange(next.Skip(1));
         }
         if (Near(cur[0], cur[^1]) && cur.Count >= 4) { cur.RemoveAt(cur.Count - 1); rings.Add(cur); }
      }
      return rings;
   }

   // ---------------- Classification ----------------

   static string? AreaKind(Dictionary<string, string> t, bool closed) {
      if (!closed) return null;
      string? v(string k) => t.GetValueOrDefault(k);

      if (v("area:aeroway") is { } aa) return aa switch { "runway" => "runway", "taxiway" or "taxilane" => "taxiway", "apron" => "apron", "stopway" => "runway", _ => null };
      switch (v("aeroway")) {
         case "aerodrome": return "aerodrome";
         case "apron": return "apron";
         case "helipad": return "helipad";
         case "runway" when v("area") == "yes": return "runway";
         case "taxiway" when v("area") == "yes": return "taxiway";
         case "grass": return "grass";
      }
      if (v("natural") == "water" || v("waterway") == "riverbank" || v("landuse") is "basin" or "reservoir") return "water";
      if (v("amenity") == "parking") return v("parking") is "multi-storey" ? null : "parking";
      switch (v("leisure")) {
         case "pitch": return "pitch";
         case "park" or "garden" or "golf_course" or "playground" or "dog_park": return "park";
         case "sports_centre" or "stadium" or "track": return "sports";
         case "swimming_pool": return "water";
      }
      switch (v("natural")) {
         case "wood" or "tree_row": return "forest";
         case "scrub" or "heath": return "scrub";
         case "grassland" or "wetland": return "grass";
         case "sand" or "beach": return "sand";
      }
      return v("landuse") switch {
         "forest" => "forest",
         "grass" or "meadow" or "village_green" or "recreation_ground" or "greenfield" => "grass",
         "farmland" or "farmyard" or "orchard" or "plant_nursery" => "farmland",
         "allotments" => "allotments",
         "cemetery" => "cemetery",
         "residential" => "residential",
         "commercial" or "retail" => "commercial",
         "industrial" or "railway" or "depot" or "port" => "industrial",
         "construction" or "brownfield" or "landfill" => "construction",
         "military" => "industrial",
         "religious" => "residential",
         _ => null,
      };
   }

   static (string Kind, double Width)? LineKind(Dictionary<string, string> t) {
      if (t.TryGetValue("aeroway", out var a)) {
         return a switch {
            "runway" => ("runway", 45),
            "taxiway" => ("taxiway", 23),
            "taxilane" => ("taxilane", 12),
            "stopway" => ("stopway", 45),
            "holding_position" => ("holding_position", 0),
            "parking_position" => ("stand_line", 0),
            _ => null,
         };
      }
      if (t.TryGetValue("highway", out var h)) {
         if (t.GetValueOrDefault("area") == "yes") return null;
         return h switch {
            "motorway" => ("motorway", 22),
            "motorway_link" or "trunk_link" => ("link", 8),
            "trunk" => ("trunk", 16),
            "primary" or "primary_link" => ("primary", 12),
            "secondary" or "secondary_link" => ("secondary", 10),
            "tertiary" or "tertiary_link" => ("tertiary", 9),
            "residential" or "unclassified" or "living_street" => ("residential", 7),
            "service" => ("service", t.GetValueOrDefault("service") is "parking_aisle" or "driveway" ? 4 : 5),
            "pedestrian" => ("pedestrian", 5),
            "footway" or "cycleway" or "path" or "steps" or "bridleway" => ("path", 2.5),
            "track" => ("track", 3),
            _ => null,
         };
      }
      if (t.TryGetValue("railway", out var r)) {
         return r switch {
            "rail" or "light_rail" => ("rail", 4),
            "tram" => ("tram", 3),
            _ => null,
         };
      }
      if (t.TryGetValue("waterway", out var w)) {
         return w switch {
            "river" => ("river", 15),
            "canal" => ("canal", 15),
            "stream" => ("stream", 4),
            "ditch" or "drain" => ("ditch", 2),
            _ => null,
         };
      }
      return null;
   }

   // Carriageway width per lane (m) and extra width (shoulders, gutters) for roads
   static readonly Dictionary<string, (double Lane, double Extra)> s_laneWidths = new() {
      ["motorway"] = (3.75, 3.0),   // incl. hard shoulder
      ["trunk"] = (3.5, 1.5),
      ["link"] = (3.75, 1.5),
      ["primary"] = (3.25, 1.0),
      ["secondary"] = (3.25, 1.0),
      ["tertiary"] = (3.0, 1.0),
      ["residential"] = (2.75, 0.5),
   };

   static double LineWidth(Dictionary<string, string> t, string kind, double fallback) {
      if (t.TryGetValue("width", out var w) && double.TryParse(w.Replace(" m", "").Replace(',', '.'), NumberStyles.Float, CultureInfo.InvariantCulture, out var v) && v > 0 && v < 200) {
         return v;
      }
      // Roads: from the lane count, so dual carriageways are not drawn as wide as the whole road
      if (s_laneWidths.TryGetValue(kind, out var lw)) {
         var oneway = t.GetValueOrDefault("oneway") is "yes" or "1" or "-1" || kind is "motorway" or "link";
         var lanes = t.TryGetValue("lanes", out var l) && int.TryParse(l.Split(';')[0], out var n) && n is > 0 and < 12
            ? n
            : kind == "link" ? 1 : oneway && kind != "motorway" ? 1 : 2;
         return lanes * lw.Lane + lw.Extra;
      }
      return fallback;
   }

   static string? PointKind(Dictionary<string, string> t) {
      if (t.GetValueOrDefault("aeroway") is { } a) {
         return a switch {
            "parking_position" => "stand",
            "gate" => "gate",
            "windsock" => "windsock",
            "holding_position" => "holding_position",
            "navigationaid" => "navaid",
            "helipad" => "helipad",
            _ => null,
         };
      }
      if (t.GetValueOrDefault("natural") == "tree") return "tree";
      if (t.GetValueOrDefault("man_made") is "mast" or "tower" or "water_tower") return "tower";
      return null;
   }

   static double BuildingHeight(Dictionary<string, string> t) {
      if (t.TryGetValue("height", out var h) && double.TryParse(h.Replace(" m", "").Replace(',', '.'), NumberStyles.Float, CultureInfo.InvariantCulture, out var hv)) return hv;
      if (t.TryGetValue("building:levels", out var l) && double.TryParse(l, NumberStyles.Float, CultureInfo.InvariantCulture, out var lv)) return lv * 3 + 1.5;
      return t["building"] switch {
         "garage" or "garages" or "shed" or "carport" or "roof" or "hut" => 3,
         "hangar" => 16,
         "industrial" or "warehouse" or "commercial" or "retail" => 9,
         "apartments" => 13,
         _ => 7.5,
      };
   }

   // ---------------- Output ----------------

   /// <summary>
   /// Writes <c>airport.json</c> for the frontend: coordinates rounded to 0.1 m and flattened,
   /// only the tags the frontend uses.
   /// </summary>
   /// <param name="outDir">Output directory (<c>wwwroot/data</c>).</param>
   /// <param name="areas">Areas to write.</param>
   /// <param name="lines">Lines to write.</param>
   /// <param name="points">Points to write.</param>
   /// <param name="buildings">OSM buildings to write; only those not covered by LoD2.</param>
   public static void Write(string outDir, List<AreaFeature> areas, List<LineFeature> lines, List<PointFeature> points, List<BuildingFeature> buildings) {
      static double R(double v) => Math.Round(v, 1);
      static JsonArray Flat(IEnumerable<P2> pts) {
         var a = new JsonArray();
         foreach (var p in pts) { a.Add(R(p.X)); a.Add(R(p.Y)); }
         return a;
      }
      string[] keepTags = ["ref", "name", "surface", "aeroway", "highway", "bridge", "tunnel", "layer", "building", "operator",
            "navigationaid", "light:colour", "light:direction", "oneway", "lanes", "lit"];
      JsonObject Tags(Dictionary<string, string> t) {
         var o = new JsonObject();
         foreach (var k in keepTags) if (t.TryGetValue(k, out var v)) o[k] = v;
         return o;
      }

      var json = new JsonObject {
         ["box"] = new JsonArray(Area.Box.MinX, Area.Box.MinY, Area.Box.MaxX, Area.Box.MaxY),
         ["source"] = "© OpenStreetMap contributors, ODbL",
         ["areas"] = new JsonArray(areas.Select(a => (JsonNode)new JsonObject {
            ["k"] = a.Kind,
            ["r"] = new JsonArray(a.Rings.Select(r => (JsonNode)Flat(r)).ToArray()),
            ["t"] = Tags(a.Tags),
         }).ToArray()),
         ["lines"] = new JsonArray(lines.Select(l => (JsonNode)new JsonObject {
            ["k"] = l.Kind,
            ["w"] = l.Width,
            ["p"] = Flat(l.Pts),
            ["t"] = Tags(l.Tags),
         }).ToArray()),
         ["points"] = new JsonArray(points.Select(p => (JsonNode)new JsonObject {
            ["k"] = p.Kind,
            ["x"] = R(p.P.X),
            ["y"] = R(p.P.Y),
            ["t"] = Tags(p.Tags),
         }).ToArray()),
         ["buildings"] = new JsonArray(buildings.Select(b => (JsonNode)new JsonObject {
            ["k"] = b.Kind,
            ["h"] = b.Height,
            ["r"] = Flat(b.Ring),
            ["t"] = Tags(b.Tags),
         }).ToArray()),
      };
      File.WriteAllText(Path.Combine(outDir, "airport.json"), json.ToJsonString());
   }
}
