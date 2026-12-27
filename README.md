# Pratap Nagar Drive

A 3D open world driving and exploring game set in the real Pratap Nagar, Jaipur. It runs in the browser.

**Play it:** https://expertajv.github.io/pratap-nagar-drive/

It is built for a desktop browser with WebGL 2 (Chrome, Edge, Brave, Safari or Firefox). Phones get touch buttons.

## What's real
- **6 x 6 km of the city:** every mapped road, one-way street, flyover, roundabout, park and bus stop, plus the Dravyavati River and Jaipur airport
- **40,508 buildings** on their real footprints, most with heights measured from satellite images
- **About 31,000 trees** where a 1 m satellite height map sees them, at their measured heights, and ground tinted from a December 2026 satellite image
- **187 gates and 52 speed limit signs** mapped in OpenStreetMap
- **About 1,900 shop, school, clinic and hotel names** on the buildings closest to where they are listed

## What's imagined
Building colours, windows and balconies, tree species, bushes and roadside planting, street lamps, electric poles, parked vehicles, traffic and people. No open data exists for them, so they follow the local style.

## What you can do
- Drive a hatchback, SUV, sports sedan, auto rickshaw, city bus or motorcycle
- Get out, walk, and get into any parked vehicle
- Follow GPS routes, find 34 named places, and change the time of day

## Controls
| Key | Action |
|---|---|
| W A S D or arrows | Drive or walk |
| Space | Handbrake |
| Shift | Run |
| C | Change camera |
| F | Get out or in |
| M | Map |
| H, L, T | Horn, lights, time |
| R | Back on the road |
| Mouse drag | Look around |

## Run it on your computer
Double-click `start.command` on a Mac (needs [Deno](https://deno.com)), or serve the folder with any web server.

`tools/prepare.py` builds `data/` from the raw map downloads, which are not in this repository. `node tools/pilot.mjs` drives seven routes to check that the roads are clear. With the server running, `tools/smooth.js` and `tools/gpu.js` measure frame times, and `tools/cullcheck.js` checks that only hidden parts of the city are skipped.

## Data and licences
- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL
- Buildings and places: [Overture Maps Foundation](https://overturemaps.org), including Microsoft and Google Open Buildings footprints
- Building heights: [Google Open Buildings 2.5D Temporal](https://sites.research.google/gr/open-buildings/temporal/), CC BY 4.0
- Ground height: [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/)
- Trees: [High Resolution Canopy Height Maps](https://registry.opendata.aws/dataforgood-fb-forests/), Meta and World Resources Institute, CC BY 4.0
- Ground colour: contains modified Copernicus Sentinel data 2026
- Textures: [Poly Haven](https://polyhaven.com), CC0
- [three.js](https://threejs.org) (MIT), [earcut](https://github.com/mapbox/earcut) (ISC)

The files in `data/` are derived from OpenStreetMap and are available under the ODbL.
