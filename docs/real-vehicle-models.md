# Real vehicle models

Rushdun loads models of real vehicles only from this repository. To use a model of a real vehicle in Rushdun, contribute it here first, following the rules on this page. Generic models (the primitive models in `vehicles/*.json` and the third-party packs in `vehicles/models/sources.json`) follow [CONTRIBUTING.md](../CONTRIBUTING.md) as before.

A real vehicle model is a glTF model of a vehicle sold or built by a maker, named by its make, model and model year. Each one lives in its own folder under `vehicles/models/`, comes in through one pull request in the format below, and is checked by the `vehicle-model-pr` check and by review.

Contents: [Disclaimers](#disclaimers) · [Files and format](#files-and-format) · [Node names](#node-names) · [Budgets and levels of detail](#budgets-and-levels-of-detail) · [Materials and textures](#materials-and-textures) · [Collision hulls](#collision-hulls) · [Metadata](#metadata) · [Trademarks and markings](#trademarks-and-markings) · [Converting](#converting) · [Folder layout and file names](#folder-layout-and-file-names) · [Licence and provenance statement](#licence-and-provenance-statement) · [Commits](#commits) · [Pull request](#pull-request) · [Review](#review)

## Disclaimers

Plain language, not legal advice.

- **Your rights.** You must own the model, or hold rights that let it be shared here: either a CC0 1.0 or CC BY licence from its author, or written permission that allows distribution under AGPL-3.0-or-later and the [contributor licence agreement](../CONTRIBUTING.md#contributor-licence-agreement). Own work and models shared with permission are licensed under AGPL-3.0-or-later; CC0 and CC BY models keep their licence, as the other models in `vehicles/models/` do. Your contribution comes under the contributor licence agreement either way.
- **Trademarks.** Makes, model names, badges, logos and trade dress belong to their owners. They are used here only to identify the vehicle a model represents.
- **No endorsement.** Including a model does not mean that the vehicle's maker endorses, sponsors or is affiliated with Rushdun or Drive Assets.
- **No warranty.** Models are provided without warranty, as stated in AGPL-3.0-or-later (sections 15 and 16) or in the model's CC licence.
- **Terms of use.** The [Rushdun terms of use](https://rushdun.github.io/terms.html) apply to the Rushdun website and to outputs of the Rushdun apps. They add no restriction to AGPL-3.0-or-later or to a model's CC licence.
- **Removal.** A model whose rights are in doubt can be declined, or removed after it was added.

## Files and format

| Rule | Value |
|---|---|
| Source file | glTF 2.0 binary, `source/<id>.glb`: the model as made, before the pipeline reduces it |
| Pipeline outputs | `<id>.lod0.glb`, `<id>.lod1.glb`, `<id>.lod2.glb` and the sidecar `<id>.json`, written by `tools/fbx-to-glb` (see [Converting](#converting)) |
| Formats accepted for conversion | FBX, glTF, GLB, OBJ (the converter's inputs); only the `.glb` source is committed |
| Units | metres |
| Scale | the vehicle's real size, within the tolerances below |
| Axes | x right, y up, the front faces -z (in Blender, z up, the front faces +y; the glTF exporter writes it as -z) |
| Origin | on the ground (lowest point at y = 0) under the middle of the axles: half way between the front and rear wheel centres along z, centred between the left and right wheels along x; within 2 cm |
| Wheel origins | at each wheel's centre |
| Source file size | at most 20 MB and 300,000 triangles |

Scale tolerances, measured against the stated dimensions:

| Dimension | Allowed |
|---|---|
| Length, wheelbase, front track, rear track | within 2 % or 3 cm, whichever is larger |
| Width (stated without mirrors) | from 2 % or 3 cm under, up to 35 cm over (mirrors) |
| Height | from 2 % or 3 cm under, up to 10 cm over (roof rails, aerials) |

The sidecar's `dimensions` are measured from LOD0: length, width and height from its bounding box, wheelbase and track from the wheel centres.

## Node names

Names are lower case. A node whose name starts with one of the reserved prefixes (`wheel_`, `door_`, `headlight_`, `taillight_`, `brake_`, `indicator_`, `reverse_`, `fog_`, `mirror_`, `steering_`, `collision_`) or with `tailgate`, `boot`, `bonnet`, `charge_port` or `fuel_flap` must use one of the names below. Other parts (`body`, `glass`, `interior`, `grille` and so on) may use any name that passes the name filter.

| Group | Names |
|---|---|
| Wheels | `wheel_fl`, `wheel_fr`, `wheel_rl`, `wheel_rr`; middle axles `wheel_m1l`, `wheel_m1r`, `wheel_m2l` ...; twin tyres add a number from the outside in: `wheel_rl2`, `wheel_rr2` |
| Doors and lids | `door_fl`, `door_fr`, `door_rl`, `door_rr`; sliding side doors `door_sl`, `door_sr`; twin rear doors `door_bl`, `door_br`; `tailgate`, `boot`, `bonnet`, `charge_port`, `fuel_flap` |
| Lights | `headlight_l`, `headlight_r`, `taillight_l`, `taillight_r`, `brake_l`, `brake_r`, `brake_c` (centre), `indicator_fl`, `indicator_fr`, `indicator_rl`, `indicator_rr`, `reverse_l`, `reverse_r`, `fog_fl`, `fog_fr`, `fog_rl`, `fog_rr` |
| Mirrors | `mirror_l`, `mirror_r` |
| Steering | `steering_wheel` |
| Collision | `collision_<part>`, for example `collision_body`, `collision_cab` (see [Collision hulls](#collision-hulls)) |

Left is -x and right is +x, seen from the driver's seat; front is -z.

Pivots of moving parts, in the source file:

| Part | Origin | Axis |
|---|---|---|
| Wheels | wheel centre | spins about local x |
| Side-hinged doors (`door_fl`, `door_fr`, `door_rl`, `door_rr`, `door_bl`, `door_br`), `mirror_l`, `mirror_r`, `charge_port`, `fuel_flap` | on the hinge axis | hinge along local y |
| Top- or bottom-hinged lids (`bonnet`, `boot`, `tailgate`) | on the hinge axis | hinge along local x |
| Sliding doors (`door_sl`, `door_sr`) | the closed position | slides along local z |
| `steering_wheel` | wheel centre on the column axis | column along local z |

Every part sits in its closed, straight-ahead position. The converter keeps each named part as its own node when run with `--no-join`; it writes part vertices in model space, so part origins and axes are read from the source file.

Lights are separate mesh nodes, each with its own material, showing the lens colour when off (emissive factor 0). The body colour is a material named `paint`; parts in other colours use other materials.

## Budgets and levels of detail

Real vehicle models use the budgets of their road-user kind (`--kind`) as the maximum; `--budgets` and `--textures` may lower them, never raise them. The numbers are the ones `tools/fbx-to-glb` uses and `check.mjs` reports:

| Kind | LOD0 triangles | LOD1 triangles | LOD2 triangles | Largest texture side (LOD0, LOD1, LOD2) |
|---|---|---|---|---|
| `sedan`, `suv`, `pickup`, `van`, `police`, `taxi`, `ambulance` | 8000 | 3000 | 1500 | 512, 256, 128 px |
| `truck`, `bus`, `firetruck` | 12000 | 4000 | 2000 | 512, 256, 128 px |
| `motorcycle` | 4000 | 1500 | 800 | 256, 128, 64 px |

Levels of detail:

- three levels, LOD0 to LOD2, each at or under its triangle budget and texture size;
- each level aims at no more than half the triangles of the one before (`--lod-step 0.5`) and never has more;
- each level is compressed with `EXT_meshopt_compression` (or Draco with `--draco`) and is under 300 KB;
- LOD0 keeps every named part; LOD1 and LOD2 may lose small parts (lights, flaps) but keep every wheel;
- LOD1 and LOD2 still read as the same vehicle from 20 m and 60 m.

## Materials and textures

- PBR metallic-roughness materials (glTF 2.0 core).
- Allowed extensions in the source file: `KHR_materials_emissive_strength`, `KHR_materials_clearcoat`, `KHR_materials_transmission`, `KHR_materials_ior`, `KHR_materials_specular`, `KHR_texture_transform`, `KHR_mesh_quantization`, `EXT_texture_webp`, `EXT_meshopt_compression`, `KHR_draco_mesh_compression`. Any other extension fails the check.
- Textures are PNG, JPEG or WebP, at most 4096 px a side in the source. The pipeline resizes them per level and converts them to WebP (`EXT_texture_webp`). No embedded video, audio or other media.
- No animations, skins, cameras or lights in the source file; parts move from their pivots.

## Collision hulls

- One to 16 mesh nodes named `collision_<part>` (lower case letters, digits and `_` after the prefix), in the source file only.
- Each is a closed convex hull (a box counts) with at most 255 vertices; together at most 1000 triangles.
- No material, or a material named `collision`. They are not drawn.
- They cover the body within about 5 cm. Wheels need no hull.
- The converter drops `collision_` objects, like Unreal's `UCX_` collision meshes, so the levels of detail carry none; the check fails if one does.

## Metadata

Write the metadata in `source/vehicle.json` and pass it to the converter with `--vehicle`; it is written into the sidecar `<id>.json` next to the fields the converter measures.

| Field | Contents | Required |
|---|---|---|
| `make` | the maker's name as written | yes |
| `model` | the model name, with the variant if any | yes |
| `modelYear` | model year, a whole number | yes |
| `bodyType` | `sedan`, `hatchback`, `estate`, `coupe`, `convertible`, `suv`, `crossover`, `pickup`, `van`, `minivan`, `bus`, `truck`, `motorcycle` or `other` | yes |
| `dimensions` | stated `length`, `width` (without mirrors), `height`, `wheelbase`, `trackFront`, `trackRear` in metres | yes |
| `mass` | kerb mass in kilograms, or `null` if not known | no |
| `license` | `AGPL-3.0-or-later` (own work, or shared with permission), `CC0-1.0`, `CC-BY-4.0` or `CC-BY-3.0` | yes |
| `licenseUrl` | https address of the licence text | yes |
| `author` | who made the model | yes |
| `sourcePage` | https address of the page the model was taken from; required for CC0 and CC BY | for CC models |
| `provenance` | how the model was made or obtained and from what, at least 40 characters | yes |
| `contributor` | the contributor's name and e-mail address or GitHub name | yes |
| `markings` | `{ "removed": true }`, or `{ "removed": false, "rights": "<statement>", "rightsUrl": "<https proof>" }` | yes |

The road-user kind and its class come from `--kind` (a vehicle kind: not `pedestrian`, `child` or `cyclist`). The model id must be `<make>-<model>-<year>` made from these fields (see [Folder layout and file names](#folder-layout-and-file-names)).

Example `source/vehicle.json`:

```json
{
 "make": "Make",
 "model": "Model",
 "modelYear": 2024,
 "bodyType": "hatchback",
 "dimensions": { "length": 4.2, "width": 1.8, "height": 1.45, "wheelbase": 2.6, "trackFront": 1.54, "trackRear": 1.54 },
 "mass": 1250,
 "license": "AGPL-3.0-or-later",
 "licenseUrl": "https://www.gnu.org/licenses/agpl-3.0.html",
 "author": "Your Name",
 "contributor": "Your Name <you@example.org>",
 "provenance": "Modelled from my own photographs and the maker's published dimensions; no third-party model, scan or texture was used.",
 "markings": { "removed": true }
}
```

The sidecar then carries, besides the fields listed in the [converter's README](../tools/fbx-to-glb/README.md#sidecar): `vehicle` (make, model, modelYear, bodyType, stated dimensions, mass), `license`, `licenseUrl`, `author`, `sourcePage` when given, `creditRequired`, `attribution`, `contributor`, `provenance` and `markings`. Sidecars without a `vehicle` block (generic and third-party models) are checked as before. `vehicles/models/index.json` lists the make, model, year and body type of each real vehicle model.

## Trademarks and markings

- Real makes and model names are allowed under these rules, in the metadata fields only: `make`, `model`, the display name, the attribution, the sidecar's `vehicle` block, `LICENSE.txt` and the pull request text.
- Badges, logos, wordmarks and number plates are removed from the geometry and from the textures, unless the contributor documents the rights to keep them in `markings` (a rights statement and an https link to the proof).
- No real police, emergency-service, company or racing liveries.
- The name filter (`badge|logo|emblem|decal|brand|plate`, case-insensitive) still applies to node, mesh, material, texture and file names; the metadata fields are exempt from it.

## Converting

Export the source from your modelling tool as glTF Binary (`.glb`) into `vehicles/models/<id>/source/<id>.glb`, then, from the repository root:

```sh
node tools/fbx-to-glb/convert.mjs <id> vehicles/models/<id>/source/<id>.glb \
  --kind <kind> --forward +y --no-join --vehicle vehicles/models/<id>/source/vehicle.json
node tools/fbx-to-glb/check.mjs vehicles/models/<id>
node tools/fbx-to-glb/build-models.mjs --index-only
```

The first command writes the three levels and the sidecar (a .glb source is prepared in Node, without Blender; run `npm ci --prefix tools/fbx-to-glb` once, see the [converter's README](../tools/fbx-to-glb/README.md#requirements)). `--forward +y` keeps a glTF source's -z front. The second command checks the levels, the sidecar, the metadata and the source file, and must end with `all checks pass`. The third adds the model to `vehicles/models/index.json` and the table in `CREDITS.md`.

## Folder layout and file names

```
vehicles/models/<make>-<model>-<year>/
  <id>.json                          sidecar (converter output, with the vehicle metadata)
  <id>.lod0.glb                      levels of detail (converter output)
  <id>.lod1.glb
  <id>.lod2.glb
  LICENSE.txt                        licence and provenance statement
  source/<id>.glb                    the source model, glTF 2.0 binary
  source/vehicle.json                the metadata passed with --vehicle
  screenshots/front-three-quarter.png
  screenshots/side.png
  screenshots/top.png
  screenshots/lods.png               LOD0, LOD1 and LOD2 side by side
```

- The id is `<make>-<model>-<year>`: make and model in lower case ascii, accents dropped, every run of other characters turned into one hyphen; for example make "Make", model "Model Estate", year 2024 give `make-model-estate-2024`.
- File and folder names are lower case ascii letters, digits, dots and hyphens; `LICENSE.txt` is the one exception. No other files or folders.
- Screenshots are PNG, JPEG or WebP (`.png`, `.jpg`, `.webp`), each at most 1 MB, taken in a glTF viewer.
- One model per pull request.

## Licence and provenance statement

Paste this into `LICENSE.txt` and replace the text in angle brackets. The same `Provenance:` line goes in the pull request.

```
<Make> <Model> (<year>) model for Drive Assets
Model id: <id>
Author: <name>
Contributor: <name> <e-mail>
Licence: <AGPL-3.0-or-later | CC0-1.0 | CC-BY-4.0 | CC-BY-3.0> (<licence URL>)
Source: <own work | https address of the source page>

Provenance: I, <name>, made this model of the <make> <model> (<year>) myself from <photos, drawings or measurements I took / public dimensions>, or received it under the licence and from the source named above. It contains no part of a model, scan, texture or drawing that I do not have the right to share. Badges, logos, wordmarks and number plates are removed from the geometry and textures, or my rights to keep them are documented in the sidecar.

Trademarks, names and trade dress belong to their owners and are used only to identify the vehicle. Including this model does not mean the vehicle's maker endorses, sponsors or is affiliated with Rushdun. The model is provided without warranty, as stated in its licence.
```

For a CC0 or CC BY model, add the licence text or its address and the credit wording the author asks for. For a model shared with permission, add a link to the permission.

## Commits

- Subject: `vehicle(<id>): add model` for the commit that adds the model; later commits use `vehicle(<id>): <what changed>`.
- Body: the source, the licence, the dimensions and the triangles per level.
- Every commit carries `Signed-off-by` (`git commit -s`), accepting the [contributor licence agreement](../CONTRIBUTING.md#contributor-licence-agreement).

```
vehicle(make-model-2024): add model

Source: own work
Licence: AGPL-3.0-or-later
Dimensions: 4.200 x 1.800 x 1.450 m, wheelbase 2.600 m, track 1.540 / 1.540 m
Triangles: LOD0 7980, LOD1 2990, LOD2 1490

Signed-off-by: Your Name <you@example.org>
```

## Pull request

Open the pull request with the [vehicle-model template](../.github/PULL_REQUEST_TEMPLATE/vehicle-model.md): add `?expand=1&template=vehicle-model.md` to the compare page address. To propose a model before making it, open an issue with the [Real vehicle model form](../.github/ISSUE_TEMPLATE/vehicle-model.yml).

Title format:

```
vehicle(<make>-<model>-<year>): add <body type>
```

for example `vehicle(make-model-2024): add hatchback`. Required fields, all in the template:

| Section | Contents |
|---|---|
| Make, Model, Year, Body type | one line each; they must give the id in the title and match the sidecar |
| Files added | every file, under `vehicles/models/<id>/` |
| Scale and axes | five checkboxes (metres and real size, axes, origin, wheel origins, pivots) and a table of stated against measured length, width, height, wheelbase, front and rear track, within the tolerances above |
| Polygon and texture budget | the `check.mjs` output with the LOD0, LOD1 and LOD2 lines, ending with `all checks pass` |
| Screenshots | four checkboxes: front three-quarter, side, top, levels of detail |
| Rights and provenance | exactly one of: Own work, Licensed under CC0 or CC BY (with the https link to the source page), Other (with the https link to the proof of rights); and the provenance statement with every angle-bracket field filled in |
| Licence acknowledgement | three checkboxes: the licence and the contributor licence agreement, the trademark statement, no warranty |

The `vehicle-model-pr` check runs on every pull request that changes a folder under `vehicles/models/` that is not a third-party pack model, uses the vehicle-model template, or has a title starting with `vehicle(`. It fails when:

- the title does not follow the format, or its id or body type does not match the fields;
- a section is missing, a field is empty, a checkbox is unchecked, a measured dimension is outside its tolerance, or an angle-bracket field is left in the statement;
- a commit lacks `Signed-off-by`, or no commit subject starts with `vehicle(<id>): `;
- the pull request changes more than one model folder, or not the one in the title;
- the folder layout or a file name breaks the rules above, a screenshot is missing or over 1 MB, or `LICENSE.txt` lacks the licence id or the `Provenance:` statement;
- `source/vehicle.json` or the sidecar metadata is incomplete, differs from the fields or from each other, or the licence does not fit the rights choice;
- `tools/fbx-to-glb/check.mjs` fails on the folder: hashes, sizes, budgets, compression, wheels, ground origin, textures, name filter, metadata, scale, part names, paint material, collision hulls, extensions and the source file limits.

The check reads the pull request's files with the base branch's tools, with read-only access.

## Review

The reviewer (see [CONTRIBUTING.md](../CONTRIBUTING.md#reviewer)) checks what the tools cannot:

- part origins and axes match the pivot table, in a glTF viewer or in Blender;
- no badge, logo, wordmark, number plate or livery remains in a texture, unless `markings` documents the rights;
- the shape matches the stated make, model and year, and the provenance statement is plausible (no copied or ripped model);
- the collision hulls cover the body;
- LOD1 and LOD2 still read as the same vehicle from 20 m and 60 m.

This is the manual check TC-AST-15 in [docs/verification.md](verification.md).
