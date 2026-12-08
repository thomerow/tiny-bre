// Server entry point: configuration, HTTP clients, the background pollers and the /api/live and
// /api/trams endpoints.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

using TinyBre.Server.Live;

var builder = WebApplication.CreateBuilder(args);

// How the operator of this instance can be reached (a URL or an e-mail address). It is sent in
// the User-Agent of every upstream request; Transitous requires one (see README, "Configuration").
var contact = builder.Configuration["TinyBre:Contact"]?.Trim();
var userAgent = string.IsNullOrEmpty(contact)
   ? "tiny-bre/0.1 (non-commercial hobby project)"
   : $"tiny-bre/0.1 (non-commercial hobby project; {contact})";

builder.Services.AddHttpClient("upstream", c => {
   c.Timeout = TimeSpan.FromSeconds(10);
   c.DefaultRequestHeaders.UserAgent.ParseAdd(userAgent);
});

builder.Services.AddHttpClient("transitous", c => {
   c.Timeout = TimeSpan.FromSeconds(20);
   c.DefaultRequestHeaders.UserAgent.ParseAdd(userAgent);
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

if (string.IsNullOrEmpty(contact)) {
   app.Logger.LogWarning("TinyBre:Contact is not set. Transitous asks for a way of contact in the User-Agent; set it in appsettings.json or via the environment variable TinyBre__Contact.");
}

app.UseResponseCompression();
app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions {
   OnPrepareResponse = ctx => {
      // Always revalidate (ETag → 304), so regenerated data and edited JS show up immediately
      ctx.Context.Response.Headers.CacheControl = "no-cache";
   }
});

app.MapGet("/api/live", (SnapshotBuilder snapshots) => snapshots.Build());
// Trams change slowly (one Transitous request per minute): fetched separately and less often
app.MapGet("/api/trams", (LiveState state) => {
   var cutoff = DateTimeOffset.UtcNow.AddMinutes(-3).ToUnixTimeMilliseconds();
   return new {
      now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
      trips = state.ReadTrams().Where(t => t.Segments.Count > 0 && t.Segments[^1].Arr >= cutoff),
   };
});

app.Run();
