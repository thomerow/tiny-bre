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

   public void SetAircraft(IReadOnlyList<AircraftDto> aircraft, string source) {
      lock (_lock) { _aircraft = aircraft; _adsbSource = source; _adsbAt = DateTimeOffset.UtcNow; }
   }

   public void SetBoard(BoardSnapshot board) {
      lock (_lock) _board = board;
   }

   public void SetWeather(WeatherInfo weather) {
      lock (_lock) _weather = weather;
   }

   public void SetTrams(IReadOnlyList<TramTrip> trams) {
      lock (_lock) _trams = trams;
   }

   public IReadOnlyList<TramTrip> ReadTrams() {
      lock (_lock) return _trams;
   }

   public (IReadOnlyList<AircraftDto> Aircraft, BoardSnapshot Board, WeatherInfo? Weather, SourceStatus Status) Read() {
      lock (_lock)
         return (_aircraft, _board, _weather,
            new SourceStatus(_adsbSource, _adsbAt, _board.FetchedAt, _weather?.ObservedAt is null ? null : DateTimeOffset.UtcNow));
   }
}
