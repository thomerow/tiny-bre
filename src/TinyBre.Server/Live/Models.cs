// Data transfer records of the live API: aircraft, flights, weather and the merged snapshot.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

namespace TinyBre.Server.Live;

public record FlightInfo(
   string Kind,          // "dep" | "arr"
   string Flight,        // "LH 2108"
   string? Airline,      // "Lufthansa"
   string? Airport,      // destination or origin (plain text)
   string? AirportIata,  // if known
   string? Sched,        // "06:15" local time
   string? Est,
   string? Status,       // as shown on the board: "gestartet", "gelandet", "Boarding" …
   string? Terminal,
   string? Counter,
   string? Gate,
   string? Date);         // "2026-12-03" (local date of the board day)

public record RouteInfo(string? From, string? To, string? Codes);

public record AircraftDto(
   string Hex,
   string? Callsign,
   string? Reg,
   string? Type,
   string? Desc,
   string? Category,
   double[] Pos,          // local metres [x east, y north]
   int Alt,               // feet above MSL, QNH-corrected (0 on ground)
   bool Ground,
   double? Speed,         // knots
   double? Heading,       // degrees
   int? Climb,            // ft/min
   string? Squawk,
   long SeenAt,           // Unix ms of last position
   FlightInfo? Flight,
   RouteInfo? Route,
   string? Livery,        // ICAO airline code used to pick the livery
   string Source,
   long? ParkedSince = null); // Unix ms; set when the aircraft is kept after it stopped transmitting

public record WeatherInfo(
   string? Raw,
   DateTimeOffset? ObservedAt,
   int? WindDir,          // null = variable
   int? WindSpeed,
   int? WindGust,
   string? Visibility,
   double? Temp,
   double? Dewpoint,
   int? Qnh,
   string? Wx,
   IReadOnlyList<CloudLayer> Clouds,
   string Runway,         // "08" or "26"
   string RunwaySource,   // "traffic" | "wind" | "default"
   string? Category);     // VFR/MVFR/IFR/LIFR

public record CloudLayer(string Cover, int? Base);

public record LiveSnapshot(
   long Now,
   IReadOnlyList<AircraftDto> Aircraft,
   BoardSnapshot Board,
   WeatherInfo? Weather,
   SourceStatus Sources);

/// <summary>A tram trip in or near the model area, as segments between consecutive stops.</summary>
public record TramTrip(string Id, string Line, bool RealTime, IReadOnlyList<TramSegment> Segments,
   string? Headsign = null, string? Color = null, string? TextColor = null);

/// <summary>Times in Unix ms (real time if available, else scheduled); Pts = flat local [x, y, …].</summary>
public record TramSegment(string From, string To, long Dep, long Arr, long SchedDep, long SchedArr, double[] Pts);

public record BoardSnapshot(DateTimeOffset? FetchedAt, IReadOnlyList<FlightInfo> Dep, IReadOnlyList<FlightInfo> Arr) {
   public static readonly BoardSnapshot Empty = new(null, [], []);
}

public record SourceStatus(string? Adsb, DateTimeOffset? AdsbAt, DateTimeOffset? BoardAt, DateTimeOffset? WeatherAt);
