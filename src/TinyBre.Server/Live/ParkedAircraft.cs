// Keeps aircraft that switched off their transponder on a stand visible, persisted across
// restarts.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

using System.Text.Json;

namespace TinyBre.Server.Live;

/// <summary>
/// Keeps aircraft that stopped transmitting while standing on the airport ("stand-place"):
/// most transponders are switched off at the stand, so without this the apron would look empty.
/// A parked aircraft is dropped when it shows up in the feed again, when another aircraft
/// rolls onto its spot, or after <see cref="MaxAge"/>. The list survives server restarts.
/// </summary>
public sealed class ParkedAircraft {
   static readonly TimeSpan MaxAge = TimeSpan.FromHours(36);
   const double MaxParkSpeedKt = 8;     // slower than this when last seen → treat as parked
   const double SpotRadiusM = 35;       // another aircraft this close takes over the spot

   // Airport area in local metres (apron, maintenance and Airbus areas, runway)
   static bool OnAirport(double[] p) => p[0] is > -2000 and < 2500 && p[1] is > -600 and < 1200;

   static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

   readonly Lock _lock = new();
   readonly Dictionary<string, AircraftDto> _lastSeen = [];   // hex → latest live state
   readonly Dictionary<string, AircraftDto> _parked = [];     // hex → parked state
   readonly string _file;
   readonly ILogger<ParkedAircraft> _log;

   /// <summary>Creates the store and restores the parked aircraft from <c>App_Data/parked.json</c>.</summary>
   public ParkedAircraft(IHostEnvironment env, ILogger<ParkedAircraft> log) {
      _log = log;
      _file = Path.Combine(env.ContentRootPath, "App_Data", "parked.json");
      Load();
   }

   /// <summary>Called with every ADS-B poll result.</summary>
   public void Observe(IReadOnlyList<AircraftDto> live) {
      var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
      var changed = false;
      lock (_lock) {
         var present = live.Select(a => a.Hex).ToHashSet();

         // Lost from the feed: park it if it was standing still on the airport
         foreach (var (hex, last) in _lastSeen) {
            if (present.Contains(hex)) continue;
            if (last.Ground && (last.Speed ?? 0) < MaxParkSpeedKt && OnAirport(last.Pos)) {
               _parked[hex] = last with {
                  Speed = 0,
                  Climb = null,
                  Flight = null,
                  Route = null,
                  ParkedSince = now,
                  Source = "parked",
               };
               _log.LogInformation("Parked {Hex} {Callsign} at ({X:F0}, {Y:F0})", hex, last.Callsign, last.Pos[0], last.Pos[1]);
               changed = true;
            }
         }

         _lastSeen.Clear();
         foreach (var a in live) _lastSeen[a.Hex] = a;

         // Back in the feed, spot taken over, or too old
         foreach (var (hex, p) in _parked.ToList()) {
            var back = present.Contains(hex);
            var taken = !back && live.Any(a => a.Ground && Distance(a.Pos, p.Pos) < SpotRadiusM);
            var expired = now - p.ParkedSince > MaxAge.TotalMilliseconds;
            if (back || taken || expired) {
               _parked.Remove(hex);
               changed = true;
            }
         }
      }
      if (changed) Save();
   }

   /// <summary>Returns the aircraft currently kept as parked.</summary>
   public IReadOnlyList<AircraftDto> Snapshot() {
      lock (_lock) return [.. _parked.Values];
   }

   static double Distance(double[] a, double[] b) => Math.Sqrt(Math.Pow(a[0] - b[0], 2) + Math.Pow(a[1] - b[1], 2));

   void Load() {
      try {
         if (!File.Exists(_file)) return;
         var list = JsonSerializer.Deserialize<List<AircraftDto>>(File.ReadAllText(_file), Json) ?? [];
         foreach (var a in list) _parked[a.Hex] = a;
         _log.LogInformation("Restored {Count} parked aircraft", list.Count);
      } catch (Exception ex) {
         _log.LogWarning(ex, "Could not read {File}", _file);
      }
   }

   void Save() {
      try {
         List<AircraftDto> list;
         lock (_lock) list = [.. _parked.Values];
         Directory.CreateDirectory(Path.GetDirectoryName(_file)!);
         var tmp = _file + ".tmp";
         File.WriteAllText(tmp, JsonSerializer.Serialize(list, Json));
         File.Move(tmp, _file, overwrite: true);
      } catch (Exception ex) {
         _log.LogWarning(ex, "Could not write {File}", _file);
      }
   }
}
