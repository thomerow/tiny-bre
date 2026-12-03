# Tiny BRE

A small, comic-style live miniature of **Bremen Airport (BRE / EDDW)** in the browser, inspired by
[tinysfo.com](https://tinysfo.com/). Everything is built from publicly available data.

- Oblique 3D diorama rendered with three.js: flat-colour ground from OpenStreetMap, LoD2 buildings
  with toon shading, screen-space ink outlines.
- Live aircraft from ADS-B (adsb.fi, fallback adsb.lol) with procedural low-poly models and airline
  liveries, smooth dead-reckoning between updates, nav lights, beacons and strobes.
- Live flight board scraped from bremen-airport.com and matched to aircraft.
- Stand-place: aircraft that switch off their transponder on the apron stay visible, snapped onto
  the nearest OSM stand, until they transmit again or another aircraft takes the spot
  (kept in `App_Data/parked.json` across restarts).
- Weather from the EDDW METAR; runway in use inferred from traffic (fallback: wind).
- Trams (BSAG lines 1, 4, 6 and 8) running along their tracks by timetable, or by real time where
  Transitous has it, in a low-poly model after the Bremen GT8N-1; tap one for its next stop.
- Simulated airfield lighting at real OSM light positions (approach lights incl. sequenced
  flashers, threshold, edge, centreline and taxiway edge lights), switched by daylight and visibility:
  dimmed in a clear dark night, sequenced flashers only in poor visibility, and in the quiet night
  hours (23:30–05:30) only switched on for approaching, departing or taxiing traffic or a flight due
  on the board.
- Lit windows at dusk and at night: a window grid per building category (houses warm, offices and
  public buildings cool white, the terminal mostly lit while the airport operates), with the share
  of lit windows following the time of day. Preview with `?sun=-15&clock=22:30`.
- Street lights along lit OSM ways (warm white LED, glowing luminaires and pools of light, low-poly
  masts close up; none airside) and apron floodlight masts at the apron edge in front of the stands,
  switched by a twilight sensor and dimmed in the quiet night hours. Trees near a lamp are lit by
  it, and trams run with headlights and tail lights after dusk. Aircraft switch landing and taxi
  lights by phase of flight (taxiing, take-off and landing roll, airborne).
- UI localized in de-DE and en-US.

## Running

Requirements: .NET 10 SDK.

```sh
# 1. Build the static geodata once (cached under tools/cache, output in wwwroot/data)
dotnet run --project tools/TinyBre.Prep -- all        # "refresh" re-queries Overpass

# 2. Start the server
dotnet run --project src/TinyBre.Server --launch-profile http
# → http://localhost:5024

# …or reachable from other devices in the local network (phone, tablet)
dotnet run --project src/TinyBre.Server --launch-profile lan
# → http://<PC-IP>:5024 (Windows asks for a firewall exception on first start; allow "Private")
```

Development switches (query string):

| Parameter   | Effect                                                              |
|-------------|---------------------------------------------------------------------|
| `?demo=1`   | Mixes synthetic aircraft into the live feed (parked, approach, Beluga, helicopter) |
| `?sun=-10`  | Forces the sun elevation in degrees, e.g. to preview night lighting |

Controls: drag to pan, wheel/pinch to zoom, right-drag (or Shift/Ctrl-drag) to rotate and tilt,
`R` turns the map north up and looks straight down; clicking the compass rose turns it north.
Touch: two fingers rotate, zoom and pan around the point between them; two fingers side by side
swiped up/down tilt the view. Click an aircraft for details, click a tracked flight on the board
to jump to it.

## Architecture

```
src/TinyBre.Server/          ASP.NET Core minimal API + static frontend
  Live/AdsbPoller.cs         ADS-B every 2 s (adsb.fi → adsb.lol fallback)
  Live/FlightBoardScraper.cs bremen-airport.com daily schedule every 3 min (AngleSharp)
  Live/MetarPoller.cs        METAR every 5 min (aviationweather.gov)
  Live/TramPoller.cs         tram trip segments in the model area every minute (Transitous) → GET /api/trams
  Live/RouteService.cs       standard routes per callsign (VRS standing data via adsb.lol), cached
  Live/ParkedAircraft.cs     keeps aircraft that went silent on their stand
  Live/SnapshotBuilder.cs    merges everything into GET /api/live, matches aircraft ↔ flights
  wwwroot/js/                three.js frontend (no build step, ES modules + import map)
tools/TinyBre.Prep/          one-off data preparation
  Osm.cs                     Overpass → classified, clipped areas/lines/points → data/airport.json
  Lod2.cs                    LoD2 CityGML → compact indexed mesh → data/buildings.bin/.json
  RemoteZip.cs               reads only the needed tiles from the 400 MB LoD2 zip via HTTP ranges
```

All geometry uses a local metric frame centred on the EDDW reference point (x east, y north).

## Data sources and licences

| Data                     | Source                                                   | Licence / terms                    |
|--------------------------|----------------------------------------------------------|------------------------------------|
| Map features, lights     | © OpenStreetMap contributors                             | ODbL                               |
| 3D buildings (LoD2)      | Landesamt GeoInformation Bremen                          | CC BY 4.0 (verify before publishing) |
| Fallback buildings (Lower Saxony) | OpenStreetMap                                   | ODbL                               |
| Aircraft positions       | adsb.fi open data, adsb.lol                              | per provider terms                 |
| Standard routes          | VRS standing data via adsb.lol                           | per provider terms                 |
| Flight board             | bremen-airport.com (no API; scraped gently every 3 min)  | no explicit terms found            |
| Weather                  | aviationweather.gov METAR                                | public domain (US Gov)             |
| Trams                    | [Transitous](https://transitous.org) (VBN/DELFI timetables, [sources](https://transitous.org/sources/)) | non-commercial use, contact in the user agent |
| Rendering                | three.js                                                 | MIT                                |

## Deliberate omissions

- **ATC audio / transcripts:** not included. In Germany, passing on the content of radio
  communication not intended for the general public is prohibited (§ 5 TDDDG).
- **ATIS:** there is no public text ATIS for EDDW; the weather panel is decoded from the METAR.
- **Lighting state:** no public real-time source exists; it is simulated from sun elevation,
  visibility/ceiling and the runway in use.

Created by [Thorsten Kummerow](https://github.com/thomerow).

This is an unofficial hobby project, not affiliated with Flughafen Bremen GmbH or DFS. Not for navigation.
