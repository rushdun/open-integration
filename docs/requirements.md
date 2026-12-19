# Drive Assets requirements

### AST-01: Generated, indexed models
Every model listed in vehicles/index.json exists and equals the output of tools/build-vehicles.mjs. Method: T.

### AST-02: Valid, bounded geometry
Every model follows the drive-vehicle schema, uses known materials, has a paint part, and every shape stays within the model's stated dimensions. Method: T.

### AST-03: Generic designs
No model carries a real maker's name, badge, logo or recognisable design. Method: D.

### AST-04: Levels of detail within budgets
tools/fbx-to-glb makes three levels of detail per converted model, each at or under its triangle budget (defaults 20000, 6000 and 1500) with textures no larger than 1024, 512 and 256 pixels; budgets and sizes are options. Method: T.

### AST-05: Badges, logos and decals removed
The conversion removes objects, meshes and materials whose names match a configurable filter (default badge, logo, emblem, decal, brand, plate), and drops cameras, lights, empties, collision meshes (UCX_, UBX_, USP_, UCP_) and level-of-detail copies, reporting each removal. Method: T.

### AST-06: Wheels named by position
Wheels stay separate nodes with their origin at the wheel centre, named wheel_fl, wheel_fr, wheel_rl and wheel_rr (wheel_m1l and so on for middle axles, a trailing number for twin tyres) from their position. Method: T.

### AST-07: Model sidecar and check
Each converted model has a <id>.json sidecar with id, generic display name, source, licence, attribution, dimensions, wheelbase and track, and per level the triangle count, file size and sha256; check.mjs reads the files back and confirms them. Method: T.

### AST-08: Blender located
convert.sh and convert.mjs find Blender from BLENDER, PATH or the usual Linux, macOS and Windows install folders, and stop with install instructions when it is missing. Method: T.

### AST-09: Converted models in the Drive World frame
A converted model is in metres with y up, x right and forward -z, its origin on the ground under the middle of the axles, compressed with EXT_meshopt_compression (or Draco on request). Method: D.

### AST-10: CC-BY attribution
Models converted from CARLA content carry CARLA's CC-BY attribution in their sidecar and in CREDITS.md. Method: I.
