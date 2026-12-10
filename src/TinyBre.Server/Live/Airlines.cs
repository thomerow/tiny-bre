// Lookup tables from ICAO callsign prefixes to airline IATA codes and livery keys.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

namespace TinyBre.Server.Live;

/// <summary>
/// Small lookup table: ICAO callsign prefix → airline IATA code.
/// Covers airlines serving Bremen regularly plus frequent overflights.
/// </summary>
public static class Airlines {
   static readonly Dictionary<string, string> s_icaoToIata = new(StringComparer.OrdinalIgnoreCase) {
      ["DLH"] = "LH",
      ["CLH"] = "LH",
      ["LHX"] = "LH",
      ["KLM"] = "KL",
      ["KLC"] = "KL",
      ["AFR"] = "AF",
      ["HOP"] = "AF",
      ["RYR"] = "FR",
      ["RUK"] = "FR",
      ["MAY"] = "FR",
      ["LDA"] = "FR",
      ["EWG"] = "EW",
      ["EWL"] = "EW",
      ["OCN"] = "EW",
      ["TUI"] = "X3",
      ["TFL"] = "OR",
      ["CFG"] = "DE",
      ["CDE"] = "DE",
      ["SXS"] = "XQ",
      ["PGT"] = "PC",
      ["SDR"] = "SR",
      ["MBU"] = "2M",
      ["GXL"] = "LW",
      ["CAI"] = "XC",
      ["CXI"] = "XR",
      ["AUA"] = "OS",
      ["SWR"] = "LX",
      ["BEL"] = "SN",
      ["LOT"] = "LO",
      ["THY"] = "TK",
      ["SAS"] = "SK",
      ["FIN"] = "AY",
      ["BTI"] = "BT",
      ["NOZ"] = "DY",
      ["NAX"] = "DY",
      ["NSZ"] = "D8",
      ["WZZ"] = "W6",
      ["WMT"] = "W4",
      ["EZY"] = "U2",
      ["EJU"] = "U2",
      ["EZS"] = "DS",
      ["BAW"] = "BA",
      ["SHT"] = "BA",
      ["IBE"] = "IB",
      ["VLG"] = "VY",
      ["DAT"] = "DX",
      ["MSR"] = "MS",
      ["UAE"] = "EK",
      ["QTR"] = "QR",
      ["SUS"] = "SU",
      ["AEE"] = "A3",
      ["TAP"] = "TP",
      ["ITY"] = "AZ",
      ["BCS"] = "QY",
      ["DHK"] = "D0",
      ["DHL"] = "ES",
   };

   // No IATA code, but a dedicated livery
   static readonly HashSet<string> s_specialLiveries = ["GAF", "BGA", "AIB", "CHX", "BPO"];

   /// <summary>Maps an ICAO airline code to its IATA code.</summary>
   /// <param name="icao">ICAO airline code, e.g. <c>"DLH"</c>.</param>
   /// <returns>The IATA code, e.g. <c>"LH"</c>, or null for unknown airlines.</returns>
   public static string? ToIata(string? icao) =>
      icao is not null && s_icaoToIata.TryGetValue(icao, out var iata) ? iata : null;

   /// <summary>Splits "DLH5YA" into ("DLH", "5YA"). Returns null for registrations like "DEABC".</summary>
   public static (string Prefix, string Number)? SplitCallsign(string? callsign) {
      if (string.IsNullOrWhiteSpace(callsign) || callsign.Length < 4) return null;
      var cs = callsign.Trim().ToUpperInvariant();
      if (!char.IsLetter(cs[0]) || !char.IsLetter(cs[1]) || !char.IsLetter(cs[2]) || !char.IsDigit(cs[3])) {
         return null;
      }
      return (cs[..3], cs[3..]);
   }

   /// <summary>Airline prefix used for the livery (known airlines and a few special cases only).</summary>
   public static string? LiveryFor(string? callsign, string? type) {
      if (type is "A3ST" or "A337") return "BGA"; // Airbus Beluga
      var split = SplitCallsign(callsign);
      if (split is null) return null;
      var prefix = split.Value.Prefix;
      return s_icaoToIata.ContainsKey(prefix) || s_specialLiveries.Contains(prefix) ? prefix : null;
   }

   /// <summary>"LH 2108" → ("LH", "2108"), leading zeros removed.</summary>
   public static (string Airline, string Number)? SplitFlightNumber(string flight) {
      var f = flight.Replace(" ", "").ToUpperInvariant();
      if (f.Length < 3) return null;
      var num = f[2..].TrimStart('0');
      return (f[..2], num.Length == 0 ? "0" : num);
   }
}
