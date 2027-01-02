# Vehicle and people models to glTF

Turns a vehicle or person model (FBX, glTF, GLB or OBJ) into compressed, low-poly glTF models with three levels of detail for Rushdun's browser apps. The folder keeps its first name, `fbx-to-glb`, though it now reads all four formats.

Two kinds of input are documented here:

- **Third-party models** from free packs, listed in `vehicles/models/sources.json` and built with one command; see [Third-party models](#third-party-models).
- **CARLA vehicles** exported from CARLA's Unreal project as FBX, as an example of a model from a simulator; see [Exporting a CARLA vehicle as FBX](#exporting-a-carla-vehicle-as-fbx). The three CARLA vehicles that are CARLA's own designs have presets:

| Model id | Display name | CARLA blueprint |
|---|---|---|
| `delivery-truck` | Delivery truck | `vehicle.carlacola.actors` |
| `fire-truck` | Fire truck | `vehicle.firetruck.actors` |
| `mining-truck` | Mining truck | `vehicle.miningtruck.miningtruck` |

Other models work too with `--name` and `--kind`, and either `--license` with its details or, for CARLA, `--blueprint`. Output carries no logos or badges (see [Before exporting](#before-exporting-badges-text-and-liveries)) and no brand names, except for models of real vehicles, converted with `--vehicle` under the rules in [docs/real-vehicle-models.md](../../docs/real-vehicle-models.md): they carry the make and model in their metadata, and keep badges or logos only where their rights are documented.

## What it does

1. **Preparation step.** glTF, GLB and OBJ files are prepared in Node by `prep-gltf.mjs`, with no Blender needed (OBJ with the MTL files it names, read by `obj-lib.mjs`); FBX files, a skinned model posed with `--pose`, or any file with `--blender`, go through Blender (`blender_import.py`). Both steps take the same options and write the same kind of glb; on the KayKit and Kenney models listed in `sources.json` the two give the same size, wheels, paint colour and LOD0 triangle count.

   **Node step** (`prep-gltf.mjs`, with the pure geometry in `prep-lib.mjs`)
   - reads glTF and GLB, including Draco- and meshopt-compressed files (Draco needs `draco3dgltf`, installed by `npm ci`), and applies the node transforms (mirrored nodes keep their faces the right way out); reads OBJ with its MTL files: one part per object or group, one primitive per material with the diffuse colour (`Kd`) as base colour, polygons split into triangles;
   - drops cameras, lights, animations, morph targets, collision meshes and level-of-detail copies, and objects, meshes and materials whose names match the name filter, listing each removal; points and lines are dropped, strips and fans turned into triangles;
   - finds wheels by node or mesh name (`--wheel`), splits one object that holds the wheels of both sides (an axle, as in Quaternius's packs) at the centre line, groups their parts by position, and keeps a wheel that does not reach the ground (a spare on a tailgate) with the body;
   - with `--paint material:<regex>`, renames the matching materials `paint`, `paint.2`, ...; with `--paint texture:auto|#rrggbb`, moves the atlas faces in that colour to a new `paint` material with their shading in vertex colours, as the Blender step does; in every case it renames any other material whose name starts with `paint` (`paintWhite`, `paintRed`) to `fixed_<name>`, because the apps repaint every material whose name starts with the paint material's;
   - drops `KHR_materials_transmission` and `KHR_materials_volume`: glass is drawn with its base colour, which saves a render pass per frame on phones;
   - then, as the Blender step: units, turning, one `body` node with one primitive per material (or separate nodes with `--no-join`), wheel nodes with their origin at the wheel centre, the origin on the ground under the middle of the axles, and `--fit`, `--length` or `--height`;
   - with `--no-root-transform` (Node step only), ignores the rotation, scale and offset of the scene's top nodes, for exports that tilt the model for display (NASA's X-57 is tilted 5.4 degrees nose down on a level fuselage);
   - refuses skinned models, which need the Blender step.

   **Blender step** (`blender_import.py`, headless Blender)
   - imports the FBX, glTF, GLB or OBJ file; Unreal exports are in centimetres and are converted to metres; objects an importer keeps out of the scene (bone shapes) are dropped;
   - for a skinned model with `--pose`, bakes one frame of one animation (a person standing, for example) instead of the rest pose;
   - with `--paint`, moves the body colour to a material named `paint`: either named materials, or, for a texture atlas, the faces painted in one colour (the largest saturated colour, or one given), keeping their light-to-dark shading in a vertex colour, so an app can give each copy its own colour;
   - removes cameras, lights, empties, collision meshes (`UCX_`, `UBX_`, `USP_`, `UCP_`, `collision_`) and level-of-detail copies (`*_LOD1`, `*_LOD2`, ...), keeping LOD0;
   - removes objects, meshes and material faces whose names match the name filter (default `badge|logo|emblem|decal|brand|plate`, case-insensitive) and lists each removal;
   - for a skeletal mesh, drops the skeleton (rest pose) and splits the parts bound to wheel bones (`Wheel_Front_Left`, ...) into their own objects;
   - keeps each wheel as one object with its origin at the wheel centre (tyre and rim parts are joined by position), and joins everything else into one `body` object with one primitive per material;
   - turns the model so the front faces -z, and puts the origin on the ground under the middle of the axles;
   - with `--fit L,W,H`, scales to that length, width and height (the body per axis; wheels keep their round shape and move with the body), or with `--length` or `--height`, scales evenly;
   - writes a glb with textures.
2. **Optimiser** (`optimize.mjs`, Node with glTF Transform and meshoptimizer)
   - names wheels by position: `wheel_fl`, `wheel_fr`, `wheel_rl`, `wheel_rr` (`wheel_m1l` ... for middle axles, `wheel_rl2` ... for twin tyres);
   - dedup, prune, resample, weld;
   - drops vertex colours that are all white and texture coordinates the paint material does not use;
   - simplifies each level towards half the triangles of the one before, as far as the shape allows, and always to the level's triangle budget (meshoptimizer; when UV or normal seams stop it above budget it tries both a pass allowing collapses across seams ("permissive") and a topology-free pass ("sloppy") from that point, keeps the one that reaches the budget with the smaller error, goes on with the sloppy pass from the permissive result when neither does, and records which pass was used);
   - with `--chain`, simplifies each level from the level before it rather than from the source, which keeps the shape of a source of a million triangles or more at the lowest levels;
   - resizes textures and converts them to WebP (`EXT_texture_webp`), or keeps PNG/JPEG with `--no-webp`;
   - compresses meshes with `EXT_meshopt_compression` (Draco with `--draco`);
   - writes the sidecar `<id>.json`.
3. **Check** (`check.mjs`) reads the files back and confirms the sidecar, hashes, sizes, budgets, compression, wheel names and positions, ground origin, texture sizes and the name filter; for a real vehicle model also the metadata, the measured size against the stated size, the part names, the kind's budgets and the source file `source/<id>.glb` (see [docs/real-vehicle-models.md](../../docs/real-vehicle-models.md)).

## Frame

Same as the rest of Drive Assets: metres, x right, y up, forward is -z. The origin is on the ground (lowest point at y = 0) under the middle of the axles: half way between the front and rear wheel centres along z, and centred between the left and right wheels along x. Without wheels it uses the centre of the bounding box. The model's top node is named after the model id; body and wheel nodes are its children.

## Requirements

- Blender, tested with 5.0, only for FBX files, `--pose` and `--blender`. The convert scripts look for it in `BLENDER`, on `PATH`, then in the usual folders (`/Applications/Blender.app` on macOS, `C:\Program Files\Blender Foundation\Blender <version>` on Windows, `/usr/bin`, `/usr/local/bin`, `/snap/bin`, `/opt/blender` on Linux). A Python with the `bpy` module (`pip install bpy`, which needs the Python version that release of `bpy` was built for) also works: set `BLENDER_PYTHON` to that python.
- Node.js 20 or newer. The optimiser's packages are listed in `tools/fbx-to-glb/package.json`; the convert scripts run `npm ci` in that folder the first time, or run it yourself: `npm ci --prefix tools/fbx-to-glb`. `sharp` resizes and converts textures; `draco3dgltf` reads Draco-compressed input and is needed for `--draco`.

## Convert

From the repository root:

```sh
tools/fbx-to-glb/convert.sh fire-truck ~/exports/firetruck.fbx            # Linux, macOS
node tools/fbx-to-glb/convert.mjs fire-truck C:\exports\firetruck.fbx     # Windows (or anywhere)
```

Output:

```
vehicles/models/fire-truck/fire-truck.lod0.glb
vehicles/models/fire-truck/fire-truck.lod1.glb
vehicles/models/fire-truck/fire-truck.lod2.glb
vehicles/models/fire-truck/fire-truck.json
```

and a table like this one (from the test vehicle below):

```
LOD   triangles  budget     KB  textures
----  ---------  ------  -----  --------
LOD0      19992   20000  118.0    1024px
LOD1       5880    6000   51.3     512px
LOD2       1420    1500   26.5     256px
```

| Option | Step | Default | Meaning |
|---|---|---|---|
| `--out <dir>` | optimiser | `vehicles/models` | output folder; files go to `<dir>/<id>/` |
| `--kind <kind>` | optimiser | none | road-user kind: `sedan`, `suv`, `pickup`, `van`, `truck`, `bus`, `police`, `taxi`, `ambulance`, `firetruck`, `motorcycle`, `cyclist`, `pedestrian`, `child`; or aircraft kind: `drone`, `plane`, `heli`, `airliner` (class `aircraft`, budgets of a motorcycle, a car, a car and a truck; a span may be wider than the length); sets the class and the default budgets below |
| `--budgets a,b,c` | optimiser | by kind, else `20000,6000,1500` | most triangles for LOD0, LOD1, LOD2 |
| `--textures a,b,c` | optimiser | by kind, else `1024,512,256` | largest texture side for LOD0, LOD1, LOD2 |
| `--lod-step <f>` | optimiser | `0.5` | each level aims at no more than this share of the triangles of the one before |
| `--license <id>` | optimiser | CARLA's CC-BY | `CC0-1.0`, `CC-BY-4.0`, `CC-BY-3.0` or `Public domain (NASA)` |
| `--license-note <text>` | optimiser | none | what else the source asks of users, kept in the sidecar and the manifest (for NASA: no NASA logo kept and no endorsement implied) |
| `--author`, `--source-page`, `--checked` | optimiser | none | author, the author's own page and the date the licence was checked (YYYY-MM-DD); needed with `--license` |
| `--license-url`, `--attribution` | optimiser | Creative Commons page; a credit line | licence text address and the credit wording the source asks for |
| `--pose <action>[@frame]` | Blender | rest pose | bake one frame of an animation of a skinned model (uses the Blender step) |
| `--blender` | convert | off | use the Blender step for glTF and GLB too |
| `--fit L,W,H` | preparation | none | scale to this length, width and height in metres; wheels stay round |
| `--length L`, `--height H` | preparation | none | scale evenly to this length or height |
| `--paint material:<regex>` | preparation | none | materials that become the `paint` material |
| `--paint texture:auto\|#rrggbb` | preparation | none | atlas faces in that colour become the `paint` material, shading kept in vertex colours |
| `--chain` | optimiser | off | simplify each level from the one before instead of from the source |
| `--no-root-transform` | preparation (Node only) | off | ignore the transform of the scene's top nodes |
| `--no-webp` | optimiser | off | keep PNG/JPEG textures (still resized) |
| `--no-textures` | optimiser | off | drop all textures, keeping material colours |
| `--draco` | optimiser | off | Draco (`KHR_draco_mesh_compression`) instead of meshopt |
| `--name <text>` | optimiser | from the table above | display name |
| `--blueprint <id>` | optimiser | from the table above | CARLA blueprint id for the source line |
| `--source <text>` | optimiser | `CARLA <blueprint>, exported by the author` | source line |
| `--vehicle <file.json>` | optimiser | none | real vehicle metadata (make, model, year, body type, stated dimensions, licence, provenance, contributor, markings), written into the sidecar; see [docs/real-vehicle-models.md](../../docs/real-vehicle-models.md#metadata) |
| `--deny <regex>` | all | `badge\|logo\|emblem\|decal\|brand\|plate` | names to remove, case-insensitive; `''` turns it off |
| `--scale auto\|<factor>` | preparation | `auto` | extra scale after import; `auto` rescales a model over 40 m (centimetres read as metres) or under 0.2 m |
| `--forward +x\|-x\|+y\|-y` | preparation | `+x` | the axis the front faces, named as after Blender's import (for glTF, `+y` is -z and `-y` is +z); the model is turned so that axis becomes -z |
| `--wheel <regex>` | preparation | `^(?!.*steer).*(?<![a-z])(wheel\|tire\|tyre\|rim)` | names of wheel objects, bones or vertex groups |
| `--no-join` | preparation | off | keep body objects separate |
| `--keep-raw <file>` | convert | off | keep the preparation step's glb |

The steps also run on their own:

```sh
node tools/fbx-to-glb/prep-gltf.mjs in.glb raw.glb [--forward +x] [--fit L,W,H] [--paint ...] [--report report.json]
blender -b -P tools/fbx-to-glb/blender_import.py -- in.fbx raw.glb [--scale auto] [--forward +x] [--report report.json]
node tools/fbx-to-glb/optimize.mjs fire-truck raw.glb [--out vehicles/models]
node tools/fbx-to-glb/check.mjs vehicles/models/fire-truck
```

## Sidecar

`<id>.json` (`drive-vehicle-model`, version 1):

| Field | Contents |
|---|---|
| `id`, `name` | model id and generic display name |
| `kind`, `class` | road-user kind and the class used for labels (`vehicle` or `pedestrian`) |
| `source` | the source page, or `CARLA <blueprint id>, exported by the author` |
| `license`, `licenseUrl`, `author`, `sourcePage`, `licenseChecked`, `creditRequired` | third-party models: licence id and text address, author, the author's own page, the date the licence was checked, and whether a credit is required |
| `license`, `licenseNote`, `licenseStatement` | CARLA models: `CC-BY`; CARLA's README states "CC-BY License" for its assets without a version number, so none is given here; link to that statement |
| `attribution` | the credit line to show with the model |
| `paint` | the paint material's name, its colour and whether its shading is in vertex colours |
| `frame` | the frame described above |
| `dimensions` | `length`, `width`, `height` from the LOD0 bounding box; `wheelbase`, `trackFront`, `trackRear`, `wheelRadius` when wheels were found |
| `wheels` | node name, centre and radius of each wheel |
| `lods` | per level: file, triangles, budget, bytes, sha256, texture size, compression, simplification pass |
| `vehicle`, `contributor`, `provenance`, `markings` | real vehicle models only: make, model, model year, body type, stated dimensions and mass; who contributed it, how it was made or obtained, and whether badges, logos, wordmarks and plates were removed (with `license`, `licenseUrl`, `author`, `sourcePage` when given, `creditRequired` and `attribution`) |

## Exporting a CARLA vehicle as FBX

This is one example of a source; the steps below apply only to CARLA.

This needs CARLA built from source with the Unreal editor (the packaged releases do not include the editor content). Paths below are from the UE4-based 0.9 releases; the UE5 branch (`ue5-dev`) and later releases may arrange the content differently, so search the Content Browser by name if a folder is not where described.

1. Open the CARLA project in the Unreal editor (`make launch` in a UE4-based source build; the UE5 branch documents its own build and launch commands).
2. Find the vehicle's mesh. The most reliable way is from its blueprint: in the Content Browser, search for the vehicle (for example `firetruck`, `carlacola` or `mining`), open its blueprint (in UE4 builds under `Content/Carla/Blueprints/Vehicles/`), select the mesh component and use the browse button next to its Skeletal Mesh to jump to the asset. In UE4 builds vehicle meshes live under `Content/Carla/Static/Car/` (most in `4Wheeled/`), usually named `SK_...`. If you are unsure which blueprint a blueprint id such as `vehicle.firetruck.actors` refers to, the vehicle factory blueprint, usually in the same Vehicles folder, lists them.
3. Right-click the skeletal mesh asset, **Asset Actions → Export...**, choose a folder and the `.fbx` type.
4. In **FBX Export Options**:
   - **Level Of Detail**: off, so only LOD0 is exported (any LOD copies that come through anyway are dropped by name);
   - **Collision**: off where shown (collision meshes are dropped by name anyway);
   - **Vertex Color**: on;
   - **Export Morph Targets**: off;
   - **Force Front XAxis**: leave as it is; if the converted model faces the wrong way, use `--forward` (see below);
   - **FBX Export Compatibility**: the newest FBX version offered.
5. Textures: depending on the engine version, Unreal's FBX export may not carry the texture images. Export the textures the vehicle's materials use the same way (right-click → **Asset Actions → Export...**, as PNG or TGA) into the folder next to the FBX; Blender's importer finds images there by file name. If the converted model comes out untextured, open the FBX in Blender, connect the textures to the materials, export it again as FBX with **Path Mode: Copy** and the embed button on, and convert that file.

## Before exporting: badges, text and liveries

The name filter removes parts and materials by name only. Text, logos or liveries painted into a texture are not removed. Before exporting:

- open each texture the vehicle uses and look for names, logos, numbers or text (the delivery truck, `vehicle.carlacola.actors`, is named after a drink livery, so check its paint closely);
- paint them out in the texture and re-import it into the project before exporting, or convert with `--no-textures` to keep only material colours;
- after converting, look at the model from every side in a viewer (below).

## Checking the result

1. `check.mjs` runs at the end of each conversion and must end with `all checks pass`.
2. Open the three `.glb` files in a glTF viewer that decodes `EXT_meshopt_compression`, for example the three.js editor (File → Import; it opens the file in the browser). Check that:
   - the front points along -z (a camera at +z looking at the origin sees the rear);
   - `wheel_fl` is on the left (-x) side and the wheels sit on the ground;
   - nothing shows a name, logo, badge or text;
   - LOD1 and LOD2 still read as the same vehicle from 20 m and 60 m.
3. Wrong way round: rerun with `--forward -x` (front faced -x after import), `--forward +y` or `--forward -y`. Wrong size: `--scale 0.01` or `--scale 100`. Wheels not found: check the wheel bone or object names and pass `--wheel <regex>`. Over budget: raise `--budgets` or reduce the model first.

Apps loading these files with three.js need the meshopt decoder: `new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)` from `three/addons/libs/meshopt_decoder.module.js`.

## Test vehicle

`make_test_vehicle.py` writes a synthetic vehicle FBX laid out like an Unreal export (centimetres, z up, front +x): a box body with a cab, four wheels, a badge object, a decal material, a collision mesh `UCX_body`, an LOD copy, a camera and a light. `--skinned` builds it as one mesh on a skeleton with wheel bones.

```sh
blender -b -P tools/fbx-to-glb/make_test_vehicle.py -- /tmp/test.fbx [--skinned]
tools/fbx-to-glb/convert.sh fire-truck /tmp/test.fbx --out /tmp/models
```

Expected: the camera, light, `UCX_body`, `Cargo_LOD1`, the badge and the decal faces are removed; four wheels `wheel_fl` ... `wheel_rr`; 7.2 x 2.5 x 3.3 m with a 5 m wheelbase; 35072 source triangles reduced to the table above; `all checks pass`. This is the manual check TC-AST-09 in `docs/verification.md`.

## Third-party models

`vehicles/models/sources.json` lists each pack (title, author, the author's own page, where it is fetched from, licence, the licence statement as the page words it, the date it was checked, the credit wording and the licence files to keep) and each model (id, display name, kind, pack, file in the pack, any licence files of its own and conversion options). A pack is fetched from:

- a GitHub repository at a full commit sha (`download`, `commit`); with `"sparse": true` only the folders of its models and licence files are checked out, for a large repository;
- or an https `.zip`, `.tar.gz` or `.tgz` archive pinned by its sha256 (`"archive": { "url": ..., "sha256": ... }`), downloaded with curl and checked before it is unpacked with unzip or tar;
- or, for a pack its author publishes as a public Google Drive folder linked from the pack's page (Quaternius's packs), file by file: `"drive": { "folder": <the folder's address>, "files": { <path in the folder>: { "id": <Google Drive file id>, "sha256": ... } } }`, listing every file a model needs (an OBJ file and its MTL file) and the licence files; each is downloaded with curl and checked against its sha256 before it is used.

To build them all:

```sh
node tools/fbx-to-glb/build-models.mjs                  # all models
node tools/fbx-to-glb/build-models.mjs --only kaykit-sedan
node tools/fbx-to-glb/build-models.mjs --index-only     # only index.json and the CREDITS.md table
node tools/fbx-to-glb/build-models.mjs --dir aircraft/models   # the aircraft models, from aircraft/models/sources.json
```

A model may give the `sha256` of its source file; the build then checks the file against it before converting, and records the file's path, its address at the pinned commit (or its Google Drive address) and its sha256 as `sourceFile` in the sidecar and the manifest; a Google Drive pack's files are always pinned, so its models always carry `sourceFile`. A pack may give a `licenseNote` (what else the source asks of users), passed to the optimiser with `--license-note`.

It fetches each pack at its commit into a cache folder (`--cache <dir>`, default in the system temporary folder), writes the pack's licence text to `vehicles/models/<id>/LICENSE-source.txt`, converts the model, and rewrites `vehicles/models/index.json` and the table in [CREDITS.md](../../CREDITS.md).

A pack can be added when its licence, read on the author's own page, is CC0 1.0 or CC BY, or the files are a public-domain work of the US government such as NASA 3D Resources (`Public domain (NASA)`, with NASA's insignia and logos removed or absent and no endorsement implied), and the files come from the author's own site or repository. One exception: a CC0 pack that its author publishes only as a download the build cannot fetch may come from a public mirror at a pinned commit whose own metadata names the author and the CC0 licence, marked with a `mirror` statement (who keeps the copy and how its licence was checked); `LICENSE-source.txt` then names the mirror and keeps its metadata for each model. Kenney's Car Kit comes this way, from pmndrs/market-assets; where the author's archive can be fetched, prefer it. Packs under non-commercial, no-derivatives or share-alike terms, editorial-only or store licences that forbid redistribution, other re-uploads by someone other than the author, and models of real branded vehicles or with real police or emergency service markings are not used as packs; real vehicle models come in one by one under [docs/real-vehicle-models.md](../../docs/real-vehicle-models.md).

`index.json` (`drive-vehicle-models`, version 1, the same for `aircraft/models/`) lists per model: `id`, `name`, `kind`, `class`, `files` (LOD0 to LOD2, relative to the folder), `triangles`, `bytes`, `sha256`, `sidecar`, `dimensions`, `wheels` (node names and radii), `paint`, `license`, `licenseNote` where the source has one, `author`, `sourcePage`, `creditRequired`, `attribution` and, where it was recorded, `sourceFile` (path, address and sha256 of the source file).

## Credits

Converted models are not AGPL: each keeps its source's licence. CC BY models need their `attribution` line wherever the model is shown; CC0 and public-domain models need no credit, though NASA's models keep their credit line and the note that NASA does not endorse their use. All are listed in [CREDITS.md](../../CREDITS.md).
