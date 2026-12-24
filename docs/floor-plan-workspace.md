# 2D floor-plan workspace

How the floor plan import works inside. For a guide to using it, see [floor-plan-import.md](floor-plan-import.md).

The 2D workspace is a presentation layer over the existing reference-image detection workflow. It occupies the scene area while detection and generation settings remain in the inspector.

## The guide

`ui/ReferencePlanControls.tsx` leads through four steps (`model/floorPlanGuide.ts`): **Image**, **Scale**, **Detect** and **Review**. The current step and whether its large surface is open are part of the plan (`step`, `open`). The side panel shows the current step's controls only. A step is blocked only while something it needs is missing (a scale, detected rooms). Going back loses nothing: lines and image changes that are not applied yet are kept in `scaleDraft` and `imageDraft`, and steps affected by a change are marked.

1. **Image** (`ui/ReferenceImageEditor.tsx`): crop, mirroring, quarter turns and straightening by up to 45 degrees, or four corners for a photo taken at an angle (`ui/PhotoCorners.tsx`). A floor that already has rooms or items is reported here, with "Use a new floor" (`moveToFloor`). Where the image lies under the 3D plan is under Alignment, in quarter turns only, since rooms are generated at right angles.
2. **Scale**: see below.
3. **Detect** (`ui/FloorPlanDetectStep.tsx`): the plan type (automatic at first), the wall color, three simple adjustments (`tuneWalls`, `tuneGaps`, `tuneFurniture`: a few steps around the type's own values) and every setting under Advanced. Changing any of them only marks the result.
4. **Review** (`ui/FloorPlanReviewStep.tsx`): `reviewTasks` lists unclear rooms, rejected openings, left out regions and unnamed rooms; an entry zooms to its place. Rooms are renamed, classified, merged and excluded on the plan (`ui/FloorPlanRoomActions.tsx`, next to the selected room on wide screens) or in the panel. Excluded rooms can be brought back.

### Opening a file

`ui/usePlanUpload.ts` opens images, PDFs, SVGs and project files that are chosen, pasted or dropped, and the sample plan. All of them take the same way: the file is checked, replacing a plan asks first, and a copy of it is kept. Paste and drop work anywhere in the window while the floor plan panel is there.

- Only files are taken, one at a time. Pasted or dropped links and text are ignored, so nothing is ever fetched from another site.
- Dragging a file is always handled, also when it cannot be opened right now: the browser would otherwise leave Homescape to show the file.
- In a text field, copied text that comes with a picture (as Office programs copy it) stays text.
- The side panel opens for the question or an error. On narrow screens they are shown over an open surface instead (`PlanUploadMessages` is rendered in one place only).

An empty floor explains the four steps and offers a sample plan (`floorPlanSample.ts`), drawn in code with one labeled length in the user's units. A check makes sure that automatic detection finds all of its rooms, doors and windows.

### PDF files

`floorPlanPdf.ts` turns a page into a PNG with PDF.js (`pdfjs-dist`, pinned to one exact version). From then on it is an ordinary uploaded image, so drafts and project files know nothing about PDFs. With several pages, `ui/PdfPagePicker.tsx` asks which one to use. It draws 12 pages at a time, so the number of pages does not matter. A page is drawn as large as a source may be. A PDF is known by its content (`%PDF-` in the first 1024 bytes).

PDF.js is only loaded when a PDF is opened: always import `floorPlanPdf.ts` dynamically, and never from code that runs at startup. It uses the `legacy` build, which also works in the browsers of older tablets. Vite bundles its worker as a `.js` file (`?worker`), since some servers do not serve `.mjs` files as JavaScript.

A PDF can come from anyone:

- It is read in a worker of its own, which ends with the document. Opening and drawing have time limits, and errors of the worker are caught. Closing never waits longer than a second for a worker that hangs. Leaving the floor while choosing closes the PDF and opens nothing.
- Scripts never run: only the viewer of PDF.js runs them, and Homescape does not use it. Links are never opened. Never add the viewer, its scripting sandbox (`pdf.sandbox`, `quickjs`) or XFA forms.
- PDF.js can only load the files listed in `FILES`, all served by Homescape itself: two decoders for scanned pages and the character maps for Chinese, Japanese and Korean text. `useWorkerFetch` stays off, so every request goes through that list. Nothing in a file is ever loaded from another server.
- File size, page size and the pixels of a single picture are limited (`MAX_PICTURE`: 160 million, enough for a 36 x 24 inch sheet scanned at 400 dpi). PDF.js leaves a picture out that is too large, without an error, and a page with other marks on it would open without its picture. The chosen page is therefore read once more with `stopAtErrors` before it is drawn (`dropsPicture`): PDF.js then stops at that picture, but still answers with a page cut short, so the reason is taken from what its worker sends. Such a page is refused with a reason, like a page that stays empty (`isBlank`). The size the picture is drawn at does not matter: a small logo that is too large refuses the page as well. Any other error of the strict reading is ignored: the page opens without that part, as before. The strict reading stops at the first error, so a picture that is too large after another error in the same page is not noticed, and that page still opens without it. A reading that takes too long, or a worker that fails, ends the opening with that message instead of drawing the page. Closing the document ends everything that still waits for it at once.
- PDFs with a password are refused. Homescape never asks for the password.

`@napi-rs/canvas`, an optional part of `pdfjs-dist` for drawing outside the browser, is in `package-lock.json` because `npm ci` fails without it. Homescape never uses it, and it is not part of any build.

### SVG files

`floorPlanSvg.ts` turns an SVG into a PNG, like a PDF page (`pageImage.ts` has what they share: the size and the check for an empty page). It is drawn on white. An SVG is known by its content. It is a document that can hold scripts, links and references, and it can come from anyone:

- The file itself is never shown. `DOMParser` reads it into a document that runs and loads nothing. `safeCopy` then builds a new drawing from a list of known elements. Scripts, `foreignObject`, filters and animations are not on it, and event handlers are dropped. **Add to the list, never turn it into a list of what to leave out.**
- References must stay inside the file. Embedded pictures must be PNG, JPEG or WebP, and each one and all of them together must stay under the limits for images. `cleanStyle` removes everything that can name another file from styles, also when escapes or comments hide it.
- The copy is only drawn through `<img>`, where browsers run no scripts and load nothing. Never put it, or any part of the file, into the page.
- `countDrawn` counts repeated parts as often as they are drawn, so a small file cannot grow into millions of elements. Loops are refused. Entities may only be short names, as old Illustrator files use them, because they can grow in the same way.
- Every pattern must take linear time, also when the end it looks for is missing. A check tries long texts.

**What this does not cover:** drawing happens on the page and cannot be stopped. References in style sheets are not counted (only those in attributes are), and neither is the work that a single shape needs. A file made for it can therefore still make the tab hang. Nothing is saved or replaced before a file has opened, so closing the tab is enough.

## State ownership

- `model/referencePlan.ts` owns the images, their placement, the scale (`scaleSource`, measured lines) and the guide step.
- `model/floorPlanImage.ts` owns image changes, `model/floorPlanProjection.ts` the maps they use.
- `model/floorPlanCalibration.ts` owns the scale math and `applyReferenceScale`, the only way to change a reference's scale.
- `model/floorPlanEditor.ts` owns the correction sessions, one per home and floor: rooms, exclusions, mask, painted edits, undo steps, tools and generation options. The UI reads and writes this store directly and keeps no second copy.
- `model/floorPlanGuide.ts` holds the pure changes of a session (`withDetection`, `remembered`, `undone`) and what is outdated.
- `model/floorPlanRegions.ts` compares and moves detected regions; `model/floorPlanDetection.ts` detects them (`detectPixels`, without any browser function), `model/floorPlanDetector.ts` runs that in the background, `model/floorPlanPolarity.ts` handles light walls and `model/floorPlanAuto.ts` ranks results; `model/floorPlanImport.ts` turns them into native rooms and items.
- `detectPixels` is a list of steps, and their order matters: walls and first guesses (`floorPlanScan.ts`), doors with a symbol (`floorPlanDoors.ts`), corrections of the guesses (`floorPlanCleanup.ts`), rooms (`floorPlanRooms.ts`) and the mask (`floorPlanMask.ts`). `floorPlanOutlines.ts` fills outlined walls before that.
- `buildFloorPlanImport` puts the rooms on a grid (`floorPlanGrid.ts`), moves its lines to the walls (`floorPlanLines.ts`) and places doors and windows (`floorPlanOpenings.ts`). `floorPlanSuggestions.ts` finds what else could be added.
- `floorPlanMask.ts` is the only place that writes or reads mask colors: the mask is stored as an image, so they are data.
- `floorPlanFlood.ts` finds connected cells. It visits them in a fixed order that some results depend on. The searches in `floorPlanOutlines.ts` (stops at the edge of the image), `floorPlanGaps.ts` (ways out) and `absorbLeftovers` (counts steps) work differently and do not use it.
- `model/floorPlanProject.ts` is the saved format, `model/floorPlanDrafts.ts` the browser storage.
- `model/units.ts` owns the meters or feet setting, and the display and reading of lengths.
- `ui/FloorPlanDetection.tsx` runs detection and shows the surfaces of the last two steps. `ui/FloorPlanWorkspace.tsx`, `ui/ScaleCalibration.tsx` and `ui/ReferenceImageEditor.tsx` are the large surfaces; they share pan, zoom and pinch (`ui/useFloorPlanViewport.ts`).

Only `activeWorkspace` (set while a large surface is really on screen) hides the 3D toolbars and turns off the app's global shortcuts (`App.tsx > useShortcuts`, `floorPlanWorkspaceActive`). Switching floor or home unmounts the panel and releases it, so the 3D editor is never left hidden behind nothing. The surfaces are portals in `document.body`, outside the app element that carries the theme, so each sets `data-night` itself.

Images are checked before decoding: `imageHeaderSize` reads the PNG, JPEG, WebP, AVIF or HEIC header, and images over 64 megapixels or 16384 px per side are refused (a small, highly compressed file could otherwise take gigabytes to decode). 64 megapixels take about 256 MB and allow the 48 and 50 megapixel photos of current phones; files may have up to 30 MB. The header decides what kind of image a file is, not its type, which some systems leave empty. A WebP file can state its size twice, for the whole image and for the frame: the larger one counts. Animated WebP files are refused.

AVIF and HEIC files are made of the same boxes (`heifHeader.ts`). They can hold several pictures, such as tiles and a preview: the largest `ispe` size counts. Animations, damaged boxes and files with more than one `meta` box are refused. The size is what the file claims. The size inside the compressed picture is not read, so the browser's own limits apply to that. Chrome scales such a picture to the claimed size, and a check makes sure that the result is never larger than that.

There is no HEIC decoder in Homescape. `createImageBitmap` opens HEIC where the browser can (Safari), and otherwise the message says what to do. The file field does not list HEIC on purpose: Safari on iPhones and iPads then turns photos into JPEG by itself, also in versions that cannot decode HEIC on a page. This behavior still has to be tested on real devices.

Tests read this state through `window.__homescape.floorPlan()`. They never import the stores: after a hot reload an import can be a second, empty copy.

## Image changes

The uploaded image (`source`) is kept with up to 4096 px per side and 8 megapixels, and the working `image` with up to 2048 px per side (`workingImage`). Detection uses at most 1024 px, so one floor cropped out of a sheet with several keeps enough detail: a new view gets as many pixels as the source has there. Older versions open such a draft too and only shrink its source.

An adjustment is applied in this order: mirror, quarter turns, straightening, crop. The mirror button flips what is on screen (`mirrored`): since the mirror comes first, the turns and the angle then go the other way and the crop moves to the other side. Like every change it is only a map, so measured lines, painted edits and rooms are mirrored too.

The uploaded image never changes. The working `image` is always drawn from it through one map, `toSource`, so repeated changes lose no quality and "Go back to the whole uploaded image" is exact. Measured lines, painted edits and unapplied lines move through the same map. Points outside a crop are kept, so resetting the crop brings them back, and the detector draws such strokes in their true direction. Rooms are moved on a 1000 x 1000 grid (`remapRooms`), with merged pieces kept apart. Sizes in metres do not change. Undo steps hold masks of the old image, so they are cleared, and the mask is removed: rooms must be detected again before a plan can be generated. `revision` counts image changes, and a detection that was started on another revision is dropped.

### Photos taken at an angle

`toSource` is a projection (`floorPlanProjection.ts`, 3 x 3), so crops, turns and straightened photos combine, and everything above applies to all of them.

- **Corners:** `validCorners` accepts four corners in order around a convex shape that is not too small. The result keeps up to 15% around them, so dimensions written outside the walls stay usable. `cornerDraft` keeps corners that are not applied. Corners and unapplied crops are never mixed.
- **Proportions:** `rectangleAspect` finds them from the perspective (Zhang and He), relative to the middle of the uploaded photo. Average side lengths would be far off for a low angle. When the corners do not show the focal length (a photo tilted in one direction only), a usual phone camera is assumed. It stays an estimate: two measurements in the Scale step correct the rest. A photo that was cropped before the upload, lens distortion and paper that is not flat are not corrected.
- **Scale:** straightening, and undoing it, changes sizes differently in every place, so `scaleSource` becomes 'none'. Measured lines move along, and the Scale step opens with them.
- **Horizon:** where the depth of a projection is zero or negative, a point has no image. Always check `depthAt` before `project`, or use `projectLine`: it cuts strokes there, and measured lines that would be cut are dropped. Views that reach the horizon, or whose corners differ more than 8 times in depth, are refused, also when a project is opened.
- **Drawing:** a canvas cannot draw perspective, so `renderImage` looks every pixel up. Areas the image does not cover are white, or the background color for light on dark plans, where white would look like a thick wall.

## Correcting guesses

The detector first closes gaps in walls and guesses whether each one is a window, a doorway or only a break. `floorPlanCleanup.ts` then looks at what lies on both sides:

1. `closeLeaks`: one open gap in the outer wall (open French doors, a window drawn in a light color) makes everything behind it part of the outside, so a whole room goes missing. A gap between two pieces of wall in one line is closed when that turns open space into a room. Narrow gaps come first (1.4, then 2.4, then 3.6 m), so the house is closed before anything in front of it, and closed gaps may be at most 30% of a room's outline, so a porch between posts stays open. Before that come gaps up to 0.3 m that are drawn as dark as a wall, also beside a corner, where no wall runs along the gap on one side: they are wall. A cropped image can make the piece between a corner and a door too short to be found, and the room then leaks beside its door (a user's entry did). Gaps the user erased stay open. Without drawn lines, a gap up to 1.1 m is a door; every other one is a window.
2. `absorbLeftovers`: a piece that is too small for a room goes back to the room it was cut from when only guesses separate them (the edge of a bathtub, shower or wardrobe). Otherwise it would be a hole in the plan. Pieces behind a drawn wall or a painted correction stay apart, and so do pieces of at least 0.8 m² behind a door: they can be small rooms.
3. `trimOpenings`: the soft edge of a wall can look like a thin window that runs along the wall into a real opening. Such thin parts beside a drawn wall are cut off; otherwise a 0.8 m door counts as a 2 m window that fits no wall.
4. `dropDoorsAlongWalls`: a door cuts through a wall, so an opening with a solid wall running along it is no door (a TV panel, the edge of a wardrobe). Not for windows: their drawn frames can be as deep as a thin wall.
5. `interiorWindowsToDoors`: a window as wide as a door between two rooms is a door. Wider ones can be glass walls and stay. Each gap is checked for a wall along it by itself.

Painted corrections (`manual`) are never changed.

Rules 2, 4 and 5 come from six real plans, one per plan type, that cannot be part of the repository. Their rooms, doors and windows were marked by hand and compared with the first choice of the automatic type. With these three rules, correct rooms (at least 75% overlap) went from 38 to 40 of 42. In generated plans, openings in wrong places went from 18 to none, with 33 instead of 35 of 40 doors and the same 25 of 33 windows in their places. The sharpest limits of what is left: furniture drawn against walls, windows in thick or stepped outer walls, and a wrong scale (8% off lowers the average overlap clearly). Two changes were tried and dropped because they did not help: searching farther for the wall of an opening in a thick wall, and accepting narrower doors (one more real door, four more wrong ones).

Seven more real plans were marked before detection ran on them, so their first result is the honest one: 38 of 66 rooms with an average overlap of 59%, far below the six plans the rules were made with. Never report results on plans used for tuning as the general accuracy. Rules 1 and 3 come from these seven, so they no longer measure new plans either. With them, average overlap went to 63%, correct rooms to 39 and wrong extra rooms from 9 to 3. In generated plans, correct doors went from 33 to 41 of 59 and correct windows from 18 to 36 of 68; wrong openings went from 26 to 21 (without one 3D render in perspective, whose openings could not be marked). The first six plans kept every room, door and window and gained one window. One plan got worse: a type that joins a closet to the entrance is now first there, and the complete result is second. Detection takes about 1.6 times as long (133 to 214 ms per type on average).

The rule for short drawn pieces came later, from a cropped and slightly stretched copy of one of the first six plans. It also raised these seven plans to 40 correct rooms, an average overlap of 64% and 42 correct doors; the first choices of the first six did not change.

Still weak: 3D renders in perspective, where walls have a visible side and furniture hides them; and blurry plans with double hatched or diagonal walls (8 of 18 rooms on one). Tried and dropped: short drawn pieces of wall between two openings as ends for closed gaps (furniture then split open rooms; requiring a gap on both sides of a piece gained nothing), and detection at a higher resolution for large plans (10 instead of 8 rooms at 2000 px but 6 at 1400 px, with about four times the pixels at 2000 px).

Measure on real plans before changing a limit, rooms and the generated plan both: many openings that look wrong in the mask are refused by the placement rules anyway.

## Doors by their symbol

The scanner closes a gap between two long walls when it is narrow enough. That misses wide doors, and doors beside a corner where only a short piece of wall is left; then two rooms become one. `floorPlanDoors.ts > closeDoors` runs before the other cleanup steps and looks for the symbol of a door at every gap:

- A quarter circle around one end of the gap with a radius of about its width, and the open leaf (or two leaves that meet in the middle). Lines count when they are darker than what is around them, so pale lines count too, whatever the thresholds of the plan type are.
- The same arc a bit smaller or larger must be clearly emptier: a wooden floor or hatching has lines everywhere.
- Both ends must lead to a wall, at once or after one short piece as dark and as thick as a wall. Furniture and text have round shapes too, but stand apart from walls.

Only then is the gap closed, and the pieces at its ends are joined to the walls, also next to doors that the scanner found. Never join such pieces without a symbol: furniture near a wall would split rooms. A place the user erased stays open.

A region that is too small for a room but has such a door is a closet (`PixelDetection.closets`). It does not count as noise when results are ranked.

### Hinge and swing

When rooms are generated, `doorSymbolReader` reads from the image where the hinge of each door is and to which side it opens. `FloorPlanDetection.tsx` passes it to `buildFloorPlanImport` (`symbols`). It only needs the image and the doors of the mask, so nothing is stored: it also works for older drafts, and for doors that were painted over a drawn symbol.

- Two symbols are known: a leaf drawn fully open with its quarter circle, and a leaf drawn half open (30 to 60 degrees) with the short arc from its tip to the other end of the gap. The half open one is looked for first. In small images its leaf looks like a quarter circle around the wrong end, so it would be read the wrong way around. Nearly all of it must be drawn (`AJAR`), because furniture and 3D renders have slanted lines too.
- All four directions are compared. A direction counts only when it is clearly better than the others (`CLEAR`). Two leaves show only the side.
- Without a clear symbol, or when the image has another size than the mask, the rules of Door placement decide. A wrong direction is worse than none, so do not loosen these limits to read more doors.
- The drawn side is only tried first. A door that does not fit like that opens the other way.

The bench compares hinge and side with the drawn plans (`directions`); `--rules` shows how the rules alone do. Its plans have no half open doors. Those are in the checks and on one real plan.

## Walls drawn as two lines

Many CAD plans draw walls as two thin lines without a filling. The plan type `outlined` (`outlinedWalls`) fills the space between them first (`floorPlanOutlines.ts > fillOutlinedWalls`), so everything after that works as usual. Filled walls and columns in the same plan are kept. Other thin lines are dropped there, so furniture and texts cannot look like walls, but windows and door symbols are still found by their lines.

- A space is filled when lines close it all around, it is 5 to 42 cm wide everywhere, and it is clearly longer than wide.
- Spaces side by side with only a line in between are stairs, floor boards or windows, never walls (`stacked`). A long wall beside a short strip stays a wall.
- Furniture with narrow parts stands apart from the walls and goes with `suppressDetachedObjects`. A narrow space that touches a wall can still be taken for one, such as a shelf or the rim of a bathtub.

Filling is itself a guess. This type therefore only comes first when it is clearly better than the others (`FILLED_HANDICAP`). On a plan where several types do equally well, they win.

## Why a place is no room

With the Select tool, a click on a place that is no room explains why (`explainArea` in `floorPlanGaps.ts`, `FloorPlanAreaAnswer.tsx`). It reads the mask of the last detection, whose colored pixels are exactly the detector's barriers, so nothing is detected again and nothing changes. Answers: the user left the room out (it can be brought back), it is marked as a wall or opening, it is closed but too small, narrow or irregular (`roomProblem`, the same rule as the detector's), it is open at the marked gaps, or it is outside.

How gaps are found: from the middle of the space around the click, the way out that stays as far from all barriers as possible is searched (largest smallest distance). Its narrowest place is a gap. It is closed on a copy between the nearest barriers on both sides, and the search repeats until the area is closed. Then gaps inside the area are dropped. A closed part that could not be a room is a nook (behind furniture, for example): the search goes on in the space beyond it. The edge of the image has one extra row of open cells around it, so a room cut off by the edge has its gap there. More than 6 gaps, one wider than 4 m, gaps over 40% of the outline, or a way that never gets narrower mean that walls are missing, and the answer is "outside" instead of made-up gaps. When the narrowest place is an open passage inside the home, closing that also makes the clicked area a room.

The card closes a gap with a wall; from 0.5 m on also with a door, wall opening or window. This paints a normal stroke (`closingEdit`): one undo step, kept when rooms are detected again. The question is asked again after every change, so the remaining gaps stay marked, and once the place is a room, it is selected. A question belongs to the image it was asked on.

Measured on the 13 real plans: among the marked rooms that the first choice missed, all 3 open ones became rooms by closing the named gaps with walls in one step. On the large hatched plan, one 0.63 m gap hid the 96 m² main area and one of 0.55 m a room of 8 m²: closing them gives 10 instead of 8 of 18 rooms. Becoming a room does not make its shape right: on a 3D render the third one got the wrong shape (36% overlap), because walls are missing inside it. Over all six types it worked for 37 of 38 (the other one became too small). None of 2028 clicks along the image edges was given a gap. An answer takes at most about 0.3 s.

## Detection in the background

`detectRooms` (`floorPlanDetector.ts`) reads the pixels and runs `detectPixels` in a worker (`floorPlanWorker.ts`), one worker per call. Stopping the worker is also how a detection is cancelled (the Cancel buttons, or leaving the floor). When a worker cannot start, the same code runs on the page for the rest of the session; a detection that fails in a worker is an error and is not repeated. Keep `floorPlanDetection.ts`, `floorPlanPolarity.ts` and `floorPlanAuto.ts` free of browser functions in the code a worker runs, and import only types from modules that need the page.

The page stays usable meanwhile, so a result is only used when the image (`id`, `revision`) and the scale are still those it was made from. Otherwise it is dropped and the panel says so. Room edits made meanwhile are kept, since they are carried over when the result arrives. Undo and painting wait for the detection.

## Test plans and the bench

`npm run bench:floor-plan` measures detection on plans with known answers (dev server running). It scores the first choice of the automatic plan type, as the user gets it: rooms, doors and windows of the generated plan. `tools/floor-plan-bench.mjs` lists its options, such as `--save`, `--compare` and `--sheets`.

`tools/floor-plan-set.mjs` draws the plans at random from a seed: layouts, wall styles, door and window symbols, furniture, texts and noise. A seed always gives exactly the same plan (whole-number random generator, drawn by the processor), which a check makes sure of. Changing the generator changes every plan, so results from before and after cannot be compared. They are drawn by Homescape, so they can be shared, unlike most plans found online.

- **Tuning group** (the default): use it to find out what goes wrong and to choose values.
- **Test group** (`--set test`): only to confirm a finished change. Its images and single plans are never shown. Do not choose values by its score.
- **Your own plans** (`--plans <folder>`): images with their answers marked by hand. Keep plans that belong to others out of the repository.

Drawn plans are tidier than real ones. A change must also not make real plans worse: the first version of the door symbols was much better on drawn plans and worse on real ones, where furniture looked like doors.

## Wall color

The detector looks for dark walls. `analyzeBackground` recognizes light lines on a dark background: one flat dark color over at least 40% of the image, with clearly lighter lines. A dark floor in a photo has many shades and a plan with dark walls has a light background, so neither counts. `darkOnLight` then turns such an image into dark lines on white, so every setting means the same for both. `DetectionOptions.wallColor` overrides this. It describes the image, so it stays when the plan type changes.

The user can also pick the color of the walls on the plan (`wallHex`, `floorPlanWallColor.ts`). It then decides alone what is a wall, so gray or colored walls are told apart from darker furniture. Windows and door symbols are thin lines, often in another color, and are still found by brightness. The distance that still counts depends on the contrast to the background and on the Walls slider, and is larger for hatched walls, whose thin lines look paler. A color too close to the background is refused, since everything would be a wall. The color belongs to the image: it stays when the plan type changes (`imageOptions`), and Automatic, Dark walls or Light walls clears it.

## Automatic plan type

New plans start with it (`autoType`). Every type is tried on the full image with the painted corrections. `measureDetection` measures each result in the worker and `rankDetections` offers up to three that really differ (`sameResult`). Choosing one takes over exactly what was shown, with its settings. The choices replace the settings, and the large surface shows the one that is pointed at, read-only. They are only offered for the image, scale, wall color and painted corrections they were made from.

The score looks at how complete the outline is, how much of it is rooms and walls, whether the walls are connected, how rectangular the rooms are, how many regions are tiny and how many rooms have a door. A region that goes around all others is the frame of the page; a large room of an open plan is not. Results that score below 70% of the best one are not offered. More than four rooms earn nothing extra, because noise makes the most rooms. Types that agree get a small bonus that only decides between similar scores. No score can know which result is right, so the user always chooses. `tools/floor-plan-samples.mjs` draws 18 plans with known rooms (9 styles) to check all this. They are drawings: add real scans when some can be shared, and compare the ranking again before changing a weight.

A result also loses when parts of its walls are thicker than walls can be (`blocks`, 0.5 m in both directions): there, wardrobes or counters were taken for walls.

## Detecting again

Undone steps can be redone (`redone`; ⇧⌘Z, or Ctrl+Y). `future` holds them and is not saved in drafts. `useFloorPlanEditor.save` clears it whenever a new `history` is saved without a `future`, so a change never has to do that itself. A new scale changes the sizes in both lists; changing the image clears both.

Nothing is replaced until a new detection has succeeded. It is one undo step, which also restores its settings. A detection that throws, or that finds no rooms when there were some, changes nothing and says so. Painted edits are applied again. `carryRoomEdits` brings room names, types the user chose (`typeSet`), chosen areas, merges and exclusions over by common area:

- Every new region is matched with the earlier piece it shares most area with. Below 25% it is new: a name never jumps to an unrelated region.
- Merges are kept per detected piece (`pieceRuns`), so a wall drawn inside a merged room still splits it. The largest part keeps the name and number.
- A room whose region changed a lot (common area under half of both together), or that now covers another room the user had edited, is marked `unclear` for the user to check. Names that found no region are listed (`lost`).

"Detect without my corrections" is a separate choice and can be undone. `detectedScale`, `activeOptions` and the mask tell whether the scale, the settings or the image changed since the last detection (`outdatedReasons`). `applyReferenceScale` rescales everything in a session that is in metres (`rescaleSession`).

## Drafts and project files

A floor plan is saved in the browser (IndexedDB `homescape-floor-plans`, one draft per home and floor) 0.8 s after a change, and at once when the tab is hidden. A reload brings back the image, scale, step and corrections with the large surface closed. Undo steps are not saved, and drafts are not synced to Home Assistant. A project file (`.homescape.json`) holds the same data with the image, for backups and other browsers.

**Data safety rules (never relax these; `npm run check:floor-plan`):**

- Nothing is written to a floor's draft before that draft was read. A failed read is not "no draft".
- Data that cannot be read, or that comes from a newer version, is never overwritten on its own. New work is not saved until the user chooses to replace it, and the old draft then stays as a copy.
- Each save checks, in the same transaction, that the stored version (`rev`) is the one this tab knows. Otherwise the user chooses between the two versions, and the other one stays as a copy.
- Data is checked with `readProject` before it is saved too, so nothing is stored that could not be opened again. When you add a field, give it a range that covers every value the app can produce. To change the format, raise `PROJECT_VERSION` and convert older versions when reading. Version 2 stores `toSource` as a projection; version 1 (six numbers) is converted when it is opened. Version 3 adds the room types garage and balcony and `areaId`. Older data is saved as the current version with the next change.
- Before a floor plan is replaced or removed, a copy of it is stored (`keepBeforeRemoving`, key `removed:`). Replacing makes the copy only after the new file was opened, and replaces nothing when the copy fails. Removing then asks once more whether to go on without a copy. The newest five of these copies stay. Copies from a conflict (`kept:`) are never deleted on their own.
- Images are stored once, in their own store (`images`), since a draft changes often and its image never does. A draft and its image are always written in one transaction, so storage that runs full leaves neither. The image is only encoded when it is not stored yet. Copies share it. It is deleted only in the transaction that removes its last draft or copy (`dropUnused`, counted with an index). A draft whose image is missing counts as unreadable.
- Version 1 of the database had the image inside every draft. Such drafts still open and change with their next save; copies stay as they are. Older versions of Homescape cannot open version 2, so they report that drafts cannot be read and write nothing. Raise `DB_VERSION` only when the stores change.
- A draft is deleted only when its reference is removed (two clicks). A plan that moves to another floor is stored there before its old draft is deleted. Drafts of removed floors and kept copies are under "Other saved drafts".

Browsers may delete stored data, for example when space is low. After an upload, Homescape asks for persistent storage (`requestPersistence`; some browsers ask the user, so never without an upload). The browser can refuse, and the request is not available on pages without HTTPS; the panel then recommends a project file.

Everything that is read back is untrusted: a project file can come from anyone. Every field is checked for type and range, region paths may only contain the detector's own rectangles with a bounded area, all rooms and excluded regions together may cover the image at most three times (real ones never overlap; saving uses the same check, so a limit must never refuse real work), and images must be embedded PNGs whose header size is checked before decoding. The mask is used as an image address, so any other address is refused and opening a file never loads anything from elsewhere.

Limits per entry are not enough: work must not grow with the number of entries times their size. `paintStrokes` (`floorPlanStrokes.ts`) goes from the last stroke to the first and skips cells that are painted already, and `carryRoomEdits` only looks at regions that share area. Both give exactly the same results as the simple versions they replaced.

Messages for the user are translated and thrown as a `UserError`; `errorText` shows a general message for any other error and writes the details to the console. Never show `error.message` directly: it can be the browser's own text.

## Coordinate invariant

Boundary edits and detected regions use normalized image coordinates, with `(0, 0)` at the image's upper-left and `(1, 1)` at its lower-right. The reference width, aspect ratio, center and rotation determine their X/Z world mapping.

Fit-to-view, cursor-centered zoom and pan change only a `ViewportTransform`. They must not modify reference placement or correction coordinates. Shared conversions live in `model/floorPlanCoordinates.ts` and are used by both the workspace and generated-geometry preview.

The workspace overlay and the generated preview both use a 1000-unit width and a `1000 / aspect` height. Detected `regionPath`s are written in a 1000 × 1000 space, so the workspace draws them with `scale(1, height / 1000)`; labels and strokes are placed in the board's own proportions and are not stretched on wide or tall plans. Normalized image Y coordinates must be scaled by that preview height, not by 1000, otherwise the lower portion of non-square plans is clipped.

## Interaction

- The wheel zooms around the cursor (a non-passive listener: React's own wheel handler cannot prevent page zoom). On touch, two fingers pinch-zoom and pan; one finger pans in Select mode once it moves 8 px, so a tap still selects a room.
- The hand tool, middle mouse button, right mouse button, or holding Space pans.
- Tool keys: V select, W wall, O outdoor boundary, D door, G wall opening (gap), N window, B virtual boundary, E erase. Keys are ignored while typing in a field, so the inspector's text inputs keep spaces and their own undo.
- A click without a drag adds no correction.
- Detection after Detect rooms or a correction runs after the busy state is painted (`aria-busy` on the workspace); failures are reported in the side panel.
- Select chooses a detected room and shows its actions next to it. A click anywhere else explains why that place is no room (a drag does not). The explanation is in the bottom corner that hides fewer gaps, and on narrow screens in the side panel.
- Showing a gap or an entry of the review list centers it in the part of the view that the toolbar leaves visible. Fit to view uses the same part (`useFloorPlanViewport`, `cover`). A toolbar that gets taller with another tool never fits the plan again, since that would undo the user's zoom. Never move the board with CSS (such as padding on the viewport): zooming, panning and the room actions read its place from the transform only.
- **Without a mouse:** the plan takes the keyboard focus. The arrow keys move a cursor (10 px on the screen, so finer on the plan when zoomed in; five times as far with Shift), and the view follows it. Enter does what a click does there: it selects a room, explains a missing one or picks the wall color. With a drawing tool the first Enter starts a line and the second ends it, with the same snapping as the mouse. Escape, another tool, a click or leaving the plan drops a line that the keyboard started, and the pointer never moves it. The text at the bottom says what Enter does and is announced (`role="status"`). The cursor shows only while the keyboard is used. Space stays the key for panning.
- **Focus** (`useSurfaceFocus.ts`): a large surface takes the focus only when it would be lost, so work in the side panel goes on. When it closes, the focus goes back to where it was, else to the button that opens it again (`data-open-surface`). The page choice of a PDF keeps Tab inside.
- **Narrow screens:** the tools are one row that scrolls sideways (`data-wheel-row="floor-plan-tools"`). The way back to 3D stays outside it, and so does the legend, which the row would cut off. The plan takes the space between the tools and the panel and follows the panel's height.
- Wall, door, wall-opening, window, virtual-boundary and erase strokes are passed to the existing detector.
- Outdoor boundary strokes are physical enclosure edges. A closed lime boundary creates a detected region classified as a roofless patio by default; its room actions can change it to another type.
- `Ctrl/Cmd+Z` restores the previous correction snapshot.
- Escape first cancels a stroke in progress, then closes the explanation of an area, then works like **Return to 3D**, which hides the workspace without clearing its session.
- Preparing the generated geometry automatically opens a central review surface while leaving generation settings in the inspector. The review surface uses the same viewport as the editor (`useFloorPlanViewport`: fit, wheel, pinch and button zoom, drag to pan), so image, mask and geometry always keep the image's proportions and line up. Escape closes it. It draws each hinged door's selected swing direction.

## Generated-plan review

The central review surface has four coordinate-aligned layers: the reference image, corrected detection mask, generated native geometry, and a combined comparison. These layers share the reference aspect ratio and image-to-world transform, so switching layers does not introduce a visual offset.

Generated doors are selectable before committing the native layout. The inspector can change a selected door between hinged and doorless-opening types, adjust its supported width, select its hinge, and choose inward or outward swing. Each change creates a new preview value and passes through the native `checkItem` placement rules; rejected changes leave the prior preview untouched. These adjustments affect generation only and do not rewrite the corrected detection mask.

`model/floorPlanReview.ts` produces the readiness report. Structural errors such as overlapping rooms or invalid generated door placement disable generation. Detection uncertainty, including rejected or unmatched opening candidates and incomplete virtual-boundary matches, remains a warning so the user can review it without being blocked. Generation always commits the exact reviewed preview.

### Wall positions

`floorPlanGrid.ts` decides on a grid of about 10 cm cells which rooms touch where. It closes walls between rooms and puts small offsets on shared lines. `floorPlanLines.ts > exactPartition` then moves the lines to their exact places:

- A wall between two rooms goes to its middle. An outer wall goes half a native wall (`WALL_IN`) outside the room's inner face, so the room inside has its real size. Outdoor spaces have no wall there, so they end where they were drawn. The median over all rows of a wall counts, and a few stray rows do not move it.
- Walls that touch stay on one line, so no steps appear. Walls of one grid line that do not touch get their own lines when they differ by more than 8 cm.
- Lines never pass each other and stay at least 10 cm apart (or as close as the grid had them), because `wallRuns` looks 5 cm beyond a wall. Lines that would come too close share one place again and then go back to the grid, the one with less wall first.
- Rooms are still built from cells, so they cannot overlap, and no room is lost. Coordinates are whole millimetres.

Native walls are always 10 cm thick. Next to a thicker wall between two rooms, both rooms become larger by half of the difference: their positions are right, and this cannot be avoided.

A window candidate more than 10 cm inside its room is furniture along the wall and is not placed (`MAX_INWARD`). Door candidates often include their swing, so this does not apply to them.

A standard 1 m indoor door requires at least 1.3 m of shared wall, including corner clearance. Automatic standard-door placement uses this minimum. The readiness report warns about shorter shared segments so the user can choose an adaptive narrow door or a doorless wall opening without silently distorting room geometry.

## Door placement

The hinge and the side come from the drawn symbol where there is a clear one (see Hinge and swing). Otherwise the hinge is at the end of the door that is closer to the end of its wall, and opening into its own room is tried first.

Automatic hinged-door placement evaluates the detected doors as a group. At tight junctions it searches the available in/out swing combinations and may revise an earlier door's direction so a later door can fit. Only hinged doors within 3 m of the new door take part (doors further away cannot share a swing area) and the search has a fixed budget, so large plans cannot trigger an exponential search.

A door candidate wider than any hinged door (over 1.3 m) becomes a sliding glass door on an exterior wall, or a doorless wall opening on an interior wall, before the standard 1 m hinged door is tried. Narrower hinged doors (adaptive widths) need only their own width plus clearance, not the 1.3 m standard wall, so they can fill the short shared walls the readiness report warns about. The generated-door editor offers Hinged, Sliding glass and Wall opening. Room containment and the normal native placement rules still validate every result; adaptive widths and doorless-opening fallbacks remain separate later options.

Manual wall-opening strokes are encoded separately from detected door candidates. They remain barriers during room detection, appear yellow in the correction and generation previews, and import directly as native `door` items with `variant: "opening"`. Because they express explicit user intent, they do not depend on automatic-door placement being enabled or on its strict-candidate filter.

## Suggestions

After the preview is made, `suggestItems` looks for other things on the plan. So far that is only stairs. Suggestions are never added by themselves: they stay apart from the generated items (`FloorPlanImport.suggestions`), dashed in the preview, until the user adds them. An added one can be taken out again. They belong to the preview and are not stored.

- **Finding stairs** (`floorPlanStairs.ts`): at least six thin lines as long as a flight is wide (0.65 to 1.6 m), evenly spaced by 20 to 36 cm, that end at the same places, with little in between. At most one line may run along the flight (the arrow). More of them are tiles.
- A line only has to be darker than both of its sides, not than everything around it: walls at the ends of pale treads would hide them.
- **Placing them:** always Homescape's straight stairs of 1 × 3.2 m, whatever the drawn size. The 3D model has only this size, so with another one it would no longer match the space it takes and the hole in the floor above. They may move up to 60 cm along the flight and 20 cm across it, and have to pass the normal placement rules, which are checked again when they are added. Without enough room the list says so.
- The drawing does not always show which end is up. The arrow in the preview points up, and the user can turn the stairs around.
- Two flights beside each other are one staircase with a landing. Which way it turns is not known, so it is not suggested. Steps outside are not suggested either.

Toilets, sinks, ovens and other fixtures are not looked for yet: plans draw them in many ways. The random plans have no stairs, so they only show false finds. Real plans with stairs that were not used to choose these values are still needed.

## Detection diagnostics

Regions the detector drops as too small, too narrow or too irregular (fill under 45% of their box) are counted with their centers (`DetectionResult.skippedRegions`, `skippedAt`, specks under 0.3 m² excluded); Review shows where they are and Detect suggests lowering Minimum room area or splitting them with a virtual boundary.

The inspector reports raw door, window and manual wall-opening component counts immediately after detection. The generated preview records an outcome for every enabled candidate. Rejected and filtered candidates are marked on the plan and list their image-relative location, measured size, and one of these causes: invalid shape/size, strict ambiguity filtering, no compatible generated wall, overlap with an accepted opening, or native clearance/door-swing failure.

## Outdoor spaces

Detected regions can be classified in Room actions as room, garage, balcony, patio, garden or lawn. Until the user chooses a type (or an outdoor boundary sets one), it follows the room's name (`spaceOf`): garage and outdoor names in the app's languages (garden, jardín, bahçe, balcony, terraza, rasen...) are matched on Unicode word edges. The type is not stored with the name, so renaming a room changes it again. Always use `spaceOf` and `isOutdoorSpace`, never `spaceType` alone.

Indoor rooms get the floor the automatic plan would give a room of that name (`generate.ts > indoorFloor`: tile in a kitchen or bathroom, carpet in a bedroom). A garage gets a concrete floor and the native type `garage`; a balcony gets a deck and the native type `balcony`, with a railing. In a flat above the street, native rooms of type `garden` are drawn down on that street (`apartment.ts > dropFloors`). A patio is therefore generated as a `terrace` there (`aboveStreet`), while a garden or lawn belongs to the street; Review says so. Changing the building floor clears the preview. Patio uses paving; garden and lawn use grass. These three generate using Homescape's native open `garden` room type, so they have no walls or roof while an adjacent indoor room retains its exterior wall.

## Home Assistant areas

Generated rooms are linked to Home Assistant areas (`Room.areaId`). `floorPlanAreas.ts > linkAreas` finds the areas again whenever rooms, names, the plan or the area list change, and Review shows the result before anything is generated. Only choices of the user are stored (`DetectedRoom.areaId`: an area, or null for none).

- An area is suggested only when exactly one room and exactly one area have the name (ignoring case, spaces and punctuation). Kitchens, living rooms and garages also match under another name or in another language, when there is only one of each. "Bedroom 1" never matches "Bedroom 2": a wrong link shows another room's temperature, a missing one only takes a click.
- Areas that other rooms of the home have already are never suggested, but can be chosen. The list names those rooms.
- Suggestions need a live connection, since the demo's areas are not the user's. A chosen area that is not in the area list links nothing.
- Area names are also offered while a room name is typed. Nothing is written to Home Assistant.

## Generation

Generation still refuses to replace a non-empty level. A successful generation uses the current corrected rooms and mask, commits the resulting native layout, hides the reference plane, exits top-down plan mode and frames the home with the normal angled 3D camera.

## Scale

Every metre-based detection threshold depends on the scale, so detection stays disabled until the user calibrates, types the reference width or explicitly accepts the estimated one (`scaleSource` 'none' until then). The width field is applied on Enter or when it loses focus, never while typing.

Calibration opens on the large surface (a portal above the phone sheet) and takes one to five lines (`MAX_MEASUREMENTS`):

- Lines are drawn with two clicks or a drag. A line within 4 degrees of straight straightens; Shift forces it. While drawing, existing lines let presses through, so the next line can start at the same corner; otherwise their ends can be dragged or moved with the arrow keys (one image pixel, Shift ten). A magnifier shows the exact point on the far side of the plan. A pinch between two taps keeps the first point.
- The width is a least squares fit, `sum(length x span) / sum(span x span)`, so longer lines weigh more. Spans use the same proportions as the image-to-world transform. Each line shows how far it is off: up to 2% is good, up to 5% asks for a check, above that the lines do not agree. A single line is marked as unchecked. Disagreement warns but does not block.
- With three or more lines, the one line whose removal makes the others agree is pointed out.
- When horizontal and vertical lines agree among themselves but differ from each other by 3 to 25%, the image is probably stretched. "Correct image and apply" redraws it with the right proportions (`reshapeImage`) because the detector uses one metres-per-pixel value for both directions. Normalized points stay valid. A larger difference is treated as a wrong length.
- When the scale cannot be applied, the reason is shown next to the disabled button.
- Escape drops the line being drawn, leaves drawing or clears the selection, and closes calibration only when nothing changed. Cancel discards. Lines that are not applied are kept while another step is open.

## Units

Everything is stored, computed and exported in metres; only display and typing change. The choice (Automatic, Meters, Feet) is kept per device in `homescape-units`. Automatic uses Home Assistant's length setting (`HaSource.lengthUnit`, the read-only `get_config` command), else the first browser language that names a region (a bare `en` says nothing), else metres.

`parseLength` reads `12' 6"`, `12'-6 1/2"`, `12ft 6in`, `12.5 ft`, `150 in`, `3.81 m`, `381 cm` and `3,81`. A typed unit wins; a bare number is metres or decimal feet. Anything unclear is refused rather than guessed. `LengthField` shows the value in the other unit, so a wrong unit is easy to spot. Feet and inches are rounded to half an inch for display only, and a field that was not edited never writes its rounded text back.

Units apply to the whole app. The choice is in the language menu, the Scale step and the calibration surface. Components call `useUnits()`; texts made elsewhere use `currentUnits()`, and catalog texts with a size are getters so they follow a change. Never write a unit into a text: pass a formatted value as a placeholder. Snapping and sliders keep their metric steps. Tests that type bare numbers set `homescape-units` first, since a US browser reads them as feet.
