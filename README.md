# Tiny BRE

A small, comic-style live miniature of **Bremen Airport (BRE / EDDW)** in the browser, inspired by
[tinysfo.com](https://tinysfo.com/). Everything is built from publicly available data: aircraft,
flight board, weather and trams are live, the lighting follows the sun and the airport's night
rest.

![Tiny BRE by day](docs/day.jpg)
![Tiny BRE at night](docs/night.jpg)

## Features

What the miniature shows and how it behaves:

- **Diorama:** oblique 3D view rendered with three.js; flat-colour ground from OpenStreetMap,
  LoD2 buildings with toon shading, screen-space ink outlines, trees, bridges and road markings.
- **Aircraft:** live ADS-B positions (adsb.fi, fallback adsb.lol), procedural low-poly models by
  type with airline liveries, smooth dead reckoning between updates. Tap one for flight, route and
  aircraft details.
- **Flight board:** today's departures and arrivals scraped from bremen-airport.com and matched to
  the aircraft; tap a tracked flight to jump to it.
- **Parked aircraft:** aircraft that switch off their transponder on the apron stay visible,
  snapped onto the nearest OSM stand, until they transmit again or another aircraft takes the spot
  (kept in `App_Data/parked.json` across restarts).
- **Weather:** decoded EDDW METAR; the runway in use is inferred from traffic (fallback: wind).
- **Trams:** BSAG lines 1, 4, 6 and 8 run along their tracks by timetable, or by real time where
  Transitous has it, as low-poly models after the Bremen GT8N-1. Tap one for its next stop.
- **Day and night:**
  - The sun position follows the real time of day.
  - Simulated airfield lighting at real OSM light positions: approach lights incl. sequenced
    flashers, threshold, edge, centreline and taxiway edge lights. It is switched by daylight and
    visibility and dimmed in a clear dark night. The sequenced flashers only run in poor
    visibility. In the quiet night hours (23:30–05:30) the lights only come on for approaching,
    departing or taxiing traffic or a flight due on the board.
  - Lit windows at dusk and at night, with a share of lit windows that follows the time of day
    per building category.
  - Street lights along lit OSM ways, warm and lighting up nearby trees.
  - Apron floodlights in front of the stands.
  - Trams with headlights and tail lights.
  - Aircraft with nav lights, beacon and strobes, plus landing and taxi lights switched by phase
    of flight.
- **UI:** localized in German and English (picked from the browser, fallback English), works on
  desktop and touch devices.

## Prerequisites

Building and running Tiny BRE needs the [.NET 10 SDK](https://dotnet.microsoft.com/download).
The data preparation additionally needs internet access, since it downloads OpenStreetMap data
and the LoD2 building tiles; the server needs it to reach the live sources.

## Build

The frontend has no build step, but the static geodata it shows (ground, roads, buildings) is
not in the repository and has to be generated once before the first start. After that the
server can be started directly from the source tree.

```sh
# 1. Build the static geodata once (downloads cached under tools/cache, output in wwwroot/data)
dotnet run --project tools/TinyBre.Prep -- all        # "refresh" re-queries Overpass

# 2. Start the server
dotnet run --project src/TinyBre.Server --launch-profile http
# → http://localhost:5024

# …or reachable from other devices in the local network (phone, tablet)
dotnet run --project src/TinyBre.Server --launch-profile lan
# → http://<PC-IP>:5024 (Windows asks for a firewall exception on first start; allow "Private")
```

The data preparation downloads OpenStreetMap data via Overpass and the LoD2 building tiles for
the model area (only the needed tiles are read from the large state-wide archive). The generated
files are not in the repository; run step 1 again to refresh them.

## Configuration

The server has a single setting of its own. It matters as soon as an instance runs anywhere but
on your own machine for testing. It lives in `src/TinyBre.Server/appsettings.json`:

```json
"TinyBre": {
  "Contact": "https://github.com/thomerow"
}
```

| Setting           | Meaning |
|-------------------|---------|
| `TinyBre:Contact` | How the operator of this instance can be reached: a URL (e.g. a GitHub profile) or an e-mail address. It is sent in the User-Agent of every upstream request, e.g. `tiny-bre/0.1 (non-commercial hobby project; https://github.com/thomerow)`. [Transitous](https://transitous.org) (the tram data) asks API users for a way of contact so they can get in touch about the usage; the other sources benefit from it as well. **If you run your own instance, put your own contact here.** Without it the server logs a warning at start-up. |

Like every ASP.NET Core setting it can also be set through the environment, e.g.
`TinyBre__Contact=mailto:me@example.org`, which keeps it out of the file.

## Usage

Open the page in a browser; everything updates on its own. The map is moved like an online map.

Controls: drag to pan, wheel/pinch to zoom, right-drag (or Shift/Ctrl-drag) to rotate and tilt,
`R` turns the map north up and looks straight down; clicking the compass rose turns it north.
Touch: two fingers rotate, zoom and pan around the point between them; two fingers side by side
swiped up/down tilt the view. Click an aircraft or a tram for details, click a tracked flight on
the board to jump to it.

Preview and development switches (query string, can be combined):

| Parameter                       | Effect |
|---------------------------------|--------|
| `?demo=1`                       | Mixes synthetic aircraft into the live feed (parked, approach, Beluga, helicopter) |
| `?sun=-15`                      | Forces the sun elevation in degrees, e.g. to preview the night lighting |
| `?clock=22:30`                  | Local time used for the lit windows (e.g. `?sun=-15&clock=22:30`) |
| `?lamps=pole,glow,pool`         | Street light layers to show (masts, glowing luminaires, pools of light) |
| `?lampColor=led\|sodium\|mixed` | Street light colour: warm white LED (default), orange sodium vapour, or both |
| `?lampGlow=strong`              | Larger, bloom-like glow around the street lights |

## Deployment

The server is a single ASP.NET Core application that serves the frontend and the API. All
upstream sources are polled once by the server, no matter how many people are watching, so the
load on them does not grow with the number of visitors.

The geodata is not part of the repository, so it has to be generated before publishing.
`publish.ps1` (PowerShell 7 or Windows PowerShell) does both in one go and puts everything the
server needs into one folder:

```powershell
./publish.ps1                         # prep tool + dotnet publish → ./publish
./publish.ps1 -SkipPrep               # reuse the geodata already in wwwroot/data
./publish.ps1 -RefreshOsm             # query Overpass again instead of using the cached download
./publish.ps1 -Runtime linux-x64      # self-contained build, no .NET runtime needed on the server
./publish.ps1 -Output C:\deploy\tiny-bre
```

The same by hand:

```sh
dotnet run --project tools/TinyBre.Prep -- all
dotnet publish src/TinyBre.Server -c Release -o publish   # wwwroot/data is included
```

Copy the folder to the server and start it there (framework-dependent builds need the
ASP.NET Core 10 runtime):

```sh
ASPNETCORE_URLS=http://127.0.0.1:5024 TinyBre__Contact=https://example.org dotnet TinyBre.Server.dll
```

- The process needs write access to `App_Data/` next to the application (parked aircraft). The
  publish output has no `App_Data`; when updating, copy the new files over the old ones so that
  it is kept.
- Put a reverse proxy with TLS in front of it (nginx, Caddy, IIS…); plain HTTP forwarding of `/`
  is all it needs, there are no WebSockets.
- Example systemd unit:

  ```ini
  [Unit]
  Description=Tiny BRE
  After=network-online.target

  [Service]
  WorkingDirectory=/opt/tiny-bre
  ExecStart=/usr/bin/dotnet /opt/tiny-bre/TinyBre.Server.dll
  Environment=ASPNETCORE_URLS=http://127.0.0.1:5024
  Environment=TinyBre__Contact=https://example.org
  Restart=always
  User=tinybre

  [Install]
  WantedBy=multi-user.target
  ```

## Troubleshooting

Common problems, what they look like and what to do about them.

| Symptom | Cause and fix |
|---------|---------------|
| The page shows an error text (typically a JSON parse error) instead of the map. | The geodata in `wwwroot/data` is missing, so `data/airport.json` returns 404. Run the data preparation (see "Build"). |
| The prep tool fails while "Querying Overpass". | The public Overpass server is busy or rate-limits. Try again later; once a download succeeded it is cached in `tools/cache` and only queried again with `refresh`. |
| Warning at start-up: `TinyBre:Contact is not set`. | No contact configured. Set `TinyBre:Contact` (see "Configuration"). |
| Other devices in the LAN cannot reach the server. | Only the `lan` profile listens on all interfaces (`0.0.0.0:5024`). On Windows, allow the firewall prompt for private networks. |
| The panel says "offline". | The browser has not received a snapshot from the server for 30 s: the server is down or unreachable. |
| The panel says "data delayed". | The ADS-B data is older than 20 s. The server falls back from adsb.fi to adsb.lol on its own (log: `ADS-B: falling back to adsb.lol`); if both fail, aircraft stand still until data comes back. |
| "Flight board currently unavailable". | bremen-airport.com could not be fetched (log: `Flight board could not be loaded`) or its HTML changed (log: `Flight board: no flights parsed – HTML structure changed?`). The last good board is kept; aircraft, weather and trams are not affected. |
| Parked aircraft are gone after a restart. | The process cannot write `App_Data/parked.json` (log: `Could not write …`). Give it write access to `App_Data/` next to the application. |

## Architecture

The repository holds two .NET projects: the server with the frontend it serves, and the one-off
data preparation tool. Source files start with a short description of their content.

```
src/TinyBre.Server/          ASP.NET Core minimal API + static frontend
  Program.cs                 HTTP clients, background services, GET /api/live and /api/trams
  Live/AdsbPoller.cs         ADS-B every 2 s (adsb.fi → adsb.lol fallback)
  Live/FlightBoardScraper.cs bremen-airport.com daily schedule every 3 min (AngleSharp)
  Live/MetarPoller.cs        METAR every 5 min (aviationweather.gov)
  Live/TramPoller.cs         tram trip segments in the model area every minute (Transitous)
  Live/RouteService.cs       standard routes per callsign (VRS standing data via adsb.lol), cached
  Live/ParkedAircraft.cs     keeps aircraft that went silent on their stand
  Live/SnapshotBuilder.cs    merges everything into GET /api/live, matches aircraft ↔ flights
  wwwroot/                   three.js frontend, no build step (ES modules + import map)
    js/scene.js              renderer, orthographic camera, controls, ink outline pass
    js/ground.js             areas, roads, markings, trees from airport.json; bridges.js, roads.js
    js/buildings.js          LoD2/OSM building meshes; windows.js adds the lit windows
    js/aircraft-models.js    procedural aircraft models and liveries; traffic.js moves them
    js/trams.js              tram models and their movement along the tracks
    js/lights.js             airfield and aircraft lights; lighting.js decides when they are on
    js/streetlights.js       street lights; floodlights.js apron floodlights
    js/ui.js, i18n.js        panels, cards and their texts (de-DE, en-US)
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
| 3D buildings (LoD2)      | © GeoBasis-DE / Landesamt GeoInformation Bremen          | CC BY 4.0 (geometry simplified)    |
| Fallback buildings (Lower Saxony) | OpenStreetMap                                   | ODbL                               |
| Aircraft positions       | adsb.fi open data, adsb.lol                              | per provider terms                 |
| Standard routes          | VRS standing data via adsb.lol                           | per provider terms                 |
| Flight board             | bremen-airport.com (no API; scraped gently every 3 min)  | no explicit terms found            |
| Weather                  | aviationweather.gov METAR                                | public domain (US Gov)             |
| Trams                    | [Transitous](https://transitous.org) (VBN/DELFI timetables, [sources](https://transitous.org/sources/)) | non-commercial use, contact in the user agent |
| Rendering                | three.js                                                 | MIT                                |

The same attributions are shown in the app under "Data & credits".

## Deliberate omissions

- **ATC audio / transcripts:** not included. In Germany, passing on the content of radio
  communication not intended for the general public is prohibited (§ 5 TDDDG).
- **ATIS:** there is no public text ATIS for EDDW; the weather panel is decoded from the METAR.
- **Lighting state:** no public real-time source exists; it is simulated from sun elevation,
  visibility/ceiling, the night rest and the traffic.

## Licence

The code is released under the [MIT License](LICENSE). The data it downloads and displays
stays under the licences of its sources (see above), and three.js under its own MIT licence
(`wwwroot/vendor/three.LICENSE`).

Created by [Thorsten Kummerow](https://github.com/thomerow).

This is an unofficial hobby project, not affiliated with Flughafen Bremen GmbH, BSAG or DFS.
Not for navigation.
