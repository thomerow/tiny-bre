// Merges the live sources into the /api/live snapshot: matches aircraft to flights and infers the
// runway in use.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

namespace TinyBre.Server.Live;

/// <summary>
/// Builds the /api/live snapshot from raw data: matches aircraft to flight-board
/// entries and infers the runway in use from traffic.
/// </summary>
public sealed class SnapshotBuilder(LiveState state, RouteService routes, ParkedAircraft parked) {
   static readonly TimeZoneInfo s_berlin = TimeZoneInfo.FindSystemTimeZoneById("Europe/Berlin");

   readonly Lock m_lock = new();
   (string Runway, DateTimeOffset At)? m_trafficRunway;

   /// <summary>
   /// Builds the snapshot from the current state: corrects altitudes with the QNH, adds routes
   /// and parked aircraft, matches aircraft to flight board entries and sets the runway in use.
   /// </summary>
   public LiveSnapshot Build() {
      var (aircraft, board, weather, status) = state.Read();
      var nowUtc = DateTimeOffset.UtcNow;
      var nowLocal = TimeZoneInfo.ConvertTime(nowUtc, s_berlin);

      // ADS-B reports pressure altitude (1013.25 hPa). Correct it to MSL using the METAR QNH
      // (~27 ft per hPa), otherwise aircraft sink below ground in high pressure.
      var qnhOffset = weather?.Qnh is { } qnh ? (qnh - 1013.25) * 27.3 : 0;
      var withRoutes = aircraft.Select(a => a with {
         Route = routes.Get(a.Callsign),
         Alt = a.Ground ? 0 : Math.Max(0, (int)Math.Round(a.Alt + qnhOffset)),
      }).ToList();
      var liveHex = withRoutes.Select(a => a.Hex).ToHashSet();
      withRoutes.AddRange(parked.Snapshot().Where(p => !liveHex.Contains(p.Hex)));
      var matched = Match(withRoutes, board, nowLocal);

      if (weather is not null) {
         var rwy = RunwayFromTraffic(matched, nowUtc);
         if (rwy is not null) weather = weather with { Runway = rwy, RunwaySource = "traffic" };
      }

      return new LiveSnapshot(nowUtc.ToUnixTimeMilliseconds(), matched, board, weather, status);
   }

   // ---------- Aircraft ↔ flight board matching ----------

   static List<AircraftDto> Match(List<AircraftDto> aircraft, BoardSnapshot board, DateTimeOffset nowLocal) {
      // Only entries whose time lies within a plausible window around "now"
      var candidates = board.Dep.Concat(board.Arr)
         .Select(f => (Flight: f, Minutes: MinutesFromNow(f, nowLocal)))
         .Where(c => c.Minutes is > -150 and < 240)
         .ToList();

      var assigned = new Dictionary<string, FlightInfo>();   // hex → flight
      var used = new HashSet<FlightInfo>(ReferenceEqualityComparer.Instance);

      // 1) Direct: ICAO callsign with numeric flight number (KLM1760 ↔ KL 1760)
      foreach (var a in aircraft) {
         var cs = Airlines.SplitCallsign(a.Callsign);
         var iata = Airlines.ToIata(cs?.Prefix);
         if (cs is null || iata is null || !cs.Value.Number.All(char.IsDigit)) continue;
         var num = cs.Value.Number.TrimStart('0');
         var hit = candidates.FirstOrDefault(c => !used.Contains(c.Flight)
            && Airlines.SplitFlightNumber(c.Flight.Flight) is { } fn && fn.Airline == iata && fn.Number == num);
         if (hit.Flight is not null) { assigned[a.Hex] = hit.Flight; used.Add(hit.Flight); }
      }

      // 2) Via standard route: same airline, matching other airport, closest in time
      foreach (var a in aircraft.Where(a => !assigned.ContainsKey(a.Hex) && a.Route is not null && a.ParkedSince is null)) {
         var iata = Airlines.ToIata(Airlines.SplitCallsign(a.Callsign)?.Prefix);
         if (iata is null) continue;
         string? kind = a.Route!.From == "BRE" ? "dep" : a.Route.To == "BRE" ? "arr" : null;
         if (kind is null) continue;
         var other = kind == "dep" ? a.Route.To : a.Route.From;
         var hit = candidates
            .Where(c => !used.Contains(c.Flight) && c.Flight.Kind == kind && c.Flight.AirportIata == other
               && Airlines.SplitFlightNumber(c.Flight.Flight)?.Airline == iata)
            .OrderBy(c => Math.Abs(c.Minutes!.Value)).FirstOrDefault();
         if (hit.Flight is not null) { assigned[a.Hex] = hit.Flight; used.Add(hit.Flight); }
      }

      // 3) Cautious heuristic: known airline and exactly one matching open entry
      foreach (var a in aircraft.Where(a => !assigned.ContainsKey(a.Hex) && a.ParkedSince is null)) {
         var iata = Airlines.ToIata(Airlines.SplitCallsign(a.Callsign)?.Prefix);
         if (iata is null) continue;
         var dist = Math.Sqrt(a.Pos[0] * a.Pos[0] + a.Pos[1] * a.Pos[1]);
         string? kind =
            a.Ground && dist < 2500 ? null : // on ground: arrival or departure unclear → check both
            a.Alt < 8000 && a.Climb < -300 && dist < 40000 ? "arr" :
            a.Alt < 8000 && a.Climb > 300 && dist < 30000 ? "dep" : "none";
         if (kind == "none") continue;
         var open = candidates.Where(c => !used.Contains(c.Flight)
            && (kind is null || c.Flight.Kind == kind)
            && Airlines.SplitFlightNumber(c.Flight.Flight)?.Airline == iata
            && Math.Abs(c.Minutes!.Value) < 60
            && !IsDone(c.Flight)).ToList();
         if (open.Count == 1) { assigned[a.Hex] = open[0].Flight; used.Add(open[0].Flight); }
      }

      return aircraft.Select(a => assigned.TryGetValue(a.Hex, out var f) ? a with { Flight = f } : a).ToList();
   }

   static bool IsDone(FlightInfo f) =>
      f.Status is not null && (f.Status.Contains("gestartet", StringComparison.OrdinalIgnoreCase)
                           || f.Status.Contains("gelandet", StringComparison.OrdinalIgnoreCase)
                           || f.Status.Contains("annul", StringComparison.OrdinalIgnoreCase));

   static double? MinutesFromNow(FlightInfo f, DateTimeOffset nowLocal) {
      var t = ParseTime(f.Est) ?? ParseTime(f.Sched);
      if (t is null) return null;
      if (DateOnly.TryParse(f.Date, out var day)) {
         return (day.ToDateTime(TimeOnly.FromTimeSpan(t.Value)) - nowLocal.DateTime).TotalMinutes;
      }
      var diff = t.Value - nowLocal.TimeOfDay;
      // midnight wrap: 23:50 vs. 00:10
      if (diff.TotalHours > 12) diff -= TimeSpan.FromDays(1);
      if (diff.TotalHours < -12) diff += TimeSpan.FromDays(1);
      return diff.TotalMinutes;
   }

   static TimeSpan? ParseTime(string? s) =>
      s is not null && TimeSpan.TryParseExact(s.Trim(), @"hh\:mm", null, out var t) ? t : null;

   // ---------- Runway in use from traffic ----------

   string? RunwayFromTraffic(List<AircraftDto> aircraft, DateTimeOffset now) {
      // Low, fast aircraft near the runway whose track matches the runway axis
      foreach (var a in aircraft) {
         if (a.Ground || a.Alt > 2500 || a.Heading is null || a.Speed is null or < 80) continue;
         if (Math.Abs(a.Pos[1]) > 3000 || Math.Abs(a.Pos[0]) > 15000) continue;
         var h = a.Heading.Value;
         string? rwy = AngleDiff(h, 88) < 25 ? "08" : AngleDiff(h, 268) < 25 ? "26" : null;
         if (rwy is null) continue;
         lock (m_lock) m_trafficRunway = (rwy, now);
      }
      lock (m_lock)
         return m_trafficRunway is { } t && now - t.At < TimeSpan.FromMinutes(45) ? t.Runway : null;
   }

   static double AngleDiff(double a, double b) {
      var d = Math.Abs(a - b) % 360;
      return d > 180 ? 360 - d : d;
   }
}
