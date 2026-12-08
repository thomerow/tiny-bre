// Model extent and conversions from geographic and UTM coordinates into the local frame.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

using TinyBre.Server.Geo;

namespace TinyBre.Prep;

/// <summary>Model extent in local metres (x east, y north, origin EDDW ARP).</summary>
public static class Area {
   public static readonly Geometry.Box Box = new(-2600, -1800, 2800, 1700);

   public static (double S, double W, double N, double E) LatLonBox() {
      var (s, w) = LocalProjection.ToWgs84(Box.MinX, Box.MinY);
      var (n, e) = LocalProjection.ToWgs84(Box.MaxX, Box.MaxY);
      return (s, w, n, e);
   }

   public static P2 FromLatLon(double lat, double lon) {
      var (x, y) = LocalProjection.ToLocal(lat, lon);
      return new P2(x, y);
   }

   public static P2 FromUtm(double e, double n) {
      var (lat, lon) = Utm.ToWgs84(e, n);
      return FromLatLon(lat, lon);
   }
}
