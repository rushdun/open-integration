<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
    <source media="(prefers-color-scheme: light)" srcset=".github/assets/banner-light.png">
    <img alt="Rushdun Vehicle Assets" src=".github/assets/banner-dark.png" width="100%">
  </picture>
</p>

# Rushdun Open Integration

**Advanced Drive Anywhere Simulator (ADAS/AD)** · Autonomous driving simulator - Don't rush, deliver standards.

<p>
  <a href="LICENSE"><img alt="licence: AGPL-3.0-or-later" src="https://img.shields.io/badge/licence-AGPL--3.0--or--later-2ee6d6?labelColor=1c2630"></a>
  <a href="https://github.com/rushdun/open-integration/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/rushdun/open-integration/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="CREDITS.md"><img alt="models: CC0, CC BY and public domain" src="https://img.shields.io/badge/models-CC0%20%7C%20CC%20BY%20%7C%20public%20domain-9fd8a8?labelColor=1c2630"></a>
  <a href="https://rushdun.pages.dev/"><img alt="site: rushdun.pages.dev" src="https://img.shields.io/badge/site-rushdun.pages.dev-5fa8ff?labelColor=1c2630"></a>
</p>

**[Rushdun](https://rushdun.pages.dev/)** · **[Prepare & Drive](https://rushdun.pages.dev/drive/)** · **[Visualize](https://rushdun-console.pages.dev/)** · **[Real vehicle models](docs/real-vehicle-models.md)** · **[Credits](CREDITS.md)** · **[Contributing](CONTRIBUTING.md)**

## What it is

The open part of Rushdun, in folders with their own licences:

| Folder | What | Licence |
|---|---|---|
| `vehicles/`, `aircraft/`, `animals/`, `people/` and `tools/` | vehicle, aircraft, animal and people models and their tools, described below | AGPL-3.0-or-later for the primitives and tools; each glTF model keeps its own licence: CC0, CC BY or public domain (CREDITS.md) |
| `apps/` | apps for the ego car's centre screen in Drive: web pages that run locked away and see only what the person allows; add yours (apps/README.md) | AGPL-3.0-or-later for the apps kept here |
| `protocol/` | the Rushdun live protocol, version 2: one JSON Schema, conformance fixtures and a checker, followed by Rushdun and by every program that uses it as its world, renderer and sensor source (protocol/v2/README.md) | AGPL-3.0-or-later |
| `ros-kit/` | the Rushdun ROS kit: a C++ ROS 2 node that connects your system to the app over WebSocket, on your own machine | Apache-2.0 with a NOTICE that every copy, changed or not, must keep; its README is CC BY 4.0 |

The kit runs on your machine and the app in your browser talks to it directly; each copy you change is your own back end. See [ros-kit/README.md](ros-kit/README.md).

### Vehicle models

Open, generic vehicle models for [Rushdun](https://rushdun.github.io/) ([github.com/rushdun](https://github.com/rushdun)): sedan, SUV, pickup, van and box truck, described as simple primitives so any renderer can rebuild them; and glTF models of cars (sedans, hatchbacks, a sports sedan and a coupe), SUVs, pickups, a van, box and refuse trucks, an ambulance, a fire engine, police cars, taxis, a motorcycle and a pedestrian from free CC0 and CC BY packs, converted to levels of detail; and animated pedestrians (below).

| File | Contents |
|---|---|
| `vehicles/index.json` | List of models |
| `vehicles/<id>.json` | One model: dimensions and parts made of boxes, tapered boxes and wheels, each with a material (paint, glass, cargo, trim, tyre, head lamp, tail lamp) |
| `tools/build-vehicles.mjs` | Generator for the model files, from a few proportions per class |
| `tools/fbx-to-glb/` | Converts a vehicle or person model (FBX, glTF, GLB or OBJ) into compressed glTF models with three levels of detail and a sidecar; see its [README](tools/fbx-to-glb/README.md) |
| `vehicles/models/index.json` | List of converted models: kind, class, level files, size, wheels, paint material and credit |
| `vehicles/models/sources.json` | Where each third-party model comes from: author, source page, pinned commit, archive or Google Drive files with their sha256, licence and credit |
| `vehicles/models/<id>/` | Converted glTF models (`<id>.lod0.glb` ... `<id>.lod2.glb`), their `<id>.json` sidecar and the source's licence text, `LICENSE-source.txt` |
| `vehicles/models/<make>-<model>-<year>/` | Real vehicle models: levels of detail, sidecar with the vehicle metadata, `LICENSE.txt`, `source/` and `screenshots/`; see [docs/real-vehicle-models.md](docs/real-vehicle-models.md) |
| `tools/pr/check-vehicle-pr.mjs` | Checks a real vehicle model pull request: title, template fields, commits, folder and metadata |

### Aircraft models

Generic aircraft described as primitives in the same way as the vehicles: a quadcopter drone (0.5 m across), a light high-wing plane with fixed tricycle gear (11 m span, 8 m long), a light helicopter (10 m rotor) and a narrow-body twin-jet airliner (36 m span, 38 m long, drawn with little detail because it is seen from far away). There is also a glTF model of NASA's X-57 Maxwell, an electric research plane, from NASA 3D Resources.

| File | Contents |
|---|---|
| `aircraft/index.json` | List of aircraft (`drive-aircraft-index`) |
| `aircraft/<id>.json` | One aircraft, in the vehicles' `drive-vehicle` format with classes `drone`, `plane`, `heli` and `airliner`, and rotors and propellers as discs |
| `tools/build-aircraft.mjs` | Generator for the aircraft files, from a span, length or rotor size per aircraft |
| `aircraft/models/index.json` | List of converted aircraft models, in the same format as `vehicles/models/index.json` |
| `aircraft/models/sources.json` | Where each aircraft model comes from: source repository, pinned commit, file, its sha256, licence and credit |
| `aircraft/models/<id>/` | Converted glTF levels of detail, sidecar and the source's licence text, as for the vehicles |
| `animals/models/index.json` | Animated animal models: file, triangles, bytes, sha256, the animations kept, licence and credit |
| `animals/models/sources.json` | Where each animal model comes from: pack page, file, its sha256, licence and credit |
| `animals/models/<id>/` | The compressed, skinned glTF model and the source's licence text |
| `people/models/index.json` | Animated pedestrians (men and women in everyday clothes): file, triangles, bytes, sha256, height and stature in metres, the Idle, Walk and Run clips with their durations and the walking and running speeds that keep the feet from sliding, licence and credit |
| `people/models/sources.json` | Where each pedestrian comes from: pack page, Google Drive folder, file, its id and sha256, licence and credit |
| `people/models/<id>/` | The compressed, skinned glTF figure and the source's licence text; built by `node tools/people/build-people.mjs <folder> [--fetch]` |

The converted aircraft use the kinds `drone`, `plane`, `heli` and `airliner`, labelled `aircraft`, with the triangle budgets of a motorcycle, a car, a car and a truck. Build them with `node tools/fbx-to-glb/build-models.mjs --dir aircraft/models`.

## Real vehicle models

Rushdun loads models of real vehicles only from this repository; to use one in Rushdun, contribute it here first. [docs/real-vehicle-models.md](docs/real-vehicle-models.md) gives the rules for the model (format, scale, axes, node names, budgets, collision hulls, metadata, markings), the folder layout, the commit format and the pull request format (title `vehicle(<make>-<model>-<year>): add <body type>`, with the [vehicle-model template](.github/PULL_REQUEST_TEMPLATE/vehicle-model.md)). The `vehicle-model-pr` check enforces the format.

Contributors must own each model or hold rights that allow its distribution here. Trademarks, names and trade dress belong to their owners and are used only to identify the vehicle; including a model does not mean the vehicle's maker endorses, sponsors or is affiliated with Rushdun. Models are provided without warranty under their licence. Not legal advice.

## Format

`drive-vehicle` version 1. Units are metres. The origin is on the ground at the body centre; x is right, y is up and forward is -z. A `box` is `[width, height, depth]` placed by its bottom centre at `at`. A `taper` adds the share of depth the top loses at the front and rear, and the width factor at the top. A `wheel` is `[radius, width]` centred at `at`. Parts marked `tint` take the vehicle's paint colour.

Aircraft add one shape: a `disc` is `[radius, thickness]` centred at `at`, lying flat (its axis along y, as a helicopter or drone rotor) unless the shape gives `"axis": "z"` (a propeller facing forward) or `"axis": "x"` (a tail rotor). A part marked `"spin": "rotor"` or `"spin": "prop"` holds only discs, which a renderer can turn about their own axis or draw as a blurred disc. A renderer that does not know discs can draw them as wheels on the given axis. Aircraft files keep the vehicles' frame and materials; their `dimensions` give length, width (the span) and height, the wheelbase where there are wheels, and the helicopter's `rotorDiameter`.

## Checks

```sh
node tools/build-vehicles.mjs   # regenerate the primitive models
node tools/build-aircraft.mjs   # regenerate the primitive aircraft
npm ci --prefix tools/fbx-to-glb          # the converter's packages (glTF Transform, meshoptimizer, sharp, Draco)
node tools/fbx-to-glb/build-models.mjs   # fetch and convert the third-party models (needs git and curl; Blender only for FBX and posed models)
node tools/people/build-people.mjs /tmp/people-src --fetch   # download (checked by sha256) and build the pedestrians
node tools/fbx-to-glb/build-models.mjs --dir aircraft/models   # the same for the aircraft models
node tools/fbx-to-glb/check.mjs vehicles/models/<id>   # check one converted model
node --test tests/*.test.mjs    # schema, generator, model, converter and pull request checks
node tools/trace.mjs .          # requirements traced to tests
```

## Licence

AGPL-3.0-or-later. Copyright (c) 2026 Hashim Abdul. See [LICENSE](LICENSE) and [CONTRIBUTING.md](CONTRIBUTING.md), which includes the contributor licence agreement.

Models under `vehicles/models/`, `aircraft/models/`, `animals/models/` and `people/models/` are not under the AGPL unless their sidecar or manifest says so: each keeps its own licence (CC0 1.0, CC BY, or public domain for NASA's X-57 Maxwell), separate from this repository's code and generated files; real vehicle models that are their contributor's own work are licensed AGPL-3.0-or-later. The licence is named in each model's sidecar and `index.json`, with the source's licence text in `LICENSE-source.txt` (third-party packs) or `LICENSE.txt` (real vehicle models) next to the model. CC BY models need their credit wherever they are shown. The X-57 Maxwell is NASA's work, which NASA describes as free and without copyright; it keeps no NASA insignia or logo, and its use here does not mean that NASA endorses Rushdun. See [CREDITS.md](CREDITS.md).

Using the Rushdun website and its content, including images and recordings made with the Rushdun apps, to train machine-learning or AI models is not permitted under the [Rushdun terms of use](https://rushdun.github.io/terms.html). The asset files themselves are licensed under AGPL-3.0-or-later, and those terms add no restriction to that licence.
