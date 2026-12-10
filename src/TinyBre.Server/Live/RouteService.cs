// Background lookup of a callsign's standard route from adsb.lol's VRS standing data, with a
// cache.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

using System.Collections.Concurrent;
using System.Text.Json;
using System.Threading.Channels;

namespace TinyBre.Server.Live;

/// <summary>
/// Provides the (static, sometimes outdated) standard route of a callsign from adsb.lol's
/// VRS standing data. Only used as a hint when matching aircraft to the flight board.
/// Lookups run in the background; results are cached for hours.
/// </summary>
public sealed class RouteService(IHttpClientFactory http, ILogger<RouteService> log) : BackgroundService {
   static readonly TimeSpan s_hitTtl = TimeSpan.FromHours(6);
   static readonly TimeSpan s_missTtl = TimeSpan.FromHours(1);

   readonly ConcurrentDictionary<string, (RouteInfo? Route, DateTimeOffset At)> m_cache = new();
   readonly ConcurrentDictionary<string, byte> m_pending = new();
   readonly Channel<string> m_queue = Channel.CreateUnbounded<string>();

   /// <summary>
   /// Returns the cached route of a callsign without waiting. A missing or expired entry is
   /// queued for a background lookup, so the route shows up in a later snapshot.
   /// </summary>
   /// <param name="callsign">Airline callsign, e.g. <c>"DLH5YA"</c>; registrations are ignored.</param>
   /// <returns>The cached route (possibly stale), or null if none is known yet.</returns>
   public RouteInfo? Get(string? callsign) {
      if (callsign is null || Airlines.SplitCallsign(callsign) is null) return null;
      if (m_cache.TryGetValue(callsign, out var hit)) {
         var ttl = hit.Route is null ? s_missTtl : s_hitTtl;
         if (DateTimeOffset.UtcNow - hit.At < ttl) return hit.Route;
      }
      if (m_pending.TryAdd(callsign, 0)) m_queue.Writer.TryWrite(callsign);
      return hit.Route;
   }

   /// <inheritdoc/>
   protected override async Task ExecuteAsync(CancellationToken ct) {
      var client = http.CreateClient("upstream");
      await foreach (var callsign in m_queue.Reader.ReadAllAsync(ct)) {
         RouteInfo? route = null;
         try {
            var url = $"https://vrs-standing-data.adsb.lol/routes/{callsign[..2]}/{callsign}.json";
            using var resp = await client.GetAsync(url, ct);
            if (resp.IsSuccessStatusCode) {
               using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
               var codes = doc.RootElement.TryGetProperty("_airport_codes_iata", out var c) ? c.GetString() : null;
               if (codes is not null) {
                  var parts = codes.Split('-');
                  route = new RouteInfo(parts.FirstOrDefault(), parts.LastOrDefault(), codes);
               }
            }
         } catch (Exception ex) when (!ct.IsCancellationRequested) {
            log.LogDebug(ex, "Route for {Callsign} unavailable", callsign);
         }
         m_cache[callsign] = (route, DateTimeOffset.UtcNow);
         m_pending.TryRemove(callsign, out _);
      }
   }
}
