# Drive Assets

**Rushdun** · Autonomous driving simulator - Don't rush, deliver standards.

Open, generic vehicle models for [Rushdun](https://rushdun.github.io/) ([github.com/rushdun](https://github.com/rushdun)): sedan, SUV, pickup, van and box truck, described as simple primitives so any renderer can rebuild them.

| File | Contents |
|---|---|
| `vehicles/index.json` | List of models |
| `vehicles/<id>.json` | One model: dimensions and parts made of boxes, tapered boxes and wheels, each with a material (paint, glass, cargo, trim, tyre, head lamp, tail lamp) |
| `tools/build-vehicles.mjs` | Generator for the model files, from a few proportions per class |

## Format

`drive-vehicle` version 1. Units are metres. The origin is on the ground at the body centre; x is right, y is up and forward is -z. A `box` is `[width, height, depth]` placed by its bottom centre at `at`. A `taper` adds the share of depth the top loses at the front and rear, and the width factor at the top. A `wheel` is `[radius, width]` centred at `at`. Parts marked `tint` take the vehicle's paint colour.

## Checks

```sh
node tools/build-vehicles.mjs   # regenerate
node --test tests/*.test.mjs    # schema and generator checks
node tools/trace.mjs .          # requirements traced to tests
```

## Licence

AGPL-3.0-or-later. Copyright (C) 2026 Abdul, Hashim. See [LICENSE](LICENSE) and [CONTRIBUTING.md](CONTRIBUTING.md), which includes the contributor licence agreement.

The author asks that these assets, and images made with them, not be used to train machine-learning or AI models. This is a request, not a licence term.
