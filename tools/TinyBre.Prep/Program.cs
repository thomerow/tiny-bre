// Command line entry point of the data preparation tool: runs the OSM and LoD2 steps and writes
// wwwroot/data.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

using TinyBre.Prep;

var http = new HttpClient { Timeout = TimeSpan.FromMinutes(5) };
http.DefaultRequestHeaders.UserAgent.ParseAdd("tiny-bre-prep/0.1 (non-commercial hobby visualisation)");

var root = FindRepoRoot();
var cache = Directory.CreateDirectory(Path.Combine(root, "tools", "cache")).FullName;
var outDir = Directory.CreateDirectory(Path.Combine(root, "src", "TinyBre.Server", "wwwroot", "data")).FullName;

var cmd = args.FirstOrDefault() ?? "all";
switch (cmd) {
   case "lod2-inspect":
      await Lod2.InspectAsync(http, cache);
      break;
   case "all":
   case "refresh":
      await RunAllAsync(refreshOsm: cmd == "refresh");
      break;
   default:
      Console.WriteLine("Unknown command");
      break;
}

async Task RunAllAsync(bool refreshOsm) {
   Console.WriteLine("LoD2 buildings …");
   var tiles = await Lod2.FetchTilesAsync(http, cache);
   var lod2 = Lod2.Build(tiles, outDir);
   Console.WriteLine($"  {lod2.Buildings} buildings, {lod2.VertexCount} vertices, {lod2.IndexCount / 3} triangles");

   Console.WriteLine("OSM …");
   var osmPath = await Osm.FetchAsync(http, cache, refreshOsm);
   var (areas, lines, points, buildings) = Osm.Parse(osmPath);

   // Keep OSM buildings only where LoD2 has nothing (Lower Saxony south/west of the airport).
   // Area share rather than a centroid test: a courtyard block's centroid lies in the yard.
   var index = new FootprintIndex(lod2.Footprints);
   var fallback = buildings.Where(b => index.CoveredShare(b.Ring) < 0.2).ToList();
   Console.WriteLine($"  {areas.Count} areas, {lines.Count} lines, {points.Count} points, {fallback.Count}/{buildings.Count} OSM fallback buildings");
   Osm.Write(outDir, areas, lines, points, fallback);

   foreach (var f in new[] { "airport.json", "buildings.bin", "buildings.json" }) {
      Console.WriteLine($"  {f}: {new FileInfo(Path.Combine(outDir, f)).Length / 1e6:F1} MB");
   }
}

static string FindRepoRoot() {
   var dir = new DirectoryInfo(AppContext.BaseDirectory);
   while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "TinyBre.sln")) && !File.Exists(Path.Combine(dir.FullName, "TinyBre.slnx"))) {
      dir = dir.Parent;
   }
   return dir?.FullName ?? throw new InvalidOperationException("Repository root not found");
}
