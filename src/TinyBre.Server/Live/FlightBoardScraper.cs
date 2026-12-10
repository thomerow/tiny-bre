// Background service that scrapes today's departures and arrivals from bremen-airport.com.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

using System.Text.RegularExpressions;
using System.Web;
using AngleSharp.Dom;
using AngleSharp.Html.Parser;

namespace TinyBre.Server.Live;

/// <summary>
/// Scrapes the daily flight schedule from bremen-airport.com (server-rendered TYPO3 HTML).
/// There is no official API, so we poll only every 3 minutes with an identifying User-Agent.
/// If the HTML changes, the last good board is kept.
/// </summary>
public sealed partial class FlightBoardScraper(IHttpClientFactory http, LiveState state, IConfiguration config, ILogger<FlightBoardScraper> log) : BackgroundService {
   const string Url = "https://www.bremen-airport.com/fluginfo/fluege/tagesflugplan";
   static readonly TimeSpan s_interval = TimeSpan.FromMinutes(3);

   /// <summary>
   /// User-Agent of the flight board requests only (all other upstream requests use the one set up
   /// in Program.cs). "{contact}" is replaced by TinyBre:Contact; if that is not set, "; {contact}"
   /// is dropped.
   /// </summary>
   const string UserAgent = "tiny-bre/0.1 (non-commercial hobby project; {contact})";

   /// <summary>
   /// Content negotiation headers of the flight board requests. The site's Cloudflare answers 403
   /// to requests from US hosting IPs without an Accept header (HttpClient sends none) and to a
   /// browser-style Accept next to a non-browser User-Agent; "*/*" (as curl sends it) passes.
   /// </summary>
   const string Accept = "*/*";
   const string AcceptLanguage = "de-DE,de;q=0.9,en;q=0.8";

   /// <inheritdoc/>
   protected override async Task ExecuteAsync(CancellationToken ct) {
      var client = http.CreateClient("upstream");
      var contact = config["TinyBre:Contact"]?.Trim();
      var userAgent = string.IsNullOrEmpty(contact)
         ? UserAgent.Replace("; {contact}", "")
         : UserAgent.Replace("{contact}", contact);
      using var timer = new PeriodicTimer(s_interval);
      do {
         try {
            // a User-Agent on the request replaces the client's default one
            using var request = new HttpRequestMessage(HttpMethod.Get, Url);
            request.Headers.TryAddWithoutValidation("User-Agent", userAgent);
            request.Headers.TryAddWithoutValidation("Accept", Accept);
            request.Headers.TryAddWithoutValidation("Accept-Language", AcceptLanguage);
            using var response = await client.SendAsync(request, ct);
            response.EnsureSuccessStatusCode();
            var html = await response.Content.ReadAsStringAsync(ct);
            var board = Parse(html);
            if (board.Dep.Count + board.Arr.Count == 0) {
               log.LogWarning("Flight board: no flights parsed – HTML structure changed?");
            } else {
               state.SetBoard(board);
               log.LogInformation("Flight board: {Dep} departures, {Arr} arrivals", board.Dep.Count, board.Arr.Count);
            }
         } catch (Exception ex) when (!ct.IsCancellationRequested) {
            log.LogWarning(ex, "Flight board could not be loaded");
         }
      } while (await timer.WaitForNextTickAsync(ct));
   }

   /// <summary>Parses the departures and arrivals tabs of the bremen-airport.com flight board page.</summary>
   /// <param name="html">HTML of the flight board page.</param>
   /// <returns>The board with <see cref="BoardSnapshot.FetchedAt"/> set to now; empty lists if the tabs are missing.</returns>
   public static BoardSnapshot Parse(string html) {
      var doc = new HtmlParser().ParseDocument(html);
      var dep = ParseTab(doc.GetElementById("departureTab"), "dep");
      var arr = ParseTab(doc.GetElementById("arrivalTab"), "arr");

      // Departures expose the destination IATA code in their booking link. We learn
      // city name → IATA from that and apply it to arrivals from the same city.
      var cityToIata = dep.Where(f => f.AirportIata is not null && f.Airport is not null)
         .GroupBy(f => f.Airport!)
         .ToDictionary(g => g.Key, g => g.First().AirportIata!);
      arr = arr.Select(f => f.Airport is not null && cityToIata.TryGetValue(f.Airport, out var iata)
         ? f with { AirportIata = iata } : f).ToList();

      return new BoardSnapshot(DateTimeOffset.UtcNow, dep, arr);
   }

   static List<FlightInfo> ParseTab(IElement? tab, string kind) {
      var list = new List<FlightInfo>();
      if (tab is null) return list;

      // The board is a carousel: one or more slides per day, each tagged with data-date="dd.MM.yyyy"
      var slides = tab.QuerySelectorAll("li.carousel-slide").ToList();
      if (slides.Count == 0) slides = [tab];
      foreach (var slide in slides) {
         string? date = DateOnly.TryParseExact(slide.GetAttribute("data-date") ?? "", "dd.MM.yyyy", out var d)
            ? d.ToString("yyyy-MM-dd") : null;
         foreach (var row in slide.QuerySelectorAll(".c-flights-info_body")) {
            var info = ParseRow(row, kind, date);
            if (info is not null) list.Add(info);
         }
      }
      return list;
   }

   static FlightInfo? ParseRow(IElement row, string kind, string? date) {
      var number = Text(row, ".flight-info_number");
      if (string.IsNullOrEmpty(number)) return null;

      string? iata = null;
      var href = row.QuerySelector(".flight-info_booking a")?.GetAttribute("href");
      if (href is not null) {
         var q = HttpUtility.ParseQueryString(new Uri(new Uri("https://x"), HttpUtility.HtmlDecode(href)).Query);
         iata = q["tx_booking_result[destination]"];
      }

      return new FlightInfo(
         Kind: kind,
         Flight: number,
         Airline: row.QuerySelector(".flight-info_airline [data-adtitle]")?.GetAttribute("data-adtitle") ?? Text(row, ".flight-info_airline"),
         Airport: Text(row, kind == "dep" ? ".flight-info_destination" : ".flight-info_origin"),
         AirportIata: iata,
         Sched: Text(row, kind == "dep" ? ".flight-info_departure" : ".flight-info_arrival"),
         Est: Text(row, ".flight-info_expected"),
         Status: Text(row, ".flight-info_status") ?? row.QuerySelector(".flight-info_icon img")?.GetAttribute("alt"),
         Terminal: Text(row, ".flight-info_terminal"),
         Counter: Text(row, ".flight-info_counter"),
         Gate: Text(row, ".flight-info_gate"),
         Date: date);
   }

   /// <summary>Cell text without the mobile-only headings ("Gate&amp;nbsp;"), whitespace collapsed.</summary>
   static string? Text(IElement row, string selector) {
      var cell = row.QuerySelector(selector);
      if (cell is null) return null;
      var clone = (IElement)cell.Clone();
      foreach (var h in clone.QuerySelectorAll(".c-heading-mobile").ToList()) h.Remove();
      var text = Whitespace().Replace(clone.TextContent.Replace(' ', ' '), " ").Trim();
      text = text.Replace(" - ", "–").Replace(" -", "–");
      return text.Length == 0 ? null : text;
   }

   [GeneratedRegex(@"\s+")]
   private static partial Regex Whitespace();
}
