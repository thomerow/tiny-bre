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
   readonly Lock m_lock = new();

   IReadOnlyList<AircraftDto> m_aircraft = [];
   string? m_adsbSource;
   DateTimeOffset? m_adsbAt;
   BoardSnapshot m_board = BoardSnapshot.Empty;
   WeatherInfo? m_weather;
   IReadOnlyList<TramTrip> m_trams = [];

   /// <summary>Replaces the live aircraft list and records which provider delivered it.</summary>
   /// <param name="aircraft">Aircraft from the latest ADS-B poll.</param>
   /// <param name="source">Name of the provider, e.g. <c>"adsb.fi"</c>.</param>
   public void SetAircraft(IReadOnlyList<AircraftDto> aircraft, string source) {
      lock (m_lock) { m_aircraft = aircraft; m_adsbSource = source; m_adsbAt = DateTimeOffset.UtcNow; }
   }

   /// <summary>Replaces the flight board.</summary>
   public void SetBoard(BoardSnapshot board) {
      lock (m_lock) m_board = board;
   }

   /// <summary>Replaces the decoded METAR.</summary>
   public void SetWeather(WeatherInfo weather) {
      lock (m_lock) m_weather = weather;
   }

   /// <summary>Replaces the tram trips.</summary>
   public void SetTrams(IReadOnlyList<TramTrip> trams) {
      lock (m_lock) m_trams = trams;
   }

   /// <summary>Returns the latest tram trips.</summary>
   public IReadOnlyList<TramTrip> ReadTrams() {
      lock (m_lock) return m_trams;
   }

   /// <summary>Returns a consistent copy of the aircraft, board and weather together with the source status.</summary>
   public (IReadOnlyList<AircraftDto> Aircraft, BoardSnapshot Board, WeatherInfo? Weather, SourceStatus Status) Read() {
      lock (m_lock) {
         return (m_aircraft, m_board, m_weather,
            new SourceStatus(m_adsbSource, m_adsbAt, m_board.FetchedAt, m_weather?.ObservedAt is null ? null : DateTimeOffset.UtcNow));
      }
   }
}
