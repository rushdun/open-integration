# Credits

The models under `vehicles/models/` and `aircraft/models/` are not under this repository's AGPL licence. Each keeps the licence of its source, named in its `<id>.json` sidecar, with the source's licence text in `LICENSE-source.txt` in the same folder.

## Vehicle and people models

Converted to glTF levels of detail, scaled to Rushdun's sizes and reduced by Abdul, Hashim. CC0 models need no credit; they are listed here with thanks to their authors. CC BY models need the credit in the last column wherever the model is shown.

<!-- models:start -->
| Kind | Model | Folder | Author | Source page | Licence | Credit |
|---|---|---|---|---|---|---|
| pedestrian | Pedestrian | vehicles/models/gdquest-mannequin | Luciano Muñoz for GDQuest and contributors | https://github.com/GDQuest/godot-3d-mannequin | CC-BY-4.0 | Open 3D Mannequin by Luciano Muñoz, GDQuest and contributors (https://www.gdquest.com/), licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/); posed, scaled and reduced by Abdul, Hashim. |
| sedan | Hatchback | vehicles/models/kaykit-hatchback | Kay Lousberg | https://kaylousberg.itch.io/city-builder-bits | CC0-1.0 | CC0, no credit required; thanks to Kay Lousberg. |
| police | Police car | vehicles/models/kaykit-police | Kay Lousberg | https://kaylousberg.itch.io/city-builder-bits | CC0-1.0 | CC0, no credit required; thanks to Kay Lousberg. |
| sedan | Sedan | vehicles/models/kaykit-sedan | Kay Lousberg | https://kaylousberg.itch.io/city-builder-bits | CC0-1.0 | CC0, no credit required; thanks to Kay Lousberg. |
| taxi | Taxi | vehicles/models/kaykit-taxi | Kay Lousberg | https://kaylousberg.itch.io/city-builder-bits | CC0-1.0 | CC0, no credit required; thanks to Kay Lousberg. |
| suv | Station wagon | vehicles/models/kaykit-wagon | Kay Lousberg | https://kaylousberg.itch.io/city-builder-bits | CC0-1.0 | CC0, no credit required; thanks to Kay Lousberg. |
| ambulance | Ambulance | vehicles/models/kenney-ambulance | Kenney | https://www.kenney.nl/assets/car-kit | CC0-1.0 | CC0, no credit required; thanks to Kenney. |
| truck | Box truck | vehicles/models/kenney-box-truck | Kenney | https://www.kenney.nl/assets/car-kit | CC0-1.0 | CC0, no credit required; thanks to Kenney. |
| firetruck | Fire engine | vehicles/models/kenney-fire-engine | Kenney | https://www.kenney.nl/assets/car-kit | CC0-1.0 | CC0, no credit required; thanks to Kenney. |
| pickup | Flatbed pickup | vehicles/models/kenney-flatbed | Kenney | https://www.kenney.nl/assets/car-kit | CC0-1.0 | CC0, no credit required; thanks to Kenney. |
| sedan | Sports hatchback | vehicles/models/kenney-hatchback | Kenney | https://www.kenney.nl/assets/car-kit | CC0-1.0 | CC0, no credit required; thanks to Kenney. |
| motorcycle | Motorcycle | vehicles/models/kenney-motorcycle | Kenney | https://store.godotengine.org/asset/kenney/starter-kit-racing/ | CC0-1.0 | CC0, no credit required; thanks to Kenney. |
| pickup | Pickup | vehicles/models/kenney-pickup | Kenney | https://store.godotengine.org/asset/kenney/starter-kit-racing/ | CC0-1.0 | CC0, no credit required; thanks to Kenney. |
| pickup | Pickup with cab | vehicles/models/kenney-pickup-cab | Kenney | https://www.kenney.nl/assets/car-kit | CC0-1.0 | CC0, no credit required; thanks to Kenney. |
| police | Police car | vehicles/models/kenney-police | Kenney | https://www.kenney.nl/assets/car-kit | CC0-1.0 | CC0, no credit required; thanks to Kenney. |
| truck | Refuse truck | vehicles/models/kenney-refuse-truck | Kenney | https://www.kenney.nl/assets/car-kit | CC0-1.0 | CC0, no credit required; thanks to Kenney. |
| sedan | Sports saloon | vehicles/models/kenney-sports-sedan | Kenney | https://www.kenney.nl/assets/car-kit | CC0-1.0 | CC0, no credit required; thanks to Kenney. |
| suv | Off-road SUV | vehicles/models/kenney-suv | Kenney | https://www.kenney.nl/assets/car-kit | CC0-1.0 | CC0, no credit required; thanks to Kenney. |
| suv | Large SUV | vehicles/models/kenney-suv-large | Kenney | https://www.kenney.nl/assets/car-kit | CC0-1.0 | CC0, no credit required; thanks to Kenney. |
| van | Van | vehicles/models/kenney-van | Kenney | https://www.kenney.nl/assets/car-kit | CC0-1.0 | CC0, no credit required; thanks to Kenney. |
<!-- models:end -->

The table is written by `node tools/fbx-to-glb/build-models.mjs` from `vehicles/models/sources.json` and the sidecars.

The Kenney models from Car Kit (`kenney-ambulance`, `kenney-box-truck`, `kenney-fire-engine`, `kenney-flatbed`, `kenney-hatchback`, `kenney-pickup-cab`, `kenney-police`, `kenney-refuse-truck`, `kenney-sports-sedan`, `kenney-suv`, `kenney-suv-large`, `kenney-van`) are the Car Kit models from before Kenney's 2.0 remake, taken from the copy that pmndrs/market-assets keeps, at a pinned commit, because Kenney publishes the kit only as a download from kenney.nl and itch.io. Each model's metadata there names Kenney and CC0, and Kenney's page states CC0; `LICENSE-source.txt` beside each model keeps that metadata and names the copy. Real vehicle models (see [docs/real-vehicle-models.md](docs/real-vehicle-models.md)) are listed in the same table with their author, licence and credit line.

## Aircraft models

Converted to glTF levels of detail and reduced by Abdul, Hashim, like the vehicle models, into `aircraft/models/`.

<!-- aircraft-models:start -->
| Kind | Model | Folder | Author | Source page | Licence | Credit |
|---|---|---|---|---|---|---|
| plane | X-57 Maxwell | aircraft/models/nasa-x57 | NASA | https://github.com/nasa/NASA-3D-Resources | Public domain (NASA) | X-57 Maxwell model from NASA 3D Resources (https://github.com/nasa/NASA-3D-Resources), public domain (NASA); reduced and compressed by Abdul, Hashim. No NASA insignia or logo is kept, and no NASA endorsement is implied. |
<!-- aircraft-models:end -->

The table is written by `node tools/fbx-to-glb/build-models.mjs --dir aircraft/models` from `aircraft/models/sources.json` and the sidecars.

The X-57 Maxwell (`aircraft/models/nasa-x57`) is NASA's model from NASA 3D Resources (https://github.com/nasa/NASA-3D-Resources), file `3D Models/X-57/X-57.glb` at commit 11ebb4ee043715aefbba6aeec8a61746fad67fa7. NASA describes its 3D resources as "free and without copyright", and the repository's metadata names the NASA Open Source Agreement 1.3. NASA's media guidelines (https://www.nasa.gov/nasa-brand-center/images-and-media/) still apply: NASA's insignia and logos may not be used, and nothing may suggest that NASA endorses a product. The source model has no textures, so it carries no insignia, logo or markings; none is kept, and no NASA endorsement is implied. The sha256 of the source file and of each level of detail are in `aircraft/models/index.json`.

The generic aircraft in `aircraft/*.json` (drone, light plane, helicopter, airliner) are generated by `tools/build-aircraft.mjs` and are under this repository's AGPL licence, like `vehicles/*.json`.

## Textures

Fetched and resized by `tools/open-assets/fetch.mjs`; each folder's `index.json` lists every file with its source, licence, credit and SHA-256.

| Folder | Provider | Licence | Credit |
|---|---|---|---|
| `textures/roads/` | Poly Haven ([licence](https://polyhaven.com/license)): Asphalt 02, Aerial Asphalt 01, Asphalt Pit Lane | CC0 1.0 | Poly Haven (polyhaven.com), CC0. No credit is required; it is given anyway. |
| `textures/planets/` | Solar System Scope ([textures](https://www.solarsystemscope.com/textures/)): Mercury, Venus, Mars, Jupiter, Saturn and its ring, Uranus, Neptune | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Planet textures: Solar System Scope (solarsystemscope.com), CC BY 4.0, resized to 1024 × 512 |
| `textures/planets/moon.jpg` | NASA Scientific Visualization Studio, [CGI Moon Kit](https://svs.gsfc.nasa.gov/4720) | NASA media, not copyrighted in the United States; no endorsement implied | Moon colour: NASA's Scientific Visualization Studio, CGI Moon Kit (LROC WAC: NASA/GSFC/Arizona State University) |

## Landmarks

Built by `tools/open-assets/landmark.mjs`; each `landmarks/<id>/model.json` names its source, licence and credit.

| Landmark | Source | Licence | Credit |
|---|---|---|---|
| Eiffel Tower (`landmarks/eiffel-tower/`) | [OSM 3D Model Repository, model 4](https://3dmr.eu/model/4), originally [Blend Swap 67944](https://www.blendswap.com/blends/view/67944) by n42k | CC0 1.0 | Eiffel Tower model by n42k (Blend Swap 67944), from the OSM 3D Model Repository, CC0 1.0. Reduced to three levels of detail. The tower is in the public domain; its night lighting is protected, so the model carries no lights. |

## Vehicle models from CARLA

Vehicle models: CARLA Simulator (https://carla.org), licensed CC-BY as stated in CARLA's README (https://github.com/carla-simulator/carla#licenses; the README gives no version number). Exported from CARLA's Unreal project and converted to glTF, reduced in triangles and texture size, with badges, logos and decals removed, by Abdul, Hashim.

Each converted CARLA model gets one row, with the `attribution` line from its sidecar:

| Model | Folder | CARLA blueprint | Attribution |
|---|---|---|---|

Row format:

```
| Fire truck | vehicles/models/fire-truck | vehicle.firetruck.actors | Fire truck model from CARLA Simulator (carla.org, CARLA blueprint vehicle.firetruck.actors), licensed CC-BY; converted and reduced by Abdul, Hashim. |
```

## Tools

The conversion tools in `tools/fbx-to-glb` use glTF Transform (MIT), meshoptimizer (MIT), sharp (Apache-2.0) and draco3dgltf (Apache-2.0), installed separately with `npm ci --prefix tools/fbx-to-glb`, and, for FBX, OBJ and posed models only, Blender (GPL).
