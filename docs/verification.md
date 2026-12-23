# Drive Assets verification procedures

### TC-AST-03: Generic designs
Verifies: AST-03
1. Open each generic model (vehicles/*.json, aircraft/*.json) and each third-party pack model in Drive Studio's side camera.
2. Pass when none shows a maker's name, badge, logo or a design recognisable as a real vehicle or aircraft.

### TC-AST-24: X-57 levels of detail viewed
Verifies: AST-24, AST-25
1. Open aircraft/models/nasa-x57/nasa-x57.lod0.glb, lod1.glb and lod2.glb in a glTF viewer that decodes EXT_meshopt_compression, from the side, above, front and a three-quarter view.
2. Pass when each level reads as the X-57 (fuselage, straight wing with the row of small propellers and a large propeller at each tip, fin and tailplane), the nose faces -z, the fuselage is level and its belly is on the ground plane, and no insignia, logo, number or text is visible.

### TC-AST-09: Synthetic vehicle end to end
Verifies: AST-04, AST-05, AST-06, AST-09
1. With Blender installed (or a Python with the bpy module), write the test vehicle: `blender -b -P tools/fbx-to-glb/make_test_vehicle.py -- /tmp/test.fbx`, and once more with `--skinned` to /tmp/test-skinned.fbx. It is laid out like an Unreal export (centimetres, z up, front +x) with a badge object, a decal material, a collision mesh UCX_body, an LOD copy, a camera and a light.
2. Run `tools/fbx-to-glb/convert.sh fire-truck /tmp/test.fbx --out /tmp/models`, then the same for /tmp/test-skinned.fbx.
3. Pass when the Blender step reports removing the camera, light, UCX_body, Cargo_LOD1, the badge and the decal faces; the optimiser lists wheel_fl, wheel_fr, wheel_rl and wheel_rr; the size is 7.2 x 2.5 x 3.3 m with a 5 m wheelbase; every level is within its budget; and check.mjs ends with "all checks pass" (it confirms EXT_meshopt_compression, the ground origin, hashes and texture sizes).
4. Open the three .glb files in a glTF viewer that decodes EXT_meshopt_compression. Pass when the cab faces -z, wheel_fl is on the left (-x) side, the wheels sit on the ground plane, and no badge or decal is visible.

### TC-AST-10: CC-BY attribution
Verifies: AST-10
1. Read CREDITS.md and the sidecar of each converted model.
2. Pass when each names CARLA Simulator (carla.org), the CC-BY licence as CARLA states it, the CARLA blueprint the model came from, and that the model was converted and reduced by Abdul, Hashim.

### TC-AST-12: Third-party models end to end
Verifies: AST-09, AST-11, AST-12, AST-14
1. With git installed, and Blender (or a Python with the bpy module) for the posed pedestrian, run `node tools/fbx-to-glb/build-models.mjs` (glTF and GLB models take the Node preparation step; `--only <id>` builds one model).
2. Pass when every model ends with "all checks pass", vehicles/models/index.json and the CREDITS.md table are rewritten without other changes, and `git status` shows no change to the committed glb files beyond the build's own hashes.
3. Open each LOD0 file in a glTF viewer that decodes EXT_meshopt_compression. Pass when the front faces -z, the wheels sit on the ground, no model shows a maker's name, logo, badge or the markings of a real police or emergency service, and LOD1 and LOD2 still read as the same model.

### TC-AST-15: Real vehicle model review
Verifies: AST-19
1. Open source/<id>.glb of the model in Blender (File > Import > glTF 2.0) or in a glTF viewer that shows node origins.
2. Pass when each door, lid, flap and mirror has its origin on its hinge axis, along local y for side-hinged parts and local x for the bonnet, boot and tailgate; sliding doors have their origin at the closed position; the steering wheel's origin is on the column axis along local z; and each wheel's origin is at its centre.
3. Open every texture of the source and of LOD0. Pass when no badge, logo, wordmark, number plate or police, emergency-service, company or racing livery shows, unless the sidecar's markings document the rights with a link to the proof.
4. Compare the model with the screenshots and the stated make, model and year. Pass when the shape matches, the collision_ hulls cover the body within about 5 cm, and LOD1 and LOD2 still read as the same vehicle from 20 m and 60 m.

### TC-AST-16: Vehicle model pull request check on GitHub
Verifies: AST-17
1. In a fork, add a real vehicle model folder that passes `node tools/fbx-to-glb/check.mjs`, commit it with `git commit -s` and the subject `vehicle(<id>): add model`, and open a pull request with the vehicle-model template filled in and the title `vehicle(<id>): add <body type>`.
2. Pass when the vehicle-model-pr check passes and its log shows the title, template, commits, folder and metadata passing and "all checks pass" for the model.
3. Edit the pull request title to drop "add", then uncheck one box in the body. Pass when the check runs again on each edit and fails, naming the title and then the unchecked box.

### TC-AST-20: glTF models prepared without Blender
Verifies: AST-20
1. On a machine without Blender, run `npm ci --prefix tools/fbx-to-glb`, then `node tools/fbx-to-glb/build-models.mjs --only kenney-van` and the same for each other `kenney-car-kit` model in vehicles/models/sources.json.
2. Pass when each ends with "all checks pass", `git status` shows no change to the committed files of those models, and the run of kenney-suv warns that the spare wheel does not reach the ground and keeps it with the body.
3. Run `node tools/fbx-to-glb/convert.mjs kaykit-sedan <pack>/addons/kaykit_city_builder_bits/Assets/gltf/car_sedan.gltf --out /tmp/models --kind sedan --name Sedan --license CC0-1.0 --author "Kay Lousberg" --source-page https://kaylousberg.itch.io/city-builder-bits --checked 2026-12-19 --forward -y --fit 4.6,1.85,1.45 --paint texture:auto` with the KayKit pack fetched at its pinned commit. Pass when the sidecar's dimensions, wheels and paint colour equal those of the committed vehicles/models/kaykit-sedan/kaykit-sedan.json, which the Blender step made.
4. Open each LOD0 file in a glTF viewer that decodes EXT_meshopt_compression. Pass when the front faces -z, wheel_fl is on the left (-x), the wheels are round and sit on the ground, only the body colour of the painted models is in the paint material, and the ambulance, fire engine and police car keep their fixed colours.
