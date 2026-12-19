# Drive Assets verification procedures

### TC-AST-03: Generic designs
Verifies: AST-03
1. Open each model in Drive Studio's side camera.
2. Pass when no model shows a maker's name, badge, logo or a design recognisable as a real vehicle.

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
1. With git and Blender (or a Python with the bpy module) installed, run `node tools/fbx-to-glb/build-models.mjs`.
2. Pass when every model ends with "all checks pass", vehicles/models/index.json and the CREDITS.md table are rewritten without other changes, and `git status` shows no change to the committed glb files beyond the build's own hashes.
3. Open each LOD0 file in a glTF viewer that decodes EXT_meshopt_compression. Pass when the front faces -z, the wheels sit on the ground, no model shows a maker's name, logo, badge or the markings of a real police or emergency service, and LOD1 and LOD2 still read as the same model.
