# Rushdun ROS kit

Connect your ROS 2 system to the [Rushdun](https://rushdun.pages.dev) driving app.

The kit is one ROS 2 package, `rushdun_bridge`, with one C++ node. You build it in your own workspace and run it on your own machine. The app in your browser connects to it over a WebSocket on `localhost`. Nothing goes through a server on the internet.

Your copy is your own backend: change the node, add topics or replace it completely. The app only needs the JSON messages described below.

## What the node does

| Direction | ROS side | App side |
|---|---|---|
| ROS to app | `nav_msgs/msg/Odometry` on `ego_topic` | `frame` with `ego` {x, y, z, yaw, v} |
| ROS to app | `std_msgs/msg/String` on `frame_topic`, holding a full frame JSON | that `frame`, unchanged |
| ROS to app | `std_msgs/msg/String` on `control_in_topic`, `{"steer":..,"throttle":..,"brake":..}` | `control` (drives the car) |
| App to ROS | `std_msgs/msg/String` on `state_topic` | `state`, 20 times a second |
| App to ROS | `std_msgs/msg/String` on `control_topic`, and `geometry_msgs/msg/Twist` on `cmd_vel_topic` if set | `control` received from any WebSocket client |
| Node to app | | `link`, once a second: bandwidth and queue status |

The WebSocket server is part of the kit (RFC 6455, text messages). The package needs only `rclcpp`, `std_msgs`, `nav_msgs`, `geometry_msgs` and the C++ standard library.

Frames are limited to `max_rate_hz` per source topic. When frames arrive faster, the newest one replaces any older one still waiting. The node also watches each connection's bandwidth and tells the app when the link cannot keep up (see [Link status message](#link-status-message)).

## Requirements

- ROS 2 Humble or Jazzy, with `colcon`
- A C++17 compiler (GCC 9 or newer, or Clang 10 or newer)
- Linux (macOS should work but is untested)
- Chrome, Edge or Firefox for the app (see [Browsers](#browsers))

## Build

Copy the `ros-kit` folder into your workspace's `src` folder, then:

```sh
cd ~/ros2_ws
source /opt/ros/jazzy/setup.bash        # or humble
colcon build --packages-select rushdun_bridge
source install/setup.bash
```

## Run

```sh
ros2 launch rushdun_bridge rushdun_bridge.launch.xml
```

You should see `Rushdun bridge listening on ws://127.0.0.1:8765`.

To change the port, topics or limits, copy `config/rushdun_bridge.yaml`, edit it and pass it in:

```sh
ros2 launch rushdun_bridge rushdun_bridge.launch.xml params_file:=$HOME/my_bridge.yaml
```

Or run the node directly:

```sh
ros2 run rushdun_bridge rushdun_bridge_node --ros-args -p port:=9000 -p ego_topic:=/vehicle/odom
```

## Connect the app

1. Open the app and go to **Drive → Input → Bridge** (live data).
2. Protocol: **Rushdun JSON**.
3. Address: `ws://localhost:8765`.
4. Press **Connect**.

The car follows your `ego_topic`. To drive the car from a ROS controller instead, set **Driver input** to **External controller**, read `state_topic` and publish to `control_in_topic`. The app brakes if no control arrives for 0.5 s.

Try it without a robot:

```sh
ros2 topic pub -r 20 /odom nav_msgs/msg/Odometry \
  "{pose: {pose: {position: {x: 10.0, y: -2.0}}}, twist: {twist: {linear: {x: 8.0}}}}"
ros2 topic echo /rushdun/state
ros2 topic pub -r 20 /rushdun/control_in std_msgs/msg/String "{data: '{\"steer\":0.1,\"throttle\":0.3,\"brake\":0}'}"
```

## Browsers

- **Chrome and Edge** let the https app reach `ws://localhost` and ask once for permission to access devices on your local network. Allow it.
- **Firefox** allows `ws://localhost` from https pages.
- **Safari** blocks `ws://localhost` from https pages. Use Chrome, Edge or Firefox, or open the app from a copy served over `http://localhost`.

The node accepts browser connections only from the origins in `allowed_origins` (the Rushdun sites and `http://localhost`), so other websites open in your browser cannot drive your robot.

## Parameters

| Name | Type | Default | Meaning |
|---|---|---|---|
| `host` | string | `127.0.0.1` | Address to listen on. Use `0.0.0.0` only on a network you trust. |
| `port` | int | `8765` | WebSocket port. |
| `max_clients` | int | `8` | Most WebSocket clients at once. |
| `max_message_bytes` | int | `1048576` | Largest message accepted from a client. |
| `allowed_origins` | string[] | Rushdun sites, `http://localhost[:*]`, `http://127.0.0.1[:*]` | Browser origins allowed to connect. `*` matches any characters; a lone `"*"` allows all. |
| `allow_missing_origin` | bool | `true` | Accept clients that send no Origin header (programs, not browsers). |
| `relay_between_clients` | bool | `true` | Forward frame, control and state messages between WebSocket clients. |
| `ego_topic` | string | `/odom` | `nav_msgs/msg/Odometry` for the ego car. Empty: off. |
| `frame_topic` | string | `/rushdun/frame` | `std_msgs/msg/String` with a full frame JSON. Empty: off. |
| `state_topic` | string | `/rushdun/state` | Where the app's state messages are published. |
| `control_topic` | string | `/rushdun/control` | Where control from WebSocket clients is published (JSON, clamped). |
| `cmd_vel_topic` | string | empty (off) | `geometry_msgs/msg/Twist` copy of that control: `linear.x = throttle - brake`, `angular.z = -steer`. |
| `control_in_topic` | string | `/rushdun/control_in` | Control from your ROS controller, sent to the app. Empty: off. |
| `max_rate_hz` | double | `30.0` | Most frames per second per source topic. `0.0`: no limit. |
| `max_queue_bytes` | int | `4194304` | Send queue limit per client. Above it the oldest frames are dropped. |
| `link_capacity_bps` | double | `0.0` | Link capacity in bit/s. `0.0`: estimate it. |
| `warn_ratio` | double | `0.70` | Yellow when demand reaches this share of capacity. |
| `alarm_ratio` | double | `0.90` | Red when demand reaches this share of capacity. |

Restart the node after changing parameters.

## Link status message

Text for the live protocol reference:

> ### link (out of the bridge, once a second)
>
> ```json
> {
>   "type": "link", "t": 1735000000.25,
>   "capacity_bps": 48000000, "demand_bps": 39800000, "sent_bps": 39100000,
>   "queue_bytes": 524288, "dropped": 0, "dropped_total": 12,
>   "level": "yellow", "reasons": ["demand_near_capacity"],
>   "topics": [
>     { "topic": "/odom", "demand_bps": 96000, "rate_hz": 30.0, "dropped": 0, "level": "ok" },
>     { "topic": "/rushdun/frame", "demand_bps": 39704000, "rate_hz": 30.0, "dropped": 0, "level": "yellow" }
>   ]
> }
> ```
>
> The bridge sends one `link` message per second to each client. It describes that client's connection over the last 2 seconds. Rates are in bits per second.
>
> - `t`: bridge clock in seconds (ROS time).
> - `capacity_bps`: link capacity. Either the `link_capacity_bps` parameter, or the highest throughput measured over a full window during which the send queue never emptied. `null` until the link has been saturated once.
> - `demand_bps`: what the bridge was asked to send to this client.
> - `sent_bps`: what was written to the socket.
> - `queue_bytes`: bytes waiting to be sent now.
> - `dropped`: frames dropped from the queue in the window; `dropped_total`: since the client connected. Only frames are dropped, oldest first, when the queue passes `max_queue_bytes`. Control, state and link messages are never dropped.
> - `level`: `ok`, `yellow` or `red`.
>   - `yellow`: demand is at least `warn_ratio` (default 0.70) of capacity, or the queue has grown for 3 seconds in a row.
>   - `red`: demand is at least `alarm_ratio` (default 0.90) of capacity, or a frame was dropped in the window.
> - `reasons`: why the level is not ok: `demand_near_capacity`, `demand_over_capacity`, `queue_growing`, `dropped`. Empty when ok.
> - `topics`: the same figures per source topic, for topics that sent in the window. A topic is `yellow` or `red` when its own demand passes the ratios, and `red` when its frames were dropped.
>
> Clients that do not know `link` can ignore it.

What to do when the app shows yellow or red:

- **Yellow**: you are close to what the connection carries. Lower `max_rate_hz`, send fewer or smaller objects, or send only what changed in each frame.
- **Red**: the app is getting old or incomplete data. Frames are being dropped, or soon will be. Reduce the data as above, close other heavy tabs, or check whether the browser tab is in the background (browsers slow background tabs down).

The node also logs a warning when a link is yellow (at most every 10 s) or red (at most every 5 s).

## Test without ROS

The WebSocket server, link statistics and JSON code have no ROS dependency. Build and run their tests with CMake and a C++17 compiler:

```sh
cmake -S ros-kit/test -B build && cmake --build build && ./build/ws_server_test
```

With Node.js 22 or newer, run the end-to-end test (a normal client, a slow client that stops reading, and refused origins):

```sh
node ros-kit/test/ws-client.mjs build/ws_server_test
```

Inside a ROS workspace, `colcon test --packages-select rushdun_bridge` runs the C++ tests.

## Troubleshooting

- **App says "No connection"**: check the node is running and the port matches. Open `http://localhost:8765` in the browser: it should say the bridge is running.
- **Chrome never connects**: allow local network access for the Rushdun site (the lock icon next to the address, then site settings).
- **`localhost` fails, `127.0.0.1` works**: your system resolves `localhost` to IPv6 first. Use `ws://127.0.0.1:8765`, or set `host` to `::1`.
- **Connection refused with "403 Forbidden" in the node log**: the page's origin is not in `allowed_origins`. Add it.
- **"cannot listen ... Address already in use"**: another program uses the port. Stop it or change `port`.
- **Car does not move**: check `ros2 topic hz /odom` and that the message type is `nav_msgs/msg/Odometry`. Positions are in the ROS map frame: metres, x forward or east, y left or north, yaw counter-clockwise.
- **QoS**: the node subscribes to `ego_topic` with sensor-data QoS (best effort), which works with both reliable and best-effort publishers. The String topics use reliable QoS with depth 10.
- **Link stays red**: see [Link status message](#link-status-message). A background tab also reads slowly.

## Licence and attribution

The code is licensed under the Apache License 2.0. See [LICENSE](LICENSE).

Attribution is required. The [NOTICE](NOTICE) file reads:

> Rushdun ROS kit - Copyright (c) 2026 Hashim Abdul. Includes software developed for Rushdun (https://rushdun.github.io). Cite as: Abdul, Hashim. (2026). Rushdun: An interactive road game simulator in real cities [Computer software].

Under Apache-2.0 section 4, any redistribution of this kit or of a modified copy, in source or compiled form, must:

- include a copy of the LICENSE;
- keep the NOTICE file and show its attribution in the documentation or "about" information that ships with it;
- mark every file you changed with a prominent notice saying that you changed it;
- keep the copyright, licence and attribution notices at the top of the source files.

If you use the kit in published work, please cite it as given in NOTICE.

This README is licensed under the [Creative Commons Attribution 4.0 International licence (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/). Copyright (c) 2026 Hashim Abdul.
