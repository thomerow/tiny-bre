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
   /// <summary>Latitude of the origin: the EDDW aerodrome reference point (ARP), roughly mid-runway 08/26.</summary>
   public const double OriginLat = 53.0475;

   /// <summary>Longitude of the origin (EDDW ARP).</summary>
   public const double OriginLon = 8.7867;

   static readonly double s_phi = OriginLat * Math.PI / 180.0;

   /// <summary>Metres per degree of latitude at the origin (WGS84 series expansion).</summary>
   public static readonly double MetersPerDegLat =
      111132.92 - 559.82 * Math.Cos(2 * s_phi) + 1.175 * Math.Cos(4 * s_phi) - 0.0023 * Math.Cos(6 * s_phi);

   /// <summary>Metres per degree of longitude at the origin latitude (WGS84 series expansion).</summary>
   public static readonly double MetersPerDegLon =
      111412.84 * Math.Cos(s_phi) - 93.5 * Math.Cos(3 * s_phi) + 0.118 * Math.Cos(5 * s_phi);

   /// <summary>Converts WGS84 coordinates into local metres.</summary>
   /// <returns>Metres east (<c>X</c>) and north (<c>Y</c>) of the origin.</returns>
   /// <example>
   /// <code>
   /// var (x, y) = LocalProjection.ToLocal(53.0475, 8.7867); // (0, 0)
   /// </code>
   /// </example>
   public static (double X, double Y) ToLocal(double lat, double lon) =>
      ((lon - OriginLon) * MetersPerDegLon, (lat - OriginLat) * MetersPerDegLat);

   /// <summary>Converts local metres back into WGS84 coordinates; the inverse of <see cref="ToLocal"/>.</summary>
   /// <param name="x">Metres east of the origin.</param>
   /// <param name="y">Metres north of the origin.</param>
   public static (double Lat, double Lon) ToWgs84(double x, double y) =>
      (OriginLat + y / MetersPerDegLat, OriginLon + x / MetersPerDegLon);
}
