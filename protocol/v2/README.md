# Rushdun live protocol, version 2

Version 2 lets another program use Rushdun as its world, renderer and sensor source: load an area, place scripted actors, set the weather, configure sensors and receive their images and point clouds, ask for the roads as OpenDRIVE, drive Rushdun's own car, and step the world in fixed time steps so that runs repeat.

The schema, [`rushdun-live.schema.json`](rushdun-live.schema.json) (JSON Schema 2020-12), is the single source of truth. Rushdun and every program that talks to it follow it and test themselves against the fixtures in [`fixtures/`](fixtures). [`tools/protocol/validate.mjs`](../../tools/protocol/validate.mjs) checks messages and binary frames against it with no dependencies.

Version 1 (`frame`, `fleet`, `hello`, `control`, `state`, `link`, as the [ROS kit](../../ros-kit/README.md) speaks it) stays valid for the kit and for mirroring; version 2 adds to it and keeps `frame` and `fleet` as they are.

## Roles and transport

- **Rushdun is the WebSocket client.** The other program, called the **host** here (for example a test bench), runs the WebSocket server, by default on `127.0.0.1`.
- One JSON message per text frame, with a `type`. Sensor images, point clouds and radar detections travel as binary frames (below).
- The host opens Rushdun (the local package or the website) with the server address and a session token in the address fragment, for example `#ws=ws://127.0.0.1:8765&token=...`. The fragment never reaches a web server.

## Frames of reference and units

- World: the ROS map frame. Metres, x east, y north, z up, yaw in radians counter-clockwise from east, in (-pi, pi]. (0, 0, 0) is the `origin` that the acknowledgement of `world_load` gives as latitude, longitude and altitude.
- Speeds in m/s along the heading; reported speeds (`state`, `ground_truth`, `actor_update`, `frame`) are negative when reversing, route targets and version 1 `fleet` speeds are not. Times in seconds of simulation time since the world was loaded.
- Sensor mounts: the ego car's body frame, metres from the middle of the rear axle on the ground, x forward, y left, z up, angles in degrees.
- Points in binary frames: the sensor's own frame, x forward, y left, z up, metres.

## Handshake and session token

1. Rushdun connects and sends `hello` with `role` `rushdun`, `version` 2, its `capabilities` and the `token` from the address (32 to 128 characters of letters, digits, `-` and `_`).
2. The host compares the token with the one it created for this session, in constant time. On a match it answers with its own `hello` (`role` `host`, no token) listing the capabilities both will use, and the lockstep step `dt`. On a mismatch it sends `error` with code `unauthorized` and no id, closes with WebSocket code 1008 and accepts nothing else on that connection. A `hello` with another version gets `error` code `version`.
3. Only one Rushdun connection drives at a time; a second gets `busy`.

Capabilities: `world`, `actors`, `traffic`, `environment`, `live_env`, `sensors`, `binary_frames`, `ground_truth`, `opendrive`, `control`, `lockstep`, `mirror` (version 1 `frame` and `fleet`), `link`.

The host's `hello` lists only capabilities Rushdun offered, and that list is what both use. After the handshake each side sends only messages whose capability is on it; a request outside it gets `error` code `unsupported`. `hello`, `ack`, `error`, `bye` and `state` need no capability. Each message's capability:

| Capability | Messages |
|---|---|
| `world` | world_load |
| `actors` | actor_spawn, actor_update, actor_destroy |
| `traffic` | traffic |
| `environment` | environment |
| `live_env` | live_env |
| `sensors` | sensor_config |
| `binary_frames` | binary sensor frames |
| `ground_truth` | ground_truth |
| `opendrive` | opendrive_request, opendrive |
| `control` | control |
| `lockstep` | clock, step, stepped |
| `mirror` | frame, fleet |
| `link` | link |

## Requests and replies

Requests carry an `id` (1 to 64 letters, digits, `.`, `_`, `:` or `-`). Rushdun answers each request exactly once and in order: `ack` echoing the id, or `error` with the id, a `code` and a `message`. `opendrive_request` is answered by `opendrive` and `step` by `stepped`, both echoing the id.

Error codes: `bad_request`, `unauthorized`, `version`, `unsupported`, `not_found`, `out_of_range`, `busy`, `timeout`, `internal`.

## Messages

| Message | Direction | What it does |
|---|---|---|
| `hello` | both | handshake, above |
| `ack` | Rushdun to host | request done; for `world_load` it carries `origin` and the map `attribution` |
| `error` | both | request failed, or the session was refused |
| `bye` | both | closing on purpose |
| `world_load` | host to Rushdun | load the area around `center` within `radius_m`, or a `bbox`; `map_style`, `elevation`, `seed` |
| `actor_spawn` | host to Rushdun | add a scripted actor: id, class, pose, speed, size, open-integration model, paint and route |
| `actor_update` | host to Rushdun | newest poses and speeds of scripted actors; streamed, latest wins, not acknowledged |
| `actor_destroy` | host to Rushdun | remove scripted actors |
| `traffic` | host to Rushdun | ambient traffic and pedestrian density, 0 to 1, with a seed |
| `environment` | host to Rushdun | time (`time_utc`), weather with CARLA's WeatherParameters names, road `friction`, or `live` layers |
| `live_env` | Rushdun to host | the live layers Rushdun shows: sun position, observed weather with its station, aircraft and satellites overhead, and their credits; at most once a second, a part absent while its layer is off |
| `sensor_config` | host to Rushdun | the full sensor set on the ego car, replacing any earlier one |
| `ground_truth` | Rushdun to host | every object in range: id, class, pose, speed, box and lane |
| `opendrive_request` | host to Rushdun | ask for the loaded roads, with or without elevation |
| `opendrive` | Rushdun to host | the roads as OpenDRIVE 1.6 text, with the `attribution` to keep in every file made from them |
| `control` | host to Rushdun | drive Rushdun's own car; `expires_ms` (1 to 1000) is required |
| `state` | Rushdun to host | Rushdun's car: pose, speed, acceleration, yaw rate, who drives (`control_source`), lane, lead car and assist states |
| `clock` | host to Rushdun | `free` (paced by rendering) or `lockstep` with a fixed `dt`, 0.05 s by default |
| `step` | host to Rushdun | advance the world by one step |
| `stepped` | Rushdun to host | the step is done; `t` and how many binary `frames` were sent for it |
| `frame` | host to Rushdun | version 1 mirror of a host's own ego car |
| `fleet` | host to Rushdun | version 1 mirror of many vehicles |
| `link` | both | how well the connection carries the load |

## Control and its expiry

Every `control` holds for `expires_ms`. When that time passes without a newer control, Rushdun brakes fully, releases the throttle, keeps the steering where it was and reports `control_source` `host_expired` in `state` until control comes again. In lockstep the time is simulation time, so a 100 ms expiry lapses after two 0.05 s steps without control. A host that stops sending control therefore always leaves a braking car.

## Lockstep

After `clock` with `mode` `lockstep`, Rushdun's world advances only on `step`, by `dt` each time, with its fixed-step clock apart from rendering. For each `step` Rushdun sends, in this order: the step's binary frames, `ground_truth`, `state`, then `stepped` with the same `id` and `step_id`, `t` equal to `step_id` times `dt`, and the count of binary frames. Steps do not overlap: the host waits for `stepped` before the next `step`. The same inputs and seeds give the same outputs, which is what makes a run repeatable. `clock` with `mode` `free` returns to rendering pace.

## Sensors

Sensors are named by their CARLA blueprint names (`sensor.camera.rgb`, `sensor.camera.depth`, `sensor.camera.semantic_segmentation`, `sensor.camera.instance_segmentation`, `sensor.lidar.ray_cast`, `sensor.lidar.ray_cast_semantic`, `sensor.other.radar`, `sensor.other.gnss`, `sensor.other.imu`) and take CARLA's attribute names as numbers, including the lens model (`lens_circle_falloff`, `lens_circle_multiplier`, `lens_k`, `lens_kcube`, `lens_x_size`, `lens_y_size`), so existing camera and lidar presets carry over. Each sensor has a `sensor_id` from 1 to 65535 that its binary frames repeat. `rate_hz` 0 means every step in lockstep and every rendered frame in free run.

## Binary sensor frames

A binary frame is a 40-byte little-endian header followed by the payload.

| Offset | Size | Field |
|---|---|---|
| 0 | 4 | magic `RDF2` |
| 4 | 1 | header version, 1 |
| 5 | 1 | kind: 1 image, 2 point cloud, 3 radar |
| 6 | 1 | format, below |
| 7 | 1 | flags: bit 0 set in lockstep (then `step_id` is not 0); other bits 0 |
| 8 | 2 | `sensor_id`, not 0 |
| 10 | 2 | reserved, 0 |
| 12 | 4 | sequence number per sensor |
| 16 | 8 | `t`, float64 seconds |
| 24 | 4 | `step_id`, 0 in free run |
| 28 | 4 | image width, or number of points or detections |
| 32 | 4 | image height; 0 for points and radar |
| 36 | 4 | payload bytes, equal to the frame length minus 40, at most 64 MiB |

| Format | Kind | Payload |
|---|---|---|
| 1 `bgra8` | image | 4 bytes per pixel, rows top to bottom (CARLA's raw layout) |
| 2 `rgb8` | image | 3 bytes per pixel |
| 3 `depth_f32` | image | float32 metres per pixel |
| 4 `label_u8` | image | one semantic tag per pixel |
| 16 `jpeg` | image | a JPEG file; width and height give its size |
| 17 `png` | image | a PNG file |
| 32 `xyzi_f32` | point cloud | x, y, z, intensity as float32, 16 bytes per point |
| 33 `xyz_cos_idx_tag` | point cloud | x, y, z, cosine of incidence as float32, object index and tag as uint32, 24 bytes per point |
| 48 `vel_az_alt_depth_f32` | radar | velocity, azimuth, altitude, depth as float32, 16 bytes per detection |

A receiver refuses a frame whose magic, version, kind and format, reserved bits, sensor id, time, lockstep flag or sizes do not match; `fixtures/binary` has one broken frame for each.

## Map data

Rushdun's roads come from OpenStreetMap. The `attribution` in the acknowledgement of `world_load` and in `opendrive` stays with every OpenDRIVE file, recording and screenshot made from them. Automated runs at scale (continuous integration, test series) should use a local map and elevation cache instead of the public tile and Overpass servers.

## Fixtures

- `fixtures/valid`: one or more valid messages of every type.
- `fixtures/invalid`: messages each implementation must refuse, with the problem in `expect`.
- `fixtures/binary`: binary frames as hex, with their decoded header or the reason (`error`) to refuse them.
- `fixtures/sessions`: whole exchanges in order (`handshake`, `bad-token`, `lockstep`, `control-expiry`). A step is a `message`, a `binary` frame naming a fixture in `fixtures/binary` (its `step_id` replaces the one in that frame's header), or a `close` with its WebSocket code.

Check a message or frame with `node tools/protocol/validate.mjs <file>`.
