# Credits

The models under `vehicles/models/`, `aircraft/models/`, `animals/models/` and `people/models/` are not under this repository's AGPL licence. Each keeps the licence of its source, named in its `<id>.json` sidecar, with the source's licence text in `LICENSE-source.txt` in the same folder.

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
| sedan | Coupe | vehicles/models/quaternius-coupe | Quaternius | https://quaternius.com/packs/cars.html | CC0-1.0 | CC0, no credit required; thanks to Quaternius. |
| sedan | Hatchback | vehicles/models/quaternius-hatchback | Quaternius | https://quaternius.com/packs/cars.html | CC0-1.0 | CC0, no credit required; thanks to Quaternius. |
| police | Police car | vehicles/models/quaternius-police | Quaternius | https://quaternius.com/packs/cars.html | CC0-1.0 | CC0, no credit required; thanks to Quaternius. |
| sedan | Sedan | vehicles/models/quaternius-sedan | Quaternius | https://quaternius.com/packs/cars.html | CC0-1.0 | CC0, no credit required; thanks to Quaternius. |
| sedan | Sports sedan | vehicles/models/quaternius-sports-sedan | Quaternius | https://quaternius.com/packs/cars.html | CC0-1.0 | CC0, no credit required; thanks to Quaternius. |
| suv | SUV | vehicles/models/quaternius-suv | Quaternius | https://quaternius.com/packs/cars.html | CC0-1.0 | CC0, no credit required; thanks to Quaternius. |
| taxi | Taxi | vehicles/models/quaternius-taxi | Quaternius | https://quaternius.com/packs/cars.html | CC0-1.0 | CC0, no credit required; thanks to Quaternius. |
<!-- models:end -->

The table is written by `node tools/fbx-to-glb/build-models.mjs` from `vehicles/models/sources.json` and the sidecars.

The Quaternius cars (`quaternius-sedan`, `quaternius-hatchback`, `quaternius-suv`, `quaternius-sports-sedan`, `quaternius-coupe`, `quaternius-taxi`, `quaternius-police`) are the OBJ files of Quaternius's Cars Pack, downloaded file by file from the Google Drive folder that the pack's page links to; each file's Google Drive id and sha256 are in `vehicles/models/sources.json`. The pack's `License.txt` names CC0 1.0 and is kept beside each model in `LICENSE-source.txt`.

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

## Animal models

Compressed by Abdul, Hashim, with their skin and the animations the apps use, into `animals/models/` by `node tools/animals/build-animals.mjs` from `animals/models/sources.json`.

| Kind | Model | Folder | Author | Source page | Licence | Credit |
|---|---|---|---|---|---|---|
| horse | Horse | animals/models/quaternius-horse | Quaternius | https://quaternius.com/packs/ultimateanimatedanimals.html | CC0 1.0 | Horse from Quaternius's Ultimate Animated Animal Pack (https://quaternius.com/packs/ultimateanimatedanimals.html), CC0 1.0; animations kept: Idle, Walk, Gallop, Eating; compressed by Abdul, Hashim. |

The horse is `Horse.gltf` from the glTF folder of the pack's download, which the pack's page links to on Google Drive; its sha256 is in `animals/models/sources.json`. The pack's `License.txt` names CC0 1.0 and is kept beside the model as `LICENSE-source.txt`. The apps give it each horse's own coat and markings.

The generic aircraft in `aircraft/*.json` (drone, light plane, helicopter, airliner) are generated by `tools/build-aircraft.mjs` and are under this repository's AGPL licence, like `vehicles/*.json`.

## People models

Animated pedestrians, men and women in everyday clothes, with their skin and the Idle, Walk and Run clips, scaled to an adult height and compressed by Abdul, Hashim, into `people/models/` by `node tools/people/build-people.mjs` from `people/models/sources.json`.

<!-- people-models:start -->
| Kind | Model | Folder | Author | Source page | Licence | Credit |
|---|---|---|---|---|---|---|
| pedestrian | Man, casual | people/models/quaternius-man-casual | Quaternius | https://quaternius.com/packs/ultimatemodularcharacters.html | CC0 1.0 | Pedestrians from Quaternius's Ultimate Modular Men Pack (https://quaternius.com/packs/ultimatemodularcharacters.html), CC0 1.0; animations kept: Idle, Walk, Run; scaled and compressed by Abdul, Hashim. |
| pedestrian | Man, hoodie | people/models/quaternius-man-hoodie | Quaternius | https://quaternius.com/packs/ultimatemodularcharacters.html | CC0 1.0 | Pedestrians from Quaternius's Ultimate Modular Men Pack (https://quaternius.com/packs/ultimatemodularcharacters.html), CC0 1.0; animations kept: Idle, Walk, Run; scaled and compressed by Abdul, Hashim. |
| pedestrian | Man, suit | people/models/quaternius-man-suit | Quaternius | https://quaternius.com/packs/ultimatemodularcharacters.html | CC0 1.0 | Pedestrians from Quaternius's Ultimate Modular Men Pack (https://quaternius.com/packs/ultimatemodularcharacters.html), CC0 1.0; animations kept: Idle, Walk, Run; scaled and compressed by Abdul, Hashim. |
| pedestrian | Man, work clothes | people/models/quaternius-man-worker | Quaternius | https://quaternius.com/packs/ultimatemodularcharacters.html | CC0 1.0 | Pedestrians from Quaternius's Ultimate Modular Men Pack (https://quaternius.com/packs/ultimatemodularcharacters.html), CC0 1.0; animations kept: Idle, Walk, Run; scaled and compressed by Abdul, Hashim. |
| pedestrian | Man, summer clothes | people/models/quaternius-man-beach | Quaternius | https://quaternius.com/packs/ultimatemodularcharacters.html | CC0 1.0 | Pedestrians from Quaternius's Ultimate Modular Men Pack (https://quaternius.com/packs/ultimatemodularcharacters.html), CC0 1.0; animations kept: Idle, Walk, Run; scaled and compressed by Abdul, Hashim. |
| pedestrian | Woman, casual | people/models/quaternius-woman-casual | Quaternius | https://quaternius.com/packs/ultimatemodularwomen.html | CC0 1.0 | Pedestrians from Quaternius's Ultimate Modular Women Pack (https://quaternius.com/packs/ultimatemodularwomen.html), CC0 1.0; animations kept: Idle, Walk, Run; scaled and compressed by Abdul, Hashim. |
| pedestrian | Woman, formal | people/models/quaternius-woman-formal | Quaternius | https://quaternius.com/packs/ultimatemodularwomen.html | CC0 1.0 | Pedestrians from Quaternius's Ultimate Modular Women Pack (https://quaternius.com/packs/ultimatemodularwomen.html), CC0 1.0; animations kept: Idle, Walk, Run; scaled and compressed by Abdul, Hashim. |
| pedestrian | Woman, suit | people/models/quaternius-woman-suit | Quaternius | https://quaternius.com/packs/ultimatemodularwomen.html | CC0 1.0 | Pedestrians from Quaternius's Ultimate Modular Women Pack (https://quaternius.com/packs/ultimatemodularwomen.html), CC0 1.0; animations kept: Idle, Walk, Run; scaled and compressed by Abdul, Hashim. |
| pedestrian | Woman, work clothes | people/models/quaternius-woman-worker | Quaternius | https://quaternius.com/packs/ultimatemodularwomen.html | CC0 1.0 | Pedestrians from Quaternius's Ultimate Modular Women Pack (https://quaternius.com/packs/ultimatemodularwomen.html), CC0 1.0; animations kept: Idle, Walk, Run; scaled and compressed by Abdul, Hashim. |
| pedestrian | Woman, hiking clothes | people/models/quaternius-woman-hiker | Quaternius | https://quaternius.com/packs/ultimatemodularwomen.html | CC0 1.0 | Pedestrians from Quaternius's Ultimate Modular Women Pack (https://quaternius.com/packs/ultimatemodularwomen.html), CC0 1.0; animations kept: Idle, Walk, Run; scaled and compressed by Abdul, Hashim. |
<!-- people-models:end -->

Each figure is one glTF file from the `Individual Characters/glTF` folder of Quaternius's Ultimate Modular Men Pack or Ultimate Modular Women Pack, which the packs' pages link to on Google Drive; each file's Google Drive id and sha256 are in `people/models/sources.json`. Each pack's `License.txt` names CC0 1.0 and is kept beside each figure in `LICENSE-source.txt` (the women's pack ships the same `License.txt` as the men's, headed "Ultimate Modular Males"). The man in a suit comes without the pistol his source file holds.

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

The conversion tools in `tools/fbx-to-glb` use glTF Transform (MIT), meshoptimizer (MIT), sharp (Apache-2.0) and draco3dgltf (Apache-2.0), installed separately with `npm ci --prefix tools/fbx-to-glb`, and, for FBX and posed models only, Blender (GPL). The people builder (`tools/people/build-people.mjs`) uses the same glTF Transform and meshoptimizer packages.
