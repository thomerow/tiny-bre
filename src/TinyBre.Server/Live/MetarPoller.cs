// Background service that fetches and decodes the EDDW METAR from aviationweather.gov.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

using System.Text.Json;

namespace TinyBre.Server.Live;

/// <summary>
/// Fetches the EDDW METAR from aviationweather.gov every 5 minutes.
/// There is no public ATIS text in Germany – the METAR is the substitute.
/// </summary>
public sealed class MetarPoller(IHttpClientFactory http, LiveState state, ILogger<MetarPoller> log) : BackgroundService {
   const string Url = "https://aviationweather.gov/api/data/metar?ids=EDDW&format=json";
   static readonly TimeSpan s_interval = TimeSpan.FromMinutes(5);

   /// <inheritdoc/>
   protected override async Task ExecuteAsync(CancellationToken ct) {
      var client = http.CreateClient("upstream");
      using var timer = new PeriodicTimer(s_interval);
      do {
         try {
            using var doc = JsonDocument.Parse(await client.GetStringAsync(Url, ct));
            var m = doc.RootElement.EnumerateArray().FirstOrDefault();
            if (m.ValueKind == JsonValueKind.Object) state.SetWeather(Parse(m));
         } catch (Exception ex) when (!ct.IsCancellationRequested) {
            log.LogWarning(ex, "METAR could not be loaded");
         }
      } while (await timer.WaitForNextTickAsync(ct));
   }

   static WeatherInfo Parse(JsonElement m) {
      int? windDir = m.TryGetProperty("wdir", out var wd) && wd.ValueKind == JsonValueKind.Number ? wd.GetInt32() : null; // "VRB" → null
      var windSpeed = Int(m, "wspd");
      var clouds = m.TryGetProperty("clouds", out var cl) && cl.ValueKind == JsonValueKind.Array
         ? cl.EnumerateArray().Select(c => new CloudLayer(c.GetProperty("cover").GetString() ?? "", Int(c, "base"))).ToList()
         : [];
      var (runway, source) = RunwayFromWind(windDir, windSpeed);

      return new WeatherInfo(
         Raw: Str(m, "rawOb"),
         ObservedAt: m.TryGetProperty("obsTime", out var ot) && ot.ValueKind == JsonValueKind.Number
            ? DateTimeOffset.FromUnixTimeSeconds(ot.GetInt64()) : null,
         WindDir: windDir,
         WindSpeed: windSpeed,
         WindGust: Int(m, "wgst"),
         Visibility: m.TryGetProperty("visib", out var v) ? v.ToString() : null,
         Temp: Dbl(m, "temp"),
         Dewpoint: Dbl(m, "dewp"),
         Qnh: Int(m, "altim"),
         Wx: Str(m, "wxString"),
         Clouds: clouds,
         Runway: runway,
         RunwaySource: source,
         Category: Str(m, "fltCat"));
   }

   /// <summary>Runway 08/26 (formerly 09/27, true heading ≈ 088°/268°): pick the direction with headwind.</summary>
   public static (string Runway, string Source) RunwayFromWind(int? dir, int? speed) {
      if (dir is null || speed is null || speed < 4) return ("26", "default"); // westerlies are the norm in Bremen
      var headwind08 = Math.Cos((dir.Value - 88) * Math.PI / 180) * speed.Value;
      return (headwind08 >= 0 ? "08" : "26", "wind");
   }

   static string? Str(JsonElement e, string n) => e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
   static int? Int(JsonElement e, string n) => e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.Number ? (int)v.GetDouble() : null;
   static double? Dbl(JsonElement e, string n) => e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : null;
}
