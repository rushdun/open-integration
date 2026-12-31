# Apps for the centre screen

Rushdun's ego car has a centre screen (open it in Drive with the screen button on the stage, or the **I** key). Its **Apps** screen lists the apps in [`index.json`](index.json). Anyone can add one with a pull request.

An app is a web page. It runs in a locked frame: scripts only, with no access to Rushdun's page, its storage, cookies, forms, pop-ups, the camera or the microphone. It talks to the car only by messages, and the car answers only what the person allowed.

## Add an app

1. Make a folder here named after the app's `id`, with an `index.html`, an `icon.svg` and any files the page needs. Or host the page yourself on `https://` and give its address.
2. Add an entry to `index.json`:

   | Field | Meaning |
   |---|---|
   | `id` | Lower-case letters, digits and dashes, 2 to 40. Unique. |
   | `name` | Up to 40 characters, shown under the icon. |
   | `entry` | The page: a path beside `index.json`, or an `https://` address. |
   | `icon` | A square picture, same rules as `entry`. Optional. |
   | `permissions` | What the app asks for, from the list below. |
   | `drivingSafe` | `true` only for an app a driver can glance at: large type, a few large buttons, no video, no typing. Others wait while the driver drives: moving faster than 8 km/h at L0 to L2, or at L3 when it asks the driver to take over. At L3 to L5 driving, and when the car is still, every app shows. |
   | `author`, `licence`, `version`, `description` | Shown to the person before they allow anything. |

3. Keep the licence compatible with this repository (AGPL-3.0-or-later) for files kept here, and credit any outside assets in the app's folder.

## Permissions

| Permission | What the app can read or do |
|---|---|
| `vehicle` | Speed, gear, automation level, emergency braking on or off, the turn signal, the units the person uses. Read only. |
| `media` | The radio's station and state; play, stop, next and previous. |
| `route` | The road's name and its speed limit. |
| `location` | Where the car is on the map, rounded to about 100 m. |

The person picks which to allow the first time they open the app, and can change it later. An app never sees anything else.

## Talk to the car

Load the helper and call the car:

```html
<script src="../sdk/rushdun-ihu.js"></script>
<script>
  ihu.call('vehicle.get').then((v) => console.log(v.speedKph));
  ihu.on('media', (m) => console.log(m.station && m.station.name));
</script>
```

Or post messages yourself. Each call is `{ ihu: 1, id, method, params }` sent with `parent.postMessage(msg, '*')`; the answer comes back as `{ ihu: 1, id, ok: true, result }` or `{ ihu: 1, id, ok: false, error }`.

| Method | Needs | Answer |
|---|---|---|
| `ihu.hello` | nothing | `{ api: 1, granted: [...] }` |
| `vehicle.get` | `vehicle` | `{ speedKph, moving, gear, level, aeb, blinker, units }` |
| `route.get` | `route` | `{ road, limitKph }` |
| `location.get` | `location` | `{ lat, lon }` rounded to three decimals |
| `media.state` | `media` | `{ state, station: { name, country } }` |
| `media.play`, `media.pause`, `media.next`, `media.prev` | `media` | `{ done }` |
| `ihu.subscribe` | nothing | `{ topics }`; then news as `{ ihu: 1, event: topic, data }` when it changes, at most twice a second |

Topics for `ihu.subscribe` are `vehicle`, `media`, `route` and `location`, each only if its permission is allowed. Each call replaces the list.

## Test locally

Serve this folder and Rushdun's Drive side by side, or open the page alone: the helper waits five seconds for an answer and then reports that the car did not answer.
