// Conversion between ETRS89/UTM zone 32N and geographic coordinates.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

namespace TinyBre.Prep;

/// <summary>ETRS89/UTM zone 32N (EPSG:25832) ↔ geographic coordinates (GRS80 ≈ WGS84).</summary>
public static class Utm {
   const double A = 6378137.0;
   const double F = 1 / 298.257222101;
   const double K0 = 0.9996;
   const double FalseEasting = 500000.0;
   const double Lon0 = 9.0 * Math.PI / 180.0; // Zone 32

   static readonly double s_e2 = F * (2 - F);
   static readonly double s_ep2 = s_e2 / (1 - s_e2);

   /// <summary>Converts UTM zone 32N coordinates into geographic coordinates.</summary>
   /// <param name="easting">Easting in metres, including the false easting of 500 000 m.</param>
   /// <param name="northing">Northing in metres.</param>
   /// <returns>Latitude and longitude in degrees.</returns>
   public static (double Lat, double Lon) ToWgs84(double easting, double northing) {
      var x = easting - FalseEasting;
      var y = northing;
      var e1 = (1 - Math.Sqrt(1 - s_e2)) / (1 + Math.Sqrt(1 - s_e2));
      var m = y / K0;
      var mu = m / (A * (1 - s_e2 / 4 - 3 * s_e2 * s_e2 / 64 - 5 * s_e2 * s_e2 * s_e2 / 256));
      var phi1 = mu
         + (3 * e1 / 2 - 27 * Math.Pow(e1, 3) / 32) * Math.Sin(2 * mu)
         + (21 * e1 * e1 / 16 - 55 * Math.Pow(e1, 4) / 32) * Math.Sin(4 * mu)
         + (151 * Math.Pow(e1, 3) / 96) * Math.Sin(6 * mu)
         + (1097 * Math.Pow(e1, 4) / 512) * Math.Sin(8 * mu);

      var sin1 = Math.Sin(phi1); var cos1 = Math.Cos(phi1); var tan1 = Math.Tan(phi1);
      var n1 = A / Math.Sqrt(1 - s_e2 * sin1 * sin1);
      var t1 = tan1 * tan1;
      var c1 = s_ep2 * cos1 * cos1;
      var r1 = A * (1 - s_e2) / Math.Pow(1 - s_e2 * sin1 * sin1, 1.5);
      var d = x / (n1 * K0);

      var lat = phi1 - (n1 * tan1 / r1) * (d * d / 2
         - (5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * s_ep2) * Math.Pow(d, 4) / 24
         + (61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * s_ep2 - 3 * c1 * c1) * Math.Pow(d, 6) / 720);
      var lon = Lon0 + (d
         - (1 + 2 * t1 + c1) * Math.Pow(d, 3) / 6
         + (5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * s_ep2 + 24 * t1 * t1) * Math.Pow(d, 5) / 120) / cos1;

      return (lat * 180 / Math.PI, lon * 180 / Math.PI);
   }

   /// <summary>Converts geographic coordinates into UTM zone 32N; the inverse of <see cref="ToWgs84"/>.</summary>
   /// <param name="latDeg">Latitude in degrees.</param>
   /// <param name="lonDeg">Longitude in degrees.</param>
   /// <returns>Easting and northing in metres.</returns>
   public static (double E, double N) FromWgs84(double latDeg, double lonDeg) {
      var lat = latDeg * Math.PI / 180; var lon = lonDeg * Math.PI / 180;
      var n = A / Math.Sqrt(1 - s_e2 * Math.Sin(lat) * Math.Sin(lat));
      var t = Math.Tan(lat) * Math.Tan(lat);
      var c = s_ep2 * Math.Cos(lat) * Math.Cos(lat);
      var a = Math.Cos(lat) * (lon - Lon0);
      var m = A * ((1 - s_e2 / 4 - 3 * s_e2 * s_e2 / 64 - 5 * Math.Pow(s_e2, 3) / 256) * lat
         - (3 * s_e2 / 8 + 3 * s_e2 * s_e2 / 32 + 45 * Math.Pow(s_e2, 3) / 1024) * Math.Sin(2 * lat)
         + (15 * s_e2 * s_e2 / 256 + 45 * Math.Pow(s_e2, 3) / 1024) * Math.Sin(4 * lat)
         - (35 * Math.Pow(s_e2, 3) / 3072) * Math.Sin(6 * lat));
      var e = FalseEasting + K0 * n * (a + (1 - t + c) * Math.Pow(a, 3) / 6
         + (5 - 18 * t + t * t + 72 * c - 58 * s_ep2) * Math.Pow(a, 5) / 120);
      var nn = K0 * (m + n * Math.Tan(lat) * (a * a / 2 + (5 - t + 9 * c + 4 * c * c) * Math.Pow(a, 4) / 24
         + (61 - 58 * t + t * t + 600 * c - 330 * s_ep2) * Math.Pow(a, 6) / 720));
      return (e, nn);
   }
}
