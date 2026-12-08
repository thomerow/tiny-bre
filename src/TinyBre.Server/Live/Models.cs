// Data transfer records of the live API: aircraft, flights, weather and the merged snapshot.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

namespace TinyBre.Server.Live;

/// <summary>One row of the airport's flight board.</summary>
/// <param name="Kind"><c>"dep"</c> or <c>"arr"</c>.</param>
/// <param name="Flight">Flight number as shown on the board, e.g. <c>"LH 2108"</c>.</param>
/// <param name="Airline">Airline name, e.g. <c>"Lufthansa"</c>.</param>
/// <param name="Airport">Destination (departures) or origin (arrivals) as plain text.</param>
/// <param name="AirportIata">IATA code of <paramref name="Airport"/>, if known.</param>
/// <param name="Sched">Scheduled local time, e.g. <c>"06:15"</c>.</param>
/// <param name="Est">Expected local time, if the board shows one.</param>
/// <param name="Status">Status as shown on the board (German): "gestartet", "gelandet", "Boarding" …</param>
/// <param name="Terminal">Terminal, if shown.</param>
/// <param name="Counter">Check-in counters, if shown.</param>
/// <param name="Gate">Gate, if shown.</param>
/// <param name="Date">Local date of the board day, e.g. <c>"2026-12-03"</c>.</param>
public record FlightInfo(
   string Kind,
   string Flight,
   string? Airline,
   string? Airport,
   string? AirportIata,
   string? Sched,
   string? Est,
   string? Status,
   string? Terminal,
   string? Counter,
   string? Gate,
   string? Date);

/// <summary>Standard route of a callsign from the VRS standing data.</summary>
/// <param name="From">IATA code of the first airport.</param>
/// <param name="To">IATA code of the last airport.</param>
/// <param name="Codes">All IATA codes of the route, dash-separated, e.g. <c>"BRE-MUC"</c>.</param>
public record RouteInfo(string? From, string? To, string? Codes);

/// <summary>One aircraft as sent to the frontend.</summary>
/// <param name="Hex">ICAO 24-bit address in hex.</param>
/// <param name="Callsign">Callsign without padding, if transmitted.</param>
/// <param name="Reg">Registration, e.g. <c>"D-AINK"</c>.</param>
/// <param name="Type">ICAO type designator, e.g. <c>"A20N"</c>.</param>
/// <param name="Desc">Type description from the ADS-B source.</param>
/// <param name="Category">ADS-B emitter category, e.g. <c>"A3"</c>.</param>
/// <param name="Pos">Position in local metres: <c>[x east, y north]</c>.</param>
/// <param name="Alt">Altitude in feet above MSL, QNH-corrected; 0 on the ground.</param>
/// <param name="Ground">Whether the aircraft is on the ground.</param>
/// <param name="Speed">Ground speed in knots.</param>
/// <param name="Heading">Heading or track in degrees.</param>
/// <param name="Climb">Vertical rate in ft/min.</param>
/// <param name="Squawk">Transponder code.</param>
/// <param name="SeenAt">Unix time in ms of the last position.</param>
/// <param name="Flight">Matched flight board entry, if any.</param>
/// <param name="Route">Standard route of the callsign, if known.</param>
/// <param name="Livery">ICAO airline code used to pick the livery.</param>
/// <param name="Source">Kind of position source (e.g. <c>"adsb_icao"</c>, <c>"mlat"</c>), else the provider name.</param>
/// <param name="ParkedSince">Unix time in ms; set when the aircraft is kept after it stopped transmitting.</param>
public record AircraftDto(
   string Hex,
   string? Callsign,
   string? Reg,
   string? Type,
   string? Desc,
   string? Category,
   double[] Pos,
   int Alt,
   bool Ground,
   double? Speed,
   double? Heading,
   int? Climb,
   string? Squawk,
   long SeenAt,
   FlightInfo? Flight,
   RouteInfo? Route,
   string? Livery,
   string Source,
   long? ParkedSince = null);

/// <summary>Decoded EDDW METAR plus the runway in use.</summary>
/// <param name="Raw">The raw METAR text.</param>
/// <param name="ObservedAt">Observation time.</param>
/// <param name="WindDir">Wind direction in degrees; null for variable wind.</param>
/// <param name="WindSpeed">Wind speed in knots.</param>
/// <param name="WindGust">Gusts in knots.</param>
/// <param name="Visibility">Visibility as reported by aviationweather.gov in statute miles, e.g. <c>"6+"</c>.</param>
/// <param name="Temp">Temperature in °C.</param>
/// <param name="Dewpoint">Dew point in °C.</param>
/// <param name="Qnh">QNH in hPa.</param>
/// <param name="Wx">Present weather codes, e.g. <c>"-RA BR"</c>.</param>
/// <param name="Clouds">Cloud layers as reported.</param>
/// <param name="Runway">Runway in use: <c>"08"</c> or <c>"26"</c>.</param>
/// <param name="RunwaySource">How the runway was determined: <c>"traffic"</c>, <c>"wind"</c> or <c>"default"</c>.</param>
/// <param name="Category">Flight category: VFR, MVFR, IFR or LIFR.</param>
public record WeatherInfo(
   string? Raw,
   DateTimeOffset? ObservedAt,
   int? WindDir,
   int? WindSpeed,
   int? WindGust,
   string? Visibility,
   double? Temp,
   double? Dewpoint,
   int? Qnh,
   string? Wx,
   IReadOnlyList<CloudLayer> Clouds,
   string Runway,
   string RunwaySource,
   string? Category);

/// <summary>One cloud layer of a METAR.</summary>
/// <param name="Cover">Coverage code: FEW, SCT, BKN, OVC …</param>
/// <param name="Base">Cloud base in feet above ground.</param>
public record CloudLayer(string Cover, int? Base);

/// <summary>Response of <c>GET /api/live</c>.</summary>
/// <param name="Now">Server time in Unix ms; the frontend corrects its clock offset with it.</param>
/// <param name="Aircraft">Live and parked aircraft.</param>
/// <param name="Board">Today's flight board.</param>
/// <param name="Weather">Current weather, if a METAR has been fetched.</param>
/// <param name="Sources">Freshness of the individual sources.</param>
public record LiveSnapshot(
   long Now,
   IReadOnlyList<AircraftDto> Aircraft,
   BoardSnapshot Board,
   WeatherInfo? Weather,
   SourceStatus Sources);

/// <summary>A tram trip in or near the model area, as segments between consecutive stops.</summary>
/// <param name="Id">Transitous trip id.</param>
/// <param name="Line">Line name, e.g. <c>"6"</c>.</param>
/// <param name="RealTime">Whether the times come from real-time data.</param>
/// <param name="Segments">Segments between consecutive stops, in driving order.</param>
/// <param name="Headsign">Destination shown on the tram.</param>
/// <param name="Color">Line colour as <c>#rrggbb</c>, if the feed has one.</param>
/// <param name="TextColor">Text colour on the line colour as <c>#rrggbb</c>.</param>
public record TramTrip(string Id, string Line, bool RealTime, IReadOnlyList<TramSegment> Segments,
   string? Headsign = null, string? Color = null, string? TextColor = null);

/// <summary>A tram ride between two consecutive stops. Times are Unix ms.</summary>
/// <param name="From">Name of the stop the segment starts at.</param>
/// <param name="To">Name of the stop the segment ends at.</param>
/// <param name="Dep">Departure, real time if available, else scheduled.</param>
/// <param name="Arr">Arrival, real time if available, else scheduled.</param>
/// <param name="SchedDep">Scheduled departure.</param>
/// <param name="SchedArr">Scheduled arrival.</param>
/// <param name="Pts">Polyline in local metres, flat: <c>[x0, y0, x1, y1, …]</c>.</param>
public record TramSegment(string From, string To, long Dep, long Arr, long SchedDep, long SchedArr, double[] Pts);

/// <summary>Today's flight board.</summary>
/// <param name="FetchedAt">When the board was last fetched successfully; null before the first success.</param>
/// <param name="Dep">Departures.</param>
/// <param name="Arr">Arrivals.</param>
public record BoardSnapshot(DateTimeOffset? FetchedAt, IReadOnlyList<FlightInfo> Dep, IReadOnlyList<FlightInfo> Arr) {
   /// <summary>Board before the first successful fetch.</summary>
   public static readonly BoardSnapshot Empty = new(null, [], []);
}

/// <summary>Freshness of the live sources, shown in the UI.</summary>
/// <param name="Adsb">Name of the ADS-B provider that delivered the last update.</param>
/// <param name="AdsbAt">Time of the last ADS-B update.</param>
/// <param name="BoardAt">Time of the last successful flight board fetch.</param>
/// <param name="WeatherAt">Set to the snapshot time while a METAR is available, else null.</param>
public record SourceStatus(string? Adsb, DateTimeOffset? AdsbAt, DateTimeOffset? BoardAt, DateTimeOffset? WeatherAt);
