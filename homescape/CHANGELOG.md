# Changelog

## 2026.12.27.2

- **A room link opens the right room when the plan loads late**: a link with a `room` value was used up by the first plan
  on the screen. When your own or the shared plan arrived after it, the link opened nothing or the wrong room. It now
  waits for the first answer from Home Assistant and opens the room in that plan.
- Using the app ends the link: after you select something, change the floor or the home, or open another view, the camera
  does not jump back to the linked room. Dragging the camera does not end it.

## 2026.12.27.1

- **Share your homes with every Home Assistant user**: an administrator can turn on "Share these homes with every Home
  Assistant user" in the home menu. Users without a plan of their own, for example the user of a wall tablet, then see
  your house, view only: they can look around and control devices, but not change the plan. A user's own plan always
  comes first. It is off by default. Everyone who can sign in to Home Assistant can then read the plan, with its room
  names and entity ids. See
  [docs/home-assistant.md](https://github.com/trooperthorn/ha_app_homescape/blob/main/docs/home-assistant.md).
- When another user signs in to Home Assistant in the same browser, the plan the previous user left there is no longer
  saved as theirs, until they edit it.
- **Edits made during a slow save are kept**: an edit or an undo made while the edit before it was still being saved
  could be replaced by the older version. A second edit during the very first save no longer asks which plan to keep.
- An edit made just before the page closes or the connection changes is saved the next time Homescape opens.
- A plan that arrives from another device during a save is compared before anything is written over it, and a copy of it
  stays in Plan history.

## 2026.12.24.2

- **Open Homescape on a room from a link**: a dashboard button that navigates to Homescape with a `room` value at the
  end of its path, for example `?room=kitchen`, opens it on that room: its home and floor, the camera on the room and
  its card open. The value can be the Home Assistant area, the room id or the room name. See
  [docs/home-assistant.md](https://github.com/trooperthorn/ha_app_homescape/blob/main/docs/home-assistant.md).

## 2026.12.24.1

- Versions of this fork are now dates: year, month, day and a counter for that day.
- **Large scanned PDF sheets** open in the floor plan import: a picture inside a page may now have up to 160 megapixels
  (a 36 x 24 inch sheet scanned at 400 dpi has 138). A page whose picture is still too large now says so instead of
  opening without it. Such sheets need a lot of memory, so open them on a computer, not on a phone or tablet.
- **Devices running** on the Dashboard opens a list of the devices behind the count, each with a power button and a
  jump to the item in the home. Escape closes the list. From [LJ7782](https://github.com/LJ7782/homescape).
- The roof follows right away when the ceiling height of a room changes.
- Ceiling lights and ceiling fans in a room with a higher or vaulted ceiling light the room from where they hang, up to
  that ceiling.

## 0.7.0.1

- This is a fork of Homescape. It installs next to the original app under its own name and builds from
  the fork's main branch.

## 0.7.0

- **Merge rooms** ([#29](https://github.com/muratozturkdev/homescape/issues/29)): rooms that touch become one room of any
  shape. In Edit mode ⌘-click them (Ctrl on Windows) or frame them with the area selection and choose Merge, or click the
  wall between two rooms. The first room gives the name and the Home Assistant area, furniture stays where it is, and one
  undo brings the rooms back.
- **Leave devices out of the Dashboard** ([#29](https://github.com/muratozturkdev/homescape/issues/29)): Customize has a
  hide button on every device in the side column, for devices that are not part of the home. They no longer count in the
  summary tiles either (power, open doors, people).
- Entities hidden in Home Assistant no longer show up on the Dashboard, unless you placed them in the plan.
- Rooms in a multi selection are tinted, so it is clear which ones are selected.

## 0.6.1

- **Install through HACS** ([#28](https://github.com/muratozturkdev/homescape/pull/28)): on Container and Core, HACS
  installs and updates Homescape as an integration that adds the Homescape sidebar panel. See
  [docs/home-assistant.md](https://github.com/muratozturkdev/homescape/blob/main/docs/home-assistant.md).
- When Homescape cannot start, the page now says which browsers it needs (Chrome 111, Safari 16.4, Firefox 128) and
  which one it is running in ([#27](https://github.com/muratozturkdev/homescape/issues/27)). In the Home Assistant app
  on Android that is Android System WebView, which must be as new.

## 0.6.0

- **Start from a floor plan** (beta, [#23](https://github.com/muratozturkdev/homescape/pull/23),
  [#24](https://github.com/muratozturkdev/homescape/pull/24)): a picture, SVG or PDF of a floor plan becomes rooms, walls,
  doors and windows in four steps (image, scale, detect, review), with corrections in a 2D workspace and rooms linked to
  Home Assistant areas. Nothing is added until you generate the floor, one undo removes it, and the file never leaves
  your browser. Guide: [docs/floor-plan-import.md](https://github.com/muratozturkdev/homescape/blob/main/docs/floor-plan-import.md).
- **Meters or feet** ([#21](https://github.com/muratozturkdev/homescape/pull/21)): a units setting in the language menu
  (Automatic follows Home Assistant, else the browser's region). Sizes, heights and areas follow it, and room sizes can
  be typed in either system (3.81 m, 381 cm, 12' 6", 12.5 ft).
- **Door width** ([#22](https://github.com/muratozturkdev/homescape/pull/22)): a hinged door can be 0.6 to 1.2 m wide.
- **Try devices before connecting them** ([#26](https://github.com/muratozturkdev/homescape/issues/26)): in view mode a
  click turns an unbound light, plug, fan, TV, speaker or cover on and off, on that screen only.
- **No more blank pages**: an error shows a recovery screen with reload, the plan history and a download of all homes;
  a browser that cannot draw 3D says so, and so does one that cannot start the app at all.
- **Plan files are checked before they are imported**: a damaged file is refused and changes nothing, and a single plan
  exported by an older version is brought up to date.
- Street life no longer breaks when a child picks the next game at the playground
  ([#20](https://github.com/muratozturkdev/homescape/pull/20)).
- Building Homescape needs Node.js 22.13 or newer.

## 0.5.0

- **Garden lights** ([#17](https://github.com/muratozturkdev/homescape/pull/17)): mushroom, contemporary LED, tiered and
  pagoda models, an adjustable fixture height and width, six colors, a spotlight tilt and a power source. A solar light
  with no entity turns on by itself at night.
- **Outdoor wall lights** ([#16](https://github.com/muratozturkdev/homescape/pull/16)): traditional, modern and
  farmhouse lanterns, a gooseneck, an up/down sconce and a bulkhead, with a fixture color. They also hang on the outside
  of a house wall with no garden in front and light the outside around them.
- **Camera mounts** ([#14](https://github.com/muratozturkdev/homescape/pull/14)): a camera goes on a tree trunk, a fence
  or a gate post as well as a house wall, and follows its support when it moves.
- **Utility light** ([#13](https://github.com/muratozturkdev/homescape/pull/13)): a ceiling tube light for garages and
  workshops, fluorescent or LED, with an adjustable length and an optional diffuser cover.
- **Rowing machine** ([#11](https://github.com/muratozturkdev/homescape/pull/11)) for the home gym.
- **Tree height** ([#12](https://github.com/muratozturkdev/homescape/pull/12)): 0.8 to 8 m for every tree.
- **Openings in half walls** ([#15](https://github.com/muratozturkdev/homescape/pull/15)): a doorless opening can go
  into a half-height wall.
- **Apartment mode**: the plan's gardens, roads, sidewalks and parking, and what stands on them, are drawn down on the
  street below the flat. Balconies and terraces stay with the flat and get a railing toward the street.

## 0.4.0

- **Kitchen island** ([#9](https://github.com/muratozturkdev/homescape/pull/9)): 1.2 to 3.6 m long, with a seating
  overhang for bar stools and an optional built-in sink and dishwasher.
- **L-shaped sectional sofa** ([#10](https://github.com/muratozturkdev/homescape/issues/10)), left or right corner,
  with an adjustable second arm.
- **U-shaped stairs** ([#10](https://github.com/muratozturkdev/homescape/issues/10)) with a half landing, and walls
  along the stairs that furniture and wall items can use.
- **Tall kitchen cabinet** ([#10](https://github.com/muratozturkdev/homescape/issues/10)): pantry, oven and microwave,
  or fridge column.
- **Blender** ([#10](https://github.com/muratozturkdev/homescape/issues/10)): the contents spin while it is on.
- **Garage door width** ([#10](https://github.com/muratozturkdev/homescape/issues/10)): 2.2 to 5.5 m, with a Double
  garage door card.
- **Christmas tree** ([#8](https://github.com/muratozturkdev/homescape/pull/8)): a height from 0.6 to 5 m, in a pot or
  planted outdoors.
- The item search finds types and English names too (Ottoman, Rice cooker).
- The room bar scrolls with a mouse wheel.

## 0.3.1

- **Wall openings**: a passage with no door, 0.6 to 4 m wide, at door height or up to the ceiling. Put one or more in a
  wall to leave only part of it standing; people, pets, light and walk mode pass through.
- The build bar's category tabs and item cards scroll with a mouse wheel.

## 0.3.0

- **Kitchen islands** ([#6](https://github.com/muratozturkdev/homescape/issues/6)): counters, the stove, sink,
  dishwasher, oven and fridge can stand away from a wall; near a wall they still stick to it. A counter in an island has
  no wall cabinets.
- **Half walls** ([#6](https://github.com/muratozturkdev/homescape/issues/6)): every wall can be full height, half
  height (1.05 m) or open. Light passes over a half wall; people, pets and walk mode do not.
- **Sliding glass doors** ([#6](https://github.com/muratozturkdev/homescape/issues/6)), 1.2 to 3.6 m wide, that let
  daylight in like a window.
- **Double windows** ([#7](https://github.com/muratozturkdev/homescape/issues/7)): two sashes that open from the
  middle, each following its own sensor.
- **Fixed windows** that do not open ([#5](https://github.com/muratozturkdev/homescape/pull/5)).
- **Apartment mode** for flats: no roof, the street the right number of floors below, and the entrance opens onto the
  stairwell.
- **63 new items**: lights (night light, floodlight, light panels, neon sign), climate (portable AC, wood stove,
  extractor fan), media (turntable, floor speaker, streaming box, smart display, voice assistant), security, smart
  devices (hub, server rack, solar inverter, phone on a charger, UPS), kitchen (toaster, multicooker, freezer, wine
  fridge, ironing board), bathroom, furniture (bar stool, crib, pouf, coat rack, treadmill, exercise bike, piano, office
  chair), decor (wall clock, candles, Christmas tree, wall shelf, memo board...), pets, garden and garage. Beds come in
  three sizes and the sofa has a two-seat option.
- Plans are now saved in format 8. Older versions never write over them: they stop syncing until they are updated.

## 0.2.1

- The average temperature counts only indoor rooms: terraces, balconies and gardens no longer change it
  ([#3](https://github.com/muratozturkdev/homescape/issues/3)).
- LED strips have their own length, set in their card; the strip, its glow and its light follow it, and it never gets
  longer than its wall ([#4](https://github.com/muratozturkdev/homescape/issues/4)).
- Installing or updating the app builds exactly this version.

## 0.2.0

- Open-plan rooms: walls can be left out ([#2](https://github.com/muratozturkdev/homescape/issues/2)). In edit mode click
  a wall to select and delete it, or use the new Walls list in the room card, where a room can also lose all its walls.
  The rooms keep their own name, Home Assistant area and stats; lamps light the whole open space, and walk mode, people
  and pets pass through. Balcony and terrace railings can be removed the same way.
- Room names can be hidden in the 3D view (the tag button in the tool column, on phones in the three-dot menu).
- The sample home's names follow the language.
- The top bar fits small phones: under 640 px fullscreen moves into the three-dot menu.
- Plans are saved in a new format (6). Homescape 0.1.0 never writes over them: it stops syncing until it is updated.

## 0.1.0

- First release: Homescape in the Home Assistant sidebar through ingress.
