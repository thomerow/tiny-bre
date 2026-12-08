// Model extent and conversions from geographic and UTM coordinates into the local frame.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

using TinyBre.Server.Geo;

namespace TinyBre.Prep;

/// <summary>Model extent in local metres (x east, y north, origin EDDW ARP).</summary>
public static class Area {
   /// <summary>The model area: 5.4 × 3.5 km around the airport.</summary>
   public static readonly Geometry.Box Box = new(-2600, -1800, 2800, 1700);

   /// <summary>The model area as a WGS84 bounding box (south, west, north, east), e.g. for Overpass queries.</summary>
   public static (double S, double W, double N, double E) LatLonBox() {
      var (s, w) = LocalProjection.ToWgs84(Box.MinX, Box.MinY);
      var (n, e) = LocalProjection.ToWgs84(Box.MaxX, Box.MaxY);
      return (s, w, n, e);
   }

   /// <summary>Converts WGS84 coordinates into local metres.</summary>
   public static P2 FromLatLon(double lat, double lon) {
      var (x, y) = LocalProjection.ToLocal(lat, lon);
      return new P2(x, y);
   }

   /// <summary>Converts ETRS89/UTM zone 32N coordinates into local metres.</summary>
   /// <param name="e">Easting in metres.</param>
   /// <param name="n">Northing in metres.</param>
   public static P2 FromUtm(double e, double n) {
      var (lat, lon) = Utm.ToWgs84(e, n);
      return FromLatLon(lat, lon);
   }
}
