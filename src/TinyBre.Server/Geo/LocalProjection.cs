// Local flat coordinate system in metres around Bremen airport, shared by the server and the prep
// tool.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

namespace TinyBre.Server.Geo;

/// <summary>
/// Local flat coordinate system in metres around Bremen airport.
/// x = east, y = north. Within a few tens of kilometres of the origin the
/// error versus a proper projection is negligible.
/// </summary>
public static class LocalProjection {
   // EDDW aerodrome reference point (ARP), roughly mid-runway 08/26
   public const double OriginLat = 53.0475;
   public const double OriginLon = 8.7867;

   static readonly double Phi = OriginLat * Math.PI / 180.0;

   // Metres per degree at the origin latitude (WGS84 series expansion)
   public static readonly double MetersPerDegLat =
      111132.92 - 559.82 * Math.Cos(2 * Phi) + 1.175 * Math.Cos(4 * Phi) - 0.0023 * Math.Cos(6 * Phi);

   public static readonly double MetersPerDegLon =
      111412.84 * Math.Cos(Phi) - 93.5 * Math.Cos(3 * Phi) + 0.118 * Math.Cos(5 * Phi);

   public static (double X, double Y) ToLocal(double lat, double lon) =>
      ((lon - OriginLon) * MetersPerDegLon, (lat - OriginLat) * MetersPerDegLat);

   public static (double Lat, double Lon) ToWgs84(double x, double y) =>
      (OriginLat + y / MetersPerDegLat, OriginLon + x / MetersPerDegLon);
}
