# Importing a floor plan

Homescape can turn a picture of your floor plan into rooms, walls, doors and windows. It suggests a result, you correct
it, and nothing is added to your home until you generate it.

Everything happens in your browser. The file is not uploaded anywhere.

This feature is in **beta**. It works best on clear plans and still has gaps (see the end of step 4). Always check the
result before you generate it.

## What you need

- **A floor plan seen straight from above.** Scans and exports with clear walls work best. 3D pictures of a home, blurry
  plans and diagonal or curved walls need many corrections: rooms are always generated at right angles.
- **At least 1000 pixels of width for each floor.** If one sheet shows several floors, import it once for each floor and
  crop it.
- **One length you know**, such as a labeled wall. One in each direction is better.

| File | Good to know |
| --- | --- |
| PNG, JPEG, WebP | Up to 30 MB and 64 megapixels. Animated WebP files do not open. |
| AVIF | The same limits. Needs a current browser. Animations do not open. |
| PDF | Up to 50 MB. With several pages, you choose one. Remove a password first. |
| SVG | Up to 10 MB. Drawn on white, so white lines without a background do not show. Filters, linked pictures and text in embedded web pages (`foreignObject`) are left out: if something is missing, save the file as PNG or PDF. |
| HEIC (iPhone photos) | See below. |
| `.homescape.json` | A floor plan project that you saved before. |

**HEIC photos:** on an iPhone or iPad, choose the photo with **Choose File**. Safari normally turns it into a JPEG by
itself. On a computer, drop the HEIC file into the window: it opens if the browser can read HEIC, as Safari does. Most
other browsers cannot, and Homescape then says so. Save the photo as JPEG or PNG and use that. On Windows, the Photos app
can do this (**Save as**) if it can open the photo. To take photos as JPEG from the start, choose **Settings > Camera >
Formats > Most Compatible** on the iPhone.

**Scanned and plotted sheets in a PDF:** large sheets open. A picture in a PDF page may have up to 160 megapixels, which
covers a 36 x 24 inch sheet scanned at 400 dpi (138 megapixels). This limit is higher than the 64 megapixels of an image
file, because the page is made smaller while it is opened. Such a sheet takes a few seconds, and the page choice draws its pages one after the other. The page is
brought down to the size Homescape works with, so cropping matters most here: in step 1, crop to the plan itself and
leave out the title block, schedules and details around it. If a sheet is larger still, Homescape says that its picture
is too large to open. This also happens when the picture is only a small part of the page, such as a logo, because the
page would otherwise open without it. Save that page as an image at 150 to 200 dpi and use the image instead.

## Start

1. Open **Edit** and go to the floor you want to fill. Click an empty place, so nothing is selected.
2. Find **Reference floor plan** in the panel on the right. On a phone, open the panel first.
3. Choose a file. You can also paste an image, or drop a file anywhere in the window.

On a floor without a plan, **Try it with a sample plan** shows how it all works. A floor plan can only be generated into
an empty floor, so your rooms are safe. If the floor already has something on it, choose **Use a new floor**.

## 1. Image

Crop the picture to one floor and turn it upright, with the walls level. Keep a labeled length in view. Use **Mirror left
to right** if your home is built the other way around.

For a photo taken at an angle, choose **Angled photo** and drag the four points to the corners of the plan or its sheet.
The proportions are then an estimate, so measure one length in each direction in the next step. A curled or folded sheet
stays distorted.

The uploaded picture is kept, so you can always go back to all of it.

## 2. Scale

The scale decides room sizes and what counts as a wall, a door or a window. **A wrong scale is a common reason for poor
results.**

1. Choose **Calibrate scale** and draw a line along the longest labeled length.
2. Type its length. `3.81 m`, `381 cm`, `12' 6"` and `12.5 ft` all work.
3. Add a second line in the other direction. Homescape then tells you when the lengths do not agree, or when the picture
   is stretched, which it can correct.

Measure between the same wall faces as the plan does. Mixing inside faces and wall centers changes a room by 10 to 20 cm
(4 to 8 in). You can choose meters or feet here or in the language menu.

## 3. Detect

Choose **Compare plan types**. Homescape tries several ways to read the plan and shows the best results for you to
choose from. **Detect rooms** runs the selected type again.

| If | Try |
| --- | --- |
| Walls are missing, or there are too many | The **Walls** setting, or another plan type |
| Rooms run into each other, or are cut apart | **Gaps in walls** |
| Furniture is taken for walls | **Ignore furniture** |
| The walls are gray or colored | **Pick wall color from the plan** |
| A room is missing | Click that place on the plan. Homescape shows the gap and offers to close it. |

Detecting again keeps your corrections, names and room types.

### Correct the plan

Choose a tool in the plan view and draw over the plan:

| Tool | Key | Use it for |
| --- | --- | --- |
| Select | V | Choosing a room, or asking why a place is not a room |
| Wall | W | A missing wall |
| Door, Window | D, N | A missing door or window |
| Wall opening | G | A passage without a door |
| Virtual boundary | B | Dividing an open space into two rooms without a wall |
| Outdoor boundary | O | The edge of a patio, garden or lawn. Draw it all the way around. |
| Erase | E | Anything that should not be there |

Ctrl+Z (Cmd+Z on a Mac) undoes a change. To move the view, use the wheel to zoom and hold Space while you drag, or use
two fingers. Without a mouse, focus the plan, move with the arrow keys (faster with Shift) and press Enter.

## 4. Review

**Things to check** lists unclear rooms, openings that did not fit, places that were left out and rooms without a name.
Choose one to see it on the plan.

- **Rooms:** name them, choose their type (such as garage, balcony or garden), and merge or exclude them. With a live
  Home Assistant connection, a room is linked to its area when the match is clear. You can change that. Nothing is
  changed in Home Assistant.
- **Doors and windows:** turn them on here to place them automatically. Many plans show which way a door opens, and
  Homescape uses that where it is clear. Check it, since it can be read wrongly, and a door may have to open the other
  way to fit.
- **Preview 3D floor plan** shows the result on top of your picture. Select a door there to change its type, width, hinge
  or direction.
- **Stairs** found on the plan are only suggested. Choose **Add to the floor** to use them. The arrow points up: use
  **Turn around** if it is the wrong way. They are always straight stairs of 1 x 3.2 m (3.3 x 10.5 ft). Stairs with a
  landing and steps outside are not suggested. Toilets, sinks and other fixtures are not found yet.

**Generate 3D floor plan** adds everything as normal rooms and items. One undo takes it all back, and you can change
everything in 3D as usual.

## Saving your work

Your work is saved in this browser as a draft for this home and floor, with the picture. It is there again after a
reload, but undo steps are not.

- **Drafts are not synced** and are not part of Home Assistant backups. The rooms you generate are part of your normal
  plan, which is (see [where your data lives](home-assistant.md#where-your-data-lives)).
- **Browsers can delete drafts**, for example when storage is low. **Save project file** makes a copy that you can open
  again here or in another browser. It contains the picture, so share it only with people who may see your floor plan.
- **On a shared browser**, anyone who uses Homescape at the same address may be able to see your drafts, also when they
  sign in to Home Assistant as someone else. When you are done, choose **Remove reference**, then delete its copy under
  **Other saved drafts**.
- Before a floor plan is replaced or removed, Homescape normally keeps a copy under **Other saved drafts**. It asks first
  if it cannot keep one when you remove a floor plan, and replaces nothing without one. The newest five of these copies
  stay.

## Files from other people

Homescape checks every file before it opens it. Scripts in PDF and SVG files do not run, and nothing in a file is loaded
from another server. Very large or unusual files are refused with a reason, but no check can catch everything. If the
page ever stops responding, close the tab. A file that did not open has replaced nothing.

For how all of this works inside, see [floor-plan-workspace.md](floor-plan-workspace.md).
