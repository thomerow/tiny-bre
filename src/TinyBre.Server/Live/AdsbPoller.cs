using System.Text.Json;
using TinyBre.Server.Geo;

namespace TinyBre.Server.Live;

/// <summary>
/// Polls aircraft within 30 NM of EDDW every 2 s.
/// Primary source adsb.fi (opendata, max 1 request/s), fallback adsb.lol.
/// Both return readsb-style JSON.
/// </summary>
public sealed class AdsbPoller(IHttpClientFactory http, LiveState state, ParkedAircraft parked, ILogger<AdsbPoller> log) : BackgroundService
{
    const int RadiusNm = 30;
    static readonly TimeSpan Interval = TimeSpan.FromSeconds(2);

    static readonly (string Name, string Url, string ListProperty)[] Sources =
    [
        ("adsb.fi", FormattableString.Invariant($"https://opendata.adsb.fi/api/v2/lat/{LocalProjection.OriginLat}/lon/{LocalProjection.OriginLon}/dist/{RadiusNm}"), "aircraft"),
        ("adsb.lol", FormattableString.Invariant($"https://api.adsb.lol/v2/lat/{LocalProjection.OriginLat}/lon/{LocalProjection.OriginLon}/dist/{RadiusNm}"), "ac"),
    ];

    int _preferred;
    DateTimeOffset _retryPrimaryAt;

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        var client = http.CreateClient("upstream");
        using var timer = new PeriodicTimer(Interval);
        do
        {
            // After a primary outage, switch back after 2 minutes
            if (_preferred != 0 && DateTimeOffset.UtcNow >= _retryPrimaryAt) _preferred = 0;

            for (var attempt = 0; attempt < Sources.Length; attempt++)
            {
                var idx = (_preferred + attempt) % Sources.Length;
                var src = Sources[idx];
                try
                {
                    using var resp = await client.GetAsync(src.Url, ct);
                    resp.EnsureSuccessStatusCode();
                    await using var stream = await resp.Content.ReadAsStreamAsync(ct);
                    using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
                    var list = Parse(doc.RootElement, src.ListProperty, src.Name);
                    state.SetAircraft(list, src.Name);
                    parked.Observe(list);
                    if (idx != _preferred)
                    {
                        log.LogWarning("ADS-B: falling back to {Source}", src.Name);
                        _preferred = idx;
                        _retryPrimaryAt = DateTimeOffset.UtcNow.AddMinutes(2);
                    }
                    break;
                }
                catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
                {
                    log.LogDebug(ex, "ADS-B source {Source} failed", src.Name);
                }
            }
        } while (await timer.WaitForNextTickAsync(ct));
    }

    static List<AircraftDto> Parse(JsonElement root, string listProperty, string sourceName)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var result = new List<AircraftDto>();
        if (!root.TryGetProperty(listProperty, out var arr) || arr.ValueKind != JsonValueKind.Array) return result;

        foreach (var a in arr.EnumerateArray())
        {
            if (!a.TryGetProperty("lat", out var latEl) || !a.TryGetProperty("lon", out var lonEl)) continue;
            var seenPos = Num(a, "seen_pos") ?? Num(a, "seen") ?? 0;
            if (seenPos > 60) continue; // drop stale positions

            var hex = Str(a, "hex") ?? "";
            var callsign = Str(a, "flight")?.Trim();
            if (string.IsNullOrEmpty(callsign)) callsign = null;
            var type = Str(a, "t");

            var ground = false;
            var alt = 0;
            if (a.TryGetProperty("alt_baro", out var altEl))
            {
                if (altEl.ValueKind == JsonValueKind.String) ground = altEl.GetString() == "ground";
                else if (altEl.ValueKind == JsonValueKind.Number) alt = (int)altEl.GetDouble();
            }

            var (x, y) = LocalProjection.ToLocal(latEl.GetDouble(), lonEl.GetDouble());
            var heading = Num(a, "true_heading") ?? Num(a, "track") ?? Num(a, "mag_heading");
            var climb = Num(a, "baro_rate") ?? Num(a, "geom_rate");

            result.Add(new AircraftDto(
                Hex: hex,
                Callsign: callsign,
                Reg: Str(a, "r"),
                Type: type,
                Desc: Str(a, "desc"),
                Category: Str(a, "category"),
                Pos: [Math.Round(x, 1), Math.Round(y, 1)],
                Alt: ground ? 0 : alt,
                Ground: ground,
                Speed: Num(a, "gs"),
                Heading: heading,
                Climb: climb is null ? null : (int)climb,
                Squawk: Str(a, "squawk"),
                SeenAt: now - (long)(seenPos * 1000),
                Flight: null,
                Route: null,
                Livery: Airlines.LiveryFor(callsign, type),
                Source: Str(a, "type") ?? sourceName));
        }
        return result;
    }

    static string? Str(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    static double? Num(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : null;
}
