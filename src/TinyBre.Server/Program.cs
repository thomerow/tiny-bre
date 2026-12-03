using TinyBre.Server.Live;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddHttpClient("upstream", c =>
{
    c.Timeout = TimeSpan.FromSeconds(10);
    c.DefaultRequestHeaders.UserAgent.ParseAdd("tiny-bre/0.1 (non-commercial hobby visualisation)");
});

// Transitous asks for a way of contact in the user agent
builder.Services.AddHttpClient("transitous", c =>
{
    c.Timeout = TimeSpan.FromSeconds(20);
    c.DefaultRequestHeaders.UserAgent.ParseAdd("tiny-bre/0.1 (private hobby project; https://github.com/thomerow)");
}).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AutomaticDecompression = System.Net.DecompressionMethods.All });

builder.Services.AddSingleton<LiveState>();
builder.Services.AddSingleton<RouteService>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<RouteService>());
builder.Services.AddSingleton<ParkedAircraft>();
builder.Services.AddSingleton<SnapshotBuilder>();
builder.Services.AddHostedService<AdsbPoller>();
builder.Services.AddHostedService<FlightBoardScraper>();
builder.Services.AddHostedService<MetarPoller>();
builder.Services.AddHostedService<TramPoller>();
builder.Services.AddResponseCompression(o => o.EnableForHttps = true);

var app = builder.Build();

app.UseResponseCompression();
app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = ctx =>
    {
        // Always revalidate (ETag → 304), so regenerated data and edited JS show up immediately
        ctx.Context.Response.Headers.CacheControl = "no-cache";
    }
});

app.MapGet("/api/live", (SnapshotBuilder snapshots) => snapshots.Build());
// Trams change slowly (one Transitous request per minute): fetched separately and less often
app.MapGet("/api/trams", (LiveState state) =>
{
    var cutoff = DateTimeOffset.UtcNow.AddMinutes(-3).ToUnixTimeMilliseconds();
    return new
    {
        now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
        trips = state.ReadTrams().Where(t => t.Segments.Count > 0 && t.Segments[^1].Arr >= cutoff),
    };
});

app.Run();
