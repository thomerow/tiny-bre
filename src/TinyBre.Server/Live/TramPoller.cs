using System.Globalization;
using System.Text.Json;
using TinyBre.Server.Geo;

namespace TinyBre.Server.Live;

/// <summary>
/// Trams in the model area from Transitous (MOTIS <c>map/trips</c>): every trip segment between
/// two stops with its polyline and real-time (or scheduled) departure/arrival. One request per
/// minute serves every client; Transitous is a community service for non-commercial use.
/// </summary>
public sealed class TramPoller(IHttpClientFactory http, LiveState state, ILogger<TramPoller> log) : BackgroundService
{
    const string Url = "https://api.transitous.org/api/v1/map/trips";
    const string TripUrl = "https://api.transitous.org/api/v1/trip";
    const int MaxTripLookups = 10; // per poll: new trips appear only a few per minute

    // trip id → headsign and line colours (static for a trip); ids carry the date, so they expire
    readonly Dictionary<string, (TripInfo Info, DateTimeOffset Seen)> _tripInfo = [];
    record TripInfo(string? Headsign, string? Color, string? TextColor);
    static readonly TimeSpan Interval = TimeSpan.FromMinutes(1);
    static readonly TimeSpan Before = TimeSpan.FromMinutes(10); // earlier segments: trams at stops, the cars behind the head
    static readonly TimeSpan After = TimeSpan.FromMinutes(30);

    // Model extent (local metres, see data/airport.json) plus a margin for trams about to enter
    const double MinX = -2600 - 400, MinY = -1800 - 400, MaxX = 2800 + 400, MaxY = 1700 + 400;

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        var client = http.CreateClient("transitous");
        var (minLat, minLon) = LocalProjection.ToWgs84(MinX, MinY);
        var (maxLat, maxLon) = LocalProjection.ToWgs84(MaxX, MaxY);
        string F(double v) => v.ToString("0.#####", CultureInfo.InvariantCulture);
        using var timer = new PeriodicTimer(Interval);
        do
        {
            try
            {
                var now = DateTimeOffset.UtcNow;
                var url = $"{Url}?zoom=18&min={F(minLat)},{F(minLon)}&max={F(maxLat)},{F(maxLon)}" +
                          $"&startTime={(now - Before):yyyy-MM-ddTHH:mm:ssZ}&endTime={(now + After):yyyy-MM-ddTHH:mm:ssZ}";
                using var doc = JsonDocument.Parse(await client.GetStringAsync(url, ct));
                var trips = Parse(doc.RootElement);
                await LookUpTrips(client, trips, now, ct);
                state.SetTrams(trips.Select(t => _tripInfo.TryGetValue(t.Id, out var i)
                    ? t with { Headsign = i.Info.Headsign, Color = i.Info.Color, TextColor = i.Info.TextColor } : t).ToList());
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                log.LogWarning(ex, "Trams could not be loaded");
            }
        } while (await timer.WaitForNextTickAsync(ct));
    }

    async Task LookUpTrips(HttpClient client, List<TramTrip> trips, DateTimeOffset now, CancellationToken ct)
    {
        var lookups = 0;
        foreach (var trip in trips)
        {
            if (_tripInfo.TryGetValue(trip.Id, out var known)) { _tripInfo[trip.Id] = known with { Seen = now }; continue; }
            if (lookups++ >= MaxTripLookups) continue;
            try
            {
                using var doc = JsonDocument.Parse(await client.GetStringAsync($"{TripUrl}?tripId={Uri.EscapeDataString(trip.Id)}", ct));
                var leg = doc.RootElement.GetProperty("legs").EnumerateArray().FirstOrDefault();
                if (leg.ValueKind != JsonValueKind.Object) continue;
                string? Color(string n) => Str(leg, n) is { Length: 6 } c ? "#" + c : null;
                _tripInfo[trip.Id] = (new TripInfo(Str(leg, "headsign"), Color("routeColor"), Color("routeTextColor")), now);
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                log.LogDebug(ex, "Tram trip {Trip} could not be looked up", trip.Id);
            }
        }
        foreach (var id in _tripInfo.Where(kv => now - kv.Value.Seen > TimeSpan.FromHours(6)).Select(kv => kv.Key).ToList())
            _tripInfo.Remove(id);
    }

    static List<TramTrip> Parse(JsonElement root)
    {
        var byTrip = new Dictionary<string, (string Line, bool RealTime, List<TramSegment> Segments)>();
        foreach (var s in root.EnumerateArray())
        {
            if (Str(s, "mode") != "TRAM") continue;
            if (!s.TryGetProperty("trips", out var trips) || trips.GetArrayLength() == 0) continue;
            var trip = trips[0];
            var id = Str(trip, "tripId");
            if (id is null) continue;
            var pts = Decode(Str(s, "polyline") ?? "");
            if (pts.Length < 4) continue;
            var seg = new TramSegment(
                From: Str(s.GetProperty("from"), "name") ?? "",
                To: Str(s.GetProperty("to"), "name") ?? "",
                Dep: Ms(s, "departure"), Arr: Ms(s, "arrival"),
                SchedDep: Ms(s, "scheduledDeparture"), SchedArr: Ms(s, "scheduledArrival"),
                Pts: pts);
            if (!byTrip.TryGetValue(id, out var t))
                byTrip[id] = t = (Str(trip, "routeShortName") ?? "?", false, []);
            t.Segments.Add(seg);
            if (s.TryGetProperty("realTime", out var rt) && rt.ValueKind == JsonValueKind.True)
                byTrip[id] = t with { RealTime = true };
        }
        return byTrip.Select(kv => new TramTrip(kv.Key, kv.Value.Line, kv.Value.RealTime,
            kv.Value.Segments.OrderBy(s => s.Dep).ToList())).ToList();
    }

    /// <summary>Google encoded polyline (precision 5) → flat local [x0, y0, x1, y1 …] in decimetre precision.</summary>
    static double[] Decode(string s)
    {
        var outPts = new List<double>();
        int i = 0, lat = 0, lon = 0;
        while (i < s.Length)
        {
            lat += Next(s, ref i);
            if (i >= s.Length) break;
            lon += Next(s, ref i);
            var (x, y) = LocalProjection.ToLocal(lat / 1e5, lon / 1e5);
            outPts.Add(Math.Round(x, 1));
            outPts.Add(Math.Round(y, 1));
        }
        return [.. outPts];

        static int Next(string s, ref int i)
        {
            int result = 0, shift = 0, b;
            do
            {
                b = s[i++] - 63;
                result |= (b & 0x1f) << shift;
                shift += 5;
            } while (b >= 0x20 && i < s.Length);
            return (result & 1) != 0 ? ~(result >> 1) : result >> 1;
        }
    }

    static string? Str(JsonElement e, string n) => e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    static long Ms(JsonElement e, string n) =>
        Str(e, n) is { } v && DateTimeOffset.TryParse(v, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var t) ? t.ToUnixTimeMilliseconds() : 0;
}
