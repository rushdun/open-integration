# Credits

## Vehicle models from CARLA

Vehicle models: CARLA Simulator (https://carla.org), licensed CC-BY as stated in CARLA's README (https://github.com/carla-simulator/carla#licenses; the README gives no version number). Exported from CARLA's Unreal project and converted to glTF, reduced in triangles and texture size, with badges, logos and decals removed, by Abdul, Hashim.

These models are not under this repository's AGPL licence; each keeps the licence named in its `<id>.json` sidecar under `vehicles/models/`.

Each converted model gets one row, with the `attribution` line from its sidecar:

| Model | Folder | CARLA blueprint | Attribution |
|---|---|---|---|

Row format:

```
| Fire truck | vehicles/models/fire-truck | vehicle.firetruck.actors | Fire truck model from CARLA Simulator (carla.org, CARLA blueprint vehicle.firetruck.actors), licensed CC-BY; converted and reduced by Abdul, Hashim. |
```

## Tools

The conversion tools in `tools/fbx-to-glb` use Blender (GPL), glTF Transform (MIT), meshoptimizer (MIT), sharp (Apache-2.0) and, for Draco, draco3dgltf (Apache-2.0), installed separately.
