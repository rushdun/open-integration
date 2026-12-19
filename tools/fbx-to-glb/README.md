# FBX to glTF for vehicles

Turns a vehicle FBX into compressed, low-poly glTF models with three levels of detail for Drive World's browser apps.

The intended inputs are the three CARLA vehicles that are CARLA's own designs:

| Model id | Display name | CARLA blueprint |
|---|---|---|
| `delivery-truck` | Delivery truck | `vehicle.carlacola.actors` |
| `fire-truck` | Fire truck | `vehicle.firetruck.actors` |
| `mining-truck` | Mining truck | `vehicle.miningtruck.miningtruck` |

Other FBX vehicles work too with `--name` and `--blueprint` or `--source`. Output never carries brand names, logos or badges: see [Before exporting](#before-exporting-badges-text-and-liveries).

## What it does

1. **Blender step** (`blender_import.py`, headless Blender)
   - imports the FBX; Unreal exports are in centimetres and are converted to metres;
   - removes cameras, lights, empties, collision meshes (`UCX_`, `UBX_`, `USP_`, `UCP_`) and level-of-detail copies (`*_LOD1`, `*_LOD2`, ...), keeping LOD0;
   - removes objects, meshes and material faces whose names match the name filter (default `badge|logo|emblem|decal|brand|plate`, case-insensitive) and lists each removal;
   - for a skeletal mesh, drops the skeleton (rest pose) and splits the parts bound to wheel bones (`Wheel_Front_Left`, ...) into their own objects;
   - keeps each wheel as one object with its origin at the wheel centre (tyre and rim parts are joined by position), and joins everything else into one `body` object with one primitive per material;
   - turns the model so the front faces -z, and puts the origin on the ground under the middle of the axles;
   - writes a glb with textures.
2. **Optimiser** (`optimize.mjs`, Node with glTF Transform and meshoptimizer)
   - names wheels by position: `wheel_fl`, `wheel_fr`, `wheel_rl`, `wheel_rr` (`wheel_m1l` ... for middle axles, `wheel_rl2` ... for twin tyres);
   - dedup, prune, resample, weld;
   - simplifies to each level's triangle budget (meshoptimizer; when UV or normal seams stop it above budget it retries allowing collapses across seams, then a topology-free pass, and records which pass was used);
   - resizes textures and converts them to WebP (`EXT_texture_webp`), or keeps PNG/JPEG with `--no-webp`;
   - compresses meshes with `EXT_meshopt_compression` (Draco with `--draco`);
   - writes the sidecar `<id>.json`.
3. **Check** (`check.mjs`) reads the files back and confirms the sidecar, hashes, sizes, budgets, compression, wheel names and positions, ground origin, texture sizes and the name filter.

## Frame

Same as the rest of Drive Assets: metres, x right, y up, forward is -z. The origin is on the ground (lowest point at y = 0) under the middle of the axles: half way between the front and rear wheel centres along z, and centred between the left and right wheels along x. Without wheels it uses the centre of the bounding box. The model's top node is named after the model id; body and wheel nodes are its children.

## Requirements

- Blender, tested with 5.0. The convert scripts look for it in `BLENDER`, on `PATH`, then in the usual folders (`/Applications/Blender.app` on macOS, `C:\Program Files\Blender Foundation\Blender <version>` on Windows, `/usr/bin`, `/usr/local/bin`, `/snap/bin`, `/opt/blender` on Linux). A Python with the `bpy` module (`pip install bpy`, which needs the Python version that release of `bpy` was built for) also works: set `BLENDER_PYTHON` to that python.
- Node.js 20 or newer. The optimiser's packages are listed in `tools/fbx-to-glb/package.json`; the convert scripts run `npm ci` in that folder the first time, or run it yourself: `npm ci --prefix tools/fbx-to-glb`. `sharp` resizes and converts textures; `draco3dgltf` is only needed for `--draco`.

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
| `--budgets a,b,c` | optimiser | `20000,6000,1500` | most triangles for LOD0, LOD1, LOD2 |
| `--textures a,b,c` | optimiser | `1024,512,256` | largest texture side for LOD0, LOD1, LOD2 |
| `--no-webp` | optimiser | off | keep PNG/JPEG textures (still resized) |
| `--no-textures` | optimiser | off | drop all textures, keeping material colours |
| `--draco` | optimiser | off | Draco (`KHR_draco_mesh_compression`) instead of meshopt |
| `--name <text>` | optimiser | from the table above | display name |
| `--blueprint <id>` | optimiser | from the table above | CARLA blueprint id for the source line |
| `--source <text>` | optimiser | `CARLA <blueprint>, exported by the author` | source line |
| `--deny <regex>` | both | `badge\|logo\|emblem\|decal\|brand\|plate` | names to remove, case-insensitive; `''` turns it off |
| `--scale auto\|<factor>` | Blender | `auto` | extra scale after import; `auto` rescales a model over 40 m (centimetres read as metres) or under 0.2 m |
| `--forward +x\|-x\|+y\|-y` | Blender | `+x` | the axis the front faces after Blender's import; the model is turned so that axis becomes -z |
| `--wheel <regex>` | Blender | `^(?!.*steer).*(?<![a-z])(wheel\|tire\|tyre\|rim)` | names of wheel objects, bones or vertex groups |
| `--no-join` | Blender | off | keep body objects separate |
| `--keep-raw <file>` | convert | off | keep the Blender step's glb |

The steps also run on their own:

```sh
blender -b -P tools/fbx-to-glb/blender_import.py -- in.fbx raw.glb [--scale auto] [--forward +x] [--report report.json]
node tools/fbx-to-glb/optimize.mjs fire-truck raw.glb [--out vehicles/models]
node tools/fbx-to-glb/check.mjs vehicles/models/fire-truck
```

## Sidecar

`<id>.json` (`drive-vehicle-model`, version 1):

| Field | Contents |
|---|---|
| `id`, `name` | model id and generic display name |
| `source` | `CARLA <blueprint id>, exported by the author` |
| `license`, `licenseNote`, `licenseStatement` | `CC-BY`; CARLA's README states "CC-BY License" for its assets without a version number, so none is given here; link to that statement |
| `attribution` | the credit line to show with the model |
| `frame` | the frame described above |
| `dimensions` | `length`, `width`, `height` from the LOD0 bounding box; `wheelbase`, `trackFront`, `trackRear`, `wheelRadius` when wheels were found |
| `wheels` | node name, centre and radius of each wheel |
| `lods` | per level: file, triangles, budget, bytes, sha256, texture size, compression, simplification pass |

## Exporting a CARLA vehicle as FBX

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

## Credits

Converted CARLA models are CC-BY, not AGPL. Each one's `attribution` line goes into [CREDITS.md](../../CREDITS.md), and wherever the model is shown.
