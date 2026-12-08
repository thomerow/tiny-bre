// Thread-safe store for the latest data of every live source.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

namespace TinyBre.Server.Live;

/// <summary>
/// Holds the latest raw data of each source. The merged snapshot is built on
/// request (cheap: only a few dozen aircraft).
/// </summary>
public sealed class LiveState {
   readonly Lock _lock = new();

   IReadOnlyList<AircraftDto> _aircraft = [];
   string? _adsbSource;
   DateTimeOffset? _adsbAt;
   BoardSnapshot _board = BoardSnapshot.Empty;
   WeatherInfo? _weather;
   IReadOnlyList<TramTrip> _trams = [];

   /// <summary>Replaces the live aircraft list and records which provider delivered it.</summary>
   /// <param name="aircraft">Aircraft from the latest ADS-B poll.</param>
   /// <param name="source">Name of the provider, e.g. <c>"adsb.fi"</c>.</param>
   public void SetAircraft(IReadOnlyList<AircraftDto> aircraft, string source) {
      lock (_lock) { _aircraft = aircraft; _adsbSource = source; _adsbAt = DateTimeOffset.UtcNow; }
   }

   /// <summary>Replaces the flight board.</summary>
   public void SetBoard(BoardSnapshot board) {
      lock (_lock) _board = board;
   }

   /// <summary>Replaces the decoded METAR.</summary>
   public void SetWeather(WeatherInfo weather) {
      lock (_lock) _weather = weather;
   }

   /// <summary>Replaces the tram trips.</summary>
   public void SetTrams(IReadOnlyList<TramTrip> trams) {
      lock (_lock) _trams = trams;
   }

   /// <summary>Returns the latest tram trips.</summary>
   public IReadOnlyList<TramTrip> ReadTrams() {
      lock (_lock) return _trams;
   }

   /// <summary>Returns a consistent copy of the aircraft, board and weather together with the source status.</summary>
   public (IReadOnlyList<AircraftDto> Aircraft, BoardSnapshot Board, WeatherInfo? Weather, SourceStatus Status) Read() {
      lock (_lock) {
         return (_aircraft, _board, _weather,
            new SourceStatus(_adsbSource, _adsbAt, _board.FetchedAt, _weather?.ObservedAt is null ? null : DateTimeOffset.UtcNow));
      }
   }
}
