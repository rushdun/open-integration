<!-- vehicle-model-template -->
<!--
Title: vehicle(<make>-<model>-<year>): add <body type>
For example: vehicle(make-model-2024): add hatchback

Every section below is required. The vehicle-model-pr check reads this form:
fill each field, check each box, and keep the "### " headings as they are.
Rules: docs/real-vehicle-models.md
-->

### Make
<!-- The maker's name as written, for example: Make -->


### Model
<!-- The model name, including the variant if any, for example: Model Estate -->


### Year
<!-- Model year, four digits -->


### Body type
<!-- One of: sedan, hatchback, estate, coupe, convertible, suv, crossover, pickup, van, minivan, bus, truck, motorcycle, other -->


### Files added
<!-- List every file, for example:
vehicles/models/<id>/<id>.json
vehicles/models/<id>/<id>.lod0.glb
vehicles/models/<id>/<id>.lod1.glb
vehicles/models/<id>/<id>.lod2.glb
vehicles/models/<id>/source/<id>.glb
vehicles/models/<id>/source/vehicle.json
vehicles/models/<id>/LICENSE.txt
vehicles/models/<id>/screenshots/front-three-quarter.png
vehicles/models/<id>/screenshots/side.png
vehicles/models/<id>/screenshots/top.png
vehicles/models/<id>/screenshots/lods.png
-->


### Scale and axes
- [ ] Units are metres and the model is at its real size
- [ ] x is right, y is up and the front faces -z
- [ ] The origin is on the ground under the middle of the axles
- [ ] Each wheel's origin is at the wheel centre
- [ ] Doors, lids, flaps, mirrors and the steering wheel have their origins on their hinge or rotation axes

<!-- Stated: the maker's figure in metres (width without mirrors). Measured: from the sidecar's "dimensions". -->

| Dimension | Stated (m) | Measured (m) |
|---|---|---|
| Length | | |
| Width | | |
| Height | | |
| Wheelbase | | |
| Track front | | |
| Track rear | | |

### Polygon and texture budget
<!-- Paste the output of: node tools/fbx-to-glb/check.mjs vehicles/models/<id>
It lists triangles, size and texture size per LOD and ends with "all checks pass". -->

```

```

### Screenshots
<!-- Committed under vehicles/models/<id>/screenshots/, each at most 1 MB. You can also attach them here. -->
- [ ] Front three-quarter view (screenshots/front-three-quarter.png)
- [ ] Side view (screenshots/side.png)
- [ ] Top view (screenshots/top.png)
- [ ] LOD0, LOD1 and LOD2 side by side (screenshots/lods.png)

### Rights and provenance
<!-- Check exactly one. For CC0 or CC BY, put the https link to the source page after the label. For Other, put the https link to the proof of rights. -->
- [ ] Own work: I made this model myself
- [ ] Licensed under CC0 or CC BY:
- [ ] Other, with proof:

<!-- Replace the text in angle brackets. The same statement goes in LICENSE.txt after "Provenance:". -->
Provenance: I, <your name>, made this model of the <make> <model> (<year>) myself from <photos, drawings or measurements I took / public dimensions>, or received it under the licence and from the source named above. It contains no part of a model, scan, texture or drawing that I do not have the right to share. Badges, logos, wordmarks and number plates are removed from the geometry and textures, or my rights to keep them are documented in the sidecar.

### Licence acknowledgement
- [ ] I can share this model under AGPL-3.0-or-later (own work or Other) or its stated CC0 or CC BY licence, and every commit carries Signed-off-by, accepting the contributor licence agreement in CONTRIBUTING.md
- [ ] I understand that trademarks, names and trade dress belong to their owners and are used only to identify the vehicle, and that including this model does not mean the maker endorses, sponsors or is affiliated with Rushdun
- [ ] I understand that the model is provided without warranty, as stated in the licence
