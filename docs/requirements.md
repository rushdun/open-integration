# Drive Assets requirements

### AST-01: Generated, indexed models
Every model listed in vehicles/index.json exists and equals the output of tools/build-vehicles.mjs. Method: T.

### AST-02: Valid, bounded geometry
Every model follows the drive-vehicle schema, uses known materials, has a paint part, and every shape stays within the model's stated dimensions. Method: T.

### AST-03: Generic designs
No generic model (vehicles/*.json, aircraft/*.json) or third-party pack model carries a real maker's name, badge, logo or recognisable design; real vehicle models follow AST-15 to AST-19, and a public-domain government aircraft model follows AST-24. Method: D.

### AST-04: Levels of detail within budgets
tools/fbx-to-glb makes three levels of detail per converted model, each at or under its triangle budget (defaults 20000, 6000 and 1500, or per road-user kind: cars 8000, 3000 and 1500; trucks and buses 12000, 4000 and 2000; two-wheelers and people 4000, 1500 and 800) with textures no larger than the level's size (1024, 512 and 256 by default); each level aims at no more than half the triangles of the one before; budgets, sizes and the step are options. Method: T.

### AST-05: Badges, logos and decals removed
The conversion removes objects, meshes and materials whose names match a configurable filter (default badge, logo, emblem, decal, brand, plate), and drops cameras, lights, empties, collision meshes (UCX_, UBX_, USP_, UCP_, collision_) and level-of-detail copies, reporting each removal. Method: T.

### AST-06: Wheels named by position
Wheels stay separate nodes with their origin at the wheel centre, named wheel_fl, wheel_fr, wheel_rl and wheel_rr (wheel_m1l and so on for middle axles, a trailing number for twin tyres) from their position. Method: T.

### AST-07: Model sidecar and check
Each converted model has a <id>.json sidecar with id, generic display name, source, licence, attribution, dimensions, wheelbase and track, and per level the triangle count, file size and sha256; check.mjs reads the files back and confirms them. Method: T.

### AST-08: Blender located
convert.sh and convert.mjs find Blender from BLENDER, PATH or the usual Linux, macOS and Windows install folders when the Blender step is used (FBX and OBJ input, --pose or --blender), and stop with install instructions when it is missing. Method: T.

### AST-09: Converted models in the Rushdun frame
A converted model is in metres with y up, x right and forward -z, its origin on the ground under the middle of the axles, compressed with EXT_meshopt_compression (or Draco on request). Method: D.

### AST-10: CC-BY attribution
Models converted from CARLA content carry CARLA's CC-BY attribution in their sidecar and in CREDITS.md. Method: I.

### AST-11: Third-party model licences
Every third-party model comes from its author's own page or repository at a pinned commit, from an https archive pinned by its sha256, or file by file from the public Google Drive folder that the author's page links to, every file it uses listed with its Google Drive id and sha256, listed in vehicles/models/sources.json with the author, source page, licence statement, the date the licence was checked and the credit wording; only CC0-1.0 and CC BY licences, and public-domain works of the US government under AST-24, are accepted (no non-commercial, no-derivatives or share-alike terms). A CC0 pack that its author publishes only as a download the build cannot fetch may come from a public mirror at a pinned commit, marked mirror in sources.json with a statement of who keeps the copy and how its licence was checked; its LICENSE-source.txt names the mirror and keeps the mirror's licence metadata for each model. A download is checked against its pinned commit or sha256 before anything reads it (a Google Drive file that does not match is deleted and stops the build), and paths in sources.json stay inside the pack. Method: T.

### AST-12: Model manifest
vehicles/models/index.json lists each converted model with its road-user kind, class, three level files, triangle counts, sizes and sha256, dimensions, wheels, paint material and credit; every file exists and matches its sidecar hash, and each level stays within its budget and under 300 KB. Method: T.

### AST-13: Model credits
CREDITS.md lists every converted model with its author, source page and licence, the full credit for CC BY models and a thank-you for CC0 models, and the README states that each model keeps its own licence apart from the repository's AGPL licence. Method: T.

### AST-14: Pipeline inputs, size, pose and paint
The pipeline reads FBX, glTF, GLB and OBJ files (glTF, GLB and OBJ without Blender, see AST-20); it can scale a model to a length, width and height (wheels stay round), bake one frame of a skinned model's animation, and move the faces painted in the body colour of a texture atlas, or named materials, to a "paint" material whose shading is kept in vertex colours. Method: T.

### AST-15: Real vehicle model metadata and scale
A real vehicle model's sidecar carries a vehicle block (make, model, model year, body type, stated length, width, height, wheelbase and front and rear track, mass or null) and its licence (AGPL-3.0-or-later, CC0-1.0, CC-BY-4.0 or CC-BY-3.0), licence URL, author, source page for CC licences, provenance statement, contributor and markings; its id is <make>-<model>-<year>, its kind is a vehicle kind, it has a paint material and at least four wheels (two for a motorcycle); measured length, wheelbase and track are within 2 % or 3 cm of the stated values, width within that under and 35 cm over, height within that under and 10 cm over; each level stays within its kind's triangle budget and texture size and under 300 KB. Sidecars without a vehicle block are checked as before. Method: T.

### AST-16: Real vehicle model source file and parts
check.mjs reads a real vehicle model's source/<id>.glb and confirms glTF 2.0, at most 20 MB and 300,000 triangles, only the allowed extensions, PNG, JPEG or WebP textures of at most 4096 px, no animations, skins or cameras, a paint material, wheel nodes, node names from the part list (wheels, doors and lids, lights, mirrors, steering wheel) wherever a reserved prefix is used, and 1 to 16 closed convex collision_ hulls of at most 255 vertices each and 1000 triangles together, with no material other than collision; the converter takes the metadata with --vehicle and drops collision_ hulls from the levels of detail, and the check fails if a level carries one. Method: T.

### AST-17: Vehicle model pull request check
The vehicle-model-pr workflow runs on pull_request (opened, edited, synchronize, reopened) with contents: read, actions/checkout and actions/setup-node pinned by commit SHA and no secrets; for a pull request that changes a non-pack folder under vehicles/models/, uses the vehicle-model template or has a title starting with vehicle(, it fails when the title is not vehicle(<make>-<model>-<year>): add <body type> or does not match the fields, a template section is missing, a field is empty, a checkbox is unchecked, a measured dimension is outside its tolerance, the rights choice is not exactly one or lacks its link, the provenance statement is missing or unfilled, a commit lacks Signed-off-by or none is titled vehicle(<id>):, more than one model folder changes, the folder layout, file names, screenshots, LICENSE.txt or metadata break the rules, or tools/fbx-to-glb/check.mjs fails on the model. Method: T.

### AST-18: Real vehicle model rules and disclaimers
docs/real-vehicle-models.md states the file format, units, scale tolerances, axes, origin, node names and pivots, paint material, budgets per kind taken from the tools, level-of-detail rules, materials, extensions and textures, collision hulls, metadata, trademark and markings rules, conversion commands, folder layout and file names, the licence and provenance statement, the commit format, the pull request format and the review items, with disclaimers on rights, trademarks, endorsement, warranty and the Rushdun terms of use; CONTRIBUTING.md and README.md summarise them and link the templates and the check. Method: T.

### AST-19: Real vehicle model review
A reviewer confirms for each real vehicle model that part origins and axes match the pivot table, no badge, logo, wordmark, number plate or livery remains in a texture unless its rights are documented, the shape matches the stated vehicle, the collision hulls cover the body and LOD1 and LOD2 read as the same vehicle at 20 m and 60 m. Method: I.

### AST-20: Node preparation step for glTF, GLB and OBJ
For glTF, GLB and OBJ input, convert.mjs and convert.sh prepare the model with tools/fbx-to-glb/prep-gltf.mjs in Node, without Blender, unless --pose or --blender is given; an OBJ file is read with the MTL files it names (one part per object or group, one primitive per material with the diffuse colour as base colour, polygons split into triangles, negative indices resolved); it takes the Blender step's options (--scale, --forward with the same axis names, --deny, --wheel, --no-join, --fit, --length, --height, --paint material:<regex> and texture:auto or #rrggbb), reads Draco- and meshopt-compressed files, drops cameras, lights, animations, collision meshes, level-of-detail copies and names matching the filter, finds wheels by name, splits one wheel object that holds both sides' wheels at the centre line, and groups their parts by position, keeps wheels that do not reach the ground (spare wheels) with the body, gives each wheel its own node with its origin at the wheel centre, joins the rest into one body with one primitive per material, turns the model so the front faces -z, puts the origin on the ground under the middle of the axles, scales it to the asked size with round wheels, renames other materials whose names start with paint so only the paint material takes the paint colour, drops transmission and volume, and writes a glb that optimize.mjs and check.mjs accept; it refuses skinned models, which need the Blender step. Method: T.

### AST-21: Generated, indexed aircraft
Every aircraft listed in aircraft/index.json (format drive-aircraft-index) exists and equals the output of tools/build-aircraft.mjs; the list holds a quadcopter drone, a light high-wing plane, a light helicopter and a narrow-body twin-jet airliner. Method: T.

### AST-22: Aircraft geometry
Every generic aircraft follows the drive-vehicle format of AST-02 in the same frame (metres, origin on the ground at the body centre, x right, y up, forward -z) with class drone, plane, heli or airliner; it uses the box, taper and wheel shapes and one more, the disc [radius, thickness] centred at its point with its axis along y unless "axis" says x or z; parts marked "spin" are rotor or prop and hold only discs; it uses the vehicles' materials, has a tinted paint part, keeps every shape within its stated dimensions, rests on the ground, and its span, length and rotor diameter are within 5 % of the drone's 0.5 m span, the plane's 11 m span and 8 m length, the helicopter's 10 m rotor and the airliner's 36 m span and 38 m length; the drone has four rotor discs, the plane one propeller disc facing forward and fixed tricycle gear, and the helicopter a main rotor, a tail rotor and skids. Method: T.

### AST-23: Aircraft glTF models
aircraft/models/ holds converted aircraft models in the same sidecar and manifest formats as vehicles/models/ (drive-vehicle-model and drive-vehicle-models), with sources in aircraft/models/sources.json; the aircraft kinds drone, plane, heli and airliner have class aircraft and the triangle and texture budgets of a two-wheeler, a car, a car and a truck; a wing span may be wider than the aircraft is long; each level is within its budget and under 300 KB and a model's levels together under 1.5 MB; the manifest lists each level's sha256 and the source file at its pinned commit with its address and sha256, which build-models.mjs checks before converting. Method: T.

### AST-24: Public-domain government models
A model from NASA 3D Resources is accepted as "Public domain (NASA)", with the note that NASA describes its 3D resources as free and without copyright, that no NASA logo is kept and no endorsement is implied; its sidecar and the manifest carry that licence and note and the address of NASA's media guidelines; it keeps no NASA insignia, logo or other markings (a source without textures carries none; a texture with insignia is painted out before conversion); LICENSE-source.txt keeps NASA's statement and the repository metadata; and CREDITS.md lists it with the source file, commit and credit line. Method: T.

### AST-25: Preparation and reduction of very large sources
prep-gltf.mjs takes --no-root-transform to ignore the transform of the scene's top nodes (an export's display tilt), an option of the Node step that convert.mjs and convert.sh refuse with the Blender step; optimize.mjs takes --chain to simplify each level from the one before instead of from the source; when the regular simplification stops above a level's budget, optimize.mjs tries both the permissive and the sloppy pass from that point and keeps the one that reaches the budget with the smaller error, going on with the sloppy pass from the permissive result when neither does. Method: T.

### AST-26: Animated animal models
Animal models keep their skin and only the animations the apps use (the horse: Idle, Walk, Gallop and Eating), with helper bones' tracks for inverse kinematics and scale tracks that stay at 1 dropped, resampled and compressed with meshopt's filters on unquantized data, so the rest-pose positions stay in the source's own units. Each is built from a source file whose sha256 is listed with its pack's page, licence and credit; the manifest gives the file, triangles, bytes, sha256 and animations, the credits list it, and the source's licence text sits beside it. Method: T.

### AST-27: Apps for the centre screen
apps/index.json lists apps for the ego car's centre screen: each with a unique id of lower-case letters, digits and dashes (2 to 40), a name of at most 40 characters, an entry and icon that are https addresses or files beside the catalogue (present in the repository), and permissions from vehicle, media, route and location. Apps kept here name their licence and use only the message helper (apps/sdk/rushdun-ihu.js), never the parent page, storage or cookies. apps/README.md describes the fields, the permissions and the messages. Method: T.

### AST-28: Animated pedestrian models
people/models/index.json (format drive-people-models, version 1) lists rigged pedestrians, men and women in everyday clothes, each one GLB with its skin and only the walking clips (Idle, Walk and Run), the channels of bones that carry no skin weight (inverse-kinematics and pole targets) and scale tracks that stay at 1 dropped, props a pedestrian does not carry removed, resampled and compressed with meshopt, without quantization. Each is scaled to an adult stature (top of the head 1.6 to 1.85 m) in its vertices, joints, inverse bind matrices and animation translations, so the file is in metres and no node above a skinned mesh carries a transform, and stands on the ground; the manifest gives the file, triangles, bytes, sha256, height, stature, the clips with their durations and, for Walk and Run, the ground speed that keeps the feet from sliding, and the licence, author, source page and credit. Each is built by tools/people/build-people.mjs from a source file listed in people/models/sources.json with its Google Drive id and sha256, and its pack's page, licence files and credit; the credits list it, and the source's licence text sits beside it. Method: T.

### PRO-01: One schema for the live protocol
protocol/v2/rushdun-live.schema.json (JSON Schema 2020-12) defines every version 2 message of the Rushdun live protocol, one $defs entry per message type selected by "type"; it uses only keywords that tools/protocol/validate.mjs implements, and fixtures/valid holds at least one valid message of every type. Method: T.

### PRO-02: Conformance fixtures
The valid fixtures pass the schema and every invalid fixture fails it with the problem it names; there are at least 20 invalid fixtures covering the session token, control expiry, requests, sensors, lockstep, worlds and attribution. Method: T.

### PRO-03: Session token
Rushdun's hello carries the per-session token (32 to 128 characters of letters, digits, - and _) that the host passed in the page address fragment; the host's hello carries none; a wrong token is answered with error unauthorized without id and a close with WebSocket code 1008. Method: T.

### PRO-04: Control expiry
Every control message to Rushdun's ego car carries expires_ms from 1 to 1000; after it passes without newer control Rushdun brakes and reports control_source host_expired, measured in simulation time in lockstep. Method: T.

### PRO-05: Binary sensor frames
Sensor images, point clouds and radar detections travel as binary frames with a 40-byte little-endian header (magic RDF2, header version 1, kind, format, lockstep flag, sensor id, sequence, time, step id, width or count, height, payload bytes); a receiver refuses any frame whose fields or sizes disagree, and every format's payload size follows from the header. Method: T.

### PRO-06: Lockstep time
In lockstep Rushdun advances its world only on step, by the fixed dt (0.05 s unless the clock message gives another), and answers each step with that step's binary frames, ground_truth and state, then stepped with the same id and step_id, t equal to step_id times dt and the count of frames sent; steps do not overlap. Method: T.

### PRO-07: Requests answered once, in order
Each request from the host (world_load, actor_spawn, actor_destroy, traffic, environment, sensor_config, opendrive_request, clock, step) is answered exactly once and in order by ack, error, opendrive or stepped echoing its id. Method: T.

### PRO-08: Map attribution
The acknowledgement of world_load and every opendrive message carry the map data attribution that stays with files, recordings and screenshots made from them. Method: T.

### PRO-09: CARLA sensor names
Sensors are named by CARLA blueprint names and configured with CARLA blueprint attribute names, including the lens model, so existing presets carry over. Method: T.

### PRO-10: Protocol reference
protocol/v2/README.md describes roles, frames of reference, the handshake and token, requests and errors, every message type, control expiry, lockstep, sensors, the binary header and every format, map data duties and the fixtures. Method: T.

### PRO-11: Capabilities agreed in the handshake
The host's hello lists only capabilities Rushdun's hello offered; after the handshake each side sends only messages whose capability is on that list (tools/protocol/validate.mjs gives each message's capability, binary frames need binary_frames), and a request outside it is answered with error unsupported; the session fixtures follow this rule. Method: T.

### PRO-12: Live environment from Rushdun
Rushdun sends live_env with the sun position, observed weather with its station and time, aircraft (ICAO address, position, altitude, track, speeds) and satellites above the horizon (NORAD number, azimuth, elevation, range), with the credits of their sources, so a host needs no live feeds of its own. Method: T.

### PRO-13: Signed reported speed
Speeds Rushdun and the host report (state, ground_truth, actor_update, frame) are signed along the heading, negative when reversing, from -50 to 150 m/s; route target speeds and version 1 fleet speeds are not negative. Method: T.
