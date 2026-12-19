# Drive Assets

**Rushdun** · Autonomous driving simulator - Don't rush, deliver standards.

Open, generic vehicle models for [Rushdun](https://rushdun.github.io/) ([github.com/rushdun](https://github.com/rushdun)): sedan, SUV, pickup, van and box truck, described as simple primitives so any renderer can rebuild them; and glTF models of cars, a police car, a taxi, a pickup, a motorcycle and a pedestrian from free third-party packs, converted to levels of detail.

| File | Contents |
|---|---|
| `vehicles/index.json` | List of models |
| `vehicles/<id>.json` | One model: dimensions and parts made of boxes, tapered boxes and wheels, each with a material (paint, glass, cargo, trim, tyre, head lamp, tail lamp) |
| `tools/build-vehicles.mjs` | Generator for the model files, from a few proportions per class |
| `tools/fbx-to-glb/` | Converts a vehicle or person model (FBX, glTF, GLB or OBJ) into compressed glTF models with three levels of detail and a sidecar; see its [README](tools/fbx-to-glb/README.md) |
| `vehicles/models/index.json` | List of converted models: kind, class, level files, size, wheels, paint material and credit |
| `vehicles/models/sources.json` | Where each third-party model comes from: author, source page, pinned commit, licence and credit |
| `vehicles/models/<id>/` | Converted glTF models (`<id>.lod0.glb` ... `<id>.lod2.glb`), their `<id>.json` sidecar and the source's licence text, `LICENSE-source.txt` |

## Format

`drive-vehicle` version 1. Units are metres. The origin is on the ground at the body centre; x is right, y is up and forward is -z. A `box` is `[width, height, depth]` placed by its bottom centre at `at`. A `taper` adds the share of depth the top loses at the front and rear, and the width factor at the top. A `wheel` is `[radius, width]` centred at `at`. Parts marked `tint` take the vehicle's paint colour.

## Checks

```sh
node tools/build-vehicles.mjs   # regenerate the primitive models
node tools/fbx-to-glb/build-models.mjs   # fetch and convert the third-party models (needs git and Blender)
node --test tests/*.test.mjs    # schema and generator checks
node tools/trace.mjs .          # requirements traced to tests
```

## Licence

AGPL-3.0-or-later. Copyright (C) 2026 Abdul, Hashim. See [LICENSE](LICENSE) and [CONTRIBUTING.md](CONTRIBUTING.md), which includes the contributor licence agreement.

Models under `vehicles/models/` are not under the AGPL: each keeps its own licence (CC0 1.0 or CC BY), separate from this repository's code and generated files. The licence is named in each model's sidecar and `index.json`, with the source's licence text in `LICENSE-source.txt` next to the model. CC BY models need their credit wherever they are shown. See [CREDITS.md](CREDITS.md).

Using the Rushdun website and its content, including images and recordings made with the Rushdun apps, to train machine-learning or AI models is not permitted under the [Rushdun terms of use](https://rushdun.github.io/terms.html). The asset files themselves are licensed under AGPL-3.0-or-later, and those terms add no restriction to that licence.
