using TinyBre.Server.Live;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddHttpClient("upstream", c =>
{
    c.Timeout = TimeSpan.FromSeconds(10);
    c.DefaultRequestHeaders.UserAgent.ParseAdd("tiny-bre/0.1 (non-commercial hobby visualisation)");
});

builder.Services.AddSingleton<LiveState>();
builder.Services.AddSingleton<RouteService>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<RouteService>());
builder.Services.AddSingleton<ParkedAircraft>();
builder.Services.AddSingleton<SnapshotBuilder>();
builder.Services.AddHostedService<AdsbPoller>();
builder.Services.AddHostedService<FlightBoardScraper>();
builder.Services.AddHostedService<MetarPoller>();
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

app.Run();
