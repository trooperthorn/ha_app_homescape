// Coordinate regression checks for the 2D workspace. `npm run dev` must be running first.
import { chromium } from 'playwright'
import { drawSample, sampleAccuracy, SAMPLE_STYLES } from './floor-plan-samples.mjs'
import { drawRandomPlan, scorePlan } from './floor-plan-set.mjs'
import { avifImage, claiming, heicImage, heifBox, hostileSvg, svgFile, svgWalls } from './floor-plan-images.mjs'
import { hostilePdf, hugePicturePdf, japanesePdf, largeScanPdf, lockedPdf, makePdf, planPage, scannedPdf } from './floor-plan-pdf.mjs'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'
let failures = 0
const report = (condition, name) => {
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}`)
  if (!condition) failures += 1
}
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
// A slow computer, such as a shared CI runner, needs more than Playwright's 30 s for some steps
const SLOW = 120_000
const newContext = browser.newContext.bind(browser)
browser.newContext = async (options) => {
  const context = await newContext(options)
  context.setDefaultTimeout(SLOW)
  return context
}
// English texts: the checks read messages, and the browser would follow this computer's language
const page = await browser.newPage({ locale: 'en-US' })
page.setDefaultTimeout(SLOW)
await page.goto(BASE)
// Before the long checks in this page, which keep it too busy to start
await page.waitForSelector('body[data-ready="1"]')

const results = await page.evaluate(async ({ styles, drawSource, accuracySource, randomSource, scoreSource }) => {
  // The labels of the drawn plans use the app's font, the same on every platform
  await document.fonts.load('22px "Plus Jakarta Sans Variable"')
  const drawSample = new Function(`return ${drawSource}`)()
  const sampleAccuracy = new Function(`return ${accuracySource}`)()
  const m = await import('/src/model/floorPlanCoordinates.ts')
  const importer = await import('/src/model/floorPlanImport.ts')
  const review = await import('/src/model/floorPlanReview.ts')
  const detection = await import('/src/model/floorPlanDetection.ts')
  const editor = await import('/src/model/floorPlanEditor.ts')
  const referencePlan = await import('/src/model/referencePlan.ts')
  const calibration = await import('/src/model/floorPlanCalibration.ts')
  const projection = await import('/src/model/floorPlanProjection.ts')
  const polarity = await import('/src/model/floorPlanPolarity.ts')
  const auto = await import('/src/model/floorPlanAuto.ts')
  const cleanup = await import('/src/model/floorPlanCleanup.ts')
  const planGaps = await import('/src/model/floorPlanGaps.ts')
  const strokeModel = await import('/src/model/floorPlanStrokes.ts')
  const userErrors = await import('/src/model/userError.ts')
  const detector = await import('/src/model/floorPlanDetector.ts')
  const imageModel = await import('/src/model/floorPlanImage.ts')
  const regions = await import('/src/model/floorPlanRegions.ts')
  const guide = await import('/src/model/floorPlanGuide.ts')
  const planAreas = await import('/src/model/floorPlanAreas.ts')
  const planLines = await import('/src/model/floorPlanLines.ts')
  const planSample = await import('/src/model/floorPlanSample.ts')
  const planOutlines = await import('/src/model/floorPlanOutlines.ts')
  const planDoors = await import('/src/model/floorPlanDoors.ts')
  const planStairs = await import('/src/model/floorPlanStairs.ts')
  const planSuggestions = await import('/src/model/floorPlanSuggestions.ts')
  const wallColors = await import('/src/model/floorPlanWallColor.ts')
  const geometryModel = await import('/src/model/geometry.ts')
  const rulesModel = await import('/src/model/rules.ts')
  const projects = await import('/src/model/floorPlanProject.ts')
  const near = (a, b, epsilon = 1e-9) => Math.abs(a - b) <= epsilon
  const checks = []
  const check = (condition, name) => checks.push({ condition, name })
  for (const rotation of [0, 90, 180, 270]) {
    const plan = { width: 12, aspect: 1.5, x: 4, z: -3, rotation }
    const center = m.imageToWorld(plan, { x: 0.5, y: 0.5 })
    check(near(center.x, plan.x) && near(center.z, plan.z), `${rotation} degrees: image center maps to world center`)
    for (const point of [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 0.23, y: 0.81 }]) {
      const roundTrip = m.worldToImage(plan, m.imageToWorld(plan, point))
      check(near(roundTrip.x, point.x) && near(roundTrip.y, point.y), `${rotation} degrees: image/world transform round trips ${point.x},${point.y}`)
    }
  }
  const image = { width: 1000, height: 625 }
  const fit = m.fitFloorPlan({ width: 800, height: 600 }, image, 20)
  check(fit.x >= 19.999 && fit.y >= 19.999 && fit.x + image.width * fit.scale <= 780.001 && fit.y + image.height * fit.scale <= 580.001, 'fit-to-view contains the full image')
  const cursor = { x: 317, y: 244 }
  const before = m.viewportToImage(cursor, fit, image)
  const zoomed = m.zoomFloorPlanAt(fit, cursor, fit.scale * 2.4)
  const after = m.viewportToImage(cursor, zoomed, image)
  check(near(before.x, after.x) && near(before.y, after.y), 'cursor-centered zoom preserves the image point under the cursor')
  const panned = { ...zoomed, x: zoomed.x + 123, y: zoomed.y - 47 }
  const source = { x: 0.37, y: 0.62 }
  const screen = m.imageToViewport(source, panned, image)
  const inverse = m.viewportToImage(screen, panned, image)
  check(near(source.x, inverse.x) && near(source.y, inverse.y), 'viewport pan/zoom transforms round trip')
  const rooms = [
    { id: 'corner', name: 'Corner', x: 0, z: 0, w: 2, d: 2, floor: 'wood' },
    { id: 'east', name: 'East', x: 2, z: 0, w: 2, d: 2, floor: 'wood' },
    { id: 'south', name: 'South', x: 0, z: 2, w: 2, d: 2, floor: 'wood' },
  ]
  const clusteredDoors = [
    { id: 'east-door', kind: 'door', x: 1.79, z: 1, rot: -Math.PI / 2, swing: 'in' },
    { id: 'south-door', kind: 'door', x: 1, z: 1.79, rot: Math.PI, swing: 'in' },
  ]
  const fittedDoors = importer.fitDoorSwingCombination(rooms, [], clusteredDoors)
  check(Boolean(fittedDoors?.length === 2 && fittedDoors.some((door) => door.swing === 'out')), 'clustered doors search in/out swing combinations instead of rejecting the later door')
  if (fittedDoors) {
    const preview = { rooms, items: fittedDoors, skippedOpenings: 0 }
    const edited = review.updateGeneratedDoor(preview, fittedDoors[0].id, { hinge: 'right' })
    check(edited.ok && edited.preview.items.find((item) => item.id === fittedDoors[0].id)?.hinge === 'right', 'generated door properties update immutably through native validation')
    const invalid = review.updateGeneratedDoor(preview, fittedDoors[0].id, { len: 9 })
    check(!invalid.ok && preview.items[0].len == null, 'invalid generated door width is rejected without mutating the preview')
    check(!review.validateFloorPlanImport(preview).some((issue) => issue.severity === 'error'), 'valid generated doors pass the readiness validator')
  }
  const overlapPreview = { rooms: [...rooms, { ...rooms[0], id: 'overlap' }], items: [], skippedOpenings: 0 }
  check(review.validateFloorPlanImport(overlapPreview).some((issue) => issue.code === 'room-overlap' && issue.severity === 'error'), 'readiness validator blocks overlapping generated rooms')
  const shortWallPreview = { rooms: [{ id: 'small-a', name: 'A', x: 0, z: 0, w: 1, d: 1, floor: 'wood' }, { id: 'small-b', name: 'B', x: 1, z: 0, w: 1, d: 1, floor: 'wood' }], items: [], skippedOpenings: 0 }
  check(review.validateFloorPlanImport(shortWallPreview).some((issue) => issue.code === 'short-shared-wall'), 'readiness warns when a shared wall is shorter than a standard indoor door wall')
  const outdoorCanvas = document.createElement('canvas')
  outdoorCanvas.width = 800
  outdoorCanvas.height = 600
  const outdoorContext = outdoorCanvas.getContext('2d')
  outdoorContext.fillStyle = '#fff'
  outdoorContext.fillRect(0, 0, outdoorCanvas.width, outdoorCanvas.height)
  const outdoorPlan = { image: outdoorCanvas, width: 10, aspect: 4 / 3, x: 0, z: 0, rotation: 0 }
  const outdoorEdits = [
    { tool: 'outdoor', from: { x: .2, y: .2 }, to: { x: .6, y: .2 }, thicknessM: .15 },
    { tool: 'outdoor', from: { x: .6, y: .2 }, to: { x: .6, y: .6 }, thicknessM: .15 },
    { tool: 'outdoor', from: { x: .6, y: .6 }, to: { x: .2, y: .6 }, thicknessM: .15 },
    { tool: 'outdoor', from: { x: .2, y: .6 }, to: { x: .2, y: .2 }, thicknessM: .15 },
  ]
  const outdoorDetection = detection.detectFloorPlan(outdoorPlan, detection.DETECTION_PRESETS.simple, outdoorEdits)
  check(outdoorDetection.rooms.some((room) => room.spaceType === 'patio'), 'closed outdoor boundaries create a roofless patio-classified region')

  // Guards: a zero or broken size never produces Infinity or NaN
  check(Number.isFinite(m.referenceDepth({ width: 10, aspect: 0 })) && Number.isFinite(m.fitFloorPlan({ width: 800, height: 600 }, { width: 0, height: 0 }).scale), 'zero aspect and zero image sizes stay finite')
  check(Number.isFinite(m.zoomFloorPlanAt({ x: 0, y: 0, scale: 0 }, { x: 10, y: 10 }, 2).x), 'zooming from a zero scale stays finite')

  // Image header sizes are read without decoding, so oversized images can be refused up front
  const headerCanvas = document.createElement('canvas')
  headerCanvas.width = 321
  headerCanvas.height = 123
  const bytesOf = async (type) => new Uint8Array(await (await new Promise((resolve) => headerCanvas.toBlob(resolve, type, .8))).arrayBuffer())
  const png = referencePlan.imageHeaderSize(await bytesOf('image/png')), jpeg = referencePlan.imageHeaderSize(await bytesOf('image/jpeg'))
  check(png?.width === 321 && png?.height === 123 && jpeg?.width === 321 && jpeg?.height === 123, 'PNG and JPEG pixel sizes are read from the file header')
  check(referencePlan.imageHeaderSize(new Uint8Array([1, 2, 3, 4])) === null, 'unknown files have no header size')
  // WebP: lossy, lossless, and with a separate header for the whole image (built by hand, since browsers rarely write one)
  const webpOf = async (quality) => new Uint8Array(await (await new Promise((resolve) => headerCanvas.toBlob(resolve, 'image/webp', quality))).arrayBuffer())
  const lossyContext = headerCanvas.getContext('2d')
  lossyContext.fillStyle = '#fff'
  lossyContext.fillRect(0, 0, 321, 123)
  const lossy = await webpOf(.8), lossless = await webpOf(1)
  const is321 = (size) => size?.width === 321 && size?.height === 123
  check(is321(referencePlan.imageHeaderSize(lossy)) && is321(referencePlan.imageHeaderSize(lossless)), 'WebP pixel sizes are read from the file header')
  /** A WebP with a VP8X chunk that claims a size, before the chunks of `image` */
  const extended = (image, flags, w, h) => {
    const chunk = [86, 80, 56, 88, 10, 0, 0, 0, flags, 0, 0, 0, ...[w - 1, h - 1].flatMap((n) => [n & 255, (n >> 8) & 255, n >> 16])]
    const start = [...image].findIndex((_, i) => i >= 12 && ['VP8 ', 'VP8L'].includes(String.fromCharCode(...image.slice(i, i + 4))))
    return new Uint8Array([...image.slice(0, 12), ...chunk, ...image.slice(start)])
  }
  const hidden = referencePlan.imageHeaderSize(extended(lossless, 0, 10, 10)), claimed = referencePlan.imageHeaderSize(extended(lossy, 0, 16000, 9000))
  check(is321(hidden) && claimed?.width === 16000 && claimed?.height === 9000, 'the larger of the two sizes in a WebP file counts')
  const cut = Array.from({ length: 40 }, (_, n) => referencePlan.imageHeaderSize(lossy.slice(0, n)))
  check(referencePlan.imageHeaderSize(extended(lossy, 2, 321, 123)) === null && cut.slice(0, 30).every((size) => size === null), 'animated and cut off WebP files are refused')
  const webpPlan = await referencePlan.decodeReference(new Blob([lossy], { type: 'image/webp' }))
  const tooLarge = await referencePlan.decodeReference(new Blob([extended(lossy, 0, 16000, 9000)], { type: 'image/webp' })).then(() => '', (error) => error.message)
  check(webpPlan.canvas.width === 321 && webpPlan.canvas.height === 123 && tooLarge.includes("too large"), 'WebP images open, and oversized ones are refused before they are decoded')

  // Outdoor names in several languages; ASCII word edges would miss accented words
  const spaces = [['Jardín', 'garden'], ['Bahçe', 'garden'], ['Back balcony', 'balcony'], ['Balkon', 'balcony'], ['Tiefgarage', 'indoor'], ['Double garage', 'garage'], ['Гараж', 'garage'], ['Terraza', 'patio'], ['Rasen', 'lawn'], ['Living room', 'indoor'], ['Gardener office', 'indoor']]
  check(spaces.every(([name, type]) => detection.inferredSpaceType(name) === type), 'outdoor spaces are recognized from names in several languages')

  // Recalibration keeps corrections and only rescales metres
  const scaled = editor.rescaleDetectedRooms([{ id: 1, widthM: 2, depthM: 3, area: 6 }], { width: 10, aspect: 1 }, { width: 20, aspect: 1 })
  check(scaled[0].widthM === 4 && scaled[0].depthM === 6 && scaled[0].area === 24, 'recalibration rescales detected room sizes')
  const reshaped = editor.rescaleDetectedRooms([{ id: 1, widthM: 2, depthM: 3, area: 6 }], { width: 10, aspect: 1 }, { width: 10, aspect: .5 })
  check(reshaped[0].widthM === 2 && reshaped[0].depthM === 6 && reshaped[0].area === 12, 'correcting a stretched image rescales only the depth of detected rooms')
  const room = { id: 1, widthM: 2, depthM: 3, area: 6 }, edit = { tool: 'wall', from: { x: 0, y: 0 }, to: { x: 1, y: 0 }, thicknessM: .2 }
  const session = { ...editor.createFloorPlanEditorSession(), rooms: [room], edits: [edit], history: [{ rooms: [room], excluded: [], edits: [edit], wallMask: '', roomEdits: false, detectedScale: null }] }
  const moved = editor.rescaleSession(session, { width: 10, aspect: 1 }, { width: 20, aspect: 1 })
  check(near(moved.edits[0].thicknessM, .4) && near(moved.history[0].edits[0].thicknessM, .4) && moved.history[0].rooms[0].widthM === 4 && edit.thicknessM === .2, 'recalibration keeps painted strokes the same thickness on the image, undo steps included')

  // Scale from several lines, on an image twice as wide as it is high
  const scaleCanvas = document.createElement('canvas')
  scaleCanvas.width = 1000
  scaleCanvas.height = 500
  const scalePlan = { image: scaleCanvas, aspect: 2 }
  let lineId = 0
  const line = (x1, y1, x2, y2, distance) => ({ id: String(lineId++), a: { x: x1, y: y1 }, b: { x: x2, y: y2 }, distance })
  const solve = (...lines) => calibration.calibrate(scalePlan, lines)
  const single = solve(line(.1, .5, .9, .5, 8))
  check(single.ok && single.fit.width === 10 && single.fit.quality === 'single', 'one line sets the scale and is reported as unchecked')
  const pair = solve(line(.1, .5, .9, .5, 8), line(.5, 0, .5, 1, 5))
  check(pair.ok && pair.fit.width === 10 && pair.fit.quality === 'good' && pair.fit.maxError < 1e-9 && !pair.fit.stretch, 'matching horizontal and vertical lines agree on a wide image')
  const diagonal = solve(line(0, 0, 1, 1, Math.hypot(10, 5)))
  check(diagonal.ok && diagonal.fit.width === 10, 'diagonal lines use the image proportions')
  const weighted = solve(line(0, .2, 1, .2, 10), line(0, .4, .1, .4, 1.1))
  check(weighted.ok && Math.abs(weighted.fit.width - 10) < .02 && Math.abs(weighted.fit.errors[0]) < Math.abs(weighted.fit.errors[1]), 'longer lines weigh more')
  const typo = solve(line(0, .2, .8, .2, 8), line(0, .4, .7, .4, 7), line(0, .6, .6, .6, 9))
  check(typo.ok && typo.fit.quality === 'bad' && typo.fit.suspect === 2 && !typo.fit.stretch, 'one wrong length among three is pointed out')
  const stretched = solve(line(0, .2, .8, .2, 8), line(.5, 0, .5, 1, 5.5))
  check(stretched.ok && stretched.fit.stretch && near(stretched.fit.stretch.width, 10) && near(stretched.fit.stretch.aspect, 2 / 1.1, 1e-6) && stretched.fit.suspect === null, 'a stretched image is recognized with its real proportions')
  const fixedImage = calibration.reshapeImage(scaleCanvas, stretched.fit.stretch.aspect)
  const afterFix = calibration.calibrate({ image: fixedImage, aspect: stretched.fit.stretch.aspect }, [line(0, .2, .8, .2, 8), line(.5, 0, .5, 1, 5.5)])
  check(fixedImage.width === 1000 && fixedImage.height === 550 && afterFix.ok && afterFix.fit.maxError < 1e-6 && !afterFix.fit.stretch, 'the corrected image makes the same lines agree')
  const tall = calibration.reshapeImage(scaleCanvas, .25)
  check(Math.max(tall.width, tall.height) <= referencePlan.MAX_TEXTURE_SIZE, 'a corrected image stays within the texture limit')
  const unlikely = solve(line(0, .2, .8, .2, 8), line(.5, 0, .5, 1, 9))
  check(unlikely.ok && !unlikely.fit.stretch && unlikely.fit.quality === 'bad', 'an extreme difference is a wrong length, not a stretched image')
  const problems = [solve(), solve(line(.5, .5, .502, .5, 1)), solve(line(0, 0, 1, 0, null)), solve(line(0, 0, 1, 0, 8), line(0, 0, 1, 0, NaN)), solve(line(0, 0, .01, 0, 50)), solve(line(0, 0, 1, 0, .1))].map((entry) => entry.ok ? 'ok' : entry.problem.code)
  check(problems.join() === 'no-lines,too-short,no-distance,no-distance,out-of-range,out-of-range', `every reason for not applying a scale is reported ${problems}`)
  const from = { x: .2, y: .2 }
  const soft = calibration.straighten(scalePlan, from, { x: .8, y: .22 }, false), free = calibration.straighten(scalePlan, from, { x: .8, y: .5 }, false), forced = calibration.straighten(scalePlan, from, { x: .8, y: .5 }, true)
  check(soft.y === .2 && free.y === .5 && forced.y === .2, 'nearly straight lines straighten, diagonal ones only with Shift')

  // Cropping, turning and straightening
  const close = (a, b) => near(a.x, b.x, 1e-6) && near(a.y, b.y, 1e-6)
  const whole = { x: 0, y: 0, w: 1, h: 1 }
  const quarter = imageModel.adjustmentMatrix(2, { turns: 1, angle: 0, crop: whole })
  check(close(projection.project(quarter, { x: 1, y: 0 }), { x: 0, y: 0 }) && close(projection.project(quarter, { x: 0, y: 0 }), { x: 0, y: 1 }), 'a quarter turn moves the top left corner to the top right')
  const cropped = imageModel.adjustmentMatrix(2, { turns: 0, angle: 0, crop: { x: .25, y: .5, w: .5, h: .5 } })
  check(close(projection.project(cropped, { x: 0, y: 0 }), { x: .25, y: .5 }) && close(projection.project(cropped, { x: 1, y: 1 }), { x: .75, y: 1 }), 'a crop maps its corners to the right part of the image')
  const tilted = imageModel.adjustmentMatrix(1.6, { turns: 3, angle: 7.5, crop: { x: .1, y: .2, w: .6, h: .7 } })
  const backAndForth = projection.project(projection.invert(tilted), projection.project(tilted, { x: .3, y: .8 }))
  check(close(backAndForth, { x: .3, y: .8 }) && projection.invert([0, 0, 0, 0, 0, 0, 0, 0, 1]) === null, 'image changes can be undone exactly, and impossible ones are refused')
  let turnedCrop = { x: .1, y: .2, w: .3, h: .4 }
  for (let i = 0; i < 4; i++) turnedCrop = imageModel.turnCrop(turnedCrop)
  check(near(turnedCrop.x, .1, 1e-9) && near(turnedCrop.y, .2, 1e-9) && near(turnedCrop.w, .3, 1e-9), 'four quarter turns bring a crop back')
  const paint = document.createElement('canvas')
  paint.width = 200; paint.height = 100
  const paintContext = paint.getContext('2d')
  paintContext.fillStyle = '#fff'; paintContext.fillRect(0, 0, 200, 100)
  paintContext.fillStyle = '#f00'; paintContext.fillRect(0, 0, 40, 40)
  const upright = imageModel.renderImage(paint, quarter, 100, 200)
  const pixel = (canvas, x, y) => [...canvas.getContext('2d').getImageData(x, y, 1, 1).data].slice(0, 3).join()
  check(upright.width === 100 && upright.height === 200 && pixel(upright, 90, 10) === '255,0,0' && pixel(upright, 10, 10) === '255,255,255', 'the turned image is drawn in the same orientation as its coordinates')

  // One floor of a sheet keeps its detail: only the image in use is limited, not the upload
  {
    const sheet = document.createElement('canvas')
    sheet.width = 6000; sheet.height = 2000
    const context = sheet.getContext('2d')
    context.fillStyle = '#fff'; context.fillRect(0, 0, 6000, 2000)
    const loaded = await referencePlan.decodeReference(await new Promise((resolve) => sheet.toBlob(resolve, 'image/png')))
    const working = referencePlan.workingImage(loaded.canvas)
    const again = await referencePlan.decodeReference(await projects.sourceBlob(loaded.canvas))
    const small = document.createElement('canvas')
    small.width = 2048; small.height = 100
    check(loaded.canvas.width === 4096 && Math.max(working.width, working.height) === 2048 && again.canvas.width === loaded.canvas.width && again.canvas.height === loaded.canvas.height && referencePlan.workingImage(small) === small, `large uploads keep more pixels than the image in use, and reopen at the same size (${loaded.canvas.width} × ${loaded.canvas.height}, ${working.width} × ${working.height})`)
  }

  // Mirroring flips what is on screen, whatever the turns, and twice is nothing
  {
    const start = { mirror: false, turns: 1, angle: 7.5, crop: { x: .1, y: .2, w: .5, h: .7 } }
    const flipped = imageModel.mirrored(start)
    const same = [[0, 0], [1, 0], [.3, .8]].every(([x, y]) => {
      const before = projection.project(imageModel.adjustmentMatrix(1.6, start), { x, y }), after = projection.project(imageModel.adjustmentMatrix(1.6, flipped), { x: 1 - x, y })
      return near(before.x, after.x, 1e-9) && near(before.y, after.y, 1e-9)
    })
    const twice = imageModel.mirrored(flipped)
    check(same && imageModel.isAdjusted(imageModel.mirrored(imageModel.NO_ADJUSTMENT)) && !imageModel.isAdjusted(imageModel.mirrored(imageModel.mirrored(imageModel.NO_ADJUSTMENT))) && !twice.mirror && twice.turns === 1 && twice.angle === 7.5 && near(twice.crop.x, .1), 'mirroring flips a turned, straightened and cropped image as it is shown')
    const mirrorMap = imageModel.adjustmentMatrix(2, imageModel.mirrored(imageModel.NO_ADJUSTMENT))
    const flippedPaint = imageModel.renderImage(paint, mirrorMap, 200, 100)
    const room = regions.remapRooms([{ id: 4, name: 'Den', x: .1, y: .2, width: .2, height: .3, widthM: 2, depthM: 1.5, area: 3, confidence: 1, labelX: .2, labelY: .35, regionPath: 'M100 200h200v300h-200Z' }], mirrorMap, { width: 10, aspect: 2 })[0]
    check(pixel(flippedPaint, 190, 10) === '255,0,0' && pixel(flippedPaint, 10, 10) === '255,255,255' && near(room.x, .7, .002) && near(room.y, .2, .002) && near(room.width, .2, .002) && room.name === 'Den', 'a mirrored image and its rooms are on the other side, with their names')
  }

  // The sample plan: every room, door and window, with both kinds of units
  for (const units of ['metric', 'imperial']) {
    const file = await planSample.samplePlanFile(units)
    const { canvas, aspect } = await referencePlan.decodeReference(file)
    // Its margins are 1.5 m on each side
    const plan = { image: canvas, width: planSample.SAMPLE_SIZE.w + 3, aspect, x: 0, z: 0, rotation: 0 }
    const input = detection.readDetectionInput(plan)
    const results = Object.entries(detection.DETECTION_PRESETS).map(([preset, options]) => {
      const result = detection.detectPixels(input, options)
      return { preset, result, measures: auto.measureDetection(result) }
    })
    const { result } = auto.rankDetections(results)[0]
    const made = importer.buildFloorPlanImport(plan, result.rooms, new ImageData(result.mask, result.width, result.height), { doors: true, windows: true, adaptiveDoorWidths: true })
    const count = (kind) => made.items.filter((item) => item.kind === kind).length
    check(file.type === 'image/png' && made.rooms.length === 6 && count('door') === 6 && count('window') === 4, `the sample plan is detected completely in ${units} units (${made.rooms.length} rooms, ${count('door')} doors, ${count('window')} windows)`)
  }

  // Room edits survive a new detection
  const box = (id, x, y, w, h, more = {}) => ({ id, x: x / 1000, y: y / 1000, width: w / 1000, height: h / 1000, widthM: w / 100, depthM: h / 100, area: w * h / 10000, confidence: 1, labelX: (x + w / 2) / 1000, labelY: (y + h / 2) / 1000, regionPath: `M${x} ${y}h${w}v${h}h${-w}Z`, ...more })
  const earlier = [box(5, 0, 0, 400, 400, { name: 'Kitchen' }), box(7, 400, 0, 400, 400, { name: 'Terrace', spaceType: 'patio', typeSet: true }), box(8, 0, 400, 400, 400)]
  const shifted = regions.carryRoomEdits(earlier, [box(1, 400, 400, 400, 400)], [box(1, 10, 0, 390, 400), box(2, 400, 10, 400, 390), box(3, 0, 400, 400, 390), box(4, 410, 400, 390, 400)])
  const named = (name) => shifted.rooms.find((entry) => entry.name === name)
  check(shifted.rooms.length === 3 && named('Kitchen')?.id === 5 && named('Terrace')?.spaceType === 'patio' && shifted.rooms.some((entry) => entry.id === 8) && shifted.excluded.length === 1 && !shifted.lost.length && !shifted.rooms.some((entry) => entry.unclear), 'names, types, numbers and exclusions are carried to a slightly different detection')
  const split = regions.carryRoomEdits([box(1, 0, 0, 800, 400, { name: 'Living' })], [], [box(1, 0, 0, 500, 400), box(2, 510, 0, 290, 400)])
  check(split.rooms.length === 2 && split.rooms[0].name === 'Living' && split.rooms[0].id === 1 && !split.rooms[1].name && split.rooms[1].id === 2, 'a wall through a room leaves the name on its larger part')
  const joined = regions.carryRoomEdits([box(1, 0, 0, 500, 400, { name: 'Hall' }), box(2, 500, 0, 300, 400, { name: 'Office' })], [], [box(1, 0, 0, 800, 400)])
  check(joined.rooms.length === 1 && joined.rooms[0].name === 'Hall' && joined.rooms[0].unclear && joined.lost.join() === 'Office', 'removing a wall between two named rooms asks to check and reports the lost name')
  const merged = detection.mergeDetectedRooms(box(1, 0, 0, 400, 400), box(2, 400, 0, 400, 400, { name: 'Suite' }))
  check(merged.name === 'Suite' && merged.pieceRuns.join() === '1,1' && regions.roomPieces(merged).length === 2, 'merging keeps the only name and both pieces')
  const keptMerge = regions.carryRoomEdits([merged], [], [box(1, 0, 0, 395, 400), box(2, 405, 0, 395, 400)])
  check(keptMerge.rooms.length === 1 && keptMerge.rooms[0].name === 'Suite' && !keptMerge.rooms[0].unclear, 'merged rooms stay merged')
  const splitMerge = regions.carryRoomEdits([merged], [], [box(1, 0, 0, 250, 400), box(2, 255, 0, 145, 400), box(3, 400, 0, 400, 400)])
  check(splitMerge.rooms.length === 2 && splitMerge.rooms.filter((entry) => entry.name === 'Suite').length === 1, 'a wall drawn inside a merged room still splits it')
  const gone = regions.carryRoomEdits([box(1, 0, 0, 200, 200, { name: 'Closet' })], [], [box(1, 600, 600, 300, 300)])
  check(gone.lost.join() === 'Closet' && gone.rooms.length === 1 && !gone.rooms[0].name && gone.rooms[0].id === 2, 'a name never jumps to an unrelated region')
  const guessed = regions.carryRoomEdits([box(1, 0, 0, 200, 400, { name: 'Bath' })], [], [box(1, 0, 0, 600, 400)])
  check(guessed.rooms[0].name === 'Bath' && guessed.rooms[0].unclear, 'a carried name is marked when its region changed a lot')

  // Types that come from names, and chosen areas
  {
    const typed = regions.carryRoomEdits([box(1, 0, 0, 800, 400, { name: 'Garden', areaId: null })], [], [box(1, 0, 0, 500, 400), box(2, 510, 0, 290, 400)])
    check(typed.rooms[0].areaId === null && typed.rooms.every((entry) => detection.spaceOf(entry) === 'garden'), 'a wall through a garden leaves two gardens, and the chosen area stays with the name')
    check(detection.mergeDetectedRooms(box(1, 0, 0, 9, 9), box(2, 9, 0, 9, 9, { areaId: 'den' })).areaId === 'den' && detection.mergeDetectedRooms(box(1, 0, 0, 9, 9, { areaId: null }), box(2, 9, 0, 9, 9, { areaId: 'den' })).areaId === null, 'a merged room keeps the area that was chosen')
    const areas = [['living_room', 'Living Room'], ['kueche', 'Küche'], ['bed_1', 'Bedroom 1'], ['bath', 'Bathroom'], ['attic', 'Attic']].map(([area_id, name]) => ({ area_id, name }))
    const link = (rooms, taken = [], suggest = true) => [...planAreas.linkAreas(rooms.map(([name, areaId], index) => box(index + 1, 0, 0, 9, 9, { name, areaId })), areas, new Set(taken), suggest)].map(([id, entry]) => `${id}:${entry.areaId}:${entry.suggested}`).sort().join()
    check(link([['living-room'], ['Kitchen'], ['Bedroom 2'], ['bedroom 1'], [undefined]]) === '1:living_room:true,2:kueche:true,4:bed_1:true', 'rooms are linked to areas by name, a kitchen also in another language, and similar names are not')
    check(link([['Bathroom'], ['Bathroom'], ['Kitchen 1'], ['Kitchen 2']]) === '' && link([['Attic'], ['Living room']], ['attic', 'living_room']) === '', 'nothing is suggested when several rooms fit, or when the area has a room already')
    check(link([['Attic', null], ['Loft', 'attic'], ['Den', 'other_home']]) === '2:attic:false' && link([['Attic']], [], false) === '' && link([['Loft', 'attic']], ['attic'], false) === '1:attic:false', 'choices of the user come first, also none, and unknown areas and the demo link nothing')
  }

  // Regions follow the image
  const moved2 = regions.remapRooms([{ ...merged, id: 3 }], quarter, { width: 5, aspect: .5 })[0]
  check(near(moved2.x, .6, .01) && near(moved2.y, 0, .01) && near(moved2.width, .4, .01) && near(moved2.height, .8, .01) && moved2.pieceRuns.length === 2 && near(moved2.area, .32 * 50, .2) && moved2.name === 'Suite', 'rooms turn with the image and keep their names and pieces')
  check(regions.remapRooms([box(1, 0, 0, 200, 200)], imageModel.adjustmentMatrix(1, { turns: 0, angle: 0, crop: { x: .5, y: .5, w: .5, h: .5 } }), { width: 5, aspect: 1 }).length === 0, 'rooms outside a crop disappear')

  // Painted corrections outside a cropped image keep their direction
  const strokeCanvas = document.createElement('canvas')
  strokeCanvas.width = 400; strokeCanvas.height = 400
  const strokePlan = { image: strokeCanvas, width: 10, aspect: 1 }
  strokeCanvas.getContext('2d').fillStyle = '#fff'
  strokeCanvas.getContext('2d').fillRect(0, 0, 400, 400)
  const strokeMask = await importer.readOpeningMask(detection.detectFloorPlan(strokePlan, detection.DETECTION_PRESETS.simple, [{ tool: 'wall', from: { x: -1, y: -1 }, to: { x: .5, y: .5 }, thicknessM: .3 }]).wallMask)
  const alphaAt = (x, y) => strokeMask.data[(Math.round(y * (strokeMask.height - 1)) * strokeMask.width + Math.round(x * (strokeMask.width - 1))) * 4 + 3]
  check(alphaAt(.25, .25) > 0 && alphaAt(.5, .25) === 0, 'a stroke that starts outside the image keeps its direction')

  // Steps, undo and simple adjustments
  const blank = editor.createFloorPlanEditorSession()
  const scaleNow = { width: 10, aspect: 1 }
  const first = { ...blank, ...guide.withDetection(blank, { rooms: [box(1, 0, 0, 400, 400)], wallMask: 'data:a' }, { edits: [], options: blank.options, scale: scaleNow }) }
  const renamed = { ...first, rooms: [{ ...first.rooms[0], name: 'Den' }], history: guide.remembered(first) }
  const second = { ...renamed, ...guide.withDetection(renamed, { rooms: [box(1, 0, 0, 390, 400)], wallMask: 'data:b' }, { edits: [edit], options: { ...blank.options, threshold: 150 }, scale: scaleNow }) }
  const undone = { ...second, ...guide.undone(second) }
  check(first.history.length === 0 && second.rooms[0].name === 'Den' && second.edits.length === 1 && undone.wallMask === 'data:a' && undone.rooms[0].name === 'Den' && undone.edits.length === 0 && undone.activeOptions.threshold === blank.options.threshold, 'detecting again keeps room edits and is one undo step with its own settings')
  check(guide.outdatedReasons(scaleNow, first).length === 0 && guide.outdatedReasons({ width: 12, aspect: 1 }, first).join() === 'scale' && guide.outdatedReasons(scaleNow, { ...first, options: { ...first.options, threshold: 1 } }).join() === 'settings' && guide.outdatedReasons(scaleNow, { ...first, wallMask: '' }).join() === 'image', 'each reason for an outdated result is told apart')
  {
    const back = { ...undone, ...guide.redone(undone) }
    const none = guide.redone(second) === null && guide.undone({ ...second, history: [] }) === null
    check(back.wallMask === second.wallMask && back.rooms === second.rooms && back.edits === second.edits && back.activeOptions === second.activeOptions && back.history.length === second.history.length && !back.future.length && none, 'redo brings back exactly what undo took away')
    const store = editor.useFloorPlanEditor.getState()
    const read = () => editor.useFloorPlanEditor.getState().sessions['redo-test']
    store.save('redo-test', undone)
    store.save('redo-test', { showWalls: false })
    const kept = read().future.length
    const scaledAgain = editor.rescaleSession(read(), { width: 10, aspect: 1 }, { width: 20, aspect: 1 })
    store.save('redo-test', scaledAgain)
    const rescaled = read().future.length === 1 && near(read().future[0].edits[0].thicknessM, undone.future[0].edits[0].thicknessM * 2)
    store.save('redo-test', { history: guide.remembered(read()) })
    check(kept === 1 && rescaled && read().future.length === 0, 'settings and a new scale keep redo, and a new change ends it')
    store.remove('redo-test')
  }
  check(guide.sameOptions({ ...blank.options }, { ...blank.options, hatchNoiseFilter: false }) && guide.remembered({ ...first, wallMask: '' }).length === 0, 'a switch that is off equals a missing one, and results without a mask are no undo step')
  const tuned = guide.tuneGaps('simple', guide.tuneWalls('simple', detection.DETECTION_PRESETS.simple, 2), -1)
  const read = guide.tuningOf('simple', guide.tuneFurniture(tuned, true))
  check(read.walls === 2 && read.gaps === -1 && read.furniture && tuned.threshold === detection.DETECTION_PRESETS.simple.threshold + 30, 'simple adjustments read back the steps they set')
  const tasks = guide.reviewTasks({ ...first, skipped: [{ x: .5, y: .5 }], rooms: [box(1, 0, 0, 10, 10), box(2, 0, 0, 10, 10, { name: 'A', unclear: true }), box(3, 0, 0, 10, 10, { name: 'B' })] }, { openingDiagnostics: [{ kind: 'door', reason: 'accepted' }, { kind: 'door', reason: 'blocked', imageX: .2, imageY: .3 }] })
  check(tasks.map((task) => task.code).join() === 'unclear,opening,skipped,unnamed', 'the review lists what needs checking, the most important first')

  // Projects: written data opens again, anything else is refused
  const photo = document.createElement('canvas')
  photo.width = 300; photo.height = 200
  photo.getContext('2d').fillStyle = '#0a0'
  photo.getContext('2d').fillRect(0, 0, 300, 200)
  const mask1 = document.createElement('canvas')
  mask1.width = 30; mask1.height = 20
  const projectPlan = {
    id: 'x', image: photo, source: photo, toSource: projection.IDENTITY, revision: 0, name: 'Plan.png', aspect: 1.5, width: 10, scaleSource: 'measured', step: 'review', open: true,
    measurements: [{ id: 'a', a: { x: -.2, y: 0 }, b: { x: 1, y: 0 }, distance: 9 }], scaleDraft: null, imageDraft: { turns: 1, angle: 2, crop: { x: .1, y: .1, w: .9, h: .5 } }, cornerDraft: imageModel.START_CORNERS,
    x: 1, z: 2, rotation: 90, opacity: .5, visible: true,
  }
  const projectSession = { ...first, rooms: [{ ...merged, unclear: true }], excluded: [box(9, 0, 900, 50, 50)], wallMask: mask1.toDataURL('image/png'), edits: [edit], lost: ['Closet'], history: [1, 2] }
  const file = await projects.projectFile(projectPlan, projectSession)
  const reopened = await projects.readProjectFile(file)
  check(reopened.plan.name === 'Plan.png' && reopened.plan.source.width === 300 && reopened.plan.measurements[0].distance === 9 && !reopened.plan.open && reopened.plan.rotation === 90 && reopened.session.rooms[0].name === 'Suite' && reopened.session.rooms[0].pieceRuns.join() === '1,1' && reopened.session.excluded.length === 1 && reopened.session.wallMask === projectSession.wallMask && reopened.session.history.length === 0, 'a project file restores the image, scale and corrections')
  const raw = JSON.parse(await file.text())
  const refusal = async (change) => {
    const copy = structuredClone(raw)
    change(copy)
    return projects.readProjectFile(new Blob([JSON.stringify(copy)])).then(() => 'opened', (error) => error.code ?? `threw ${error.message}`)
  }
  const bad = {
    'another app': (c) => { c.app = 'other' },
    'remote image': (c) => { c.source = 'https://example.com/a.png' },
    'broken image': (c) => { c.source = 'data:image/png;base64,AAAA' },
    'svg image': (c) => { c.source = 'data:image/svg+xml;base64,PHN2Zy8+' },
    'remote mask': (c) => { c.session.wallMask = 'https://example.com/track.png' },
    'huge mask': (c) => { const big = document.createElement('canvas'); big.width = 1100; big.height = 10; c.session.wallMask = big.toDataURL('image/png') },
    'injected path': (c) => { c.session.rooms[0].regionPath += ' M0 0L10 10' },
    'path outside': (c) => { c.session.rooms[0].regionPath = 'M900 0h900v10h-900Z' },
    'path bomb': (c) => { c.session.rooms[0].regionPath = 'M0 0h1000v1000h-1000Z '.repeat(5) },
    'missing number': (c) => { c.plan.width = null },
    'zero width': (c) => { c.plan.width = 0 },
    'flat transform': (c) => { c.plan.toSource = [0, 0, 0, 0, 0, 0, 0, 0, 1] },
    'view behind the horizon': (c) => { c.plan.toSource = [1, 0, 0, 0, 1, 0, -2, 0, 1] },
    'three corners': (c) => { c.plan.cornerDraft.pop() },
    'outlined walls that are no switch': (c) => { c.session.options.outlinedWalls = 'yes' },
    'picked color that is none': (c) => { c.session.options.wallHex = 'url(x)' },
    'unknown wall color': (c) => { c.session.options.wallColor = 'red' },
    'short transform': (c) => { c.plan.toSource = [1, 0] },
    'mirror that is no switch': (c) => { c.plan.imageDraft = { mirror: 'yes', turns: 0, angle: 0, crop: { x: 0, y: 0, w: 1, h: 1 } } },
    'unknown room type': (c) => { c.session.rooms[0].spaceType = 'attic' },
    'area that is no text': (c) => { c.session.rooms[0].areaId = { id: 1 } },
    'unknown tool': (c) => { c.session.edits[0].tool = 'script' },
    'unknown preset': (c) => { c.session.preset = '__proto__' },
    'duplicate ids': (c) => { c.session.rooms.push(c.session.rooms[0]) },
    'huge canvas': (c) => { c.plan.imageWidth = 1e9 },
    'rooms not a list': (c) => { c.session.rooms = { length: 5 } },
  }
  const accepted = []
  for (const [name, change] of Object.entries(bad)) if (await refusal(change) !== 'unreadable') accepted.push(`${name}: ${await refusal(change)}`)
  check(!accepted.length, `damaged or hostile project files are refused ${accepted.join('; ')}`)
  check(await refusal((c) => { c.v = 4 }) === 'newer' && await projects.readProjectFile(new Blob(['{oops'])).catch((error) => error.code) === 'unreadable', 'files from a newer version are told apart from broken ones')

  const older = structuredClone(raw)
  older.v = 1
  older.plan.toSource = [.5, 0, 0, 1, .25, 0]
  delete older.plan.cornerDraft
  delete older.session.autoType
  const migrated = await projects.readProjectFile(new Blob([JSON.stringify(older)]))
  const oldView = projection.project(migrated.plan.toSource, { x: 1, y: .5 })
  check(migrated.plan.toSource.length === 9 && close(oldView, { x: .75, y: .5 }) && migrated.session.autoType === false && migrated.session.rooms[0].name === 'Suite' && projects.projectData(migrated.plan, migrated.session).v === 3, 'a project saved by the previous version opens with the same crop and plan type')

  // Photos taken at an angle
  const quad = [{ x: .2, y: .1 }, { x: .85, y: .2 }, { x: .95, y: .9 }, { x: .05, y: .8 }]
  const toQuad = projection.squareToCorners(quad)
  const unit = projection.UNIT_CORNERS
  check(unit.every((corner, i) => close(projection.project(toQuad, corner), quad[i])) && quad.every((corner, i) => close(projection.project(projection.invert(toQuad), corner), unit[i])), 'four corners map to a rectangle and back')
  const twice = projection.compose(toQuad, cropped)
  check(close(projection.project(twice, { x: .3, y: .6 }), projection.project(toQuad, projection.project(cropped, { x: .3, y: .6 }))) && !projection.isAffine(toQuad) && projection.isAffine(projection.compose(cropped, quarter)) && projection.isIdentity(projection.compose(projection.invert(toQuad), toQuad)), 'projections combine with crops and cancel out exactly')
  check(imageModel.validCorners(quad) && !imageModel.validCorners([quad[0], quad[2], quad[1], quad[3]]) && !imageModel.validCorners([quad[1], quad[0], quad[3], quad[2]]) && !imageModel.validCorners([{ x: .5, y: .5 }, { x: .52, y: .5 }, { x: .52, y: .52 }, { x: .5, y: .52 }]) && !imageModel.validCorners([quad[0], quad[1], { x: .3, y: .25 }, quad[3]]), 'crossed, mirrored, tiny and dented corner shapes are refused')
  // Depth falls to zero at x = 0.5: the far half has no place in the new image
  const horizon = [1, 0, 0, 0, 1, 0, -2, 0, 1]
  const cutLine = projection.projectLine(horizon, { x: 0, y: .5 }, { x: 1, y: .5 })
  check(cutLine && cutLine.every((point) => Number.isFinite(point.x) && Math.abs(point.x) <= 1000 && point.x >= 0) && projection.projectLine(horizon, { x: 0, y: .5 }, { x: 1, y: .5 }, true) === null && projection.projectLine(horizon, { x: .8, y: 0 }, { x: .9, y: 1 }) === null, 'strokes are cut at the horizon, and measured lines that would be cut are dropped')
  check(regions.remapRooms([box(1, 0, 0, 1000, 1000)], horizon, { width: 5, aspect: 1 }).every((entry) => entry.x + entry.width <= .51), 'rooms never come back from behind the horizon')

  /** Corners of a sheet (width to height `ratio`) as a camera sees them, in long sides of a 4:3 photo */
  const photograph = (ratio, pitch, yaw, focal) => {
    const points = [[-ratio, -1], [ratio, -1], [ratio, 1], [-ratio, 1]].map(([x, y]) => {
      const x1 = x * Math.cos(yaw), z1 = -x * Math.sin(yaw)
      return { x: x1, y: y * Math.cos(pitch) - z1 * Math.sin(pitch), z: y * Math.sin(pitch) + z1 * Math.cos(pitch) + 2.6 * Math.max(1, ratio) * Math.max(1, focal / .8) }
    })
    return points.map((point) => ({ x: focal * point.x / point.z, y: focal * point.y / point.z }))
  }
  const estimates = []
  for (const ratio of [.7, 1, 1.4, 2]) {
    for (const [pitch, yaw] of [[0, 0], [.5, 0], [-.7, 0], [0, .6], [.5, .4], [.35, -.6]]) estimates.push({ ratio, pitch, yaw, found: projection.rectangleAspect(photograph(ratio, pitch, yaw, .8)) })
  }
  const worstEstimate = Math.max(...estimates.map(({ ratio, found }) => Math.abs(found / ratio - 1)))
  const averaged = (() => { const c = photograph(1.4, -.7, 0, .8); const l = (a, b) => Math.hypot(a.x - b.x, a.y - b.y); return (l(c[0], c[1]) + l(c[3], c[2])) / (l(c[0], c[3]) + l(c[1], c[2])) })()
  check(worstEstimate < .02 && Math.abs(averaged / 1.4 - 1) > .15, `proportions are found from the perspective (at most ${(worstEstimate * 100).toFixed(1)}% off; side lengths alone are ${(Math.abs(averaged / 1.4 - 1) * 100).toFixed(0)}% off)`)
  const zoomed2 = projection.rectangleAspect(photograph(1.4, .5, .45, 1.3))
  const zoomedOneWay = projection.rectangleAspect(photograph(1.4, .5, 0, 1.3))
  check(Math.abs(zoomed2 / 1.4 - 1) < .02 && Math.abs(zoomedOneWay / 1.4 - 1) < .2, `another lens is recognized, and where it cannot be the estimate stays close enough to correct in the Scale step (${(Math.abs(zoomedOneWay / 1.4 - 1) * 100).toFixed(0)}% off)`)
  check([[unit[0], unit[0], unit[0], unit[0]], quad.map((p) => ({ x: p.x * 1e-9, y: p.y }))].every((corners) => { const value = projection.rectangleAspect(corners); return Number.isNaN(value) || value >= 0 }) && Number.isFinite(projection.rectangleAspect(unit)), 'impossible corners do not break the estimate')

  // Drawn through a projection and straightened again, a picture comes back in place
  const card = document.createElement('canvas')
  card.width = 400; card.height = 300
  const cardContext = card.getContext('2d')
  cardContext.fillStyle = '#fff'; cardContext.fillRect(0, 0, 400, 300)
  cardContext.fillStyle = '#00f'; cardContext.fillRect(200, 150, 200, 150)
  const photoOfCard = imageModel.renderImage(card, projection.invert(toQuad), 800, 600)
  const straightCard = imageModel.renderImage(photoOfCard, toQuad, 400, 300)
  const nearColor = (canvas, x, y, color) => pixel(canvas, x, y).split(',').every((value, i) => Math.abs(Number(value) - color[i]) < 12)
  check(nearColor(straightCard, 300, 225, [0, 0, 255]) && nearColor(straightCard, 100, 75, [255, 255, 255]) && nearColor(straightCard, 192, 225, [255, 255, 255]) && nearColor(straightCard, 208, 225, [0, 0, 255]), 'a straightened photo shows everything in its place')

  // Light walls on a dark background, and the automatic plan type, on drawn plans with known rooms
  const presets = Object.entries(detection.DETECTION_PRESETS)
  const wrongColor = [], notBest = [], notOffered = [], poor = [], slow = []
  let compared = 0
  for (const layout of [0, 1]) {
    for (const style of styles) {
      const sample = drawSample(style, layout)
      const expectDark = style === 'whiteOnBlue' || style === 'darkMode'
      if (polarity.imageBackground(sample.canvas).dark !== expectDark) wrongColor.push(`${style}/${layout}`)
      const input = detection.readDetectionInput({ image: sample.canvas, width: sample.widthM })
      const began = performance.now()
      const tried = presets.map(([preset, options]) => {
        const result = detection.detectPixels(input, options)
        return { preset, result, measures: auto.measureDetection(result), accuracy: sampleAccuracy(sample.rooms, result.rooms) }
      })
      if (performance.now() - began > 15000) slow.push(style)
      const best = Math.max(...tried.map((entry) => entry.accuracy))
      const choices = auto.rankDetections(tried).map((choice) => tried.find((entry) => entry.preset === choice.preset).accuracy)
      compared++
      if (choices[0] < best - 1e-9) notBest.push(`${style}/${layout} ${choices[0].toFixed(2)} of ${best.toFixed(2)}`)
      if (Math.max(0, ...choices) < best - 1e-9) notOffered.push(`${style}/${layout}`)
      if (choices.length > auto.MAX_CHOICES) notOffered.push(`${style}/${layout} ${choices.length} choices`)
      if (best < .7) poor.push(`${style}/${layout} ${best.toFixed(2)}`)
    }
  }
  check(!wrongColor.length && !poor.length && !slow.length, `${compared} drawn plans: light walls are recognized only where they are, and every style can be detected ${[...wrongColor, ...poor, ...slow].join(', ')}`)
  check(!notOffered.length, `the automatic plan type always offers the best result ${notOffered.join(', ')}`)
  check(notBest.length <= 1, `the automatic plan type puts the best result first (${compared - notBest.length} of ${compared}) ${notBest.join(', ')}`)
  const blue = drawSample('whiteOnBlue', 0)
  const blueInput = detection.readDetectionInput({ image: blue.canvas, width: blue.widthM })
  const withColor = (color) => sampleAccuracy(blue.rooms, detection.detectPixels(blueInput, { ...detection.DETECTION_PRESETS.detailed, wallColor: color }).rooms)
  check(withColor('light') === 1 && withColor('dark') < .5, 'the wall color can be set by hand')

  // Door symbols. 8 x 5 m at 80 px/m: two rooms with a gap in the wall between them (x 4 m), drawn in different ways.
  {
    const px = 80
    const draw = ({ from = 2, to = 3.2, arc = '', color = '#222', floor = null, extra = null }) => {
      const canvas = document.createElement('canvas')
      canvas.width = 9 * px; canvas.height = 6 * px
      const g = canvas.getContext('2d', { willReadFrequently: true })
      g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height)
      g.scale(px, px); g.translate(.5, .5)
      if (floor) floor(g)
      g.fillStyle = '#111'
      for (const wall of [[0, 0, 8, .2], [0, 4.8, 8, .2], [0, 0, .2, 5], [7.8, 0, .2, 5], [3.94, 0, .12, from], [3.94, to, .12, 5 - to]]) g.fillRect(...wall)
      g.strokeStyle = color; g.lineWidth = .02
      const size = to - from
      const leaf = (hinge, length, direction) => {
        g.beginPath(); g.moveTo(4.06, hinge); g.lineTo(4.06 + length, hinge)
        if (arc !== 'leaf') g.arc(4.06, hinge, length, 0, direction * Math.PI / 2, direction < 0)
        g.stroke()
      }
      if (arc === 'double') { leaf(from, size / 2, 1); leaf(to, size / 2, -1) }
      else if (arc) leaf(arc === 'up' ? to : from, arc === 'wrong size' ? size * .6 : size, arc === 'up' ? -1 : 1)
      if (extra) { g.fillStyle = '#111'; extra(g) }
      return canvas
    }
    const found = (options, edits = [], preset = 'detailed') => detection.detectPixels(detection.readDetectionInput({ image: draw(options), width: 9 }), detection.DETECTION_PRESETS[preset], edits)
    const count = (...args) => found(...args).rooms.length
    const proof = [count({ arc: 'down' }), count({ arc: 'up' }), count({ arc: 'down', color: '#aaa' }), count({ arc: 'double', from: 1.5, to: 3.3 })]
    const none = [count({}), count({ arc: 'wrong size' }), count({ arc: 'leaf' }), count({ arc: 'down', from: 1, to: 2.8 })]
    check(proof.join() === '2,2,2,2' && none.join() === '1,1,1,1', `a wide gap is a door only with a symbol that fits it: arc and leaf, also pale or with two leaves (${proof}; ${none})`)
    // Only 25 cm of wall between the corner and the door
    const corner = { from: .45, to: 1.35 }
    check(count({ ...corner, arc: 'down' }) === 2 && count({ ...corner, arc: 'up' }) === 2 && count(corner) === 1, 'a short piece of wall beside a corner belongs to its door')
    const boards = (g) => { g.strokeStyle = '#777'; g.lineWidth = .015; for (let y = .25; y < 4.8; y += .06) { g.beginPath(); g.moveTo(.2, y); g.lineTo(7.8, y); g.stroke() } for (let x = .3; x < 7.8; x += .06) { g.beginPath(); g.moveTo(x, .2); g.lineTo(x, 4.8); g.stroke() } }
    // The door finder alone: parallel lines in a gap can also look like a window to the scanner
    const symbols = (options) => {
      const { pixels, width, height } = detection.readDetectionInput({ image: draw(options), width: 9 })
      const total = width * height, empty = () => new Uint8Array(total)
      const gray = Float32Array.from({ length: total }, (_, i) => pixels[i * 4]), body = Uint8Array.from(gray, (value) => (value < 60 ? 1 : 0))
      return planDoors.closeDoors({ width, height, metersPerPixel: 9 / width, barrier: body.slice(), structural: body.slice(), windows: empty(), doorways: empty(), repairs: empty(), manual: null, radius: 2 }, { gray, body }).reduce((sum, value) => sum + value, 0)
    }
    check(symbols({ arc: 'down' }) > 500 && symbols({ floor: boards }) === 0 && symbols({}) === 0, `lines everywhere are no door symbol (${symbols({ arc: 'down' })}, ${symbols({ floor: boards })})`)
    // A gap between a free standing cabinet and a wall, with a round table in it, must not split the room
    const furniture = (g) => { g.fillRect(1.2, 2, .6, .5); g.lineWidth = .02; g.strokeStyle = '#222'; g.beginPath(); g.moveTo(1.2, 2.5); g.lineTo(1.2, 3.5); g.arc(1.2, 2.5, 1, Math.PI / 2, Math.PI); g.stroke() }
    check(count({ arc: 'down', extra: furniture }) === 2, 'furniture beside a wall is no door, whatever is drawn next to it')
    const erase = [{ tool: 'erase', from: { x: 4.5 / 9, y: 2.6 / 6 }, to: { x: 4.5 / 9, y: 3.6 / 6 }, thicknessM: .3 }]
    check(count({ arc: 'down' }, erase) === 1, 'an erased door stays open')
    const door = found({ arc: 'down' })
    const orange = [...Array(door.width * door.height).keys()].filter((i) => door.mask[i * 4] === 249 && door.mask[i * 4 + 1] === 115)
    const ys = orange.map((i) => Math.floor(i / door.width) * 6 / door.height - .5)
    check(orange.length > 0 && near(Math.min(...ys), 2, .06) && near(Math.max(...ys), 3.2, .06), `the door fills exactly its gap (${Math.min(...ys).toFixed(2)} to ${Math.max(...ys).toFixed(2)} m)`)

    // Ranking: a closet with a door is no mistake, and blocks thicker than walls are furniture
    const closet = (withDoor) => found({ arc: 'down', extra: (g) => {
      g.fillRect(.2, 3.6, 1.3, .1); g.fillRect(1.4, 3.6, .1, .15); g.fillRect(1.4, 4.65, .1, .15)
      if (!withDoor) return g.fillRect(1.4, 3.7, .1, 1)
      g.strokeStyle = '#222'; g.lineWidth = .02
      g.beginPath(); g.moveTo(1.5, 3.75); g.lineTo(2.4, 3.75); g.arc(1.5, 3.75, .9, 0, Math.PI / 2); g.stroke()
    } })
    const open = closet(true), shut = closet(false)
    check(open.skippedAt.length === 1 && open.closets === 1 && auto.measureDetection(open).noise === 0 && shut.skippedAt.length === 1 && shut.closets === 0 && auto.measureDetection(shut).noise > 0, `a small space with a door is a closet, not noise (${open.closets}, ${shut.closets})`)
    const clean = auto.measureDetection(found({ arc: 'down' })), blocky = auto.measureDetection(found({ arc: 'down', extra: (g) => g.fillRect(.2, 1, 1, 1.6) }))
    check(clean.blocks === 0 && blocky.blocks > .02 && auto.scoreDetection(clean, clean.enclosed) > auto.scoreDetection({ ...clean, blocks: blocky.blocks }, clean.enclosed), `walls are never as thick as furniture (${clean.blocks}, ${blocky.blocks.toFixed(2)})`)
  }

  // Walls drawn as two lines. 8 x 5 m at 80 px/m; lines are 2 cm, walls 24 and 14 cm thick.
  {
    const px = 80
    const draw = (extra, filled = false) => {
      const canvas = document.createElement('canvas')
      canvas.width = 9 * px; canvas.height = 6 * px
      const g = canvas.getContext('2d', { willReadFrequently: true })
      g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height)
      g.scale(px, px); g.translate(.5, .5)
      g.strokeStyle = g.fillStyle = '#222'; g.lineWidth = .02
      // The outline of the walls as one shape, with a 0.8 m door in the middle wall
      g.beginPath()
      g.rect(0, 0, 8, 5)
      for (const [x0, x1] of [[.24, 3.9], [4.04, 7.76]]) {
        const mid = x0 < 1 ? x1 : x0, far = x0 < 1 ? x0 : x1
        g.moveTo(far, .24); g.lineTo(mid, .24); g.lineTo(mid, 2)
        g.moveTo(mid, 2.8); g.lineTo(mid, 4.76); g.lineTo(far, 4.76); g.lineTo(far, .24)
      }
      g.moveTo(3.9, 2); g.lineTo(4.04, 2); g.moveTo(3.9, 2.8); g.lineTo(4.04, 2.8)
      g.stroke()
      if (filled) for (const wall of [[0, 0, 8, .24], [0, 4.76, 8, .24], [0, 0, .24, 5], [7.76, 0, .24, 5], [3.9, 0, .14, 2], [3.9, 2.8, .14, 2.2]]) g.fillRect(...wall)
      if (extra) extra(g)
      return canvas
    }
    const found = (preset, extra, filled) => detection.detectPixels(detection.readDetectionInput({ image: draw(extra, filled), width: 9 }), detection.DETECTION_PRESETS[preset])
    const plain = found('outlined'), others = presets.filter(([preset]) => preset !== 'outlined').map(([preset]) => found(preset).rooms.length)
    const sizes = plain.rooms.map((room) => `${room.widthM.toFixed(1)}x${room.depthM.toFixed(1)}`)
    check(plain.rooms.length === 2 && near(plain.rooms[0].widthM, 3.7, .12) && near(plain.rooms[0].depthM, 4.5, .12) && others.every((count) => count < 2) && found('outlined', null, true).rooms.length === 2, `walls drawn as two lines are found, and filled ones too (${sizes}; other types ${others})`)
    const ranked = auto.rankDetections(presets.map(([preset, options]) => {
      const result = detection.detectPixels(detection.readDetectionInput({ image: draw(), width: 9 }), options)
      return { preset, result, measures: auto.measureDetection(result) }
    }))
    check(ranked[0]?.preset === 'outlined' && ranked[0].result.rooms.length === 2, 'the automatic plan type finds them as well')

    // What the filling leaves alone, on the lines only: how many pixels of a place are filled (shares)
    const filledShare = (extra, [x, y, w, h]) => {
      const { pixels, width, height } = detection.readDetectionInput({ image: draw(extra), width: 9 })
      const ink = Uint8Array.from({ length: width * height }, (_, i) => (pixels[i * 4] < 190 ? 1 : 0))
      const walls = planOutlines.fillOutlinedWalls(ink, width, height, 9 / width)
      let count = 0, total = 0
      for (let row = Math.round((y + .5) * px); row < (y + h + .5) * px; row++) for (let column = Math.round((x + .5) * px); column < (x + w + .5) * px; column++) { total++; count += walls[row * width + column] }
      return count / total
    }
    const stairs = (g) => { for (let step = 0; step < 8; step++) g.strokeRect(.24 + step * .26, 3.76, .26, 1) }
    const glass = (g) => { g.fillStyle = '#fff'; g.fillRect(1, .01, 1.5, .22); g.strokeRect(1, 0, 1.5, .24); for (const y of [.08, .16]) { g.beginPath(); g.moveTo(1, y); g.lineTo(2.5, y); g.stroke() } }
    const table = (g) => g.strokeRect(1.5, 2, 1.2, .8)
    const letters = (g) => { g.font = '.3px sans-serif'; g.fillText('BOARD 808', 1.2, 3) }
    const left = { stairs: filledShare(stairs, [.5, 4, 1.5, .5]), glass: filledShare(glass, [1.2, .1, 1.1, .04]), table: filledShare(table, [1.6, 2.1, 1, .6]), letters: filledShare(letters, [1.2, 2.7, 1.6, .3]), room: filledShare(null, [.6, .6, 2.8, 3.8]) }
    const wall = filledShare(null, [1, .02, 5, .2])
    check(wall > .97 && left.stairs < .12 && left.glass < .4 && left.table < .02 && left.letters < .1 && left.room === 0, `only walls are filled: not stairs, windows, tables or letters (${wall.toFixed(2)}; ${Object.entries(left).map(([name, share]) => `${name} ${share.toFixed(2)}`).join(', ')})`)
    const shelf = (g) => g.strokeRect(1.2, 2.2, 1.4, .3)
    const withShelf = found('outlined', shelf)
    check(withShelf.rooms.length === 2 && near(withShelf.rooms[0].area, plain.rooms[0].area, .3) && near(withShelf.rooms[1].area, plain.rooms[1].area, .3), 'a narrow shelf in a room is no wall')
    const lengthOnly = new Uint8Array(40 * 30)
    check(planOutlines.fillOutlinedWalls(lengthOnly, 40, 30, .05).every((value) => value === 0) && planOutlines.fillOutlinedWalls(lengthOnly.fill(1), 40, 30, .05).some((value) => value === 1) && planOutlines.fillOutlinedWalls(new Uint8Array(1), 1, 1, 5).length === 1, 'empty, full and tiny images are no problem')
  }

  // Walls by a picked color: gray walls, and black furniture that would join two of them
  {
    const gray = document.createElement('canvas')
    gray.width = 800; gray.height = 600
    const g = gray.getContext('2d', { willReadFrequently: true })
    g.fillStyle = '#fff'; g.fillRect(0, 0, 800, 600)
    g.fillStyle = '#9aa0a6'
    for (const wall of [[50, 50, 700, 20], [50, 530, 700, 20], [50, 50, 20, 500], [730, 50, 20, 500], [390, 50, 14, 480]]) g.fillRect(...wall)
    g.fillStyle = '#16181b'
    g.fillRect(70, 280, 320, 60)
    const input = detection.readDetectionInput({ image: gray, width: 10 })
    const rooms = (options) => detection.detectPixels(input, { ...detection.DETECTION_PRESETS.blueprint, ...options }).rooms.length
    const picked = wallColors.pickWallColor(gray, { x: 60 / 800, y: .5 }), paper = wallColors.pickWallColor(gray, { x: .3, y: .3 })
    check(picked === '#9aa0a6' && paper === '#ffffff' && wallColors.pickWallColor(gray, { x: 1.2, y: .5 }) === null, `the color under the pointer is picked (${picked}, ${paper})`)
    check(rooms({ wallHex: picked }) === 2 && rooms({}) === 3, `with a picked wall color darker furniture is no wall (${rooms({ wallHex: picked })}, else ${rooms({})})`)
    check(wallColors.colorDistance(wallColors.hexToRgb(paper), polarity.imageBackground(gray).color) < wallColors.MIN_CONTRAST && wallColors.colorDistance(wallColors.hexToRgb(picked), polarity.imageBackground(gray).color) > wallColors.MIN_CONTRAST, 'the background is told apart from a wall')
    const kept = guide.imageOptions({ ...detection.DETECTION_PRESETS.simple, wallHex: picked })
    check(JSON.stringify(kept) === `{"wallHex":"${picked}"}` && !guide.sameOptions({ ...blank.options, wallHex: picked }, blank.options), 'a picked color stays with the image and marks an older result')
    const colored = await projects.readProjectFile(await projects.projectFile(projectPlan, { ...projectSession, options: { ...projectSession.options, wallHex: picked } }))
    check(colored.session.options.wallHex === picked && !('wallHex' in reopened.session.options), 'a project file keeps the picked color')
  }

  // The random plans of the bench: always the same ones, with answers that fit the drawing
  {
    const drawRandom = new Function(`return ${randomSource}`)(), score = new Function(`return ${scoreSource}`)()
    const print = ({ canvas, labels, doors, windows }) => {
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
      let hash = 0
      for (let i = 0; i < data.length; i += 5) hash = (Math.imul(hash, 31) + data[i]) | 0
      for (const label of labels) hash = (Math.imul(hash, 31) + label) | 0
      return `${hash} ${doors.join()} ${windows.join()}`
    }
    let changed = 0, unfit = 0, same = new Set()
    for (const seed of [1, 2, 3, 5, 8, 13, 21, 34]) {
      const first = drawRandom(seed)
      if (print(first) !== print(drawRandom(seed))) changed++
      same.add(print(first))
      // The answers themselves as a result have to get the full score
      const rows = first.labels.length / first.size
      const runs = Array.from({ length: first.rooms }, () => [])
      for (let y = 0; y < rows; y++) for (let x = 0; x < first.size; x++) { const label = first.labels[y * first.size + x]; if (label) runs[label - 1].push([x / first.size * 1000, y / rows * 1000, 1000 / first.size, 1000 / rows]) }
      const aspect = first.canvas.width / first.canvas.height
      const items = [...first.doors.map(([x, y]) => ({ kind: 'door', x, y })), ...first.windows.map(([x, y]) => ({ kind: 'window', x, y }))]
      const full = score(first, runs, items, first.widthM, aspect), empty = score(first, [], [], first.widthM, aspect), swapped = score(first, runs, items.map((item) => ({ ...item, kind: item.kind === 'door' ? 'window' : 'door' })), first.widthM, aspect)
      if (!(full.rooms.right === first.rooms && full.rooms.overlap > .999 && !full.rooms.extra && full.doors.right === first.doors.length && !full.doors.wrong && full.windows.right === first.windows.length && !full.windows.wrong
        && empty.rooms.right === 0 && empty.doors.right === 0 && swapped.doors.right < first.doors.length && first.rooms >= 4 && first.doors.length >= first.rooms - 1)) unfit++
    }
    check(!changed && !unfit && same.size === 8, `random test plans are always drawn the same, and their answers score in full (${changed} changed, ${unfit} do not fit, ${same.size} different)`)
  }
  const tones = (value) => { const data = new Uint8ClampedArray(4000); for (let i = 0; i < 1000; i++) data.set(value(i), i * 4); return polarity.analyzeBackground(data) }
  check(!tones(() => [0, 0, 0, 255]).dark && !tones(() => [255, 255, 255, 255]).dark && !tones((i) => [i % 256, i % 256, i % 256, 255]).dark && tones((i) => i % 20 ? [20, 60, 160, 255] : [240, 240, 255, 255]).dark && !polarity.analyzeBackground(new Uint8ClampedArray(0)).dark, 'plain, gray and empty images are not taken for light on dark')
  const bluePaper = imageModel.renderImage(blue.canvas, imageModel.adjustmentMatrix(4 / 3, { turns: 0, angle: 20, crop: whole }), 800, 700)
  const whitePaper = imageModel.renderImage(drawSample('simple').canvas, imageModel.adjustmentMatrix(4 / 3, { turns: 0, angle: 20, crop: whole }), 800, 700)
  check(nearColor(bluePaper, 3, 3, [29, 78, 216]) && nearColor(whitePaper, 3, 3, [255, 255, 255]), 'the corners of a straightened image get the color of its background')
  const pair1 = { rooms: [box(1, 0, 0, 300, 300), box(2, 400, 0, 300, 300)] }
  check(auto.sameResult(pair1, { rooms: [box(1, 405, 0, 295, 300), box(2, 0, 5, 300, 290)] }) && !auto.sameResult(pair1, { rooms: [box(1, 0, 0, 700, 300)] }) && !auto.sameResult(pair1, { rooms: [box(1, 0, 0, 300, 300), box(2, 400, 500, 300, 300)] }) && auto.rankDetections([]).length === 0, 'results that only differ by a few pixels count as one choice')

  // Guesses are corrected by what lies on both sides of them. A small drawing at 2 cm per pixel: one outer wall, and
  // whatever each case adds. `fill(list, x0, y0, x1, y1)` marks cells in one of the layers.
  const isPlanRoom = (area, w, h) => area * .0004 >= 1.5 && w * .02 >= .6 && h * .02 >= .6 && area / (w * h) >= .45
  const guessCase = (build, steps) => {
    const width = 300, height = 200, layer = () => new Uint8Array(width * height)
    const pixels = { width, height, metersPerPixel: .02, barrier: layer(), structural: layer(), windows: layer(), doorways: layer(), repairs: layer(), manual: layer(), radius: 1 }
    const fill = (name, x0, y0, x1, y1, value = 1) => {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        pixels[name][y * width + x] = value
        if (name !== 'barrier') pixels.barrier[y * width + x] = 1
      }
    }
    const wall = (...area) => fill('structural', ...area)
    wall(20, 20, 279, 27); wall(20, 172, 279, 179); wall(20, 20, 27, 179); wall(272, 20, 279, 179)
    build({ fill, wall, pixels })
    for (const step of steps) cleanup[step](pixels, isPlanRoom)
    /** Cells that can be reached from a point, in m² */
    const areaAt = (x, y) => {
      const seen = new Set([y * width + x]), queue = [y * width + x]
      for (const i of queue) for (const n of [i - 1, i + 1, i - width, i + width]) if (n >= 0 && n < width * height && !pixels.barrier[n] && !seen.has(n)) { seen.add(n); queue.push(n) }
      return queue.length * .0004
    }
    const has = (name, x, y) => pixels[name][y * width + x] > 0
    return { areaAt, has }
  }
  const inner = 244 * 144 * .0004
  // A bathtub: its edge was taken for a closed gap (a window or a repair), 0.54 m from the outer wall
  const tub = (name) => guessCase(({ fill }) => fill(name, 55, 28, 58, 171), ['absorbLeftovers'])
  const tubs = [tub('windows').areaAt(40, 100), tub('repairs').areaAt(40, 100)]
  check(tubs.every((area) => Math.abs(area / inner - 1) < .01), 'a piece cut off by a guessed edge (a bathtub, a shower) goes back to its room')
  const behindWall = guessCase(({ wall }) => wall(63, 28, 66, 60), ['absorbLeftovers'])
  const drawnBox = guessCase(({ wall }) => { wall(28, 78, 66, 81); wall(63, 28, 66, 78) }, ['absorbLeftovers'])
  const userBox = guessCase(({ fill }) => { fill('manual', 28, 78, 66, 81, 1); fill('manual', 63, 28, 66, 78, 1) }, ['absorbLeftovers'])
  const userWindow = guessCase(({ fill }) => { fill('windows', 28, 78, 66, 81); fill('windows', 63, 28, 66, 78); fill('manual', 28, 78, 66, 81, 3); fill('manual', 63, 28, 66, 78, 3) }, ['absorbLeftovers'])
  check(drawnBox.areaAt(40, 50) < .8 && userBox.areaAt(40, 50) < .8 && userWindow.areaAt(40, 50) < .8 && behindWall.areaAt(40, 50) > 10, 'a piece behind a drawn wall or the user\'s own correction stays apart')
  const smallRoom = guessCase(({ wall, fill }) => { wall(28, 88, 81, 91); wall(78, 28, 81, 88); fill('structural', 78, 35, 81, 74, 0); fill('doorways', 78, 35, 81, 74) }, ['absorbLeftovers'])
  const cupboard = guessCase(({ wall, fill }) => { wall(28, 58, 61, 61); wall(58, 28, 61, 58); fill('structural', 58, 30, 61, 56, 0); fill('doorways', 58, 30, 61, 56) }, ['absorbLeftovers'])
  check(smallRoom.areaAt(50, 50) < 1.5 && smallRoom.has('doorways', 80, 50) && cupboard.areaAt(40, 40) > 10, 'a small room keeps its door, and a cupboard joins the room it opens to')

  // Two rooms with a wall between them and a gap in it
  const twoRooms = (name, from, to, more = () => {}, steps = ['dropDoorsAlongWalls', 'interiorWindowsToDoors']) => guessCase((tools) => {
    tools.wall(148, 28, 155, 171)
    tools.fill('structural', 148, from, 155, to, 0)
    tools.fill(name, 148, from, 155, to)
    more(tools)
  }, steps)
  const doorGap = twoRooms('windows', 80, 121), glassWall = twoRooms('windows', 50, 149), painted = twoRooms('windows', 80, 121, ({ fill }) => fill('manual', 148, 80, 155, 121, 3))
  check(doorGap.has('doorways', 151, 100) && !doorGap.has('windows', 151, 100) && glassWall.has('windows', 151, 100) && painted.has('windows', 151, 100), 'a window as wide as a door between two rooms becomes a door; glass walls and painted windows stay')
  const outerWindow = guessCase(({ fill }) => { fill('structural', 100, 20, 141, 27, 0); fill('windows', 100, 20, 141, 27) }, ['dropDoorsAlongWalls', 'interiorWindowsToDoors'])
  check(outerWindow.has('windows', 120, 23) && !outerWindow.has('doorways', 120, 23), 'a window to the outside stays a window, also a narrow one')
  const realDoor = twoRooms('doorways', 80, 121)
  // The outlines of a door: two thin lines along it
  const outlined = twoRooms('doorways', 80, 121, ({ fill }) => { for (const x of [148, 155]) { fill('doorways', x, 80, x, 121, 0); fill('structural', x, 80, x, 121) } })
  const panel = guessCase(({ fill }) => { fill('doorways', 30, 60, 32, 110); fill('windows', 268, 60, 270, 110) }, ['dropDoorsAlongWalls', 'interiorWindowsToDoors'])
  check(realDoor.has('doorways', 151, 100) && outlined.has('doorways', 151, 100) && !panel.has('doorways', 31, 80) && panel.has('barrier', 31, 80) && panel.has('windows', 269, 80), 'the edge of a panel along a wall is no door; real and outlined doors stay, and so do windows')

  // A gap in the outer wall lets the whole room leak outside. `gap` opens the top wall between two columns.
  const noEvidence = new Uint8Array(300 * 200)
  const leak = (gap, evidence = noEvidence, more = () => {}, dark = noEvidence) => guessCase((tools) => {
    for (const [from, to] of gap) tools.fill('structural', from, 20, to, 27, 0)
    for (const [from, to] of gap) for (let y = 20; y <= 27; y++) for (let x = from; x <= to; x++) tools.pixels.barrier[y * 300 + x] = 0
    more(tools)
    cleanup.closeLeaks(tools.pixels, evidence, dark, isPlanRoom)
  }, [])
  const drawnLines = new Uint8Array(300 * 200)
  for (const y of [22, 25]) drawnLines.fill(1, y * 300 + 100, y * 300 + 150)
  const frontDoor = leak([[100, 144]]), terraceDoor = leak([[100, 190]]), drawnWindow = leak([[100, 144]], drawnLines), wideOpen = leak([[60, 250]])
  check([frontDoor, terraceDoor, drawnWindow].every((entry) => Math.abs(entry.areaAt(150, 100) / inner - 1) < .01) && wideOpen.areaAt(150, 100) > inner * 1.5, 'a gap in line with the outer wall is closed when it keeps a room inside; a very wide one stays open')
  check(frontDoor.has('doorways', 120, 23) && terraceDoor.has('windows', 150, 23) && drawnWindow.has('windows', 120, 23) && !drawnWindow.has('doorways', 120, 23), 'a closed gap is a door when it is as narrow as one and has no drawn lines, else a window')
  const erased = leak([[100, 144]], noEvidence, ({ pixels }) => { for (let y = 20; y <= 27; y++) pixels.manual[y * 300 + 120] = 4 })
  check(erased.areaAt(150, 100) > inner * 1.5, 'a gap that the user erased stays open')
  // The short piece of wall between a corner and a door (0.24 m) was not found; the door beside it was painted
  const jambDark = new Uint8Array(300 * 200)
  for (let y = 20; y <= 27; y++) jambDark.fill(1, y * 300 + 28, y * 300 + 40)
  const paintedDoor = ({ fill }) => fill('manual', 40, 20, 81, 27, 2)
  const jamb = leak([[28, 81]], noEvidence, paintedDoor, jambDark)
  const blankJamb = leak([[28, 81]], noEvidence, paintedDoor)
  const erasedJamb = leak([[28, 81]], noEvidence, (tools) => { paintedDoor(tools); for (let y = 20; y <= 27; y++) tools.pixels.manual[y * 300 + 33] = 4 }, jambDark)
  check(Math.abs(jamb.areaAt(150, 100) / inner - 1) < .01 && jamb.has('structural', 33, 23) && !jamb.has('windows', 33, 23) && !jamb.has('doorways', 33, 23) && jamb.has('manual', 60, 23), 'a short drawn piece of wall between a corner and a painted door counts as wall')
  check(blankJamb.areaAt(150, 100) > inner * 1.5 && erasedJamb.areaAt(150, 100) > inner * 1.5, 'beside a corner, a gap without a drawn wall and one the user erased stay open')
  // Posts of a porch: more gap than wall, so it is no room
  const porch = guessCase(({ pixels }) => {
    pixels.structural.fill(0); pixels.barrier.fill(0)
    for (const [x0, x1] of [[40, 50], [100, 110], [160, 170]]) for (const y0 of [40, 120]) for (let y = y0; y < y0 + 8; y++) for (let x = x0; x <= x1; x++) pixels.structural[y * 300 + x] = pixels.barrier[y * 300 + x] = 1
    for (const x0 of [40, 163]) for (let y = 40; y < 128; y++) for (let x = x0; x < x0 + 8; x++) pixels.structural[y * 300 + x] = pixels.barrier[y * 300 + x] = 1
    cleanup.closeLeaks(pixels, noEvidence, noEvidence, isPlanRoom)
  }, [])
  check(!porch.has('windows', 75, 43) && !porch.has('doorways', 75, 43) && porch.areaAt(75, 80) > 15, 'space between posts is not closed')

  // The soft edge of a wall taken for a window, joined to a real opening 0.84 m wide
  const sliver = twoRooms('windows', 80, 121, ({ fill }) => fill('windows', 147, 35, 147, 121), ['trimOpenings', 'dropDoorsAlongWalls', 'interiorWindowsToDoors'])
  const untrimmed = twoRooms('windows', 80, 121, ({ fill }) => fill('windows', 147, 35, 147, 121))
  check(sliver.has('doorways', 151, 100) && !sliver.has('windows', 147, 50) && sliver.has('barrier', 147, 50) && untrimmed.has('windows', 151, 100), 'a thin edge along a wall is cut off an opening, so a door keeps its width')
  const evenWindow = guessCase(({ fill }) => fill('windows', 268, 60, 270, 110), ['trimOpenings'])
  check(evenWindow.has('windows', 269, 80), 'a window that is thin all along stays whole')

  // Painted corrections: the same cells as testing every cell of every stroke, but no slower with many large ones
  {
    const { paintStrokes, STROKE_KIND } = strokeModel
    const simple = (edits, width, height, metersPerPixel) => {
      const painted = new Uint8Array(width * height)
      for (const { tool, from, to, thicknessM } of edits) {
        const ax = from.x * (width - 1), ay = from.y * (height - 1), dx = to.x * (width - 1) - ax, dy = to.y * (height - 1) - ay, squared = dx * dx + dy * dy
        const radius = Math.max(1, Math.min(Math.max(width, height), thicknessM / metersPerPixel / 2))
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          const along = squared ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / squared)) : 0
          if (Math.hypot(x - ax - along * dx, y - ay - along * dy) <= radius) painted[y * width + x] = STROKE_KIND[tool]
        }
      }
      return painted
    }
    let seed = 7, different = 0
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const tools = Object.keys(STROKE_KIND)
    for (let round = 0; round < 250; round++) {
      const width = 2 + Math.floor(random() * 90), height = 2 + Math.floor(random() * 70), scale = .01 + random() * .1
      const point = () => { const spread = random() < .2 ? 12 : 1.5; return { x: .5 + (random() - .5) * spread, y: .5 + (random() - .5) * spread } }
      const edits = Array.from({ length: 1 + Math.floor(random() * 5) }, () => {
        const from = point(), to = point(), shape = random()
        return { tool: tools[Math.floor(random() * tools.length)], from, to: shape < .2 ? { ...from } : shape < .4 ? { x: to.x, y: from.y } : shape < .6 ? { x: from.x, y: to.y } : to, thicknessM: random() < .1 ? 1e6 : random() * 1.2 }
      })
      const expected = simple(edits, width, height, scale), painted = paintStrokes(edits, width, height, scale)
      if (expected.some((value, index) => value !== painted[index])) different++
    }
    check(different === 0 && paintStrokes([], 10, 10, .1) === null && !paintStrokes([{ tool: 'wall', from: { x: NaN, y: 0 }, to: { x: 1, y: 1 }, thicknessM: 1 }], 10, 10, .1).some(Boolean), `painted strokes cover exactly the right cells, later ones over earlier ones (${different} of 250 cases differ)`)
    const began = performance.now()
    paintStrokes(Array.from({ length: 5000 }, () => ({ tool: 'erase', from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, thicknessM: 1e6 })), 1024, 1024, .01)
    const took = performance.now() - began
    check(took < 4000, `5000 strokes over the whole plan are painted in ${Math.round(took)} ms`)
  }

  // Project files that would only make every later step slow
  {
    const { history: _history, selectedRoom: _selected, tool: _tool, ...session } = editor.createFloorPlanEditorSession()
    const asProject = (rooms, excluded = []) => ({
      app: 'homescape-floor-plan', v: 2,
      plan: { name: 'x', aspect: 1, width: 10, scaleSource: 'typed', measurements: [], scaleDraft: null, imageDraft: null, cornerDraft: null, step: 'review', x: 0, z: 0, rotation: 0, opacity: .6, toSource: projection.IDENTITY, imageWidth: 100, imageHeight: 100 },
      session: { ...session, rooms, excluded },
    })
    const full = (id) => box(id, 0, 0, 1000, 1000)
    const accepted = (value) => { try { projects.readProject(value); return true } catch { return false } }
    check(accepted(asProject([full(1)], [full(1), full(2)])) && !accepted(asProject([1, 2, 3, 4].map(full))) && !accepted(asProject([full(1)], [1, 2, 3].map(full))), 'rooms that cover the plan many times over are refused, with a wide margin for real ones')
    const tiny = Array.from({ length: 20_000 }, (_, i) => box(i + 1, (i % 200) * 5, Math.floor(i / 200) * 10, 4, 8))
    const began = performance.now()
    const carried = accepted(asProject(tiny)) && regions.carryRoomEdits(tiny, [], tiny)
    const took = performance.now() - began
    check(carried && carried.rooms.length === 20_000 && took < 6000, `20,000 small rooms are read and matched in ${Math.round(took)} ms`)
  }

  // Opening images: the content decides, and every refusal has a message for the user
  {
    const store = referencePlan.useReferencePlan
    const small = document.createElement('canvas')
    small.width = 40
    small.height = 30
    const bytes = await new Promise((resolve) => small.toBlob(resolve, 'image/png'))
    const result = async (work) => { try { await work(); return 'opened' } catch (error) { return error instanceof userErrors.UserError ? error.message : `NOT FOR USERS: ${error.message}` } }
    const load = (type, parts = [bytes]) => result(() => store.getState().load('check:files', new File(parts, 'plan', { type })))
    const untyped = await load(''), wrongType = await load('application/octet-stream')
    const unreadable = await load('image/png', ['no image']), tooBig = await load('image/png', [new Uint8Array(31 * 1024 * 1024)])
    /** Only the header of a PNG: its size is fine or not, but there is nothing to decode */
    const header = (width, height) => {
      const data = new Uint8Array(33), view = new DataView(data.buffer)
      data.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])
      view.setUint32(8, 13)
      view.setUint32(16, width)
      view.setUint32(20, height)
      return new Blob([data])
    }
    const phone = await result(() => referencePlan.decodeReference(header(8064, 6048))), scan = await result(() => referencePlan.decodeReference(header(14043, 9933)))
    check(untyped === 'opened' && wrongType === 'opened', 'images open without a file type or with a wrong one')
    check(/not a readable/.test(unreadable) && /under 30 MB/.test(tooBig) && /could not be opened/.test(phone) && /under 64 megapixels/.test(scan), `48 megapixel photos are not refused for their size, and every refusal says why (${phone})`)
    let replaced = 0
    const before = store.getState().plans['check:files']
    const failing = await result(() => store.getState().load('check:files', new File([bytes], 'next.png'), async () => { replaced++; throw new userErrors.UserError('no copy') }))
    await result(() => store.getState().load('check:files', new File(['no image'], 'bad.png'), async () => { replaced++ }))
    check(failing === 'no copy' && replaced === 1 && store.getState().plans['check:files'] === before, 'a copy is only made once the new image was opened, and without it nothing is replaced')
    store.getState().remove('check:files')
    const { warn } = console
    console.warn = () => {}
    check(userErrors.errorText(new Error('technical'), 'For users') === 'For users' && userErrors.errorText(new userErrors.UserError('Translated'), 'x') === 'Translated' && new projects.ProjectError('unreadable') instanceof userErrors.UserError, 'only messages meant for users are shown')
    console.warn = warn
  }

  // Why a place is no room: a mask of 300 x 200 cells, 2 cm each, with walls 8 cells thick around the middle
  {
    const why = (build, point, { rooms = [], excluded = [], outer = true } = {}) => {
      const width = 300, height = 200, data = new Uint8ClampedArray(width * height * 4)
      const fill = (x0, y0, x1, y1, value = 210) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) data[(y * width + x) * 4 + 3] = value }
      if (outer) { fill(20, 20, 279, 27); fill(20, 172, 279, 179); fill(20, 20, 27, 179); fill(272, 20, 279, 179) }
      build(fill)
      return planGaps.explainArea({ data, width, height }, 6, { x: point[0] / width, y: point[1] / height }, rooms, excluded, 1.5)
    }
    const gapAt = (gap, x, y, reach = 6) => Math.hypot((gap.from.x + gap.to.x) / 2 * 300 - x, (gap.from.y + gap.to.y) / 2 * 200 - y) < reach
    const corner = why((fill) => fill(28, 20, 39, 27, 0), [150, 100])
    check(corner.kind === 'open' && corner.gaps.length === 1 && gapAt(corner.gaps[0], 33.5, 23.5) && near(corner.gaps[0].widthM, .24, .03) && near(corner.area, inner, .5), `the gap beside a corner is found, with its size (${corner.gaps?.map((gap) => gap.widthM.toFixed(2))})`)
    const twoGaps = why((fill) => { fill(100, 20, 144, 27, 0); fill(272, 80, 279, 99, 0) }, [60, 150])
    check(twoGaps.kind === 'open' && twoGaps.gaps.length === 2 && twoGaps.gaps.some((gap) => gapAt(gap, 122, 23.5)) && twoGaps.gaps.some((gap) => gapAt(gap, 275.5, 89.5)), 'every gap of an area is found')
    const pixelGap = why((fill) => fill(150, 20, 150, 27, 0), [60, 150])
    check(pixelGap.kind === 'open' && pixelGap.gaps.length === 1 && gapAt(pixelGap.gaps[0], 150, 23.5) && near(pixelGap.gaps[0].widthM, .02, .01), 'a gap of a single pixel is found')
    // Behind a cupboard that nearly closes off a corner: its narrow side is not the gap
    const nook = why((fill) => { fill(28, 60, 50, 64); fill(56, 28, 60, 64); fill(200, 172, 239, 179, 0) }, [40, 44])
    check(nook.kind === 'open' && nook.gaps.length === 1 && gapAt(nook.gaps[0], 219.5, 175.5), 'a nook behind furniture is part of the larger area around it')
    // Cut off by the edge of the image, with part of the wall still on it; without any of it, a whole side is missing
    const cutOff = why((fill) => { fill(0, 60, 120, 67); fill(0, 130, 120, 137); fill(113, 60, 120, 137); fill(0, 60, 5, 105) }, [60, 100], { outer: false })
    const wholeSide = why((fill) => { fill(0, 60, 120, 67); fill(0, 130, 120, 137); fill(113, 60, 120, 137) }, [60, 100], { outer: false })
    check(cutOff.kind === 'open' && cutOff.gaps.length === 1 && gapAt(cutOff.gaps[0], 3, 117.5) && wholeSide.kind === 'outside', 'a room that is cut off by the edge of the image is open there')
    const noWalls = [why(() => {}, [10, 10]), why(() => {}, [290, 190]), why((fill) => fill(28, 20, 271, 27, 0), [150, 100]), why(() => {}, [150, 100], { outer: false }), why((fill) => fill(0, 190, 299, 192), [150, 186])]
    check(noWalls.every((answer) => answer.kind === 'outside'), `places outside, and a room without one of its walls, get no gaps (${noWalls.map((answer) => answer.kind)})`)
    const smallArea = why((fill) => { fill(28, 78, 78, 81); fill(78, 28, 81, 81) }, [50, 50]), narrowArea = why((fill) => fill(56, 28, 59, 171), [38, 100])
    const closedRoom = why(() => {}, [150, 100])
    check(smallArea.kind === 'closed' && smallArea.problem === 'small' && near(smallArea.area, 1, .05) && narrowArea.kind === 'closed' && narrowArea.problem === 'narrow' && closedRoom.kind === 'outdated', 'a closed area that is no room says why')
    const onWall = why(() => {}, [24, 100]), asRoom = why(() => {}, [150, 100], { rooms: [box(7, 200, 200, 600, 600)] }), leftOut = why(() => {}, [150, 100], { excluded: [box(1, 0, 0, 50, 50), box(2, 200, 200, 600, 600)] })
    check(onWall.kind === 'wall' && asRoom.kind === 'room' && asRoom.room === 7 && leftOut.kind === 'excluded' && leftOut.index === 1, 'walls, rooms and rooms the user left out are told apart')
    // A point exactly between two rows of a region must not miss both
    const rowRoom = { ...box(3, 0, 0, 1000, 1000), regionPath: 'M0 499.9999h1000v5h-1000Z M0 480h1000v19.9998h-1000Z' }
    check(why(() => {}, [150, 99.99999], { rooms: [rowRoom] }).kind === 'room', 'a point between two rows of a room belongs to it')
    const stroke = planGaps.closingEdit({ from: { x: .1, y: .2 }, to: { x: .3, y: .2 }, widthM: 2 }, 'door', .2, 10, 1.5)
    const tinyStroke = planGaps.closingEdit({ from: { x: .1, y: .2 }, to: { x: .1, y: .203 }, widthM: .02 }, 'wall', .2, 10, 1.5)
    check(stroke.tool === 'door' && near(stroke.from.x, .107, .0001) && near(stroke.to.x, .293, .0001) && stroke.thicknessM === .2 && tinyStroke.from.y > .2 && tinyStroke.to.y < .203 && tinyStroke.from.y < tinyStroke.to.y, 'a closing stroke reaches just into both walls and keeps its direction')
  }

  // Ranking: a page frame goes around the plan, an open plan does not; rooms should have doors
  const ranked = (rooms, openings = []) => {
    const width = 200, height = 200, mask = new Uint8ClampedArray(width * height * 4)
    for (let i = 0; i < width * height; i++) mask.set([239, 68, 68, 210], i * 4)
    for (const [x0, y0, x1, y1] of [[0, 0, 199, 4], [0, 195, 199, 199], [0, 0, 4, 199], [195, 0, 199, 199]]) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) mask[(y * width + x) * 4 + 3] = 0
    for (const entry of rooms) for (const [x, y, w, h] of regions.regionRuns(entry.regionPath)) for (let cy = Math.round(y / 5); cy < Math.round((y + h) / 5); cy++) for (let cx = Math.round(x / 5); cx < Math.round((x + w) / 5); cx++) mask[(cy * width + cx) * 4 + 3] = 0
    for (const [x0, y0, x1, y1] of openings) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) mask.set([249, 115, 22, 210], (y * width + x) * 4)
    return auto.measureDetection({ rooms, mask, width, height, widthM: 10, skippedAt: [] })
  }
  const openPlan = [box(1, 100, 100, 400, 200), box(2, 100, 320, 200, 200), box(3, 520, 100, 380, 800), box(4, 100, 540, 400, 360)]
  const frame = { ...box(5, 50, 50, 900, 900), regionPath: 'M50 50h900v25h-900Z M50 925h900v25h-900Z M50 75h25v850h-25Z M925 75h25v850h-25Z' }
  const openMeasures = ranked(openPlan), frameMeasures = ranked([...openPlan, frame])
  check(!openMeasures.framed && frameMeasures.framed && !ranked([openPlan[0]]).framed && auto.scoreDetection(openMeasures, openMeasures.enclosed) > auto.scoreDetection({ ...openMeasures, framed: true }, openMeasures.enclosed), 'a frame around the page is recognized, and a large open room is not taken for one')
  // 0.8 m of door in the wall between rooms 1 and 3 (x 500 to 520), and a speck that is too small for a door
  const withDoor = ranked(openPlan, [[100, 30, 103, 45]]), withSpeck = ranked(openPlan, [[100, 30, 103, 33]])
  check(withDoor.access === .5 && withSpeck.access === 0 && openMeasures.access === 0 && auto.scoreDetection(withDoor, withDoor.enclosed) > auto.scoreDetection(openMeasures, openMeasures.enclosed), `rooms that can be reached through a door make a result more plausible (${withDoor.access}, ${withSpeck.access})`)
  const asChoice = (preset, rooms, measures) => ({ preset, result: { rooms }, measures })
  const poorMeasures = { ...openMeasures, rooms: 1, enclosed: openMeasures.enclosed * .1, roomShare: .3, fill: .5, continuity: .5 }
  check(auto.rankDetections([asChoice('simple', openPlan, openMeasures), asChoice('hatched', [openPlan[1]], poorMeasures)]).map((entry) => entry.preset).join() === 'simple', 'a result far worse than the best one is not offered')

  // In the background: the same result, and it can be cancelled
  const jobPlan = { image: blue.canvas, width: blue.widthM }
  const inBackground = (await detector.detectRooms(jobPlan, [detection.DETECTION_PRESETS.simple], [edit], new AbortController().signal, true))[0]
  const onPage = detection.detectPixels(blueInput, detection.DETECTION_PRESETS.simple, [edit])
  check(JSON.stringify(inBackground.result.rooms) === JSON.stringify(onPage.rooms) && inBackground.result.mask.every((value, i) => value === onPage.mask[i]) && JSON.stringify(inBackground.measures) === JSON.stringify(auto.measureDetection(onPage)), 'detection in the background gives exactly the same result as on the page')
  const stop = new AbortController()
  const stopped = detector.detectRooms(jobPlan, presets.map(([, options]) => options), [], stop.signal).then(() => 'finished', (error) => detector.isAbort(error) ? 'cancelled' : 'failed')
  setTimeout(() => stop.abort(), 60)
  const already = new AbortController()
  already.abort()
  check(await stopped === 'cancelled' && await detector.detectRooms(jobPlan, [{}], [], already.signal).then(() => 'finished', (error) => detector.isAbort(error) ? 'cancelled' : 'failed') === 'cancelled', 'a detection can be cancelled before and while it runs')

  // A 2 m door candidate on a facade becomes a sliding glass door instead of being rejected
  const maskSize = 200
  const doorMask = new ImageData(maskSize, maskSize)
  for (let y = 19; y < 23; y++) for (let x = 60; x < 100; x++) doorMask.data.set([249, 115, 22, 255], (y * maskSize + x) * 4)
  const oneRoom = [{ id: 1, name: 'Living', x: .1, y: .1, width: .8, height: .8, widthM: 8, depthM: 8, area: 64, confidence: 1, regionPath: 'M100 100h800v800h-800Z', labelX: .5, labelY: .5 }]
  const slidingImport = importer.buildFloorPlanImport({ width: 10, aspect: 1, x: 0, z: 0, rotation: 0 }, oneRoom, doorMask, { doors: true, windows: false })
  const sliding = slidingImport.items.find((item) => item.kind === 'door')
  check(sliding?.variant === 'sliding' && Math.abs((sliding.len ?? 0) - 2) < .11, 'wide exterior door candidates become sliding glass doors')

  // Where the hinge is and how a door opens: read from its symbol, then turned with the plan
  {
    /** A door in a wall, 1 cm per pixel. From the gap the wall runs along x, and the door opens to +y; `turn` swaps x and y. */
    const draw = ({ hinge = -1, side = 1, turn = false, style = 'open', light = false }) => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 400
      const g = canvas.getContext('2d')
      g.fillStyle = light ? '#1f4e9c' : '#fff'; g.fillRect(0, 0, 400, 400)
      g.strokeStyle = g.fillStyle = light ? '#fff' : '#111'
      if (turn) g.transform(0, 1, 1, 0, 0, 0)
      g.fillRect(40, 190, 115, 20); g.fillRect(245, 190, 115, 20)
      g.translate(200, side < 0 ? 190 : 210)
      g.scale(hinge, side)
      g.lineWidth = 2.5
      g.beginPath()
      const angle = style === 'ajar' ? Math.PI / 4 : Math.PI / 2
      if (style === 'open' || style === 'ajar') { g.moveTo(45, 0); g.arc(45, 0, 90, Math.PI, Math.PI - angle, true); g.lineTo(45, 0) }
      if (style === 'double') for (const end of [-45, 45]) { g.moveTo(end, 0); g.lineTo(end, 45); g.moveTo(0, 0); g.arc(end, 0, 45, end < 0 ? 0 : Math.PI, Math.PI / 2, end > 0) }
      if (style === 'both') for (const sign of [1, -1]) { g.moveTo(45, 0); g.lineTo(45, sign * 90); g.moveTo(-45, 0); g.arc(45, 0, 90, Math.PI, sign * Math.PI / 2, sign > 0) }
      if (style === 'line') { g.moveTo(45, 0); g.lineTo(-20, 65) }
      g.stroke()
      return { pixels: g.getImageData(0, 0, 400, 400).data, width: 400, height: 400, widthM: 4 }
    }
    const boxOf = (turn) => turn ? { x0: 190, y0: 155, x1: 209, y1: 244 } : { x0: 155, y0: 190, x1: 244, y1: 209 }
    const read = (options, wallColor) => planDoors.doorSymbolReader(draw(options), wallColor).read(boxOf(options.turn))
    const wrong = []
    for (const style of ['open', 'ajar']) for (const turn of [false, true]) for (const hinge of [-1, 1]) for (const side of [-1, 1]) {
      const found = read({ style, turn, hinge, side })
      // The hinge is drawn at x = 45 and mirrored by `hinge`
      if (found?.hinge !== (hinge > 0 ? 'high' : 'low') || found?.side !== side) wrong.push(`${style} ${turn} ${hinge} ${side}: ${JSON.stringify(found)}`)
    }
    check(!wrong.length, `the hinge and the side are read from doors drawn open and half open ${wrong.slice(0, 3).join('; ')}`)
    const light = read({ light: true, hinge: 1, side: -1 })
    check(light?.hinge === 'high' && light.side === -1, 'door symbols are also read from light lines on a dark background')
    const none = ['none', 'line', 'both'].map((style) => read({ style }))
    const large = planDoors.doorSymbolReader(draw({})).read({ x0: 20, y0: 190, x1: 380, y1: 209 })
    check(none.every((found) => found === null) && large === null, `without a clear symbol no direction is read (${JSON.stringify(none)})`)
    // Two leaves are wider than a single door can be
    const pair = draw({ style: 'double', side: -1 })
    const leaves = planDoors.doorSymbolReader({ ...pair, widthM: 8 }).read(boxOf(false))
    check(leaves?.hinge === null && leaves.side === -1, `two leaves show only the side (${JSON.stringify(leaves)})`)

    const size = 400, walls = new ImageData(size, size)
    const fill = (x, y, w, h, color) => { for (let row = y; row < y + h; row++) for (let column = x; column < x + w; column++) walls.data.set([...color, 210], (row * size + column) * 4) }
    for (const bar of [[40, 40, 320, 10], [40, 350, 320, 10], [40, 40, 10, 320], [350, 40, 10, 320], [40, 195, 320, 10]]) fill(...bar, [239, 68, 68])
    // 0.9 m: a wider one would become an opening without a hinge
    fill(178, 195, 45, 10, [249, 115, 22])
    const halves = [box(1, 125, 125, 750, 362), box(2, 125, 513, 750, 362)]
    const turned = []
    for (const rotation of [0, 90, 180, 270]) for (const hinge of ['low', 'high']) for (const side of [1, -1]) {
      const plan = { width: 8, aspect: 1, x: 3, z: -5, rotation }
      const make = (symbols) => importer.buildFloorPlanImport(plan, halves, walls, { doors: true, windows: false, adaptiveDoorWidths: true, symbols }).items.filter((item) => item.kind === 'door')
      const [door] = make({ width: size, height: size, read: () => ({ hinge, side }) })
      if (!door?.hinge || !door.swing) { turned.push(`${rotation}: no hinged door`); continue }
      const at = m.worldToImage(plan, door)
      const left = door.hinge === 'left' ? 1 : -1, inward = door.swing === 'in' ? 1 : -1
      const hingeAt = m.worldToImage(plan, { x: door.x - Math.cos(door.rot) * left, z: door.z + Math.sin(door.rot) * left })
      const opensTo = m.worldToImage(plan, { x: door.x + Math.sin(door.rot) * inward, z: door.z + Math.cos(door.rot) * inward })
      if (Math.sign(Math.round((hingeAt.x - at.x) * 100)) !== (hinge === 'low' ? -1 : 1) || Math.sign(Math.round((opensTo.y - at.y) * 100)) !== side) turned.push(`${rotation} ${hinge} ${side}`)
    }
    check(!turned.length, `doors keep their drawn hinge and side however the plan is turned ${turned.slice(0, 3).join('; ')}`)
    const plain = { width: 8, aspect: 1, x: 0, z: 0, rotation: 0 }
    const direction = (symbols) => importer.buildFloorPlanImport(plain, halves, walls, { doors: true, windows: false, symbols }).items.map((item) => `${item.hinge} ${item.swing}`).join()
    let asked = 0
    const other = { width: size - 1, height: size, read: () => { asked++; return { hinge: 'high', side: -1 } } }
    check(/^(left|right) (in|out)$/.test(direction(undefined)) && direction(undefined) === direction({ width: size, height: size, read: () => null }) && direction(other) === direction(undefined) && asked === 0, 'without a symbol, or with another image, the rules decide as before')
  }

  // Stairs are found by their treads, and nothing else with lines is taken for them
  {
    const size = 500
    /** 2 cm per pixel; `turn` swaps x and y */
    const draw = (paint, { turn = false, light = false } = {}) => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = size
      const g = canvas.getContext('2d')
      g.fillStyle = light ? '#1f4e9c' : '#fff'; g.fillRect(0, 0, size, size)
      if (turn) g.transform(0, 1, 1, 0, 0, 0)
      g.strokeStyle = g.fillStyle = light ? '#fff' : '#222'
      paint(g)
      return { pixels: g.getImageData(0, 0, size, size).data, width: size, height: size, widthM: 10 }
    }
    const find = (input, color) => planStairs.findStairs(polarity.brightnessOf(polarity.darkWalls(input.pixels, color)), size, size, .02)
    /** Horizontal lines: the flight runs from top to bottom */
    const lines = (g, { x = 200, y = 150, length = 50, step = 13, count = 12, color } = {}) => {
      if (color) g.fillStyle = color
      for (let i = 0; i < count; i++) g.fillRect(x, y + Math.round(i * step), length, 1)
    }
    const walls = (g) => { g.fillStyle = '#222'; g.fillRect(190, 140, 10, 180); g.fillRect(250, 140, 10, 180) }
    const flights = [
      (g) => lines(g),
      // Pale treads between dark walls, with the arrow across them
      (g) => { walls(g); lines(g, { color: '#c4c4c4' }); g.fillRect(224, 155, 1, 140) },
    ]
    const boxes = [false, true].flatMap((turn) => flights.map((flight) => {
      const found = find(draw(flight, { turn }))
      const { box, alongX, treads } = found[0] ?? {}
      const [a0, a1, b0, b1] = !box ? [] : turn ? [box.x0, box.x1, box.y0, box.y1] : [box.y0, box.y1, box.x0, box.x1]
      return found.length === 1 && treads === 12 && alongX === turn && Math.abs(a0 - 150) <= 2 && Math.abs(a1 - 293) <= 2 && Math.abs(b0 - 200) <= 3 && Math.abs(b1 - 249) <= 3
    }))
    // These few lines alone are not enough to recognize a dark background
    const inverted = find(draw((g) => lines(g), { light: true }), 'light')
    check(boxes.every(Boolean) && inverted.length === 1 && inverted[0].treads === 12, `stairs are found in both directions, with pale treads between dark walls and light on dark (${boxes.join()})`)
    const others = {
      boards: (g) => lines(g, { x: 50, length: 400, count: 20 }),
      tiles: (g) => { lines(g, { x: 50, length: 300, step: 15, count: 20 }); for (let x = 50; x <= 350; x += 15) g.fillRect(x, 150, 1, 285) },
      'small tiles': (g) => { lines(g, { length: 60, step: 15 }); for (let x = 200; x <= 260; x += 15) g.fillRect(x, 150, 1, 165) },
      hangers: (g) => lines(g, { step: 3, count: 40 }),
      shelves: (g) => lines(g, { count: 5 }),
      uneven: (g) => [0, 11, 28, 39, 57, 69, 86, 97].forEach((y) => g.fillRect(200, 150 + y, 50, 1)),
      'shifting ends': (g) => { for (let i = 0; i < 12; i++) g.fillRect(200 + (i % 2) * 25, 150 + i * 13, 50, 1) },
      hatching: (g) => { for (let i = 0; i < 60; i++) { g.beginPath(); g.moveTo(200, 150 + i * 5); g.lineTo(250, 100 + i * 5); g.stroke() } },
      'thick bars': (g) => { for (let i = 0; i < 12; i++) g.fillRect(200, 150 + i * 13, 50, 6) },
    }
    const mistaken = Object.entries(others).filter(([, paint]) => [false, true].some((turn) => find(draw(paint, { turn })).length)).map(([name]) => name)
    check(!mistaken.length, `boards, tiles, hangers, shelves and hatching are no stairs ${mistaken.join()}`)

    // Suggested where they are drawn, however the plan is turned, and only added when asked
    const input = draw((g) => lines(g))
    const halves = [box(1, 50, 50, 900, 890)], mask = new ImageData(size, size)
    for (let i = 0; i < size; i++) for (let w = 15; w < 25; w++) for (const [x, y] of [[i, w], [i, size - 1 - w], [w, i], [size - 1 - w, i]]) mask.data.set([239, 68, 68, 210], (y * size + x) * 4)
    const make = (rotation, room = halves) => {
      const plan = { width: 10, aspect: 1, x: 4, z: -3, rotation }
      const made = importer.buildFloorPlanImport(plan, room, mask, { doors: false, windows: false })
      return { plan, preview: { ...made, suggestions: planSuggestions.suggestItems(plan, input, undefined, made) } }
    }
    const turned = [0, 90, 180, 270].map((rotation) => {
      const { plan, preview } = make(rotation), [suggestion] = preview.suggestions
      if (preview.suggestions.length !== 1 || !suggestion.fits || preview.items.length) return false
      const { item } = suggestion, at = m.worldToImage(plan, item)
      const up = m.worldToImage(plan, { x: item.x - Math.sin(item.rot), z: item.z - Math.cos(item.rot) })
      // The drawn flight runs from top to bottom
      return item.kind === 'stairs' && !item.len && Math.abs(at.x - .45) < .006 && Math.abs(at.y - .4435) < .006 && Math.abs(up.x - at.x) < .001 && Math.abs(Math.abs(up.y - at.y) - .1) < .001
    })
    check(turned.every(Boolean), `stairs are suggested where they are drawn, in their direction, however the plan is turned (${turned.join()})`)
    const { preview } = make(0), id = preview.suggestions[0].item.id, untouched = JSON.stringify(preview)
    const added = planSuggestions.toggleSuggestion(preview, id), around = planSuggestions.turnSuggestion(added, id)
    const removed = planSuggestions.toggleSuggestion(around, id)
    const half = Math.abs(Math.abs(around.items[0].rot - added.items[0].rot) - Math.PI) < 1e-9
    check(added.items.length === 1 && rulesModel.checkItem({ id: 'l', name: '', rooms: added.rooms, items: added.items }, added.items[0], id).ok && half && around.suggestions[0].item.rot === around.items[0].rot && removed.items.length === 0 && planSuggestions.toggleSuggestion(preview, 'other') === null && JSON.stringify(preview) === untouched, 'a suggestion is added, turned around and taken out again without changing anything else')
    const small = make(0, [box(1, 405, 270, 90, 360)]).preview, outside = make(0, [box(1, 50, 50, 900, 890, { spaceType: 'patio' })]).preview
    const tight = small.suggestions[0]
    // Something else is there by the time it is added
    const taken = { ...preview, items: [{ id: 'sofa', kind: 'sofa', x: preview.suggestions[0].item.x, z: preview.suggestions[0].item.z, rot: 0 }] }
    check(small.suggestions.length === 1 && !tight.fits && planSuggestions.toggleSuggestion(small, tight.item.id) === null && outside.suggestions.length === 0 && planSuggestions.toggleSuggestion(taken, id) === null, `stairs that do not fit cannot be added, and steps outside are not suggested (${small.suggestions.length}, ${tight?.fits}, ${outside.suggestions.length})`)
    // With a narrow gap their treads are too long for one flight
    const room = make(0), pairs = [255, 262].map((x) => draw((g) => { lines(g); lines(g, { x }) }))
    const suggested = pairs.map((pair) => planSuggestions.suggestItems(room.plan, pair, undefined, room.preview).length)
    check(find(pairs[1]).length === 2 && suggested.join() === '0,0', 'two flights beside each other are one staircase with a landing, so neither is suggested')
  }

  // Generated walls are where the detection has them, not on the 10 cm grid
  {
    const pixels = 1000, metres = 10
    // Inner faces of two rooms in centimetres, with a 24 cm wall between them
    const faces = [[103, 107, 331, 483], [458, 107, 399, 483]]
    const wallMask = new ImageData(pixels, pixels)
    for (let y = 80; y < 620; y++) for (let x = 80; x < 880; x++) if (!faces.some(([fx, fy, w, h]) => x >= fx && x < fx + w && y >= fy && y < fy + h)) wallMask.data.set([239, 68, 68, 210], (y * pixels + x) * 4)
    const build = (rooms, mask = wallMask, width = metres, rotation = 0) => importer.buildFloorPlanImport({ width, aspect: 1, x: 0, z: 0, rotation }, rooms, mask, { doors: false, windows: false, cleanGeometry: true })
    const rooms = faces.map(([x, y, w, h], index) => box(index + 1, x, y, w, h))
    const made = build(rooms).rooms
    const edges = (room) => [room.x + 5, room.z + 5, room.x + room.w + 5, room.z + room.d + 5].map((value) => Math.round(value * 1000))
    // Outer walls lie half a wall outside the inner face, the shared one in the middle
    check(edges(made[0]).join() === '980,1020,4460,5950' && edges(made[1]).join() === '4460,1020,8620,5950', `rooms are generated at their exact size (${edges(made[0])}; ${edges(made[1])})`)
    const turned = build(rooms, wallMask, metres, 90).rooms
    check(Math.abs(turned[0].w - made[0].d) < .0011 && Math.abs(turned[0].d - made[0].w) < .0011 && Math.abs(Math.abs(geometryModel.rectsOf(turned[0])[0].x - turned[1].x)) < .0011, 'a turned reference gives the same sizes')
    const patio = build(faces.map(([x, y, w, h], index) => box(index + 1, x, y, w, h, index ? {} : { spaceType: 'garden' }))).rooms
    check(edges(patio[0])[0] === 1030 && edges(patio[0])[2] === 4460, `an outdoor space ends where it was drawn (${edges(patio[0])})`)

    const apartment = { width: metres, aspect: 1, x: 0, z: 0, rotation: 0 }
    const kinds = (aboveStreet) => ['patio', 'garden', 'lawn', 'balcony', 'indoor'].map((spaceType) => importer.buildFloorPlanImport(apartment, [{ ...rooms[0], spaceType }], wallMask, { doors: false, windows: false, aboveStreet }).rooms[0])
      .map((room) => `${room.type ?? 'room'} ${room.floor}`).join()
    check(kinds(false) === 'garden paving,garden grass,garden grass,balcony deck,room wood' && kinds(true) === 'terrace paving,garden grass,garden grass,balcony deck,room wood', `in a flat above the street a patio becomes a terrace, so it stays on its floor (${kinds(true)})`)

    // Two walls 14 cm apart on one grid line, with a hall between them: each gets its own place
    const apart = [[100, 100, 300, 300], [410, 100, 390, 300], [100, 410, 700, 100], [100, 520, 314, 300], [424, 520, 376, 300]]
    const apartMask = new ImageData(pixels, pixels)
    for (let y = 80; y < 840; y++) for (let x = 80; x < 820; x++) if (!apart.some(([fx, fy, w, h]) => x >= fx && x < fx + w && y >= fy && y < fy + h)) apartMask.data.set([239, 68, 68, 210], (y * pixels + x) * 4)
    const plan = build(apart.map(([x, y, w, h], index) => box(index + 1, x, y, w, h)), apartMask).rooms
    const right = (index) => Math.round((plan[index].x + plan[index].w + 5) * 1000)
    check(right(0) === 4050 && right(3) === 4190 && plan.every((room) => !room.parts), `walls apart from each other get their own lines without steps (${right(0)}, ${right(3)})`)

    // Random partitions, also with noise: nothing overlaps, no room is lost, lines stay apart
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    let wrong = 0
    for (let round = 0; round < 60; round++) {
      const nx = 12 + Math.floor(random() * 20), nz = 12 + Math.floor(random() * 20), cells = new Int32Array(nx * nz)
      for (let index = 0; index < 8; index++) {
        const x = Math.floor(random() * (nx - 4)), z = Math.floor(random() * (nz - 4)), w = 2 + Math.floor(random() * 10), d = 2 + Math.floor(random() * 10)
        for (let row = z; row < Math.min(nz, z + d); row++) for (let column = x; column < Math.min(nx, x + w); column++) cells[row * nx + column] = index + 1
      }
      const size = 300, shake = () => Math.round((random() - .5) * 40)
      // Detected regions that only roughly follow the cells
      const found = Array.from({ length: 8 }, () => [])
      for (let row = 0; row < nz; row++) for (let column = 0; column < nx; column++) {
        const room = cells[row * nx + column]
        if (room) found[room - 1].push([Math.max(0, column / nx * 1000 + shake()), Math.max(0, row / nz * 1000 + shake()), 1000 / nx, 1000 / nz])
      }
      const result = planLines.exactPartition({ cells, nx, nz, xs: Float64Array.from({ length: nx + 1 }, (_, i) => i / 10), zs: Float64Array.from({ length: nz + 1 }, (_, i) => i / 10) }, { regions: found, open: Array(8).fill(false), width: size, height: size, barrier: (index) => index % 3 === 0 })
      const ascending = (list) => list.every((value, index) => !index || value > list[index - 1] - 1e-9)
      const walls = (across, count, other, at) => Array.from(across).filter((_, line) => Array.from({ length: other }, (_, q) => q).some((q) => (line ? at(line - 1, q) : 0) !== (line < count ? at(line, q) : 0)))
      const wallXs = walls(result.xs, result.nx, result.nz, (x, z) => result.cells[z * result.nx + x]), wallZs = walls(result.zs, result.nz, result.nx, (z, x) => result.cells[z * result.nx + x])
      const same = [...new Set(cells)].sort().join() === [...new Set(result.cells)].sort().join()
      const spaced = [wallXs, wallZs].every((list) => list.every((value, index) => !index || value - list[index - 1] > .0799))
      // Going through the rows and columns, the order of rooms is the one of the grid
      if (!same || !ascending(Array.from(result.xs)) || !ascending(Array.from(result.zs)) || !spaced || result.cells.length !== result.nx * result.nz) wrong++
    }
    check(wrong === 0, `moved lines keep every room, their order and their distance on random plans (${wrong} of 60 wrong)`)

    const wide = performance.now()
    build(rooms, wallMask, 100)
    check(performance.now() - wide < 3000, `the largest allowed width stays fast (${Math.round(performance.now() - wide)} ms)`)

    // A window drawn inside the room is furniture; in or behind the wall it is a window
    const windowAt = (top) => {
      const mask = new ImageData(new Uint8ClampedArray(wallMask.data), pixels, pixels)
      for (let y = top; y < top + 14; y++) for (let x = 200; x < 320; x++) mask.data.set([59, 130, 246, 210], (y * pixels + x) * 4)
      return importer.buildFloorPlanImport({ width: metres, aspect: 1, x: 0, z: 0, rotation: 0 }, rooms, mask, { doors: false, windows: true }).items.length
    }
    check(windowAt(88) === 1 && windowAt(122) === 0, 'a window shape inside a room is not put into the wall')

    const looks = [['Bathroom'], ['Garage'], ['Balcony'], ['Kitchen'], ['Bedroom'], ['Garden room', { spaceType: 'indoor' }], ['Patio'], ['Den']]
      .map(([name, more], index) => ({ name, ...more, look: build([{ ...rooms[0], id: index, name, ...more }]).rooms[0] }))
      .map(({ name, look }) => `${name} ${look.type ?? 'room'} ${look.floor}`)
    check(looks.join('; ') === 'Bathroom room tile; Garage garage concrete; Balcony balcony deck; Kitchen room tile; Bedroom room carpet; Garden room room wood; Patio garden paving; Den room wood', `generated rooms get their type and floor from what they are (${looks.join('; ')})`)
  }

  // Many doors along one hall: the swing search stays local and finishes quickly
  const hall = [{ id: 'hall', name: 'Hall', x: 0, z: 0, w: 40, d: 2, floor: 'wood' }, ...Array.from({ length: 16 }, (_, i) => ({ id: `r${i}`, name: `R${i}`, x: i * 2.5, z: 2, w: 2.5, d: 3, floor: 'wood' }))]
  const many = Array.from({ length: 16 }, (_, i) => ({ id: `d${i}`, kind: 'door', x: i * 2.5 + 1.25, z: 2 - .21, rot: Math.PI, swing: 'in' }))
  const started = performance.now()
  importer.fitDoorSwingCombination(hall, [], many)
  check(performance.now() - started < 3000, 'door swing search is bounded on plans with many doors')
  return checks
}, { styles: SAMPLE_STYLES, randomSource: drawRandomPlan.toString(), scoreSource: scorePlan.toString(), drawSource: drawSample.toString(), accuracySource: sampleAccuracy.toString() })

for (const result of results) {
  if (!result.condition) failures += 1
  console.log(`${result.condition ? 'PASS' : 'FAIL'} ${result.name}`)
}

// A text that is the same as in English in every language was never translated; the i18n check counts it as present
const { readFileSync: readLocale, readdirSync } = await import('node:fs')
const locales = readdirSync('src/i18n/locales').map((name) => JSON.parse(readLocale(`src/i18n/locales/${name}`, 'utf8')))
const NAMES = new Set(['Home Assistant', 'SUV'])
const untranslated = Object.keys(locales[0]).filter((key) => !NAMES.has(key) && locales.every((locale) => locale[key] === key))
report(!untranslated.length, `every text is translated ${untranslated.slice(0, 5).join(' | ')}`)

await page.waitForSelector('body[data-ready="1"]')
await page.evaluate(() => window.__homescape.setMode('edit'))
await page.waitForTimeout(300)
const upload = page.getByLabel('Upload reference image')
const floorPlanPng = await page.evaluate(() => {
  const canvas = document.createElement('canvas')
  canvas.width = 800
  canvas.height = 600
  const context = canvas.getContext('2d')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, 800, 600)
  context.strokeStyle = '#111'
  context.lineWidth = 18
  context.lineCap = 'square'
  context.strokeRect(45, 45, 710, 510)
  context.beginPath()
  context.moveTo(400, 45)
  context.lineTo(400, 555)
  context.moveTo(45, 300)
  context.lineTo(755, 300)
  context.stroke()
  return canvas.toDataURL('image/png').split(',')[1]
})
await upload.setInputFiles({ name: 'synthetic-floor-plan.png', mimeType: 'image/png', buffer: Buffer.from(floorPlanPng, 'base64') })
const step = (name) => page.locator(`[data-reference-plan] [data-guide-step="${name}"]`)
const goTo = async (name) => { await step(name).click(); await page.locator(`[data-reference-plan] [data-guide-step="${name}"][aria-current="step"]`).waitFor() }
const levelId = () => page.evaluate(() => window.__homescape.getState().layout.levelId)

// Step 1: the image. A floor with rooms is reported here, not at the end
const imageEditor = page.locator('[data-image-editor]')
await imageEditor.waitFor()
const firstFloor = await levelId()
report(await step('image').getAttribute('data-state') === 'attention' && await step('detect').isDisabled() && await step('review').isDisabled(), 'the guide starts with the image, and later steps wait for the earlier ones')
await imageEditor.locator('[data-add-floor]').click()
await page.waitForFunction((id) => window.__homescape.getState().layout.levelId !== id, firstFloor)
await imageEditor.waitFor()
report(await page.locator('[data-floor-check]').count() === 0 && await step('image').getAttribute('data-state') === 'done', 'a floor that is not empty is reported first, and the plan moves to a new floor')
const frameShape = async () => { const b = await page.locator('[data-image-overlay]').boundingBox(); return b.width / b.height }
const uprightShape = await frameShape()
await imageEditor.getByRole('button', { name: 'Turn right' }).click()
await page.waitForTimeout(100)
report(uprightShape > 1.2 && await frameShape() < .85, 'turning the image turns the whole frame')
await goTo('scale').catch(() => {})
await goTo('image')
report(await frameShape() < .85, 'image changes that are not applied yet survive looking at another step')
await imageEditor.getByRole('button', { name: 'Turn left' }).click()
await page.waitForTimeout(200)
const corner = imageEditor.locator('[data-crop-handle="se"]')
const cornerBox = await corner.locator('circle').last().boundingBox()
const overlayArea = await page.locator('[data-image-overlay]').boundingBox()
await page.mouse.move(cornerBox.x + cornerBox.width / 2, cornerBox.y + cornerBox.height / 2)
await page.mouse.down()
await page.mouse.move(overlayArea.x + overlayArea.width * .5, overlayArea.y + overlayArea.height * .5, { steps: 5 })
await page.mouse.up()
const eastX = () => imageEditor.locator('[data-crop-handle="e"] circle').last().getAttribute('cx').then(Number)
const draggedX = await eastX()
await imageEditor.locator('[data-crop-handle="e"]').focus()
await page.keyboard.press('ArrowRight')
const nudgedX = await eastX()
report(Math.abs(draggedX - 500) < 12 && Math.abs(nudgedX - draggedX - 2) < .01, `the crop follows its handles and the arrow keys (${draggedX}, ${nudgedX})`)
await imageEditor.locator('[data-image-next]').click()
await page.locator('[data-calibration]').waitFor()
await goTo('image')
report(await page.locator('[data-image-reset]').isVisible(), 'a cropped image can go back to the whole upload')
await page.locator('[data-image-reset]').click()
await page.locator('[data-image-reset]').waitFor({ state: 'detached' })
report(Math.abs(await frameShape() - uprightShape) < .02, 'going back restores the whole image')
await imageEditor.locator('[data-image-next]').click()
await page.locator('[data-calibration]').waitFor()
await page.getByRole('button', { name: 'Cancel', exact: true }).click()

const scaleCard = page.locator('[data-scale-source]')
const scaleSource = () => scaleCard.getAttribute('data-scale-source')
await scaleCard.waitFor()
report(await scaleSource() === 'none' && await step('detect').isDisabled(), 'detection waits until a scale is chosen')
await page.locator('[data-scale-estimate]').click()
report(await scaleSource() === 'estimated' && await step('detect').isEnabled() && await step('scale').getAttribute('data-state') === 'attention', 'an estimated scale is an explicit choice and stays marked')
// Headless Chrome reports en-US, so automatic units are feet and inches
const widthField = page.locator('#reference-width')
const automatic = await widthField.inputValue()
await scaleCard.locator('[data-unit-choice="metric"]').click()
const metric = await widthField.inputValue()
report(automatic === `32' 9½"` && metric === '10.00 m' && await scaleSource() === 'estimated', `changing units only changes how lengths are shown (${automatic}, ${metric})`)
await widthField.fill('1')
const whileTyping = await page.evaluate(() => document.querySelector('[data-scale-source]').getAttribute('data-scale-source'))
await widthField.fill('12')
await widthField.press('Enter')
report(whileTyping === 'estimated' && await scaleSource() === 'typed' && await widthField.inputValue() === '12.00 m', 'the reference width is applied on Enter, not while typing')
await widthField.fill('500')
await widthField.press('Enter')
const widthRefused = await widthField.getAttribute('aria-invalid') === 'true'
await widthField.press('Escape')
report(widthRefused && await widthField.inputValue() === '12.00 m', 'an impossible width is refused with a reason and Esc restores the old one')

const calibrateButton = page.getByRole('button', { name: 'Calibrate scale' })
const calibrationSurface = page.locator('[data-calibration]')
const scaleStatus = page.locator('[data-calibration-status]')
const statusCode = () => scaleStatus.getAttribute('data-calibration-status')
const applyScale = page.getByRole('button', { name: 'Apply scale' })
const calibrationPoint = async (x, y) => {
  const rect = await page.locator('[data-calibration-overlay]').boundingBox()
  return [rect.x + rect.width * x, rect.y + rect.height * y]
}
const dragLine = async (x1, y1, x2, y2) => {
  await page.mouse.move(...await calibrationPoint(x1, y1))
  await page.mouse.down()
  await page.mouse.move(...await calibrationPoint(x2, y2), { steps: 6 })
  await page.mouse.up()
}
await calibrateButton.click()
await calibrationSurface.waitFor()
const surfaceBox = await page.locator('[data-calibration-viewport]').boundingBox()
report(surfaceBox.width > 450 && await page.getByRole('navigation', { name: 'Build bar' }).count() === 0, 'calibration opens on the large surface and hides the 3D toolbars')
report(await statusCode() === 'no-lines' && await applyScale.isDisabled(), 'a scale cannot be applied without a line, and the reason is shown')
await page.mouse.move(...await calibrationPoint(.3, .4))
const themes = await page.evaluate(async () => {
  const surface = document.querySelector('[data-calibration]'), aside = surface.querySelector('aside')
  const read = () => [getComputedStyle(surface).backgroundColor, getComputedStyle(surface).color, getComputedStyle(aside).backgroundColor]
  const wait = () => new Promise((resolve) => setTimeout(resolve, 400))
  window.__homescape.setTheme('day'); await wait()
  const day = read()
  window.__homescape.setTheme('night'); await wait()
  const night = read()
  window.__homescape.setTheme('day'); await wait()
  return { day, night }
})
report(themes.day.every((color, i) => color !== themes.night[i]) && !themes.day[2].includes('rgba(0, 0, 0, 0)'), 'the large surface follows the day and night themes and its cards have a background')
report(await page.locator('[data-plan-loupe]').isVisible(), 'a magnifier shows the point under the pointer')
const pageZoom = await page.evaluate(() => new Promise((resolve) => {
  const node = document.querySelector('[data-calibration-viewport]')
  const event = new WheelEvent('wheel', { deltaY: -40, ctrlKey: true, bubbles: true, cancelable: true, clientX: 300, clientY: 300 })
  node.dispatchEvent(event)
  resolve(event.defaultPrevented)
}))
report(pageZoom, 'Ctrl plus the wheel zooms the plan, not the page')
await calibrationSurface.getByTitle('Fit to view').click()
await page.waitForTimeout(80)
// Two clicks make a line; Escape drops a first point without closing
await page.mouse.click(...await calibrationPoint(.1, .2))
await page.keyboard.press('Escape')
report(await calibrationSurface.isVisible() && await page.locator('[data-calibration-row]').count() === 0, 'Esc drops a started line without closing calibration')
await page.mouse.click(...await calibrationPoint(.1, .2))
await page.mouse.click(...await calibrationPoint(.9, .2))
const firstLength = page.locator('[data-calibration-row="1"] input')
await firstLength.waitFor()
await page.waitForTimeout(80)
report(await firstLength.evaluate((node) => node === document.activeElement) && await statusCode() === 'no-distance', 'two clicks draw a line and move on to its length')
await page.keyboard.type(`26' 3"`)
const typedHint = await page.locator('[data-calibration-row="1"]').textContent()
report(await statusCode() === 'single' && typedHint.includes(`26' 3"`) && await applyScale.isEnabled(), 'feet and inches can be typed while meters are shown')
// The second line starts at the same corner: the first line's handle must not be grabbed
await page.locator('[data-calibration-add]').click()
report(await firstLength.inputValue() === '8.001 m', 'a typed length is shown in the chosen units afterwards')
await dragLine(.1, .2, .1, .8)
const secondLength = page.locator('[data-calibration-row="2"] input')
await secondLength.waitFor()
await secondLength.fill('4.5 m')
report(await statusCode() === 'good' && await page.locator('[data-calibration-error]').count() === 2, 'a second line from the same corner checks the first one')
await secondLength.fill('4.8')
report(await page.locator('[data-calibration-stretch]').isVisible(), 'different horizontal and vertical scales offer to correct the image')
await secondLength.fill('nonsense')
report(await statusCode() === 'no-distance' && await applyScale.isDisabled(), 'unreadable text never keeps the previous length')
await secondLength.fill('4.5')
await secondLength.press('Enter')
const end = page.locator('[data-calibration-line="2"] [data-calibration-end="b"]')
const endY = () => end.locator('circle').first().getAttribute('cy').then(Number)
const beforeNudge = await endY()
await end.focus()
await page.keyboard.press('ArrowDown')
const oneStep = await endY() - beforeNudge
await page.keyboard.press('Shift+ArrowDown')
const tenSteps = await endY() - beforeNudge - oneStep
report(Math.abs(oneStep - 1.25) < 1e-6 && Math.abs(tenSteps - 12.5) < 1e-6, 'arrow keys move an end by one image pixel, with Shift by ten')
const beforeDrag = await endY()
const handle = await end.locator('circle').nth(2).boundingBox()
await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
await page.mouse.down()
await page.mouse.move(...await calibrationPoint(.1, .8), { steps: 5 })
await page.mouse.up()
report(Math.abs(await endY() - beforeDrag) > 5 && await page.locator('[data-calibration-row]').count() === 2, 'an end can be dragged without drawing another line')
await page.keyboard.press('Escape')
await page.keyboard.press('Escape')
report(await calibrationSurface.isVisible(), 'Esc never throws away drawn lines')
await page.keyboard.press('Control+z')
await page.locator('[data-calibration-row="1"]').click({ position: { x: 12, y: 12 } })
await page.keyboard.press('Delete')
report(await page.locator('[data-calibration-row]').count() === 1, 'Delete removes the selected line')
await goTo('image')
await goTo('scale')
report(await page.locator('[data-calibration-row]').count() === 1, 'lines that are not applied yet survive looking at another step')
await page.getByRole('button', { name: 'Cancel', exact: true }).click()
report(await calibrationSurface.count() === 0 && await scaleSource() === 'typed' && await widthField.inputValue() === '12.00 m', 'Cancel leaves the scale as it was')

// Apply a stretched result: proportions and width change together
await calibrateButton.click()
await calibrationSurface.waitFor()
await dragLine(.1, .2, .9, .2)
await page.locator('[data-calibration-row="1"] input').fill('8')
await page.locator('[data-calibration-add]').click()
await dragLine(.5, .1, .5, .9)
await page.locator('[data-calibration-row="2"] input').fill('6.6')
await page.getByRole('button', { name: 'Correct image and apply' }).click()
report(await step('detect').getAttribute('aria-current') === 'step', 'applying the scale continues with detection')
await goTo('scale')
const correctedWidth = parseFloat(await widthField.inputValue())
report(await scaleSource() === 'measured' && Math.abs(correctedWidth - 10) < .1, `correcting the image applies its scale (${correctedWidth} m)`)
await calibrationSurface.waitFor()
report(await statusCode() === 'good' && await page.locator('[data-calibration-row]').count() === 2 && await page.locator('[data-calibration-stretch]').count() === 0, 'saved measurements reopen and agree on the corrected image')
await page.keyboard.press('Escape')
report(await calibrationSurface.count() === 0, 'Esc closes calibration when nothing changed')

// The same file again is a new image without a scale, and replacing asks first
await goTo('image')
await upload.setInputFiles({ name: 'synthetic-floor-plan.png', mimeType: 'image/png', buffer: Buffer.from(floorPlanPng, 'base64') })
await page.locator('[data-replace-plan]').waitFor()
report(await step('scale').getAttribute('data-state') === 'done', 'another image never replaces a floor plan without asking')
await page.locator('[data-replace-confirm]').click()
await page.locator('[data-reference-plan] [data-guide-step="scale"][data-state="todo"]').waitFor()
report(await step('detect').isDisabled(), 'uploading an image again asks for its scale again')
await imageEditor.locator('[data-image-next]').click()
await widthField.fill('10 m')
await widthField.press('Enter')
await page.locator('[data-continue-detect]').click()
const workspace = page.locator('[data-floor-plan-workspace]')
await workspace.waitFor()
const workspaceOwnsTools = await page.getByRole('navigation', { name: 'Build bar' }).count() === 0 && await page.getByText('Manual corrections', { exact: true }).count() === 0
console.log(`${workspaceOwnsTools ? 'PASS' : 'FAIL'} 2D workspace suppresses duplicate 3D and sidebar correction controls`)
if (!workspaceOwnsTools) failures += 1
const pastBefore = await page.evaluate(() => {
  const state = window.__homescape.getState().layout
  const { levelId } = state
  state.setLayout(state.layout, state.unplaced)
  // setLayout opens the first floor: go back to the one with the workspace
  state.setLevel(levelId)
  return window.__homescape.getState().layout.past.length
})
await page.keyboard.press('Control+z')
const pastAfter = await page.evaluate(() => window.__homescape.getState().layout.past.length)
const undoIsolated = pastBefore > 0 && pastAfter === pastBefore
console.log(`${undoIsolated ? 'PASS' : 'FAIL'} Ctrl+Z in the 2D workspace never undoes the hidden 3D plan`)
if (!undoIsolated) failures += 1
const automaticFirst = await page.locator('[data-plan-auto]').getAttribute('aria-pressed') === 'true' && await page.locator('[data-tuning]').count() === 0
report(automaticFirst, 'a new plan starts with the automatic plan type')
await page.locator('[data-plan-type="detailed"]').click()
const settingsVisible = await page.getByText('Advanced detection settings', { exact: false }).first().isVisible() && await page.locator('[data-plan-type]').count() === 7
console.log(`${settingsVisible ? 'PASS' : 'FAIL'} detection settings remain in the sidebar`)
if (!settingsVisible) failures += 1
const overlay = page.locator('[data-floor-plan-overlay]')
await page.locator('[data-plan-type="simple"]').click()
await page.locator('[data-detect]').click()
const detectedOpenings = page.getByText('Detected opening candidates:', { exact: false })
await detectedOpenings.waitFor()
console.log('PASS detected door, window and wall-opening counts are shown before 3D preview')
await page.getByTitle('Add wall').click()
const brush = page.locator('[data-floor-plan-brush]')
await brush.fill('0.35')
const brushChanged = await brush.inputValue() === '0.35'
console.log(`${brushChanged ? 'PASS' : 'FAIL'} correction brush width is adjustable in the 2D toolbar`)
if (!brushChanged) failures += 1
const outdoorToolVisible = await page.getByTitle('Outdoor boundary').isVisible()
console.log(`${outdoorToolVisible ? 'PASS' : 'FAIL'} 2D toolbar exposes an outdoor boundary tool beside wall tools`)
if (!outdoorToolVisible) failures += 1
await page.locator('[data-floor-plan-legend]').click()
const legendVisible = await page.getByText('Repaired wall gaps', { exact: true }).isVisible()
console.log(`${legendVisible ? 'PASS' : 'FAIL'} overlay legend is available in the 2D toolbar`)
if (!legendVisible) failures += 1
await page.locator('[data-floor-plan-legend]').click()
const overlayBox = await overlay.boundingBox()
await page.mouse.move(overlayBox.x + overlayBox.width * 0.3, overlayBox.y + overlayBox.height * 0.4)
await page.mouse.down()
await page.mouse.move(overlayBox.x + overlayBox.width * 0.7, overlayBox.y + overlayBox.height * 0.4, { steps: 8 })
await page.mouse.up()
// Detection after a correction runs asynchronously; the workspace shows a busy state meanwhile
const notBusy = () => page.waitForSelector('section[aria-label="2D floor plan workspace"][aria-busy="false"]')
await page.waitForTimeout(50)
await notBusy()
const undo = page.locator('section[aria-label="2D floor plan workspace"] button[title="Undo"]')
const correctionRecorded = await undo.isEnabled()
console.log(`${correctionRecorded ? 'PASS' : 'FAIL'} wall correction uses the detector and creates an undo snapshot`)
if (!correctionRecorded) failures += 1
await undo.click()
const undoRestored = await undo.isDisabled()
console.log(`${undoRestored ? 'PASS' : 'FAIL'} workspace undo restores the previous correction snapshot`)
if (!undoRestored) failures += 1
await page.getByTitle('Wall opening').click()
await page.mouse.move(overlayBox.x + overlayBox.width * 0.5, overlayBox.y + overlayBox.height * 0.35)
await page.mouse.down()
await page.mouse.move(overlayBox.x + overlayBox.width * 0.5, overlayBox.y + overlayBox.height * 0.45, { steps: 8 })
await page.mouse.up()
await page.waitForTimeout(50)
await notBusy()
// Scale changes after detection: the correction session stays and the result is marked until it is detected again
const outdated = page.locator('[data-outdated="scale"]')
await goTo('scale')
await calibrationSurface.waitFor()
report(await workspace.count() === 0, 'calibration replaces the correction surface instead of stacking on it')
await widthField.fill('11')
await widthField.press('Enter')
await goTo('detect')
await outdated.waitFor()
report(await undo.isEnabled() && await step('detect').getAttribute('data-state') === 'attention', 'a new scale keeps the corrections and asks to detect again')
await goTo('scale')
await widthField.fill('10')
await widthField.press('Enter')
await goTo('detect')
report(await outdated.count() === 0, 'going back to the detected scale clears the notice')

// Room edits: on the plan itself, kept through new settings and painted walls, with undo
const roomsNow = () => page.evaluate(() => {
  const session = Object.values(window.__homescape.floorPlan().sessions).find((entry) => entry.rooms)
  return session && { names: session.rooms.map((room) => room.name ?? ''), count: session.rooms.length, excluded: session.excluded.length, edits: session.edits.length, history: session.history.length }
})
const clickRoom = async (x, y) => {
  const rect = await overlay.boundingBox()
  await page.mouse.click(rect.x + rect.width * x, rect.y + rect.height * y)
}
await page.getByTitle('Select room').click()
const start = await roomsNow()
await clickRoom(.2, .25)
const popover = page.locator('[data-room-popover]')
await popover.waitFor()
await popover.getByLabel('Room name').fill('Kitchen')
await popover.getByLabel('Room name').press('Enter')
await page.waitForFunction(() => document.querySelector('[data-floor-plan-overlay]').textContent.includes('Kitchen'))
report((await roomsNow()).names.includes('Kitchen'), 'a room can be renamed directly on the plan')
await page.keyboard.press('Escape')
await page.getByRole('button', { name: 'Open 2D workspace' }).click()
await overlay.waitFor()
await page.locator('[data-plan-type="colored"]').click()
report(await page.locator('[data-outdated="settings"]').isVisible() && (await roomsNow()).count === start.count, 'another plan type keeps the current rooms until a new detection succeeds')
await page.locator('[data-tuning="walls"]').fill('1')
await page.locator('[data-detect]').click()
await page.waitForTimeout(80)
await notBusy()
const again = await roomsNow()
report(again.names.includes('Kitchen') && again.edits === start.edits && await page.locator('[data-outdated]').count() === 0, 'detecting again keeps room names and painted corrections without asking')
await page.evaluate(() => {
  const original = CanvasRenderingContext2D.prototype.getImageData
  window.__restoreImageData = () => { CanvasRenderingContext2D.prototype.getImageData = original }
  CanvasRenderingContext2D.prototype.getImageData = () => { throw new Error('test failure') }
})
await page.locator('[data-detect]').click()
await page.locator('[data-detect-error]').waitFor()
await page.evaluate(() => window.__restoreImageData())
report(JSON.stringify(await roomsNow()) === JSON.stringify(again), 'a failed detection changes nothing and says why')
await page.locator('[data-detect-fresh]').click()
await page.waitForTimeout(80)
await notBusy()
const fresh = await roomsNow()
await undo.click()
const restored = await roomsNow()
report(!fresh.names.includes('Kitchen') && fresh.edits === 0 && restored.names.includes('Kitchen') && restored.edits === start.edits, 'starting without corrections is a separate choice, and undo brings them back')
await page.locator('[data-plan-type="simple"]').click()
await page.locator('[data-detect]').click()
await page.waitForTimeout(80)
await notBusy()
await page.locator('[data-continue-review]').click()
const board = overlay.locator('..')
const beforeTransform = await board.getAttribute('style')
const box = await workspace.boundingBox()
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
await page.mouse.wheel(0, -480)
await page.waitForTimeout(100)
const afterTransform = await board.getAttribute('style')
const zoomed = beforeTransform !== afterTransform
console.log(`${zoomed ? 'PASS' : 'FAIL'} workspace wheel changes only the viewport transform`)
if (!zoomed) failures += 1
await page.getByRole('button', { name: 'Return to 3D' }).first().click()
const returned = await workspace.count() === 0
console.log(`${returned ? 'PASS' : 'FAIL'} Return to 3D hides the workspace`)
if (!returned) failures += 1
await page.getByRole('button', { name: 'Open 2D workspace' }).click()
await workspace.waitFor()
const retained = await page.locator('section[aria-label="2D floor plan workspace"] button[title="Undo"]').isEnabled()
console.log(`${retained ? 'PASS' : 'FAIL'} correction session reopens with its undo history`)
if (!retained) failures += 1
const originalLevel = await page.evaluate(() => {
  const state = window.__homescape.getState().layout
  const id = state.levelId
  state.addLevel({})
  return id
})
await page.waitForTimeout(200)
const released = await workspace.count() === 0 && await page.getByRole('navigation', { name: 'Build bar' }).isVisible()
console.log(`${released ? 'PASS' : 'FAIL'} switching floors releases the workspace and restores the 3D toolbars`)
if (!released) failures += 1
await page.evaluate((id) => {
  const state = window.__homescape.getState().layout
  const added = state.levelId
  state.setLevel(id)
  if (added !== id) state.deleteLevel(added)
}, originalLevel)
await workspace.waitFor()
const reviewPanel = page.locator('[data-step-panel="review"]')
const unnamed = reviewPanel.locator('[data-review-task="unnamed"]')
const unnamedBefore = await unnamed.count()
const transformBefore = await board.getAttribute('style')
await unnamed.first().click()
await page.locator('[data-focus-marker]').waitFor()
// The marker is drawn one update before the view moves
const zoomedIn = await page.waitForFunction((before) => document.querySelector('[data-floor-plan-overlay]').parentElement.getAttribute('style') !== before, transformBefore, { timeout: 5000 }).then(() => true, () => false)
report(unnamedBefore > 0 && zoomedIn && await reviewPanel.locator('[data-room-actions]').count() === 1, 'an entry of the review list zooms to its place and selects the room')
await reviewPanel.getByLabel('Room name').fill('Study')
await reviewPanel.getByLabel('Room name').press('Enter')
await page.waitForTimeout(100)
report(await unnamed.count() === unnamedBefore - 1, 'the review list gets shorter as rooms are named')
const beforeExclude = await roomsNow()
await reviewPanel.locator('[data-room-exclude]').click()
const afterExclude = await roomsNow()
await reviewPanel.locator('[data-restore-excluded]').click()
const afterRestore = await roomsNow()
report(afterExclude.count === beforeExclude.count - 1 && afterExclude.excluded === 1 && afterRestore.count === beforeExclude.count && afterRestore.names.includes('Study'), 'an excluded room can be brought back with its name')
await reviewPanel.locator('[data-room-row]').nth(0).click()
await reviewPanel.locator('[data-room-merge]').click()
await reviewPanel.locator('[data-room-row]').nth(1).click()
const afterMerge = await roomsNow()
await page.getByTitle('Undo', { exact: true }).first().click()
report(afterMerge.count === beforeExclude.count - 1 && (await roomsNow()).count === beforeExclude.count, 'rooms merge by choosing the second one, and undo splits them again')
await reviewPanel.locator('[data-room-row]').nth(0).click()
const typeSelect = reviewPanel.getByLabel('Type', { exact: true })
await typeSelect.selectOption('lawn')
const outdoorSelected = await typeSelect.inputValue() === 'lawn'
console.log(`${outdoorSelected ? 'PASS' : 'FAIL'} detected room can be classified as a roofless outdoor space`)
if (!outdoorSelected) failures += 1
await page.evaluate(() => {
  // Always mutate through the app's test hook. Importing a store after HMR can
  // create a second zustand instance that the rendered application never sees.
  const state = window.__homescape.getState().layout
  const level = state.layout.levels.find((item) => item.id === state.levelId) ?? state.layout.levels[0]
  state.setLayout({ ...state.layout, levels: state.layout.levels.map((item) => item.id === level.id ? { ...item, rooms: [], items: [] } : item) }, state.unplaced)
  state.setLevel(level.id)
})
await page.getByRole('button', { name: 'Preview 3D floor plan' }).first().click()
await page.getByRole('button', { name: 'Generate 3D floor plan' }).waitFor()
const movablePreview = page.locator('[data-generated-preview-viewport]')
await movablePreview.waitFor()
const previewDialog = page.locator('section[aria-label="Generated room geometry preview"]')
await previewDialog.getByRole('button', { name: 'Corrected detection' }).click()
const correctedLayerSelected = await previewDialog.getByRole('button', { name: 'Corrected detection' }).getAttribute('aria-pressed') === 'true'
await previewDialog.getByRole('button', { name: 'Compare' }).click()
const compareLayerSelected = await previewDialog.getByRole('button', { name: 'Compare' }).getAttribute('aria-pressed') === 'true'
console.log(`${correctedLayerSelected && compareLayerSelected ? 'PASS' : 'FAIL'} preview switches between corrected detection and aligned comparison layers`)
if (!correctedLayerSelected || !compareLayerSelected) failures += 1
/** Corners of the plan on the screen: where the image has them, and where the generated geometry is drawn */
const previewCorners = (tab) => tab.evaluate(() => {
  const view = document.querySelector('[data-generated-preview-viewport]'), image = view.querySelector('img').getBoundingClientRect(), svg = view.querySelector('svg')
  const at = (x, y) => new DOMPoint(x, y).matrixTransform(svg.getScreenCTM())
  const first = at(0, 0), last = at(1000, svg.viewBox.baseVal.height)
  return { off: Math.max(Math.abs(first.x - image.left), Math.abs(first.y - image.top), Math.abs(last.x - image.right), Math.abs(last.y - image.bottom)), aspect: image.width / image.height }
})
report((await previewCorners(page)).off < 1, 'the comparison lines up with the image')
const previewContainsGeometry = await previewDialog.locator('[data-generated-geometry]').evaluate((svg) => {
  const box = svg.getBBox(), view = svg.viewBox.baseVal
  return box.x >= view.x - 10 && box.y >= view.y - 10 && box.x + box.width <= view.x + view.width + 10 && box.y + box.height <= view.y + view.height + 10
})
console.log(`${previewContainsGeometry ? 'PASS' : 'FAIL'} generated geometry viewBox contains the complete floor plan`)
if (!previewContainsGeometry) failures += 1
await previewDialog.getByTitle('Zoom in').click()
const previewZoomed = await previewDialog.getByText('125%', { exact: true }).isVisible()
const previewBoard = movablePreview.locator('[data-generated-preview-board]')
const boardBeforePan = await previewBoard.getAttribute('style')
const previewBox = await movablePreview.boundingBox()
await page.mouse.move(previewBox.x + previewBox.width * .65, previewBox.y + previewBox.height * .65)
await page.mouse.down()
await page.mouse.move(previewBox.x + previewBox.width * .35, previewBox.y + previewBox.height * .35, { steps: 6 })
await page.mouse.up()
const previewPanned = await previewBoard.getAttribute('style') !== boardBeforePan && (await previewCorners(page)).off < 1
console.log(`${previewZoomed && previewPanned ? 'PASS' : 'FAIL'} generated geometry preview automatically opens and supports zoom plus drag-to-pan`)
if (!previewZoomed || !previewPanned) failures += 1
await previewDialog.getByTitle('Fit to view').click()
await previewDialog.getByTitle('Zoom out').click()
const previewZoomsOut = await previewDialog.getByText('80%', { exact: true }).isVisible()
console.log(`${previewZoomsOut ? 'PASS' : 'FAIL'} generated geometry preview can zoom below 100 percent`)
if (!previewZoomsOut) failures += 1
// SVG groups are not consistently considered "visible" by Playwright even
// when their stroked child is on screen. Exercise the keyboard selection path.
await previewDialog.locator('[data-generated-door]').first().evaluate((element) => element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
const doorEditor = page.locator('[data-generated-door-editor]')
await doorEditor.waitFor()
const doorSelectable = await doorEditor.locator('[data-generated-door-width]').isVisible()
console.log(`${doorSelectable ? 'PASS' : 'FAIL'} generated doors are selectable and expose type, width, hinge or direction controls`)
if (!doorSelectable) failures += 1
const readiness = page.locator('[data-floor-plan-readiness]')
const readinessVisible = await readiness.isVisible()
const generationEnabled = await page.getByRole('button', { name: 'Generate 3D floor plan' }).isEnabled()
console.log(`${readinessVisible && generationEnabled ? 'PASS' : 'FAIL'} readiness report is shown and permits structurally valid generation`)
if (!readinessVisible || !generationEnabled) failures += 1
await page.keyboard.press('Escape')
await previewDialog.waitFor({ state: 'detached', timeout: 3000 }).catch(() => {})
report(await previewDialog.count() === 0 && await page.locator('[data-floor-plan-workspace]').isVisible() && await page.getByRole('button', { name: 'Generate 3D floor plan' }).isEnabled(), 'Escape closes only the 3D preview')
await page.getByRole('button', { name: 'Generate 3D floor plan' }).click()
const generated = await page.evaluate(async () => {
  const state = window.__homescape.getState().layout
  const level = state.layout.levels.find((item) => item.id === state.levelId)
  return {
    rooms: level.rooms.length,
    items: level.items.length,
    openings: level.items.filter((item) => item.kind === 'door' && item.variant === 'opening').length,
    outdoor: level.rooms.filter((room) => room.type === 'garden' && room.floor === 'grass').length,
    referenceVisible: Object.values(window.__homescape.floorPlan().plans).some((plan) => plan.visible),
    planView: window.__homescape.floorPlan().planView,
  }
})
const generatedRooms = generated.rooms > 0 && await workspace.count() === 0 && await page.getByRole('navigation', { name: 'Build bar' }).isVisible()
console.log(`${generatedRooms ? 'PASS' : 'FAIL'} corrected detection generates ${generated.rooms} native rooms and returns to 3D`)
if (!generatedRooms) failures += 1
await page.waitForTimeout(100)
const generatedMeshVisible = await page.evaluate(async () => {
  const state = window.__homescape.getState().layout
  const level = state.layout.levels.find((item) => item.id === state.levelId)
  const room = level.rooms[0]
  if (!room) return false
  const hit = await window.__homescape.pick(room.x + room.w / 2, 8, room.z + room.d / 2, 0, -1, 0)
  return Boolean(hit)
})
console.log(`${generatedMeshVisible ? 'PASS' : 'FAIL'} generated 3D meshes render immediately without entering and leaving Walk`)
if (!generatedMeshVisible) failures += 1
const manualOpening = generated.openings > 0
console.log(`${manualOpening ? 'PASS' : 'FAIL'} manually drawn wall opening generates a native doorless opening`)
if (!manualOpening) failures += 1
const outdoorGenerated = generated.outdoor > 0
console.log(`${outdoorGenerated ? 'PASS' : 'FAIL'} outdoor classification generates native roofless garden geometry`)
if (!outdoorGenerated) failures += 1
const clean3d = !generated.referenceVisible && !generated.planView
console.log(`${clean3d ? 'PASS' : 'FAIL'} generation hides the reference image and restores the angled 3D camera`)
if (!clean3d) failures += 1

// Phone: touch input, and units that follow Home Assistant (a fake live source, never a real home)
const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'en-US' })
await phone.goto(BASE)
await phone.waitForSelector('body[data-ready="1"]')
await phone.evaluate(() => {
  window.__homescape.setMode('edit')
  // Phones show the edit card only on an empty floor, which is also the only place a plan can be generated
  window.__homescape.getState().layout.addLevel({})
})
const openSheet = phone.locator('#panel-open-sheet')
if (await openSheet.isVisible().catch(() => false)) await openSheet.tap()
await phone.getByLabel('Upload reference image').setInputFiles({ name: 'phone-plan.png', mimeType: 'image/png', buffer: Buffer.from(floorPlanPng, 'base64') })
const phoneNext = phone.locator('[data-image-next]')
await phoneNext.waitFor()
const phoneSteps = await phone.locator('[data-image-editor] [data-guide-step]').first().isVisible()
const phoneFits = await phone.evaluate(() => document.querySelector('[data-image-editor]').scrollWidth <= innerWidth)
report(phoneSteps && phoneFits, 'on a phone the image step fits and shows the steps')
await phoneNext.tap()
await phone.getByRole('button', { name: 'Cancel', exact: true }).tap()
const phoneWidth = phone.locator('#reference-width')
await phoneWidth.waitFor()
const regional = await phoneWidth.inputValue()
await phone.evaluate(() => window.__homescape.fakeLive())
await phone.waitForFunction(() => document.querySelector('#reference-width')?.value === '10.00 m', null, { timeout: 5000 }).catch(() => {})
const fromHome = await phoneWidth.inputValue()
await phone.evaluate(() => window.__homescape.demo())
await phone.waitForFunction(() => document.querySelector('#reference-width')?.value !== '10.00 m', null, { timeout: 5000 }).catch(() => {})
report(regional.includes("'") && fromHome === '10.00 m' && await phoneWidth.inputValue() === regional, `automatic units follow Home Assistant and fall back to the region (${regional}, ${fromHome})`)
await phone.getByRole('button', { name: 'Calibrate scale' }).tap()
const phoneOverlay = phone.locator('[data-calibration-overlay]')
await phoneOverlay.waitFor()
await phone.waitForTimeout(150)
const phoneBox = await phoneOverlay.boundingBox()
const tap = (x, y) => phone.touchscreen.tap(phoneBox.x + phoneBox.width * x, phoneBox.y + phoneBox.height * y)
await tap(.1, .3)
await tap(.9, .3)
const phoneLength = phone.locator('[data-calibration-row="1"] input')
await phoneLength.waitFor()
report(!await phoneLength.evaluate((node) => node === document.activeElement), 'on touch two taps draw a line without opening the keyboard')
await phoneLength.fill('8 m')
const phoneApply = phone.getByRole('button', { name: 'Apply scale' })
const reachable = await phoneApply.evaluate((node) => {
  const rect = node.getBoundingClientRect()
  const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
  return rect.bottom <= innerHeight && rect.height >= 40 && (hit === node || node.contains(hit))
})
const overflow = await phone.evaluate(() => document.querySelector('[data-calibration]').scrollWidth > innerWidth)
report(reachable && !overflow, 'on a phone the list and Apply stay reachable, with no sideways scrolling')
await phoneApply.tap()
await phone.locator('[data-reference-plan] [data-guide-step="scale"][data-state="done"]').waitFor()
report(true, 'a scale can be set entirely by touch')
const phoneErrors = []
phone.on('pageerror', (error) => phoneErrors.push(error.message))
await phone.locator('[data-detect]').tap()
await phone.locator('[data-type-choice]').first().waitFor()
await phone.waitForTimeout(300)
const question = await phone.locator('[data-type-choices] p').first().evaluate((node) => {
  const rect = node.getBoundingClientRect()
  const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
  return hit === node
})
await phone.locator('[data-type-choice]').first().tap()
await phone.locator('[data-detect-result]').waitFor()
report(question && !phoneErrors.length, `on a phone the results start with the question and can be chosen ${phoneErrors.join('; ')}`)

// Automatic plan type, running detections and photos, in a browser where the background file can be slowed or blocked
const webpOf = async (tab, png) => Buffer.from(await tab.evaluate(async (data) => {
  const image = new Image()
  image.src = `data:image/png;base64,${data}`
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  canvas.getContext('2d').drawImage(image, 0, 0)
  return canvas.toDataURL('image/webp', 1).split(',')[1]
}, png.toString('base64')), 'base64')
const samplePng = async (tab, style, layout = 0) => Buffer.from(await tab.evaluate(async ({ source, style, layout }) => (await document.fonts.load('22px "Plus Jakarta Sans Variable"'), new Function(`return ${source}`)()(style, layout).canvas.toDataURL('image/png').split(',')[1]), { source: drawSample.toString(), style, layout }), 'base64')
const goToLab = async (name) => { await lab.locator(`[data-reference-plan] [data-guide-step="${name}"]`).click(); await lab.locator(`[data-reference-plan] [data-guide-step="${name}"][aria-current="step"]`).waitFor() }
const studio = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB' })
const lab = await studio.newPage()
const labErrors = []
lab.on('pageerror', (error) => labErrors.push(error.message))
let workerMode = 'normal'
let workerStarts = 0
// The worker's own request; the page imports the same file under its plain name
await lab.route(/floorPlanWorker\.ts\?.*worker_file/, async (route) => {
  workerStarts++
  if (workerMode === 'blocked') return route.abort()
  if (workerMode === 'slow') await new Promise((resolve) => setTimeout(resolve, 2500))
  return route.continue().catch(() => {})
})
await lab.goto(BASE)
await lab.waitForSelector('body[data-ready="1"]')
await lab.evaluate(() => { window.__homescape.setMode('edit'); window.__homescape.getState().layout.addLevel({}) })
await lab.getByLabel('Upload reference image').setInputFiles({ name: 'blue.webp', mimeType: 'image/webp', buffer: await webpOf(lab, await samplePng(lab, 'whiteOnBlue')) })
await lab.locator('[data-image-next]').click()
await lab.locator('#reference-width').fill('15 m')
await lab.locator('#reference-width').press('Enter')
await lab.locator('[data-continue-detect]').click()
report(await lab.locator('[data-wall-color-found="light"]').isVisible(), 'the Detect step says that it found light walls')
await lab.locator('[data-detect]').click()
await lab.locator('[data-type-choices]').waitFor()
const offered = await lab.locator('[data-type-choice]').count()
const labSession = () => lab.evaluate(() => {
  const session = Object.values(window.__homescape.floorPlan().sessions)[0]
  return session && { rooms: session.rooms?.map(({ x, y, width, height }) => ({ x, y, width, height })) ?? null, auto: session.autoType, preset: session.preset, history: session.history.length, names: session.rooms?.map((room) => room.name ?? ''), edits: session.edits.length, options: session.options }
})
const beforeChoice = await labSession()
report(offered >= 1 && offered <= 3 && !beforeChoice?.rooms && workerStarts === 1, `the automatic plan type offers ${offered} results and changes nothing before one is chosen`)
// The results appear under the pointer, which still rests where the button was
const shownFirst = await lab.locator('[data-type-choice]').first().getAttribute('data-shown') === 'true'
const secondChoice = offered > 1 ? await lab.locator('[data-type-choice]').nth(1).boundingBox() : null
let followsPointer = true
if (secondChoice) {
  await lab.mouse.move(secondChoice.x + 30, secondChoice.y + 30)
  await lab.mouse.move(secondChoice.x + 60, secondChoice.y + 40, { steps: 3 })
  await lab.waitForTimeout(100)
  followsPointer = await lab.locator('[data-type-choice]').nth(1).getAttribute('data-shown') === 'true'
  await lab.locator('[data-type-choice]').first().focus()
  await lab.waitForTimeout(100)
}
report(shownFirst && followsPointer, 'the most likely result is shown first, and another one only when the pointer moves over it')
const readOnlyTools = await lab.getByTitle('Add wall').isDisabled()
const shownMask = () => lab.locator('[data-floor-plan-workspace] img[src^="data:image/png"]').nth(1).getAttribute('src')
const firstMask = await shownMask()
let maskChanges = true
if (offered > 1) {
  await lab.locator('[data-type-choice]').nth(1).focus()
  await lab.waitForTimeout(100)
  maskChanges = await shownMask() !== firstMask && await lab.locator('[data-type-choice]').nth(1).getAttribute('data-shown') === 'true'
  await lab.locator('[data-type-choice]').nth(0).focus()
}
const inView = await lab.locator('[data-type-choice]').first().evaluate((node) => { const rect = node.getBoundingClientRect(); return rect.top > 0 && rect.bottom < innerHeight })
report(readOnlyTools && maskChanges && inView && await lab.locator('[data-plan-type]').count() === 0, 'the results come first, and each one can be looked at in full size but not edited')
await lab.screenshot({ path: 'shots/floor-plan-choices.png' })
const bestPreset = await lab.locator('[data-type-choice]').first().getAttribute('data-type-choice')
await lab.locator('[data-type-choice]').first().click()
const afterChoice = await labSession()
const blueRooms = await lab.evaluate((source) => new Function(`return ${source}`)()('whiteOnBlue', 0).rooms, drawSample.toString())
report(afterChoice.preset === bestPreset && !afterChoice.auto && sampleAccuracy(blueRooms, afterChoice.rooms) === 1 && await lab.locator('[data-outdated]').count() === 0 && await lab.locator('[data-type-choices]').count() === 0, 'choosing a result takes over exactly what was shown, with its settings')
await lab.locator('[data-plan-auto]').click()
await lab.locator('[data-detect]').click()
await lab.locator('[data-type-choices]').waitFor()
await lab.locator('[data-type-none]').click()
report(await lab.locator('[data-type-choices]').count() === 0 && !(await labSession()).auto && JSON.stringify((await labSession()).rooms) === JSON.stringify(afterChoice.rooms), 'refusing all results goes back to the settings and keeps the rooms')
await lab.locator('[data-plan-auto]').click()
report(await lab.locator('[data-type-choices]').count() === 0, 'refused results do not come back')
await lab.locator('[data-wall-color="dark"]').click()
report(await lab.locator('[data-outdated="settings"]').isVisible() && (await labSession()).options.wallColor === 'dark', 'another wall color marks the result until rooms are detected again')
await lab.locator('[data-wall-color="auto"]').click()
await lab.locator(`[data-plan-type="${bestPreset}"]`).click()

workerMode = 'slow'
const beforeCancel = await labSession()
await lab.locator('[data-detect]').click()
await lab.locator('[data-workspace-cancel]').waitFor()
const ticks = await lab.evaluate(() => new Promise((resolve) => {
  let last = performance.now(), gap = 0
  const began = last
  const tick = (now) => {
    gap = Math.max(gap, now - last)
    last = now
    if (now - began < 700) requestAnimationFrame(tick)
    else resolve(gap)
  }
  requestAnimationFrame(tick)
}))
await lab.locator('[data-workspace-cancel]').click()
await lab.locator('[data-workspace-cancel]').waitFor({ state: 'detached' })
await lab.waitForTimeout(2800)
const afterCancel = await labSession()
report(ticks < 400 && JSON.stringify(afterCancel) === JSON.stringify(beforeCancel) && await lab.locator('[data-detect-error]').count() === 0, 'a running detection can be cancelled, without an error and without a late result')
// Rename a room while detection runs: the new result must keep it
await lab.locator('[data-detect]').click()
await lab.locator('[data-workspace-cancel]').waitFor()
await goToLab('review')
await lab.locator('[data-room-row]').first().click()
await lab.locator('[data-step-panel="review"]').getByLabel('Room name').fill('Attic')
await lab.locator('[data-step-panel="review"]').getByLabel('Room name').press('Enter')
await lab.locator('[data-workspace-cancel]').waitFor({ state: 'detached', timeout: 10000 })
report((await labSession()).names.includes('Attic'), 'a room renamed while detection runs keeps its name in the new result')
await goToLab('detect')
const steady = await labSession()
await lab.locator('[data-detect]').click()
await lab.locator('[data-detect-cancel]').waitFor()
await goToLab('scale')
await lab.locator('#reference-width').fill('16 m')
await lab.locator('#reference-width').press('Enter')
await goToLab('detect')
await lab.locator('[data-detect-error]').waitFor({ timeout: 10000 })
const afterScale = await labSession()
report(afterScale.rooms.length === steady.rooms.length && afterScale.history === steady.history && await lab.locator('[data-outdated="scale"]').isVisible(), 'a result for another scale is dropped and the reason is shown')
workerMode = 'blocked'
await lab.locator('[data-detect]').click()
await lab.locator('[data-outdated="scale"]').waitFor({ state: 'detached', timeout: 15000 })
const startsWhenBlocked = workerStarts
await lab.locator('[data-detect]').click()
await lab.waitForTimeout(1500)
report((await labSession()).rooms.length === steady.rooms.length && (await labSession()).names.includes('Attic') && workerStarts === startsWhenBlocked, 'without the background file detection still works on the page')
workerMode = 'normal'

// A photo taken at an angle: a known plan seen by a simulated camera
await goToLab('image')
const photo = await lab.evaluate(async (source) => {
  const sample = new Function(`return ${source}`)()('detailed', 0)
  const image = await import('/src/model/floorPlanImage.ts')
  const projection = await import('/src/model/floorPlanProjection.ts')
  const width = 1600, height = 1200, focal = .8, pitch = -.6, yaw = .25
  // The sheet is 4:3; its corners as the camera sees them, normalized to the photo
  const see = (x, y) => {
    const x1 = x * Math.cos(yaw), z1 = -x * Math.sin(yaw)
    const depth = y * Math.sin(pitch) + z1 * Math.cos(pitch) + 3.4
    return { x: .5 + focal * x1 / depth, y: .5 + focal * (y * Math.cos(pitch) - z1 * Math.sin(pitch)) / depth * width / height }
  }
  const sheet = [see(-4 / 3, -1), see(4 / 3, -1), see(4 / 3, 1), see(-4 / 3, 1)]
  const toPhoto = projection.squareToCorners(sheet)
  const drawn = image.renderImage(sample.canvas, projection.invert(toPhoto), width, height)
  // Outer wall corners of the plan on the sheet, in the photo
  const outer = [[112, 132], [1088, 132], [1088, 788], [112, 788]].map(([x, y]) => projection.project(toPhoto, { x: x / 1200, y: y / 900 }))
  return { png: drawn.toDataURL('image/png').split(',')[1], outer, ratio: (1088 - 112) / (788 - 132) }
}, drawSample.toString())
await lab.getByLabel('Upload reference image').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(photo.png, 'base64') })
await lab.locator('[data-replace-confirm]').click()
await lab.locator('[data-reference-plan] [data-guide-step="scale"][data-state="todo"]').waitFor()
await lab.locator('[data-image-angle]').fill('3')
report(await lab.locator('[data-image-mode="corners"]').isDisabled(), 'changes that are not applied are never mixed with the corners')
await lab.locator('[data-image-angle]').fill('0')
await lab.locator('[data-image-mode="corners"]').click()
await lab.locator('[data-corner-overlay]').waitFor()
await lab.waitForTimeout(250)
const dragCorner = async (index, x, y) => {
  const area = await lab.locator('[data-corner-overlay]').boundingBox()
  const handle = await lab.locator(`[data-photo-corner="${index}"] circle`).last().boundingBox()
  await lab.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await lab.mouse.down()
  await lab.mouse.move(area.x + area.width * x, area.y + area.height * y, { steps: 4 })
  const magnified = await lab.locator('[data-plan-loupe]').isVisible()
  await lab.mouse.up()
  return magnified
}
await dragCorner(0, .95, .95)
report(await lab.locator('[data-corners-invalid]').isVisible() && await lab.locator('[data-photo-straighten]').isDisabled(), 'crossed corners are refused with a reason')
let magnified = true
for (const [index, corner] of photo.outer.entries()) magnified = await dragCorner(index, corner.x, corner.y) && magnified
await goToLab('scale')
await goToLab('image')
await lab.locator('[data-corner-overlay]').waitFor()
report(magnified && await lab.locator('[data-corner-overlay]').getAttribute('data-valid') === 'true', 'corners are placed with the magnifier and survive looking at another step')
const cornerX = () => lab.locator('[data-photo-corner="0"] circle').last().getAttribute('cx').then(Number)
const cornerBefore = await cornerX()
await lab.locator('[data-photo-corner="0"]').focus()
await lab.keyboard.press('ArrowRight')
const cornerStep = await cornerX() - cornerBefore
await lab.keyboard.press('ArrowLeft')
report(Math.abs(cornerStep - 1000 / 1600) < 1e-6 && Math.abs(await cornerX() - cornerBefore) < 1e-6, 'arrow keys move a corner by one image pixel')
await lab.waitForTimeout(150)
await lab.screenshot({ path: 'shots/floor-plan-corners.png' })
const straightenStart = Date.now()
await lab.locator('[data-photo-straighten]').click()
await lab.locator('[data-image-reset]').waitFor()
const straightenTime = Date.now() - straightenStart
const straightPlan = await lab.evaluate(() => {
  const plan = Object.values(window.__homescape.floorPlan().plans)[0]
  return { aspect: plan.aspect, width: plan.image.width, height: plan.image.height, source: plan.scaleSource }
})
// The margin is the same share on all sides, so the proportions of the image are those of the plan
report(Math.abs(straightPlan.aspect / photo.ratio - 1) < .03 && Math.abs(straightPlan.width / straightPlan.height / straightPlan.aspect - 1) < .01 && straightPlan.width <= 2048 && straightPlan.source === 'none', `an angled photo is straightened with its real proportions (${(Math.abs(straightPlan.aspect / photo.ratio - 1) * 100).toFixed(1)}% off, ${straightenTime} ms)`)
await lab.waitForTimeout(300)
await lab.screenshot({ path: 'shots/floor-plan-straightened.png' })
await lab.locator('[data-image-next]').click()
// 15 m for the 1200 px sheet: the outer walls are 12.2 m apart and take 1 / 1.3 of the image
await lab.locator('#reference-width').fill(`${(976 / 80 * 1.3).toFixed(3)} m`)
await lab.locator('#reference-width').press('Enter')
await lab.locator('[data-continue-detect]').click()
await lab.locator('[data-detect]').click()
await lab.locator('[data-type-choices]').waitFor()
await lab.locator('[data-type-choice]').first().click()
const photoRooms = (await labSession()).rooms
const expected = [[120, 140, 560, 480], [560, 140, 1080, 440], [120, 480, 400, 780], [400, 480, 560, 780], [560, 440, 820, 780], [820, 440, 1080, 780]].map(([x0, y0, x1, y1]) => {
  const px = (x) => ((x - 112) / 976 + .15) / 1.3, py = (y) => ((y - 132) / 656 + .15) / 1.3
  return { x: px((x0 + x1) / 2), y: py((y0 + y1) / 2), width: px(x1 - 6) - px(x0 + 6), height: py(y1 - 6) - py(y0 + 6) }
})
report(sampleAccuracy(expected, photoRooms) === 1, `rooms are detected in their places on the straightened photo (${photoRooms.length} rooms)`)
await goToLab('scale')
await lab.locator('[data-calibration-overlay]').waitFor()
const line0 = await lab.locator('[data-calibration-overlay]').boundingBox()
await lab.mouse.move(line0.x + line0.width * .2, line0.y + line0.height * .3)
await lab.mouse.down()
await lab.mouse.move(line0.x + line0.width * .8, line0.y + line0.height * .3, { steps: 4 })
await lab.mouse.up()
await lab.locator('[data-calibration-row="1"] input').fill('9 m')
await lab.getByRole('button', { name: 'Apply scale' }).click()
await goToLab('image')
await lab.locator('[data-image-reset]').click()
await lab.locator('[data-image-reset]').waitFor({ state: 'detached' })
const resetPlan = await lab.evaluate(() => {
  const plan = Object.values(window.__homescape.floorPlan().plans)[0]
  return { same: plan.image === plan.source, source: plan.scaleSource, lines: plan.measurements.length, finite: plan.measurements.every((line) => [line.a.x, line.a.y, line.b.x, line.b.y].every((value) => value > -1 && value < 2)) }
})
report(resetPlan.same && resetPlan.source === 'none' && resetPlan.lines === 1 && resetPlan.finite, 'going back to the photo keeps the measured line in place and asks for the scale again')
await lab.locator('[data-image-next]').click()
await lab.locator('[data-calibration-status="single"]').waitFor()
report(true, 'the Scale step opens with the kept measurement, ready to apply')
report(!labErrors.length, `no page errors ${labErrors.join('; ')}`)
await studio.close()

// Asking why a place is no room. The plan: two rooms (the left one is open beside its corner), and a closet of 1 m²
{
  const asking = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB' })
  const asker = await asking.newPage()
  const askErrors = []
  asker.on('pageerror', (error) => askErrors.push(error.message))
  asker.on('console', (message) => { if (message.type() === 'error') askErrors.push(message.text()) })
  await asker.goto(BASE)
  await asker.waitForSelector('body[data-ready="1"]')
  await asker.evaluate(() => { window.__homescape.setMode('edit'); window.__homescape.getState().layout.addLevel({}) })
  const openPlan = Buffer.from(await asker.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1200
    canvas.height = 900
    const context = canvas.getContext('2d')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, 1200, 900)
    context.fillStyle = '#000'
    for (const area of [[100, 100, 1000, 20], [100, 780, 1000, 20], [100, 100, 20, 700], [1080, 100, 20, 700], [590, 100, 20, 700], [960, 220, 120, 20], [960, 120, 20, 120]]) context.fillRect(...area)
    // 25 cm open beside the corner: too narrow for a door and too wide to be repaired
    context.clearRect(120, 100, 25, 20)
    return canvas.toDataURL('image/png').split(',')[1]
  }), 'base64')
  await asker.getByLabel('Upload reference image').setInputFiles({ name: 'open.png', mimeType: 'image/png', buffer: openPlan })
  await asker.locator('[data-image-next]').click()
  await asker.locator('#reference-width').fill('12 m')
  await asker.locator('#reference-width').press('Enter')
  await asker.locator('[data-continue-detect]').click()
  await asker.locator('[data-plan-type="simple"]').click()
  await asker.locator('[data-detect]').click()
  const askOverlay = asker.locator('[data-floor-plan-overlay]')
  const askSession = () => asker.evaluate(() => {
    const session = Object.values(window.__homescape.floorPlan().sessions)[0]
    return session && { rooms: session.rooms?.length ?? null, edits: session.edits, excluded: session.excluded.length, selected: session.selectedRoom, history: session.history.length }
  })
  await asker.waitForFunction(() => Object.values(window.__homescape.floorPlan().sessions)[0]?.rooms?.length)
  await asker.locator('[data-floor-plan-workspace]').locator('xpath=ancestor::section[@aria-busy="false"]').waitFor()
  /** Position of a point of the drawing on the screen */
  const askAt = async (x, y) => { const rect = await askOverlay.boundingBox(); return [rect.x + rect.width * x / 1200, rect.y + rect.height * y / 900] }
  const askClick = async (x, y) => asker.mouse.click(...await askAt(x, y))
  const card = asker.locator('[data-area-place="plan"]')
  const answered = (kind) => asker.locator(`[data-area-place="plan"][data-area-answer="${kind}"]`).waitFor({ timeout: 5000 }).then(() => true, () => false)
  const atFirst = await askSession()
  await askClick(350, 450)
  const openAnswer = await answered('open')
  const markerBox = await asker.locator('[data-gap-marker] line').first().evaluate((node) => { const rect = node.getBoundingClientRect(); return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } })
  const [gapX, gapY] = await askAt(132, 110)
  report(atFirst.rooms === 1 && openAnswer && await asker.locator('[data-gap-marker]').count() === 1 && Math.hypot(markerBox.x - gapX, markerBox.y - gapY) < 12 && await card.locator('[data-area-gap]').count() === 1, 'a click on a missing room marks the gap where it is open')
  report(await card.locator('[data-area-fix="wall"]').count() === 1 && await card.locator('[data-area-fix="door"]').count() === 0 && /0\.2\d m|2\d cm/.test(await card.locator('[data-area-gap]').innerText()) && JSON.stringify(await askSession()) === JSON.stringify(atFirst), 'a narrow gap can only become wall, and asking changes nothing')
  await asker.screenshot({ path: 'shots/floor-plan-gap.png' })
  const cardBox = await card.boundingBox()
  report(cardBox.x >= 0 && cardBox.y + cardBox.height <= 900 && !(gapX > cardBox.x && gapX < cardBox.x + cardBox.width && gapY > cardBox.y && gapY < cardBox.y + cardBox.height), 'the explanation is on the screen and does not cover the gap')
  const boardBefore = await askOverlay.locator('..').getAttribute('style')
  await card.locator('[data-area-gap="1"]').click()
  const zoomedToGap = await asker.waitForFunction((before) => document.querySelector('[data-floor-plan-overlay]').parentElement.getAttribute('style') !== before, boardBefore, { timeout: 5000 }).then(() => true, () => false)
  const shownGap = await asker.locator('[data-gap-marker] line').first().evaluate((node) => { const rect = node.getBoundingClientRect(); return rect.x > 0 && rect.x < innerWidth && rect.y > 60 && rect.y < innerHeight })
  report(zoomedToGap && shownGap && await asker.locator('[data-focus-marker]').count() === 0, 'a gap in the list can be shown up close')
  await asker.getByLabel('Fit to view').click()
  await asker.keyboard.press('Escape')
  report(await card.count() === 0 && await asker.locator('[data-asked-area]').count() === 0 && await asker.locator('[data-floor-plan-workspace]').isVisible(), 'Escape closes the explanation first and keeps the editor open')
  await askClick(350, 450)
  await answered('open')
  await card.locator('[data-area-fix="wall"]').click()
  const became = await asker.waitForFunction(() => { const session = Object.values(window.__homescape.floorPlan().sessions)[0]; return session.rooms.length === 2 && session.selectedRoom !== null }, null, { timeout: 8000 }).then(() => true, () => false)
  const closedState = await askSession()
  report(became && closedState.edits.length === 1 && closedState.edits[0].tool === 'wall' && closedState.history === atFirst.history + 1 && await card.count() === 0 && await asker.locator('[data-room-popover]').isVisible(), 'closing the gap makes the area a room and selects it')
  await asker.keyboard.press('Control+z')
  await asker.waitForFunction(() => Object.values(window.__homescape.floorPlan().sessions)[0].rooms.length === 1)
  await askClick(350, 450)
  report(await answered('open') && (await askSession()).edits.length === 0, 'closing a gap is one undo step, and the place can be asked about again')
  await card.locator('[data-area-fix="wall"]').click()
  await asker.locator('[data-room-popover] [data-room-exclude]').click()
  await askClick(350, 450)
  const leftOutShown = await answered('excluded')
  await card.locator('[data-area-restore]').click()
  const restored = await asker.waitForFunction(() => { const session = Object.values(window.__homescape.floorPlan().sessions)[0]; return session.rooms.length === 2 && !session.excluded.length && session.selectedRoom !== null }, null, { timeout: 5000 }).then(() => true, () => false)
  report(leftOutShown && restored && await card.count() === 0, 'a room that was left out says so and can be brought back')
  await askClick(1030, 170)
  const smallShown = await answered('closed') && /too small/.test(await card.innerText())
  await askClick(110, 450)
  const wallShown = await answered('wall')
  // At the bottom right: the explanation of the wall is open at the bottom left
  await askClick(1160, 850)
  const outsideShown = await answered('outside')
  report(smallShown && wallShown && outsideShown && await asker.locator('[data-gap-marker]').count() === 0 && (await askSession()).selected === null, 'closed areas, walls and places outside are explained without marking gaps')
  await card.locator('[data-area-close]').click()
  const [dragX, dragY] = await askAt(40, 300)
  await asker.mouse.move(dragX, dragY)
  await asker.mouse.down()
  await asker.mouse.move(dragX + 2, dragY + 60, { steps: 4 })
  await asker.mouse.up()
  await asker.waitForTimeout(300)
  const afterDrag = await card.count()
  await asker.getByTitle('Add wall').click()
  await askClick(40, 850)
  await asker.waitForTimeout(300)
  report(afterDrag === 0 && await card.count() === 0, 'a drag and a click with a drawing tool ask nothing')
  await asker.getByTitle('Select room').click()
  // Open the left room at the bottom left, where the explanation usually is
  await asker.getByTitle('Erase').click()
  await asker.mouse.move(...await askAt(132, 765))
  await asker.mouse.down()
  await asker.mouse.move(...await askAt(132, 815), { steps: 5 })
  await asker.mouse.up()
  await asker.waitForFunction(() => Object.values(window.__homescape.floorPlan().sessions)[0].rooms.length === 1)
  await asker.getByTitle('Select room').click()
  await askClick(350, 450)
  await answered('open')
  const lowGap = await asker.locator('[data-gap-marker] line').first().boundingBox(), sideBox = await card.boundingBox()
  report(lowGap.y > 450 && lowGap.x < 400 && sideBox.x > lowGap.x + 100, 'the explanation moves to the other side when it would cover the gap')
  await asker.setViewportSize({ width: 390, height: 844 })
  await asker.getByLabel('Fit to view').click()
  await asker.waitForTimeout(300)
  await askClick(40, 30)
  const panelCard = asker.locator('[data-area-place="panel"][data-area-answer="outside"]')
  await panelCard.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {})
  await asker.waitForTimeout(200)
  const titleSeen = await panelCard.locator('strong').evaluate((node) => { const rect = node.getBoundingClientRect(); const top = document.elementFromPoint(rect.x + 5, rect.y + rect.height / 2); return node === top || node.contains(top) }).catch(() => false)
  const panelBox = await panelCard.boundingBox()
  report(titleSeen && Boolean(panelBox) && panelBox.x >= 0 && panelBox.x + panelBox.width <= 390 && !await card.isVisible() && await panelCard.evaluate((node) => node.scrollWidth <= node.clientWidth), 'on a phone the explanation is in the side panel, scrolled into view')
  await asker.screenshot({ path: 'shots/floor-plan-gap-phone.png' })
  await askClick(190, 165)
  const phoneGap = asker.locator('[data-area-place="panel"] [data-area-gap="1"]')
  await phoneGap.click()
  await asker.waitForTimeout(300)
  const phoneSeen = await asker.locator('[data-gap-marker] line').first().evaluate((node) => { const rect = node.getBoundingClientRect(); return Boolean(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('[data-floor-plan-workspace]')) })
  report(phoneSeen, 'on a phone a gap is shown above the side panel')
  await asker.setViewportSize({ width: 1440, height: 900 })
  // Another image: the place that was asked about means another place there
  await asker.locator('[data-reference-plan] [data-guide-step="image"]').click()
  await asker.locator('[data-image-editor]').waitFor()
  await asker.getByRole('button', { name: 'Turn right' }).click()
  await asker.locator('[data-image-next]').click()
  await asker.locator('[data-reference-plan] [data-guide-step="detect"]').click()
  await asker.locator('[data-detect]').click()
  await asker.waitForFunction(() => Object.values(window.__homescape.floorPlan().sessions)[0]?.wallMask)
  await asker.waitForTimeout(500)
  report(await asker.locator('[data-area-answer]').count() === 0 && await asker.locator('[data-asked-area]').count() === 0, 'an explanation never moves over to a changed image')
  report(askErrors.length === 0, `no errors while asking about areas ${askErrors.slice(0, 2)}`)
  await asking.close()
}

// Corrections without a mouse, where the keyboard focus goes, and the editor on a phone
{
  const keyContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB' })
  const keys = await keyContext.newPage()
  const keyErrors = []
  keys.on('pageerror', (error) => keyErrors.push(error.message))
  keys.on('console', (message) => { if (message.type() === 'error') keyErrors.push(message.text()) })
  await keys.goto(BASE)
  await keys.waitForSelector('body[data-ready="1"]')
  await keys.evaluate(() => { window.__homescape.setMode('edit'); window.__homescape.getState().layout.addLevel({}) })
  const keyPlan = Buffer.from(await keys.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1200
    canvas.height = 900
    const context = canvas.getContext('2d')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, 1200, 900)
    context.fillStyle = '#000'
    for (const area of [[100, 100, 1000, 20], [100, 780, 1000, 20], [100, 100, 20, 700], [1080, 100, 20, 700], [590, 100, 20, 700]]) context.fillRect(...area)
    // The left room is open here
    context.clearRect(120, 100, 25, 20)
    return canvas.toDataURL('image/png').split(',')[1]
  }), 'base64')
  await keys.getByLabel('Upload reference image').setInputFiles({ name: 'keys.png', mimeType: 'image/png', buffer: keyPlan })
  await keys.locator('[data-image-next]').click()
  await keys.locator('#reference-width').fill('12 m')
  await keys.locator('#reference-width').press('Enter')
  await keys.locator('[data-continue-detect]').click()
  await keys.locator('[data-plan-type="simple"]').click()
  await keys.locator('[data-detect]').click()
  const settled = () => keys.locator('section[aria-label="2D floor plan workspace"][aria-busy="false"]').waitFor()
  const keySession = () => keys.evaluate(() => {
    const session = Object.values(window.__homescape.floorPlan().sessions)[0]
    return { rooms: session.rooms?.length ?? null, edits: session.edits, selected: session.selectedRoom, hex: session.options.wallHex ?? null }
  })
  await keys.waitForFunction(() => Object.values(window.__homescape.floorPlan().sessions)[0]?.rooms?.length === 1)
  await settled()
  await keys.getByTitle('Fit to view').click()
  await keys.waitForTimeout(200)
  const boardNow = () => keys.evaluate(() => {
    const rect = (query) => { const box = document.querySelector(query).getBoundingClientRect(); return { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width } }
    const board = rect('[data-floor-plan-overlay]')
    return { board, below: rect('[data-floor-plan-toolbar]').bottom, corners: [[board.left + 3, board.top + 3], [board.right - 3, board.top + 3], [board.left + 3, board.bottom - 3], [board.right - 3, board.bottom - 3]].every(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest('[data-floor-plan-workspace]'))) }
  })
  const fitted = await boardNow()
  const aimX = fitted.board.left + fitted.board.width * .3, aimY = fitted.board.top + 100
  await keys.mouse.move(aimX, aimY)
  await keys.mouse.wheel(0, -300)
  await keys.waitForTimeout(300)
  const zoomed = (await boardNow()).board
  const grown = zoomed.width / fitted.board.width
  const drift = Math.hypot(zoomed.left - (aimX - (aimX - fitted.board.left) * grown), zoomed.top - (aimY - (aimY - fitted.board.top) * grown))
  report(fitted.board.top >= fitted.below && fitted.board.bottom <= 900 && fitted.corners && grown > 1.05 && drift < 1, `on a wide screen the fitted plan is below the tools, and the wheel zooms at the pointer (${Math.round(fitted.board.top - fitted.below)} px below, off by ${drift.toFixed(2)} px)`)
  await keys.getByTitle('Fit to view').click()
  const plan = keys.locator('[data-floor-plan-overlay]'), mark = keys.locator('[data-plan-cursor]'), hint = keys.locator('[data-keyboard-hint]')
  const at = async () => (await mark.getAttribute('data-plan-cursor')).split(' ').map(Number)
  /** Moves the cursor to a place of the drawing with the arrow keys */
  const go = async (x, y) => {
    for (const [axis, goal, size, less, more] of [[0, x, 1200, 'ArrowLeft', 'ArrowRight'], [1, y, 900, 'ArrowUp', 'ArrowDown']]) {
      const width = (await plan.boundingBox())[axis ? 'height' : 'width']
      for (let i = 0; i < 400; i++) {
        const off = (goal / size - (await at())[axis]) * width
        if (Math.abs(off) <= 5.5) break
        await keys.keyboard.press(`${Math.abs(off) > 50 ? 'Shift+' : ''}${off < 0 ? less : more}`)
      }
    }
  }
  const focused = (selector) => keys.waitForFunction((query) => document.activeElement?.matches(query), selector, { timeout: 3000 }).then(() => true, () => false)

  await keys.getByRole('button', { name: 'Return to 3D' }).focus()
  await keys.keyboard.press('Tab')
  const reached = await focused('[data-floor-plan-overlay]') && await mark.isVisible()
  const before = await at()
  await keys.keyboard.press('ArrowRight')
  const step = (await at())[0] - before[0]
  await keys.keyboard.press('Shift+ArrowRight')
  const fast = (await at())[0] - before[0] - step
  report(reached && step > 0 && Math.abs(fast - 5 * step) < .0005, `Tab reaches the plan and the arrow keys move a cursor there (${step.toFixed(4)}, ${fast.toFixed(4)})`)
  await go(850, 450)
  const overRoom = await hint.textContent()
  await keys.keyboard.press('Enter')
  const chosen = (await keySession()).selected
  await go(350, 450)
  const overNone = await hint.textContent()
  await keys.keyboard.press('Enter')
  const explained = await keys.locator('[data-area-place="plan"][data-area-answer="open"]').waitFor({ timeout: 5000 }).then(() => true, () => false)
  await keys.keyboard.press('Escape')
  report(/press Enter to select it/.test(overRoom) && chosen !== null && /No room here/.test(overNone) && explained && await hint.getAttribute('role') === 'status', `Enter selects a room or explains a missing one, and the place is announced (${overRoom})`)
  await keys.screenshot({ path: 'shots/floor-plan-keyboard.png' })

  await keys.keyboard.press('w')
  await go(104, 112)
  await keys.keyboard.press('Enter')
  await keys.keyboard.press('Shift+ArrowRight')
  const started = await hint.textContent()
  await keys.keyboard.press('Escape')
  await keys.keyboard.press('Enter')
  await keys.keyboard.press('d')
  const cancelled = (await keySession()).edits.length
  const stillOpen = await keys.locator('[data-floor-plan-workspace]').isVisible()
  report(/Escape cancels/.test(started) && /start a line/.test(await hint.textContent()) && cancelled === 0 && stillOpen, 'Escape and another tool drop a line that was started with the keyboard')
  await keys.keyboard.press('w')
  await keys.keyboard.press('Enter')
  await keys.keyboard.press('Enter')
  const dot = (await keySession()).edits.length
  await go(104, 112)
  await keys.keyboard.press('Enter')
  await keys.keyboard.press('ArrowDown')
  await go(170, 112)
  await keys.keyboard.press('ArrowDown')
  // The pointer must not move a line that the keyboard is drawing
  await keys.mouse.move(700, 600)
  await keys.mouse.move(720, 620)
  await keys.keyboard.press('Enter')
  await keys.waitForFunction(() => Object.values(window.__homescape.floorPlan().sessions)[0].rooms.length === 2, null, { timeout: 15_000 }).catch(() => {})
  await settled()
  const drawnLine = await keySession(), line = drawnLine.edits[0]
  report(dot === 0 && drawnLine.rooms === 2 && drawnLine.edits.length === 1 && line.tool === 'wall' && line.from.y === line.to.y && Math.abs(line.to.x * 1200 - 170) < 20 && await focused('[data-floor-plan-overlay]'), `a wall drawn with the keyboard closes a room, snaps like the mouse and keeps the focus (${drawnLine.rooms} rooms)`)

  for (let i = 0; i < 6; i++) await keys.getByTitle('Zoom in', { exact: true }).evaluate((node) => node.click())
  const clear = () => mark.evaluate((node) => {
    const box = node.getBoundingClientRect(), x = box.x + box.width / 2, y = box.y + box.height / 2
    return Boolean(document.elementFromPoint(x, y)?.closest('[data-floor-plan-workspace]'))
  })
  const seen = []
  for (const [x, y] of [[110, 110], [1090, 790]]) {
    await go(x, y)
    seen.push(await clear())
  }
  report(seen.every(Boolean), `the view follows the cursor and nothing covers it (${seen.join()})`)
  await keys.getByTitle('Fit to view').evaluate((node) => node.click())

  await keys.getByTitle('Select room').click()
  const box = await plan.boundingBox()
  await keys.mouse.click(box.x + box.width * .7, box.y + box.height * .5)
  const withMouse = await mark.count()
  await keys.keyboard.press('ArrowLeft')
  const afterArrow = await mark.count()
  await keys.mouse.click(box.x + box.width * .7, box.y + box.height * .5)
  report(withMouse === 0 && afterArrow === 1 && await mark.count() === 0, 'the cursor shows only while the keyboard is used')

  // Picking a wall color, then closing and opening the editor
  if (!await keys.locator('[data-wall-pick]').isVisible()) await keys.locator('[data-reference-plan] [data-guide-step="detect"]').click()
  if (!await keys.locator('[data-wall-pick]').isVisible()) await keys.getByText('Advanced detection settings', { exact: false }).first().click()
  await keys.locator('[data-wall-pick]').click()
  await keys.getByRole('button', { name: 'Return to 3D' }).focus()
  await keys.keyboard.press('Tab')
  await focused('[data-floor-plan-overlay]')
  await go(600, 450)
  const pickHint = await hint.textContent()
  await keys.keyboard.press('Enter')
  await keys.waitForFunction(() => Object.values(window.__homescape.floorPlan().sessions)[0].options.wallHex, null, { timeout: 5000 }).catch(() => {})
  await settled()
  report(/use the color here/.test(pickHint) && Boolean((await keySession()).hex), `Enter picks the wall color (${(await keySession()).hex})`)

  await plan.focus()
  await keys.keyboard.press('Escape')
  const back = await focused('[data-open-surface]')
  await keys.keyboard.press('Enter')
  const inside = await focused('section[aria-label="2D floor plan workspace"]')
  const stepButton = keys.locator('[data-reference-plan] [data-guide-step="scale"]')
  await stepButton.focus()
  await keys.keyboard.press('Enter')
  await keys.waitForTimeout(300)
  const kept = await focused('[data-guide-step="scale"]')
  report(back && inside && kept, `the focus moves into the editor, back to its button, and stays in the side panel when it is there (${[back, inside, kept].join()})`)
  report(!keyErrors.length, `no errors while using the keyboard ${keyErrors.slice(0, 2).join('; ')}`)
  await keys.locator('[data-reference-plan] [data-guide-step="detect"]').click()

  // A phone: one row of tools, and the plan between it and the panel
  await keys.setViewportSize({ width: 390, height: 844 })
  await keys.waitForTimeout(600)
  const layout = () => keys.evaluate(() => {
    const rect = (query) => document.querySelector(query).getBoundingClientRect()
    const bar = rect('[data-floor-plan-toolbar]'), view = rect('[data-floor-plan-workspace]'), board = rect('[data-floor-plan-overlay]'), leave = [...document.querySelectorAll('[data-floor-plan-toolbar] > button')].at(-1)
    const tools = document.querySelector('[data-wheel-row="floor-plan-tools"]'), out = leave.getBoundingClientRect()
    const shown = (x, y) => Boolean(document.elementFromPoint(x, y)?.closest('[data-floor-plan-workspace]'))
    // Clicks go through the help text, so only its place shows whether it covers the plan
    const help = rect('[data-plan-hint]')
    const helpClear = help.width <= 1 || help.top >= board.bottom || help.bottom <= board.top
    return {
      bar: Math.round(bar.height), scrolls: tools.scrollWidth > tools.clientWidth + 100, leave: leave.contains(document.elementFromPoint(out.x + out.width / 2, out.y + out.height / 2)) && out.right <= innerWidth,
      apart: view.top >= bar.bottom, fits: board.top >= view.top - 1 && board.bottom <= view.bottom + 1 && board.left >= -1 && board.right <= innerWidth + 1,
      uncovered: shown(board.left + 4, board.top + 4) && shown(board.right - 4, board.bottom - 4) && helpClear, view: Math.round(view.height),
    }
  })
  await keys.getByTitle('Fit to view').evaluate((node) => node.click())
  await keys.waitForTimeout(300)
  const small = await layout()
  await keys.screenshot({ path: 'shots/floor-plan-editor-phone.png' })
  report(small.bar <= 64 && small.scrolls && small.leave && small.apart, `on a phone the tools are one row, with the way back always in view (${small.bar} px)`)
  report(small.fits && small.uncovered && small.view > 200, `on a phone neither the tools nor the panel covers the plan (${JSON.stringify(small)})`)
  await keys.locator('#panel-close-sheet').click()
  await keys.waitForTimeout(500)
  const closed = await layout()
  await keys.locator('#panel-open-sheet').click()
  await keys.locator('[data-floor-plan-legend]').click()
  const legend = await keys.getByText('Repaired wall gaps', { exact: true }).evaluate((node) => {
    const rect = node.getBoundingClientRect()
    return rect.left >= 0 && rect.right <= innerWidth && node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
  })
  report(closed.view > small.view + 100 && legend, `closing the panel gives its space to the plan, and the legend is not cut off (${small.view} to ${closed.view} px, ${legend})`)
  await keyContext.close()
}

// Stairs on the plan are suggested, and only generated when they are added
{
  const stairsContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB' })
  const tab = await stairsContext.newPage()
  const stairsErrors = []
  tab.on('pageerror', (error) => stairsErrors.push(error.message))
  tab.on('console', (message) => { if (message.type() === 'error') stairsErrors.push(message.text()) })
  await tab.goto(BASE)
  await tab.waitForSelector('body[data-ready="1"]')
  await tab.evaluate(() => { window.__homescape.setMode('edit'); window.__homescape.getState().layout.addLevel({}) })
  const stairsPlan = Buffer.from(await tab.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1000
    canvas.height = 800
    const g = canvas.getContext('2d')
    g.fillStyle = '#fff'; g.fillRect(0, 0, 1000, 800)
    g.fillStyle = '#000'
    for (const bar of [[100, 100, 800, 20], [100, 680, 800, 20], [100, 100, 20, 600], [880, 100, 20, 600], [500, 100, 20, 600]]) g.fillRect(...bar)
    g.fillStyle = '#555'
    for (let i = 0; i < 12; i++) g.fillRect(250, 230 + i * 26, 100, 2)
    return canvas.toDataURL('image/png').split(',')[1]
  }), 'base64')
  await tab.getByLabel('Upload reference image').setInputFiles({ name: 'stairs.png', mimeType: 'image/png', buffer: stairsPlan })
  await tab.locator('[data-image-next]').click()
  await tab.locator('#reference-width').fill('10 m')
  await tab.locator('#reference-width').press('Enter')
  await tab.locator('[data-continue-detect]').click()
  await tab.locator('[data-plan-type="simple"]').click()
  await tab.locator('[data-detect]').click()
  await tab.waitForFunction(() => Object.values(window.__homescape.floorPlan().sessions)[0]?.rooms?.length === 2)
  await tab.locator('section[aria-label="2D floor plan workspace"][aria-busy="false"]').waitFor()
  await tab.locator('[data-reference-plan] [data-guide-step="review"]').click()
  await tab.getByRole('button', { name: 'Preview 3D floor plan' }).first().click()
  const list = tab.locator('[data-plan-suggestions="1"]'), toggle = list.locator('[data-suggestion-toggle]')
  await list.waitFor()
  const large = tab.locator('section[aria-label="Generated room geometry preview"]')
  const drawnAs = async () => (await large.locator('[data-generated-stairs]').evaluateAll((nodes) => nodes.map((node) => node.dataset.generatedStairs))).join()
  const before = await drawnAs(), off = await toggle.getAttribute('aria-pressed')
  await tab.screenshot({ path: 'shots/floor-plan-stairs.png' })
  const arrow = () => large.locator('[data-stairs-arrow]').getAttribute('d')
  const firstArrow = await arrow()
  await toggle.click()
  const after = await drawnAs(), on = await toggle.getAttribute('aria-pressed')
  await list.locator('[data-suggestion-turn]').click()
  const turnedArrow = await arrow()
  report(before === 'suggested' && off === 'false' && after === 'added' && on === 'true' && firstArrow !== turnedArrow && await drawnAs() === 'added', `stairs are only suggested until they are added, and can be turned around (${before}, ${after})`)
  await toggle.click()
  const takenOut = await drawnAs()
  await toggle.click()
  await tab.screenshot({ path: 'shots/floor-plan-stairs-added.png' })
  await tab.setViewportSize({ width: 390, height: 844 })
  const open = tab.locator('#panel-open-sheet')
  if (await open.isVisible().catch(() => false)) await open.click()
  await tab.keyboard.press('Escape')
  await list.scrollIntoViewIfNeeded()
  await tab.waitForTimeout(500)
  const phone = await list.evaluate((node) => {
    const inside = [...node.querySelectorAll('button')].every((button) => {
      const box = button.getBoundingClientRect()
      return box.left >= 0 && box.right <= innerWidth && box.height >= 40
    })
    return inside && node.scrollWidth <= node.clientWidth
  })
  await tab.screenshot({ path: 'shots/floor-plan-stairs-phone.png' })
  report(takenOut === 'suggested' && phone, `an added suggestion can be taken out again, and its buttons fit on a phone (${takenOut}, ${phone})`)
  await tab.setViewportSize({ width: 1440, height: 900 })
  await tab.getByRole('button', { name: 'Generate 3D floor plan' }).click()
  const built = () => tab.evaluate(() => {
    const { layout, levelId } = window.__homescape.getState().layout
    return layout.levels.find((level) => level.id === levelId).items.filter((item) => item.kind === 'stairs').length
  })
  const generatedStairs = await tab.waitForFunction(() => {
    const { layout, levelId } = window.__homescape.getState().layout
    return layout.levels.find((level) => level.id === levelId).rooms.length === 2
  }, null, { timeout: 10_000 }).then(built, () => -1)
  report(generatedStairs === 1 && !stairsErrors.length, `added stairs are generated with the floor, without errors (${generatedStairs}) ${stairsErrors.slice(0, 2).join('; ')}`)
  await stairsContext.close()
}

// The comparison of a tall plan, which was stretched to the window before
{
  const tallContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB' })
  const tall = await tallContext.newPage()
  await tall.goto(BASE)
  await tall.waitForSelector('body[data-ready="1"]')
  await tall.evaluate(() => { window.__homescape.setMode('edit'); window.__homescape.getState().layout.addLevel({}) })
  const tallPlan = Buffer.from(await tall.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 900
    canvas.height = 1200
    const context = canvas.getContext('2d')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, 900, 1200)
    context.fillStyle = '#000'
    for (const area of [[100, 100, 700, 20], [100, 1080, 700, 20], [100, 100, 20, 1000], [780, 100, 20, 1000], [100, 600, 700, 20]]) context.fillRect(...area)
    return canvas.toDataURL('image/png').split(',')[1]
  }), 'base64')
  await tall.getByLabel('Upload reference image').setInputFiles({ name: 'tall.png', mimeType: 'image/png', buffer: tallPlan })
  await tall.locator('[data-image-next]').click()
  await tall.locator('#reference-width').fill('9 m')
  await tall.locator('#reference-width').press('Enter')
  await tall.locator('[data-continue-detect]').click()
  await tall.locator('[data-plan-type="simple"]').click()
  await tall.locator('[data-detect]').click()
  await tall.waitForFunction(() => Object.values(window.__homescape.floorPlan().sessions)[0]?.rooms?.length === 2)
  await tall.locator('[data-reference-plan] [data-guide-step="review"]').click()
  await tall.getByRole('button', { name: 'Preview 3D floor plan' }).first().click()
  await tall.locator('[data-generated-preview-viewport] svg').waitFor()
  await tall.waitForTimeout(300)
  const whole = await previewCorners(tall)
  await tall.screenshot({ path: 'shots/floor-plan-compare.png' })
  await tall.getByTitle('Zoom in').click()
  await tall.mouse.move(500, 500)
  await tall.mouse.wheel(0, -300)
  await tall.waitForTimeout(200)
  const zoomed = await previewCorners(tall)
  await tall.setViewportSize({ width: 390, height: 844 })
  await tall.waitForTimeout(400)
  const onPhone = await previewCorners(tall)
  const phoneControls = await tall.getByTitle('Cancel preview').evaluate((node) => { const rect = node.getBoundingClientRect(); return rect.left >= 0 && rect.right <= innerWidth })
  report([whole, zoomed, onPhone].every((entry) => entry.off < 1 && Math.abs(entry.aspect - .75) < .01), `a tall plan keeps its proportions in the comparison, zoomed and on a phone (off by ${[whole, zoomed, onPhone].map((entry) => entry.off.toFixed(1)).join(', ')} px)`)
  report(phoneControls, 'on a phone the preview can be closed')
  await tallContext.close()
}

// Drafts: saved in the browser, and never at the cost of data that is already there
const context = await browser.newContext({ locale: 'en-GB', acceptDownloads: true })
const openTab = async () => {
  const tab = await context.newPage()
  await tab.goto(BASE)
  await tab.waitForSelector('body[data-ready="1"]')
  await tab.evaluate(() => window.__homescape.setMode('edit'))
  await tab.locator('[data-reference-plan]').waitFor()
  return tab
}
const draftState = (tab, status) => tab.locator(`[data-draft-status="${status}"]`).waitFor({ timeout: 8000 }).then(() => true, () => false)
/** Reads or changes the stored records directly, like another version of the app would */
const records = (tab, change) => tab.evaluate((source) => new Promise((resolve, reject) => {
  const request = indexedDB.open('homescape-floor-plans')
  request.onerror = () => reject(request.error)
  request.onsuccess = () => {
    const tx = request.result.transaction('drafts', 'readwrite'), store = tx.objectStore('drafts')
    const all = store.getAll()
    all.onsuccess = () => {
      if (source) for (const record of all.result) store.put(new Function('record', `${source}; return record`)(record))
    }
    tx.oncomplete = () => { request.result.close(); resolve(all.result.map(({ key, rev, name, data }) => ({ key, rev, name, v: data?.v, width: data?.plan?.width, scale: data?.plan?.scaleSource }))) }
    tx.onerror = () => reject(tx.error)
  }
}), change)
const png = { name: 'draft-plan.png', mimeType: 'image/png', buffer: Buffer.from(floorPlanPng, 'base64') }
const tabA = await openTab()
await tabA.getByLabel('Upload reference image').setInputFiles(png)
await tabA.locator('[data-image-next]').click()
await tabA.locator('#reference-width').fill('12.5')
await tabA.locator('#reference-width').press('Enter')
await tabA.locator('[data-continue-detect]').click()
await tabA.locator('[data-plan-type="simple"]').click()
await tabA.locator('[data-detect]').click()
await tabA.locator('[data-detect-result]').waitFor()
await tabA.waitForTimeout(1200)
report(await draftState(tabA, 'saved') && (await records(tabA)).length === 1, 'a floor plan is saved in the browser by itself')
const roomCount = await tabA.locator('[data-detect-result]').textContent()
await tabA.reload()
await tabA.waitForSelector('body[data-ready="1"]')
await tabA.evaluate(() => window.__homescape.setMode('edit'))
await tabA.locator('[data-reference-plan] [data-guide-step="detect"][aria-current="step"]').waitFor()
report(await tabA.locator('[data-detect-result]').textContent() === roomCount && await tabA.locator('[data-floor-plan-workspace]').count() === 0, 'a reload brings back the image, scale, step and rooms without hiding the 3D view')
await tabA.locator('[data-guide-step="scale"]').first().click()
report(await tabA.locator('#reference-width').inputValue() === '12.50 m', 'the scale survives a reload exactly')

const tabB = await openTab()
await draftState(tabB, 'saved')
const setWidth = async (tab, width) => {
  if (!await tab.locator('#reference-width').isVisible()) await tab.locator('[data-guide-step="scale"]').first().click()
  await tab.locator('#reference-width').fill(width)
  await tab.locator('#reference-width').press('Enter')
}
await setWidth(tabB, '20')
await tabB.waitForTimeout(1000)
await draftState(tabB, 'saved')
await setWidth(tabA, '30')
const conflict = await draftState(tabA, 'conflict')
report(conflict && (await records(tabA))[0].width === 20, 'a change from another tab is never overwritten')
await tabA.locator('[data-draft-keep]').click()
await draftState(tabA, 'saved')
const afterKeep = await records(tabA)
report(afterKeep.length === 2 && afterKeep.some((record) => record.width === 30 && !record.key.startsWith('kept:')) && afterKeep.some((record) => record.width === 20 && record.key.startsWith('kept:')), 'choosing one version keeps the other as a copy')
await setWidth(tabB, '21')
await draftState(tabB, 'conflict')
await tabB.locator('[data-draft-stored]').click()
await draftState(tabB, 'saved')
report(await tabB.locator('#reference-width').inputValue() === '30.00 m' && (await records(tabB)).some((record) => record.width === 21 && record.key.startsWith('kept:')), 'opening the saved version keeps this one as a copy')
await tabB.close()

// A project file holds everything, also for another browser
const [download] = await Promise.all([tabA.waitForEvent('download'), tabA.locator('[data-save-project]').click()])
const projectPath = await download.path()
const other = await browser.newContext({ locale: 'en-GB' })
const tabC = await other.newPage()
await tabC.goto(BASE)
await tabC.waitForSelector('body[data-ready="1"]')
await tabC.evaluate(() => window.__homescape.setMode('edit'))
const requests = []
tabC.on('request', (request) => { if (!request.url().startsWith(BASE) && !/^(data|blob):/.test(request.url())) requests.push(request.url()) })
const { readFileSync } = await import('node:fs')
await tabC.getByLabel('Upload reference image').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"x"}') })
await tabC.locator('[data-upload-error]').waitFor()
report(await tabC.locator('[data-guide-step]').count() === 0, 'a file that is not a project is refused with a reason')
await tabC.getByLabel('Upload reference image').setInputFiles({ name: download.suggestedFilename(), mimeType: 'application/json', buffer: readFileSync(projectPath) })
await tabC.locator('[data-guide-step="scale"]').first().click()
report(download.suggestedFilename() === 'draft-plan.homescape.json' && await tabC.locator('#reference-width').inputValue() === '30.00 m' && await tabC.locator('[data-reference-plan] [data-guide-step="detect"]').isEnabled() && !requests.length, 'a project file opens in another browser without loading anything from elsewhere')
await other.close()

// Data from a newer version, and damaged data, stay as they are
await tabA.close()
const tabD = await openTab()
await draftState(tabD, 'saved')
const draftKey = (await records(tabD)).find((record) => !record.key.startsWith('kept:')).key
await records(tabD, `if (record.key === ${JSON.stringify(draftKey)}) { record.data.v = 99; record.rev = 'newer-version' }`)
await tabD.close()
const tabE = await openTab()
const newer = await draftState(tabE, 'newer')
await tabE.getByLabel('Upload reference image').setInputFiles(png)
await tabE.locator('[data-image-next]').click()
await tabE.waitForTimeout(1500)
const untouched = (await records(tabE)).find((record) => record.key === draftKey)
report(newer && untouched.rev === 'newer-version' && untouched.v === 99, 'a draft from a newer version is never overwritten, even by a new floor plan')
await tabE.locator('[data-draft-keep]').click()
await draftState(tabE, 'saved')
const replaced = await records(tabE)
report(replaced.find((record) => record.key === draftKey).v === 3 && replaced.some((record) => record.key.startsWith('kept:') && record.v === 99), 'replacing it is a choice, and it stays as a copy')
await tabE.close()
const tabF = await context.newPage()
await tabF.addInitScript(() => { indexedDB.open = () => { throw new Error('storage is off') } })
await tabF.goto(BASE)
await tabF.waitForSelector('body[data-ready="1"]')
await tabF.evaluate(() => window.__homescape.setMode('edit'))
const unread = await draftState(tabF, 'unread')
await tabF.getByLabel('Upload reference image').setInputFiles(png)
const usable = await tabF.locator('[data-image-next]').waitFor({ timeout: 8000 }).then(() => true, () => false)
report(unread && usable && await tabF.locator('[data-draft-status="unread"]').count() === 1, 'without browser storage the guide still works and says that nothing is saved')
await tabF.close()

// Removing: two clicks, and the draft goes too; drafts of removed floors can be opened elsewhere
const tabG = await openTab()
await draftState(tabG, 'saved')
const removeButton = tabG.locator('[data-remove-reference]')
await removeButton.click()
const stillThere = await tabG.locator('[data-reference-plan] [data-guide-step]').count() > 0
await removeButton.click()
await tabG.waitForTimeout(1300)
const afterRemove = await records(tabG)
report(stillThere && !afterRemove.some((record) => record.key === draftKey) && afterRemove.some((record) => record.key.startsWith('kept:')), 'removing a floor plan takes two clicks and leaves the kept copies alone')
report(afterRemove.filter((record) => record.key.startsWith('removed:')).length === 1, 'a removed floor plan stays as a copy')
const copies = afterRemove.length
await tabG.locator('[data-other-drafts] summary').click()
await tabG.locator('[data-other-drafts] [data-draft-open]').first().click()
await tabG.locator('[data-other-drafts] [role="alert"], [data-reference-plan] [data-guide-step]').first().waitFor()
const opened = tabG.locator('[data-reference-plan] [data-guide-step]')
if (!await opened.count()) await tabG.locator('[data-other-drafts] [data-draft-open]').nth(1).click()
await opened.first().waitFor()
await tabG.waitForTimeout(1300)
const afterOpen = await records(tabG)
report(afterOpen.length === copies && afterOpen.some((record) => record.key === draftKey), 'a kept copy can be opened on this floor and becomes its draft')

// Replacing: the old plan stays as a copy, unless the new file cannot be opened
{
  const counts = async (tab) => { const all = await records(tab); return { removed: all.filter((record) => record.key.startsWith('removed:')).length, kept: all.filter((record) => record.key.startsWith('kept:')).length } }
  const planName = (tab) => tab.evaluate(() => Object.values(window.__homescape.floorPlan().plans)[0]?.name)
  const replaceWith = async (tab, file) => {
    await tab.locator('[data-reference-plan] [data-guide-step="image"]').click()
    if (await tab.locator('[data-image-editor]').count()) await tab.keyboard.press('Escape')
    await tab.getByLabel('Upload reference image').setInputFiles(file)
    await tab.locator('[data-replace-confirm]').click()
  }
  const start = await counts(tabG), startName = await planName(tabG)
  await replaceWith(tabG, { name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('no image') })
  await tabG.locator('[data-upload-error]').waitFor()
  const afterBroken = await counts(tabG)
  report(afterBroken.removed === start.removed && await planName(tabG) === startName, 'a file that cannot be opened replaces nothing and makes no copy')
  for (let i = 1; i <= 6; i++) {
    await replaceWith(tabG, { ...png, name: `plan-${i}.png` })
    await tabG.waitForFunction((name) => Object.values(window.__homescape.floorPlan().plans)[0]?.name === name, `plan-${i}.png`)
    await tabG.waitForTimeout(150)
  }
  const afterMany = await counts(tabG), names = (await records(tabG)).filter((record) => record.key.startsWith('removed:')).map((record) => record.name).sort()
  report(afterMany.removed === 5 && afterMany.kept === start.kept && names.join() === [1, 2, 3, 4, 5].map((n) => `plan-${n}.png`).join(), `replaced floor plans stay as copies: the newest five, and conflict copies are never removed (${names})`)
  const canOpenHere = await tabG.locator('[data-other-drafts] [data-draft-open]').count()
  report(canOpenHere === 0 && /remove the current floor plan first/.test(await tabG.locator('[data-other-drafts]').textContent()), 'the list says how to open a copy while another floor plan is open')

  // No copy can be stored: replacing is refused, and removing asks once more
  await tabG.evaluate(() => {
    const { put } = IDBObjectStore.prototype
    IDBObjectStore.prototype.put = function (value) {
      if (String(value.key).startsWith('removed:')) throw new DOMException('full', 'QuotaExceededError')
      return put.apply(this, arguments)
    }
  })
  await replaceWith(tabG, { ...png, name: 'refused.png' })
  await tabG.locator('[data-upload-error]').waitFor()
  report(await planName(tabG) === 'plan-6.png' && /nothing was replaced/.test(await tabG.locator('[data-upload-error]').textContent()), 'without a copy nothing is replaced')
  await tabG.locator('[data-remove-reference="idle"]').click()
  await tabG.locator('[data-remove-reference="armed"]').click()
  const asksAgain = await tabG.locator('[data-remove-reference="no-copy"]').waitFor({ timeout: 5000 }).then(() => true, () => false)
  const stillOpen = await planName(tabG) === 'plan-6.png'
  await tabG.locator('[data-remove-reference="no-copy"]').click()
  await tabG.waitForTimeout(1300)
  report(asksAgain && stillOpen && await planName(tabG) === undefined && !(await records(tabG)).some((record) => record.key === draftKey), 'removing without a copy needs another decision')
}

// Images are stored once, apart from the drafts
{
  const open = async (context, url = BASE) => {
    const tab = await context.newPage()
    await tab.goto(url)
    if (url !== BASE) return tab
    await tab.waitForSelector('body[data-ready="1"]')
    await tab.evaluate(() => window.__homescape.setMode('edit'))
    await tab.locator('[data-reference-plan]').waitFor()
    return tab
  }
  /** What is stored, without the images themselves; `change` runs in the same transaction with both stores */
  const stored = (tab, change = '') => tab.evaluate((source) => new Promise((resolve, reject) => {
    const request = indexedDB.open('homescape-floor-plans')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction(['drafts', 'images'], 'readwrite'), drafts = tx.objectStore('drafts'), images = tx.objectStore('images')
      if (source) new Function('drafts', 'images', source)(drafts, images)
      const all = drafts.getAll(), keys = images.getAllKeys(), blobs = images.getAll()
      tx.oncomplete = () => {
        db.close()
        resolve({ version: db.version, drafts: all.result.map(({ key, rev, name, image, source: inline, data }) => ({ key, rev, name, image, inline: inline instanceof Blob, width: data?.plan?.width })), images: keys.result, sizes: blobs.result.map((blob) => blob.size) })
      }
      tx.onerror = tx.onabort = () => reject(tx.error)
    }
  }), change)
  const setWidth = async (tab, value) => {
    if (!await tab.locator('#reference-width').isVisible()) await tab.locator('[data-image-next], [data-guide-step="scale"]').first().click()
    await tab.locator('#reference-width').fill(value)
    await tab.locator('#reference-width').press('Enter')
    await tab.waitForTimeout(1300)
  }
  const context = await browser.newContext({ locale: 'en-GB' })
  await context.addInitScript(() => {
    // How often an image was written
    window.imageWrites = 0
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'images') {
        if (window.failImages) { this.transaction.abort(); throw new DOMException('full', 'QuotaExceededError') }
        window.imageWrites++
      }
      return put.apply(this, args)
    }
  })
  const tab = await open(context)
  await tab.getByLabel('Upload reference image').setInputFiles(png)
  await tab.waitForTimeout(1300)
  for (const width of ['11 m', '12 m', '13 m']) await setWidth(tab, width)
  const first = await stored(tab), writes = await tab.evaluate(() => window.imageWrites)
  await tab.reload()
  await tab.waitForSelector('body[data-ready="1"]')
  await tab.evaluate(() => window.__homescape.setMode('edit'))
  await draftState(tab, 'saved')
  await setWidth(tab, '14 m')
  const second = await stored(tab), writesAfter = await tab.evaluate(() => window.imageWrites)
  report(first.version === 2 && first.drafts.length === 1 && first.images.length === 1 && first.drafts[0].image === first.images[0] && !first.drafts[0].inline && writes === 1 && second.drafts[0].width === 14 && second.images.join() === first.images.join() && writesAfter === 0, `an image is stored once, however often its plan changes, also after a reload (${writes} and ${writesAfter} writes)`)

  // A copy shares the image; it goes with the last one that uses it
  await tab.locator('[data-remove-reference]').click()
  await tab.locator('[data-remove-reference]').click()
  await tab.waitForTimeout(1500)
  const removed = await stored(tab)
  await tab.locator('[data-other-drafts] summary').click()
  await tab.locator('[data-draft-open]').click()
  await tab.waitForTimeout(1500)
  const back = await stored(tab)
  await tab.locator('[data-remove-reference]').click()
  await tab.locator('[data-remove-reference]').click()
  await tab.waitForTimeout(1500)
  if (!await tab.locator('[data-draft-delete]').isVisible()) await tab.locator('[data-other-drafts] summary').click()
  await tab.locator('[data-draft-delete]').click()
  await tab.locator('[data-draft-delete]').click()
  await tab.waitForTimeout(800)
  const gone = await stored(tab)
  const shape = (state) => `${state.drafts.map((draft) => draft.key.split(':')[0] === 'removed' ? 'copy' : 'draft').join('+')} ${state.images.length}`
  report(shape(removed) === 'copy 1' && removed.images.join() === first.images.join() && shape(back) === 'draft 1' && back.images.join() === first.images.join() && shape(gone) === ' 0', `copies share the image, and it is deleted with the last of them (${shape(removed)}; ${shape(back)};${shape(gone)})`)
  // The sixth copy pushes out the oldest one with its image
  for (let round = 0; round < 6; round++) {
    await tab.getByLabel('Upload reference image').setInputFiles({ ...png, name: `copy-${round}.png` })
    await tab.locator('[data-image-next]').waitFor()
    await tab.waitForTimeout(1100)
    await tab.locator('[data-remove-reference]').click()
    await tab.locator('[data-remove-reference]').click()
    await tab.waitForTimeout(1300)
  }
  const many = await stored(tab)
  report(many.drafts.length === 5 && many.images.length === 5 && many.drafts.every((draft) => many.images.includes(draft.image)) && !many.drafts.some((draft) => draft.name === 'copy-0.png'), `old copies leave no images behind (${many.drafts.length} copies, ${many.images.length} images)`)

  // Both or none: without its image a draft is not stored, and it works again afterwards
  await stored(tab, 'drafts.clear(); images.clear()')
  await tab.evaluate(() => { window.failImages = true })
  await tab.getByLabel('Upload reference image').setInputFiles(png)
  const failed = await draftState(tab, 'failed')
  const none = await stored(tab)
  await tab.evaluate(() => { window.failImages = false })
  await setWidth(tab, '15 m')
  const recovered = await stored(tab)
  report(failed && shape(none) === ' 0' && shape(recovered) === 'draft 1' && recovered.drafts[0].width === 15, `a draft and its image are stored together or not at all (${failed}, ${shape(none)}, ${shape(recovered)})`)

  // Another tab removes the image in between: the next save brings it back
  await stored(tab, 'images.clear()')
  await setWidth(tab, '16 m')
  const restored = await stored(tab)
  report(shape(restored) === 'draft 1' && restored.images[0] === restored.drafts[0].image && restored.sizes[0] > 100, 'a missing image of an open plan is stored again')

  // Without its image a draft cannot be opened, and it is left alone
  await tab.close()
  const other = await open(context, `${BASE}favicon.svg`)
  const before = await stored(other, 'images.clear()')
  const broken = await open(context)
  const unreadable = await draftState(broken, 'unreadable')
  await broken.waitForTimeout(1200)
  const after = await stored(broken)
  report(unreadable && after.drafts.length === 1 && after.drafts[0].rev === before.drafts[0].rev, 'a draft without its image is reported and never overwritten')
  const key = before.drafts[0].key
  await broken.close()

  // Drafts of the first database version, with the image inside; then one of a later version
  const rebuild = (version, key, width) => other.evaluate(({ version, key, width }) => new Promise((resolve, reject) => {
    const remove = indexedDB.deleteDatabase('homescape-floor-plans')
    remove.onerror = () => reject(remove.error)
    remove.onsuccess = () => {
      const request = indexedDB.open('homescape-floor-plans', version)
      request.onupgradeneeded = () => request.result.createObjectStore('drafts', { keyPath: 'key' })
      request.onerror = () => reject(request.error)
      request.onsuccess = async () => {
        const canvas = document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas')
        canvas.width = 60; canvas.height = 40
        canvas.getContext('2d').fillRect(0, 0, 30, 30)
        const source = await new Promise((done) => canvas.toBlob(done, 'image/png'))
        const plan = { name: 'old.png', aspect: 1.5, width, scaleSource: 'typed', measurements: [], scaleDraft: null, imageDraft: null, cornerDraft: null, step: 'scale', x: 0, z: 0, rotation: 0, opacity: .6, toSource: [1, 0, 0, 0, 1, 0, 0, 0, 1], imageWidth: 60, imageHeight: 40 }
        const tx = request.result.transaction('drafts', 'readwrite')
        for (const at of [key, 'removed:old']) tx.objectStore('drafts').put({ key: at, rev: `old-${at}`, updatedAt: 1, name: 'old.png', data: { app: 'homescape-floor-plan', v: 2, plan, session: null }, source })
        tx.oncomplete = () => { request.result.close(); resolve() }
        tx.onerror = () => reject(tx.error)
      }
    }
  }), { version, key, width })
  await rebuild(1, key, 7)
  const old = await open(context)
  const openedOld = await draftState(old, 'saved') && await old.evaluate(() => Object.values(window.__homescape.floorPlan().plans)[0]?.width) === 7
  const untouchedOld = await stored(old)
  await setWidth(old, '8 m')
  const converted = await stored(old)
  const draft = converted.drafts.find((entry) => entry.key === key), copy = converted.drafts.find((entry) => entry.key === 'removed:old')
  report(openedOld && untouchedOld.version === 2 && untouchedOld.drafts.every((entry) => entry.inline && entry.image === undefined) && draft.width === 8 && !draft.inline && draft.image === converted.images[0] && converted.images.length === 1 && copy.inline && copy.rev === 'old-removed:old', 'older drafts with the image inside still open, change with their next save, and copies stay as they are')
  await old.close()
  await rebuild(3, key, 9)
  const later = await open(context)
  const unread = await draftState(later, 'unread')
  await later.getByLabel('Upload reference image').setInputFiles(png).catch(() => {})
  await later.waitForTimeout(1500)
  const left = await later.evaluate(() => new Promise((resolve) => {
    const request = indexedDB.open('homescape-floor-plans')
    request.onsuccess = () => {
      const all = request.result.transaction('drafts').objectStore('drafts').getAll()
      all.onsuccess = () => { request.result.close(); resolve(`${request.result.version} ${all.result.map((entry) => entry.rev).sort().join()}`) }
    }
  }))
  report(unread && left === `3 old-${key},old-removed:old`, `storage of a later version is never touched (${left.slice(0, 1)})`)
  await context.close()
}

// Persistent storage: asked for after an upload, and the risk is named while the browser promised nothing
for (const granted of [false, true]) {
  const storageContext = await browser.newContext({ locale: 'en-GB' })
  const tab = await storageContext.newPage()
  await tab.addInitScript((answer) => {
    window.persistCalls = 0
    let persistent = false
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persisted: async () => persistent, persist: async () => { window.persistCalls++; return (persistent = answer) } } })
  }, granted)
  await tab.goto(BASE)
  await tab.waitForSelector('body[data-ready="1"]')
  await tab.evaluate(() => window.__homescape.setMode('edit'))
  await tab.locator('[data-reference-plan]').waitFor()
  await tab.waitForTimeout(500)
  const early = await tab.evaluate(() => window.persistCalls)
  await tab.getByLabel('Upload reference image').setInputFiles(png)
  const note = tab.locator(`[data-draft-persistent="${granted}"]`)
  const noteShown = await note.waitFor({ state: 'attached', timeout: 5000 }).then(() => true, () => false)
  const warns = noteShown && /may delete drafts/.test(await note.textContent())
  report(early === 0 && await tab.evaluate(() => window.persistCalls) === 1 && noteShown && warns === !granted, granted ? 'with persistent storage the note has no warning' : 'persistent storage is asked for after an upload, and without it the note warns')
  await storageContext.close()
}

// Home Assistant areas (a fake live source with areas, never a real home): suggested, changed and generated
{
  const areaContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB' })
  const tab = await areaContext.newPage()
  await tab.goto(BASE)
  await tab.waitForSelector('body[data-ready="1"]')
  await tab.evaluate(async () => {
    await window.__homescape.fakeLive([['bath', 'Bathroom'], ['car', 'Garage'], ['den', 'Den']].map(([area_id, name]) => ({ area_id, name })))
    window.__homescape.setMode('edit')
    window.__homescape.getState().layout.addLevel({})
  })
  const plan = Buffer.from(await tab.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 900; canvas.height = 600
    const context = canvas.getContext('2d')
    context.fillStyle = '#fff'; context.fillRect(0, 0, 900, 600)
    context.fillStyle = '#000'
    for (const wall of [[50, 50, 800, 15], [50, 535, 800, 15], [50, 50, 15, 500], [835, 50, 15, 500], [400, 50, 15, 500]]) context.fillRect(...wall)
    return canvas.toDataURL('image/png').split(',')[1]
  }), 'base64')
  await tab.getByLabel('Upload reference image').setInputFiles({ name: 'areas.png', mimeType: 'image/png', buffer: plan })
  await tab.locator('[data-image-next]').click()
  await tab.locator('#reference-width').fill('9 m')
  await tab.locator('#reference-width').press('Enter')
  await tab.locator('[data-continue-detect]').click()
  await tab.locator('[data-plan-type="simple"]').click()
  await tab.locator('[data-detect]').click()
  await tab.waitForFunction(() => Object.values(window.__homescape.floorPlan().sessions)[0]?.rooms?.length === 2)
  await tab.locator('[data-reference-plan] [data-guide-step="review"]').click()
  const panel = tab.locator('[data-step-panel="review"]')
  const areaOf = panel.locator('[data-room-area]')
  const nameRoom = async (index, name) => {
    const row = panel.locator('[data-room-row]').nth(index)
    // A click on the selected room would deselect it
    if (await row.getAttribute('aria-pressed') !== 'true') await row.click()
    await panel.getByLabel('Room name').fill(name)
    await panel.getByLabel('Room name').press('Enter')
    await tab.waitForTimeout(150)
  }
  await nameRoom(0, 'Garage')
  const garage = [await areaOf.getAttribute('data-room-area'), await areaOf.inputValue(), await panel.getByLabel('Type', { exact: true }).inputValue()].join()
  await nameRoom(0, 'Workshop')
  const renamed = [await areaOf.getAttribute('data-room-area'), await panel.getByLabel('Type', { exact: true }).inputValue()].join()
  report(garage === 'suggested,car,garage' && renamed === 'none,indoor', `type and area follow the room name until they are chosen (${garage}; ${renamed})`)
  await nameRoom(0, 'Garage')
  await nameRoom(1, 'Bathroom')
  await areaOf.selectOption('den')
  const chosen = [await areaOf.getAttribute('data-room-area'), await areaOf.inputValue()].join()
  const taken = await areaOf.locator('option[value="car"]').textContent()
  const listed = (await panel.locator('[data-room-link]').allTextContents()).join()
  report(chosen === 'chosen,den' && taken === 'Garage (linked to Garage)' && listed === 'Area: Garage,Area: Den', `an area can be changed, and areas in use say by which room (${chosen}; ${taken}; ${listed})`)
  await tab.screenshot({ path: 'shots/floor-plan-areas.png' })
  await tab.getByRole('button', { name: 'Preview 3D floor plan' }).first().click()
  await tab.getByRole('button', { name: 'Generate 3D floor plan' }).click()
  await tab.waitForTimeout(300)
  const made = await tab.evaluate(() => {
    const state = window.__homescape.getState().layout
    return state.layout.levels.find((level) => level.id === state.levelId).rooms.map((room) => [room.name, room.type ?? 'room', room.floor, room.areaId].join(' ')).join('; ')
  })
  report(made === 'Garage garage concrete car; Bathroom room tile den', `generated rooms are linked to their areas (${made})`)

  // The same plan in a flat: above the street a patio has to stay up there, and the preview follows the building floor
  const inFlat = []
  await tab.evaluate(() => {
    const s = window.__homescape.getState().layout
    s.setLayout({ ...s.layout, apartment: { floor: 0 }, levels: s.layout.levels.slice(0, 1) })
    s.setLayout({ ...window.__homescape.getState().layout.layout, levels: window.__homescape.getState().layout.layout.levels.map((level) => ({ ...level, rooms: [], items: [] })) })
  })
  const flatKey = await tab.evaluate(() => Object.keys(window.__homescape.floorPlan().plans)[0])
  const ownLevel = await tab.evaluate((key) => {
    const s = window.__homescape.getState().layout, id = key.slice(key.indexOf(':') + 1)
    s.setLayout({ ...s.layout, levels: s.layout.levels.map((level, index) => index ? level : { ...level, id }) })
    s.setLevel(id)
    return id
  }, flatKey)
  await tab.locator('[data-reference-plan] [data-guide-step="review"]').click()
  await nameRoom(0, 'Patio')
  for (const floor of [0, 3]) {
    await tab.evaluate((value) => window.__homescape.getState().layout.setApartment({ floor: value }), floor)
    await tab.waitForTimeout(200)
    const cleared = await tab.getByRole('button', { name: 'Generate 3D floor plan' }).count() === 0
    const hint = await panel.locator('[data-space-hint]').textContent()
    await tab.getByRole('button', { name: 'Preview 3D floor plan' }).first().click()
    await tab.getByRole('button', { name: 'Generate 3D floor plan' }).waitFor()
    inFlat.push(`${floor} ${cleared} ${/terraces/.test(hint)}`)
  }
  await tab.getByRole('button', { name: 'Generate 3D floor plan' }).click()
  await tab.waitForTimeout(300)
  const patio = await tab.evaluate((id) => window.__homescape.getState().layout.layout.levels.find((level) => level.id === id).rooms.find((room) => room.name === 'Patio')?.type, ownLevel)
  report(inFlat.join() === '0 true false,3 true true' && patio === 'terrace', `in an apartment the patio follows the building floor (${inFlat}; ${patio})`)
  await areaContext.close()
}

// Picking the wall color on the plan, before and after rooms were detected
{
  const colorContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB' })
  const tab = await colorContext.newPage()
  const problems = []
  tab.on('pageerror', (error) => problems.push(error.message))
  await tab.goto(BASE)
  await tab.waitForSelector('body[data-ready="1"]')
  await tab.evaluate(() => {
    window.__homescape.setMode('edit')
    window.__homescape.getState().layout.addLevel({})
  })
  const plan = Buffer.from(await tab.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 800; canvas.height = 600
    const g = canvas.getContext('2d')
    g.fillStyle = '#fff'; g.fillRect(0, 0, 800, 600)
    g.fillStyle = '#9aa0a6'
    for (const wall of [[50, 50, 700, 20], [50, 530, 700, 20], [50, 50, 20, 500], [730, 50, 20, 500], [390, 50, 14, 480]]) g.fillRect(...wall)
    g.fillStyle = '#16181b'
    g.fillRect(70, 280, 320, 60)
    return canvas.toDataURL('image/png').split(',')[1]
  }), 'base64')
  await tab.getByLabel('Upload reference image').setInputFiles({ name: 'gray.png', mimeType: 'image/png', buffer: plan })
  await tab.locator('[data-image-next]').click()
  await tab.locator('#reference-width').fill('10 m')
  await tab.locator('#reference-width').press('Enter')
  await tab.locator('[data-continue-detect]').click()
  await tab.locator('[data-plan-type="blueprint"]').click()
  const pick = tab.locator('[data-wall-pick]')
  const session = () => tab.evaluate(() => {
    const entry = Object.values(window.__homescape.floorPlan().sessions)[0]
    return { hex: entry?.options.wallHex ?? '', rooms: entry?.rooms?.length ?? -1, open: Object.values(window.__homescape.floorPlan().plans)[0].open }
  })
  const clickPlan = async (x, y) => {
    const box = await tab.locator('[data-floor-plan-overlay]').boundingBox()
    await tab.mouse.click(box.x + box.width * x, box.y + box.height * y)
    await tab.waitForTimeout(150)
  }
  await pick.click()
  const hint = tab.locator('[data-pick-hint]')
  await hint.waitFor()
  await tab.keyboard.press('Escape')
  await tab.waitForTimeout(150)
  const escaped = await hint.count() === 0 && (await session()).open
  await pick.click()
  await clickPlan(.3, .3)
  const refused = await hint.getAttribute('data-pick-hint') === 'background' && (await session()).hex === ''
  await tab.screenshot({ path: 'shots/floor-plan-pick.png' })
  await clickPlan(60 / 800, .4)
  const chosen = (await session()).hex
  report(escaped && refused && chosen === '#9aa0a6' && await hint.count() === 0 && await pick.getAttribute('data-wall-pick') === chosen && await tab.locator('[data-wall-color][aria-pressed="true"]').count() === 0, `a click on a wall picks its color; Escape stops, and the background is refused (${chosen})`)
  await tab.locator('[data-detect]').click()
  await tab.waitForFunction(() => Object.values(window.__homescape.floorPlan().sessions)[0]?.rooms?.length > 0)
  const withColor = (await session()).rooms
  // Another type keeps it, and a click on a room picks a color instead of selecting the room
  await tab.locator('[data-plan-type="simple"]').click()
  const keptHex = (await session()).hex
  await tab.locator('[data-plan-type="blueprint"]').click()
  await pick.click()
  await clickPlan(.7, .75)
  const onRoom = await hint.getAttribute('data-pick-hint') === 'background' && await tab.evaluate(() => Object.values(window.__homescape.floorPlan().sessions)[0].selectedRoom) === null
  await tab.locator('[data-wall-color="auto"]').click()
  const cleared = (await session()).hex === '' && await hint.count() === 0 && await tab.locator('[data-outdated="settings"]').isVisible()
  await tab.locator('[data-detect]').click()
  await tab.waitForFunction(() => Object.values(window.__homescape.floorPlan().sessions)[0].rooms.length === 3)
  report(withColor === 2 && keptHex === '#9aa0a6' && onRoom && cleared && !problems.length, `the picked color is used, stays with another type, and Automatic clears it (${withColor} rooms) ${problems.join('; ')}`)
  await colorContext.close()
}

// Paste, drop, the sample plan, mirroring and redo, from start to end
{
  const easyContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB' })
  const tab = await easyContext.newPage()
  const problems = []
  tab.on('pageerror', (error) => problems.push(error.message))
  await tab.goto(BASE)
  await tab.waitForSelector('body[data-ready="1"]')
  await tab.evaluate(() => {
    window.__homescape.setMode('edit')
    window.__homescape.getState().layout.addLevel({})
  })
  await tab.locator('[data-sample-plan]').waitFor()
  const planNow = () => tab.evaluate(() => Object.values(window.__homescape.floorPlan().plans)[0]?.name)
  // Files as they come from the clipboard or from a drag; `text` is what else is in them
  const send = (type, names, { text = '', target = 'body' } = {}) => tab.evaluate(async ({ type, names, text, target }) => {
    const canvas = document.createElement('canvas')
    canvas.width = 60; canvas.height = 40
    canvas.getContext('2d').fillRect(0, 0, 30, 30)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
    const data = new DataTransfer()
    for (const name of names) data.items.add(new File([name.endsWith('.txt') ? 'text' : blob], name))
    if (text) data.setData('text/plain', text)
    const event = type === 'paste' ? new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true }) : new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true })
    document.querySelector(target).dispatchEvent(event)
    return event.defaultPrevented
  }, { type, names, text, target })

  const linkIgnored = !(await send('drop', [], { text: 'https://example.com/plan.png' })) && !(await send('dragover', [], { text: 'https://example.com/plan.png' })) && !(await send('paste', [], { text: 'https://example.com/plan.png' }))
  await tab.waitForTimeout(200)
  report(linkIgnored && await planNow() === undefined && await tab.locator('[data-plan-drop]').count() === 0, 'links and text that are pasted or dropped are ignored')

  const overTaken = await send('dragover', ['plan.png'])
  const zone = await tab.locator('[data-plan-drop]').waitFor({ timeout: 3000 }).then(() => true, () => false)
  await tab.evaluate(() => window.dispatchEvent(new DragEvent('dragleave')))
  const zoneGone = await tab.locator('[data-plan-drop]').waitFor({ state: 'detached', timeout: 3000 }).then(() => true, () => false)
  await send('drop', ['one.png', 'two.png'])
  const several = await tab.locator('[data-upload-error]').first().textContent()
  await tab.getByLabel('Close', { exact: true }).click()
  report(overTaken && zone && zoneGone && several === 'Add one file at a time.' && await planNow() === undefined && await tab.locator('[data-upload-error]').count() === 0, 'dragging a file shows where it goes, and several files are refused')

  // Closed, the panel has to open for questions and errors
  await tab.locator('#panel-toggle').click()
  const dropTaken = await send('drop', ['notes.txt'])
  const refused = await tab.locator('[data-upload-error]').first().waitFor({ timeout: 5000 }).then(() => tab.locator('[data-upload-error]').first().textContent(), () => '')
  const panelBack = await tab.waitForFunction(() => document.querySelector('[data-reference-plan]').getBoundingClientRect().right <= innerWidth, null, { timeout: 3000 }).then(() => true, () => false)
  report(dropTaken && /not a readable/.test(refused) && panelBack && await planNow() === undefined, 'a dropped file that is no plan never opens in the browser, and the reason is shown')

  await send('paste', ['pasted.png'])
  await tab.waitForFunction(() => Object.values(window.__homescape.floorPlan().plans)[0]?.name === 'pasted.png')
  await send('drop', ['dropped.png'])
  await tab.locator('[data-replace-plan]').first().waitFor()
  const asked = await planNow()
  await tab.locator('[data-reference-plan] [data-replace-plan]').getByRole('button', { name: 'Cancel' }).click()
  const cancelled = await tab.locator('[data-replace-plan]').count() === 0 && await planNow() === 'pasted.png'
  await send('drop', ['dropped.png'])
  await tab.locator('[data-reference-plan] [data-replace-confirm]').click()
  const replaced = await tab.waitForFunction(() => Object.values(window.__homescape.floorPlan().plans)[0]?.name === 'dropped.png').then(() => true, () => false)
  report(asked === 'pasted.png' && cancelled && replaced, 'a pasted image opens, and a dropped one asks before it replaces it')
  const officeText = await send('paste', ['chart.png'], { text: 'A name', target: '[data-image-angle]' })
  const picture = await send('paste', ['picture.png'], { target: '[data-image-angle]' })
  report(!officeText && picture && await tab.locator('[data-reference-plan] [data-replace-plan]').waitFor({ timeout: 3000 }).then(() => true, () => false), 'in a field, copied text with a picture stays text, and a picture alone is taken')
  await tab.locator('[data-reference-plan] [data-replace-plan]').getByRole('button', { name: 'Cancel' }).click()

  // The sample, after removing this plan
  await tab.waitForTimeout(1200)
  await tab.locator('[data-remove-reference]').click()
  await tab.locator('[data-remove-reference]').click()
  await tab.locator('[data-plan-help] summary').click()
  const helpSteps = await tab.locator('[data-plan-help] li').count()
  await tab.screenshot({ path: 'shots/floor-plan-intro.png' })
  await tab.locator('[data-sample-plan]').click()
  await tab.locator('[data-image-editor]').waitFor()
  report(helpSteps === 4 && await planNow() === 'Sample floor plan' && await tab.locator('[data-sample-plan]').count() === 0, 'an empty floor explains the four steps and offers a sample plan')

  // Mirrored: what was left is right. The scale and the rooms found before move along.
  await tab.locator('[data-image-next]').click()
  await tab.locator('#reference-width').fill('14 m')
  await tab.locator('#reference-width').press('Enter')
  await tab.locator('[data-continue-detect]').click()
  await tab.locator('[data-plan-type="blueprint"]').click()
  await tab.locator('[data-detect]').click()
  const easy = () => tab.evaluate(() => {
    const { plans, sessions } = window.__homescape.floorPlan()
    const plan = Object.values(plans)[0], session = Object.values(sessions)[0]
    return { width: plan.width, aspect: plan.aspect, source: plan.scaleSource, rooms: session?.rooms?.map((room) => ({ id: room.id, name: room.name, x: room.x, width: room.width, area: room.area })), history: session?.history.length, future: session?.future.length }
  })
  await tab.waitForFunction(() => Object.values(window.__homescape.floorPlan().sessions)[0]?.rooms?.length === 6)
  const firstRoom = (await easy()).rooms[0]

  // Redo: button and keys, and a new change ends it
  const rename = async (name) => {
    const row = tab.locator(`[data-room-row="${firstRoom.id}"]`)
    if (await row.getAttribute('aria-pressed') !== 'true') await row.click()
    const field = tab.locator('[data-step-panel="review"]').getByLabel('Room name')
    await field.fill(name)
    await field.press('Enter')
    await field.blur()
    await tab.waitForTimeout(150)
  }
  const nameNow = async () => (await easy()).rooms.find((room) => room.id === firstRoom.id).name ?? ''
  await tab.locator('[data-reference-plan] [data-guide-step="review"]').click()
  const redo = tab.getByTitle('Redo', { exact: true }).first()
  const offAtFirst = await redo.isDisabled()
  await rename('Lounge')
  await rename('Salon')
  const names = []
  for (const keys of ['Control+z', 'Control+z', 'Control+Shift+z', 'Control+y', 'Control+y', 'Control+z']) {
    await tab.keyboard.press(keys)
    await tab.waitForTimeout(120)
    names.push(await nameNow())
  }
  await redo.click()
  names.push(await nameNow())
  await tab.keyboard.press('Control+z')
  await rename('Parlor')
  await tab.keyboard.press('Control+y')
  await tab.waitForTimeout(120)
  report(offAtFirst && names.join() === 'Lounge,,Lounge,Salon,Salon,Lounge,Salon' && await nameNow() === 'Parlor' && await redo.isDisabled(), `undone changes can be redone until something new is changed (${names})`)

  await tab.locator('[data-reference-plan] [data-guide-step="image"]').click()
  await tab.locator('[data-image-mirror]').click()
  const shown = await tab.locator('[data-image-editor] img').getAttribute('style')
  await tab.screenshot({ path: 'shots/floor-plan-mirror.png' })
  await tab.locator('[data-image-next]').click()
  await tab.waitForTimeout(300)
  const after = await easy(), moved = after.rooms.find((room) => room.id === firstRoom.id)
  report(/scaleX\(-1\)/.test(shown) && Math.abs(moved.x - (1 - firstRoom.x - firstRoom.width)) < .003 && moved.name === 'Parlor' && Math.abs(moved.area / firstRoom.area - 1) < .02 && Math.abs(after.width - 14) < 1e-6 && after.source === 'typed' && after.history === 0 && after.future === 0, 'mirroring moves the rooms along, keeps names and scale, and ends undo and redo')
  await tab.locator('[data-reference-plan] [data-guide-step="detect"]').click()
  await tab.locator('[data-detect]').click()
  await tab.waitForFunction(() => Boolean(Object.values(window.__homescape.floorPlan().sessions)[0]?.wallMask))
  const again = (await easy()).rooms
  report(again.length === 6 && again.find((room) => room.name === 'Parlor')?.id === firstRoom.id, 'a mirrored plan is detected as well, and the names find their rooms')
  // On a phone the large surface covers the panel, so the question is shown over it
  await tab.setViewportSize({ width: 390, height: 844 })
  await send('drop', ['phone.png'])
  const notice = tab.locator('[data-upload-notice]')
  await notice.waitFor()
  const onTop = await tab.evaluate(() => {
    const button = document.querySelector('[data-upload-notice] [data-replace-confirm]').getBoundingClientRect()
    return document.elementFromPoint(button.x + button.width / 2, button.y + button.height / 2)?.matches('[data-replace-confirm]') && document.documentElement.scrollWidth <= innerWidth
  })
  const once = await tab.locator('[data-replace-plan]').count() === 1
  await tab.screenshot({ path: 'shots/floor-plan-notice-phone.png' })
  await notice.getByRole('button', { name: 'Cancel' }).click()
  report(onTop && once && await notice.count() === 0 && await planNow() === 'Sample floor plan', 'on a phone the question is shown once, above the open plan')
  report(!problems.length, `no errors with paste, drop, sample, mirror and redo ${problems.join('; ')}`)
  await easyContext.close()
}

// PDFs: pages become images, and nothing in a file can run, load anything or hang the page
{
  const pdfContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB' })
  const tab = await pdfContext.newPage()
  const problems = [], far = []
  let dialogs = 0
  tab.on('pageerror', (error) => problems.push(error.message))
  tab.on('dialog', (dialog) => { dialogs++; void dialog.dismiss() })
  pdfContext.on('request', (request) => { if (!/^(data|blob):/.test(request.url()) && new URL(request.url()).host !== new URL(BASE).host) far.push(request.url()) })
  const loaded = []
  pdfContext.on('request', (request) => { if (request.resourceType() === 'fetch' && /bcmap|[.]wasm/.test(request.url())) loaded.push(request.url().replace(/.*[/]|[?].*/g, '')) })
  await tab.goto(BASE)
  await tab.waitForSelector('body[data-ready="1"]')
  const loadedEarly = await tab.evaluate(() => performance.getEntriesByType('resource').some((entry) => /floorPlanPdf|pdfjs|pdf[.]worker/.test(entry.name)))
  /** Opens a PDF in the model: the message, or the size of a page and its colors at some points (shares of the page) */
  const open = (file, points = [], page = 1) => tab.evaluate(async ({ data, points, page }) => {
    const pdf = await import('/src/model/floorPlanPdf.ts')
    try {
      const document = await pdf.openPdf(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]))
      try {
        const file = await document.image(page, 'plan')
        const bitmap = await createImageBitmap(file)
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), context = canvas.getContext('2d')
        context.drawImage(bitmap, 0, 0)
        return { pages: document.pages, type: file.type, w: bitmap.width, h: bitmap.height, colors: points.map(([x, y]) => context.getImageData(Math.round(x * bitmap.width), Math.round(y * bitmap.height), 1, 1).data[0]).join() }
      } finally {
        document.close()
      }
    } catch (error) {
      return { error: error.message }
    }
  }, { data: file.toString('base64'), points, page })

  // PDF coordinates start at the bottom left: the left wall, the first room, outside, and the door between the rooms
  const points = [[105 / 842, .5], [250 / 842, .5], [20 / 842, .5], [404 / 842, 1 - 270 / 595]]
  const plain = await open(makePdf([{ draw: planPage() }]), points)
  report(plain.type === 'image/png' && plain.colors === '0,255,255,255' && plain.w <= 4096 && plain.w * plain.h <= 8_000_000 && plain.w * plain.h > 7_900_000 && Math.abs(plain.w / plain.h - 842 / 595) < .002 && !loadedEarly, `a PDF page becomes a detailed image, and PDF.js is only loaded for it (${plain.w} × ${plain.h})`)
  const turned = await open(makePdf([{ draw: planPage(), more: '/Rotate 90' }]))
  const long = await open(makePdf([{ w: 5000, h: 200, draw: '0 0 0 rg 0 0 50 50 re f' }]))
  const second = await open(makePdf([{ draw: planPage() }, { draw: planPage(100) }]), [[105 / 842, .5], [205 / 842, .5]], 2)
  report(turned.w === plain.h && turned.h === plain.w && long.w === 4096 && long.h === 163 && second.pages === 2 && second.colors === '255,0', 'turned, long and later pages are drawn correctly')

  const hostile = await open(hostilePdf(), points)
  const hacked = await tab.evaluate(() => 'hacked' in globalThis)
  report(hostile.colors === plain.colors && !hacked && !dialogs && !far.length, `scripts in a PDF do not run, and nothing is loaded from other servers ${hostile.error ?? ''} ${far.join()}`)
  const messages = []
  for (const [name, file, expected] of [
    ['damaged', Buffer.from('%PDF-1.7\nnothing else'), /may be damaged/],
    ['locked', lockedPdf(), /protected with a password/],
    ['empty', makePdf([{}]), /is empty/],
    ['huge picture', hugePicturePdf(), /picture is too large/],
    ['huge picture in a drawing', hugePicturePdf(planPage()), /picture is too large/],
    ['tiny page', makePdf([{ w: 4, h: 4, draw: planPage() }]), /unusual size/],
    ['strip', makePdf([{ w: 9000, h: 20, draw: planPage() }]), /unusual size/],
    ['endless page', makePdf([{ w: 1000000, h: 1000000, draw: planPage() }]), /unusual size/],
  ]) {
    const { error = 'opened' } = await open(file)
    if (!expected.test(error)) messages.push(`${name}: ${error}`)
  }
  const tooLarge = await tab.evaluate(async () => (await import('/src/model/floorPlanPdf.ts')).openPdf({ size: 51 * 1024 * 1024 }).then(() => '', (error) => error.message))
  report(!messages.length && /under 50 MB/.test(tooLarge), `PDFs that cannot be used say why ${messages.join('; ')}`)
  const largeScan = await open(largeScanPdf(), [[.5, .5], [.02, .5]])
  report(largeScan.colors === '0,255' && largeScan.w * largeScan.h > 7_900_000, `a large sheet scanned at 400 dpi opens (${largeScan.error ?? largeScan.colors})`)
  const sloppy = await open(makePdf([{ draw: `/Missing Do ${planPage()}` }]), points)
  report(sloppy.colors === plain.colors, `a page with an error in it still opens without that part (${sloppy.error ?? sloppy.colors})`)
  const scan = await open(scannedPdf(), [[.3, .5], [.9, .9]])
  const japanese = await open(japanesePdf(), points)
  report(scan.colors === '0,255' && japanese.colors === plain.colors && [...new Set(loaded)].sort().join() === '90ms-RKSJ-H.bcmap,Adobe-Japan1-UCS2.bcmap,jbig2.wasm', `scanned pages and Japanese text use the decoders and character maps that come with Homescape (${scan.error ?? scan.colors}; ${japanese.error ?? ''}; ${loaded.join()})`)
  const closedEarly = await tab.evaluate(async (data) => {
    const document = await (await import('/src/model/floorPlanPdf.ts')).openPdf(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]))
    const from = performance.now()
    window.setTimeout(document.close, 0)
    const message = await document.image(1, 'plan').then(() => 'opened', (error) => error.message)
    return { message, ms: Math.round(performance.now() - from) }
  }, makePdf([{ draw: planPage() }]).toString('base64'))
  report(/may be damaged/.test(closedEarly.message) && closedEarly.ms < 5000, `a PDF closed while its page is opened answers at once (${closedEarly.message}, ${closedEarly.ms} ms)`)
  await tab.waitForTimeout(1500)
  const workers = tab.workers().filter((worker) => /pdf[.]worker/.test(worker.url())).length
  await tab.route(/pdf[.]worker/, (route) => route.abort())
  const started = Date.now()
  const noWorker = await open(makePdf([{ draw: planPage() }]))
  await tab.unroute(/pdf[.]worker/)
  report(workers === 0 && /may be damaged/.test(noWorker.error ?? '') && Date.now() - started < 10_000, `workers end with their PDF, and one that cannot start does not hang (${workers} left, ${noWorker.error ?? 'opened'}, ${Date.now() - started} ms)`)

  // In the panel: several pages to choose from
  const errorsBefore = problems.length
  await tab.evaluate(() => {
    window.__homescape.setMode('edit')
    window.__homescape.getState().layout.addLevel({})
  })
  const field = tab.getByLabel('Upload reference image')
  const planNow = () => tab.evaluate(() => {
    const plan = Object.values(window.__homescape.floorPlan().plans)[0]
    return plan && { name: plan.name, w: plan.source.width, image: Math.max(plan.image.width, plan.image.height) }
  })
  const book = { name: 'House plans.pdf', mimeType: 'application/pdf', buffer: makePdf(Array.from({ length: 14 }, (_, index) => ({ draw: index === 1 ? '' : planPage(index * 5) }))) }
  const picker = tab.locator('[data-pdf-pages]')
  const drawn = (count) => tab.waitForFunction((n) => document.querySelectorAll('[data-pdf-page][data-drawn="yes"]').length === n, count, { timeout: 20_000 }).then(() => true, () => false)
  await field.setInputFiles(book)
  await picker.waitFor()
  const firstBatch = await drawn(12)
  await tab.screenshot({ path: 'shots/floor-plan-pdf.png' })
  const range = await picker.locator('[role="status"]').textContent()
  // No shortcut may reach the editor behind the dialog
  const levels = () => tab.evaluate(() => [window.__homescape.getState().layout.layout.levels.length, window.__homescape.getState().layout.past.length].join())
  const levelsBefore = await levels()
  await tab.keyboard.press('Control+z')
  const untouched = await levels() === levelsBefore
  const inDialog = []
  for (const key of [...Array(16).fill('Tab'), ...Array(17).fill('Shift+Tab')]) {
    await tab.keyboard.press(key)
    inDialog.push(await picker.evaluate((node) => node.contains(document.activeElement) && document.activeElement !== node))
  }
  report(inDialog.every(Boolean), 'Tab stays in the page choice of a PDF')
  await tab.locator('[data-pdf-next]').click()
  const secondBatch = await drawn(2)
  await tab.keyboard.press('Escape')
  await picker.waitFor({ state: 'detached' })
  report(firstBatch && secondBatch && range === 'Pages 1 to 12 of 14' && untouched && await planNow() === undefined && await field.isEnabled(), `a PDF with several pages shows them in parts, and Escape opens nothing (${range})`)

  await field.setInputFiles(book)
  await tab.locator('[data-pdf-next]').click()
  await tab.locator('[data-pdf-page="13"]').click()
  const chosen = await tab.waitForFunction(() => Object.values(window.__homescape.floorPlan().plans)[0]).then(planNow)
  report(chosen.name === 'House plans, page 13' && chosen.w > 3000 && chosen.image === 2048 && await picker.count() === 0, `the chosen page opens like an image (${JSON.stringify(chosen)})`)

  // Known by its content, without a type or an ending; an empty page replaces nothing
  await tab.locator('[data-reference-plan] [data-guide-step="image"]').click()
  await field.setInputFiles({ name: 'empty', mimeType: '', buffer: makePdf([{}]) })
  await tab.locator('[data-replace-confirm]').click()
  const emptyError = await tab.locator('[data-upload-error]').waitFor({ timeout: 10_000 }).then(() => tab.locator('[data-upload-error]').textContent(), () => '')
  const kept = (await planNow()).name === 'House plans, page 13'
  await field.setInputFiles({ name: 'single', mimeType: '', buffer: makePdf([{ draw: planPage() }]) })
  await tab.locator('[data-replace-confirm]').click()
  const replaced = await tab.waitForFunction(() => Object.values(window.__homescape.floorPlan().plans)[0]?.name === 'single', null, { timeout: 10_000 }).then(() => true, () => false)
  report(/is empty/.test(emptyError) && kept && replaced, 'PDFs are known by their content, a single page opens at once, and an empty one replaces nothing')

  // Another floor while choosing: nothing opens anywhere
  await field.setInputFiles(book)
  await tab.locator('[data-replace-confirm]').click()
  await picker.waitFor()
  await tab.evaluate(() => window.__homescape.getState().layout.addLevel({}))
  await picker.waitFor({ state: 'detached' })
  await tab.waitForTimeout(1500)
  const after = await tab.evaluate(() => Object.values(window.__homescape.floorPlan().plans).map((plan) => plan.name).join())
  report(after === 'single' && tab.workers().every((worker) => !/pdf[.]worker/.test(worker.url())), `changing the floor while choosing opens nothing and ends the PDF (${after})`)

  await tab.setViewportSize({ width: 390, height: 844 })
  const sheet = tab.locator('#panel-open-sheet')
  if (await sheet.isVisible().catch(() => false)) await sheet.click()
  await field.setInputFiles(book)
  await picker.waitFor()
  await drawn(12)
  const fits = await tab.evaluate(() => {
    const box = document.querySelector('[data-pdf-pages]').getBoundingClientRect()
    return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth
  })
  await tab.screenshot({ path: 'shots/floor-plan-pdf-phone.png' })
  await picker.getByRole('button', { name: 'Cancel' }).click()
  report(fits && problems.length === errorsBefore && !far.length, `the page choice fits on a phone, without errors ${problems.slice(errorsBefore).join('; ')}`)
  await pdfContext.close()
}

// AVIF, HEIC and SVG: checked before they are opened, and an SVG can neither run nor load anything
{
  const formatContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB' })
  const tab = await formatContext.newPage()
  const problems = [], far = []
  let dialogs = 0
  tab.on('pageerror', (error) => problems.push(error.message))
  tab.on('dialog', (dialog) => { dialogs++; void dialog.dismiss() })
  formatContext.on('request', (request) => { if (!/^(data|blob):/.test(request.url()) && new URL(request.url()).host !== new URL(BASE).host) far.push(request.url()) })
  await tab.goto(BASE)
  await tab.waitForSelector('body[data-ready="1"]')

  const avif = avifImage(), heic = heicImage()
  /** The size and format in the header, and what opening gives: the size and colors of the four quarters, or the message */
  const open = (file, decode = true) => tab.evaluate(async ({ data, decode }) => {
    const references = await import('/src/model/referencePlan.ts')
    const { heifHeader } = await import('/src/model/heifHeader.ts')
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    const header = references.imageHeaderSize(bytes), format = heifHeader(bytes)?.format ?? null
    if (!decode) return { header, format }
    try {
      const { canvas } = await references.decodeReference(new Blob([bytes]))
      const context = canvas.getContext('2d'), w = canvas.width, h = canvas.height
      const colors = [[.25, .25], [.75, .25], [.25, .75], [.75, .75]].map(([x, y]) => {
        const [r, g, b] = context.getImageData(Math.floor(x * w), Math.floor(y * h), 1, 1).data
        return [r, g, b].map((value) => (value > 128 ? 1 : 0)).join('')
      })
      return { header, format, w, h, colors: colors.join() }
    } catch (error) {
      return { header, format, error: error.message }
    }
  }, { data: file.toString('base64'), decode })

  const opened = await open(avif)
  report(opened.format === 'avif' && opened.header.width === 128 && opened.header.height === 64 && opened.w === 128 && opened.h === 64 && opened.colors === '100,010,001,111', `AVIF images open, and their size is read from the header (${JSON.stringify(opened)})`)
  const wide = await open(claiming(avif, 20_000, 64)), large = await open(claiming(heic, 9000, 9000)), hidden = await open(claiming(avif, 10, 10))
  // A small claim in front of a larger picture never gives more than was claimed
  const bounded = Boolean(hidden.error) || (hidden.w <= 10 && hidden.h <= 10)
  report(/too large/.test(wide.error) && /too large/.test(large.error) && bounded, `AVIF and HEIC images that claim too much are refused before they are decoded, and no picture is larger than its claim (${JSON.stringify(hidden)})`)
  const photo = await open(heic)
  report(photo.format === 'heic' && photo.header.width === 128 && (/cannot open this HEIC photo/.test(photo.error) || photo.colors === '100,010,001,111'), `HEIC photos open where the browser can, and the message says what to do elsewhere (${photo.error ?? 'opened'})`)

  // Every cut, and every single byte of the header changed: an answer, never an exception
  const meta = avif.indexOf('mdat') - 4
  const broken = await tab.evaluate(async ({ files, meta }) => {
    const { imageHeaderSize } = await import('/src/model/referencePlan.ts')
    let failed = 0, cutRead = 0
    for (const data of files) {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
      for (let length = 0; length < bytes.length; length++) {
        try { if (imageHeaderSize(bytes.slice(0, length)) && length < meta) cutRead++ } catch { failed++ }
      }
      for (let at = 0; at < Math.min(bytes.length, 420); at++) {
        for (const value of [0, 1, 127, 255]) {
          const changed = bytes.slice()
          changed[at] = value
          try { imageHeaderSize(changed) } catch { failed++ }
        }
      }
    }
    return { failed, cutRead }
  }, { files: [avif, heic].map((file) => file.toString('base64')), meta })
  const animated = await open(Buffer.concat([avif, heifBox('moov')]), false)
  const many = await open(Buffer.concat([avif, ...Array(20_000).fill(heifBox('free'))]), false)
  const twice = await open(Buffer.concat([avif, avif.subarray(32, meta)]), false)
  report(broken.failed === 0 && broken.cutRead === 0 && [animated, many, twice].every((file) => file.header === null), `damaged, animated and unusual AVIF and HEIC files are refused safely (${JSON.stringify(broken)})`)

  /** What Homescape makes of an SVG: the size and some colors (shares of the image), or the message */
  const svg = (text, points = []) => tab.evaluate(async ({ text, points }) => {
    const { isSvg, svgImage } = await import('/src/model/floorPlanSvg.ts')
    const file = new File([text], 'House.svg'), known = await isSvg(file), start = performance.now()
    try {
      const made = await svgImage(file)
      const bitmap = await createImageBitmap(made)
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), context = canvas.getContext('2d')
      context.drawImage(bitmap, 0, 0)
      return { known, name: made.name, type: made.type, w: bitmap.width, h: bitmap.height, colors: points.map(([x, y]) => [...context.getImageData(Math.floor(x * bitmap.width), Math.floor(y * bitmap.height), 1, 1).data].join('.')).join() }
    } catch (error) {
      return { known, error: error.message, ms: performance.now() - start }
    }
  }, { text, points })
  /** The copy that is drawn */
  const copyOf = (text) => tab.evaluate(async (text) => (await import('/src/model/floorPlanSvg.ts')).prepareSvg(text).svg, text)

  // Left wall, first room, the door between the rooms, outside
  const places = [[60 / 800, .5], [.3, .5], [.5, 245 / 500], [.01, .01]]
  const plain = await svg(svgFile(svgWalls), places)
  report(plain.known && plain.name === 'House' && plain.type === 'image/png' && plain.colors === '34.34.34.255,255.255.255.255,255.255.255.255,255.255.255.255' && plain.w <= 4096 && plain.w * plain.h <= 8_000_000 && plain.w * plain.h > 7_900_000 && Math.abs(plain.w / plain.h - 1.6) < .002, `an SVG becomes a detailed image on white (${plain.error ?? `${plain.w} × ${plain.h}`})`)

  const sizes = {
    millimetres: [svgFile(svgWalls, 'width="200mm" height="100mm" viewBox="0 0 800 400"'), 2],
    'one side': [svgFile(svgWalls, 'width="10cm" viewBox="0 0 800 500"'), 1.6],
    percent: [svgFile(svgWalls, 'width="100%" height="100%" viewBox="0 0 800 500"'), 1.6],
    'no view box': [svgFile(svgWalls, 'width="800" height="500px"'), 1.6],
    'own shape': [svgFile(svgWalls, 'width="500" height="500" viewBox="0 0 800 500"'), 1],
    'tiny units': [svgFile('<rect x=".01" y=".01" width=".05" height=".03"/>', 'viewBox="0 0 .1 .05"'), 2],
  }
  const wrong = []
  for (const [name, [text, aspect]] of Object.entries(sizes)) {
    const made = await svg(text)
    if (!(Math.abs(made.w / made.h - aspect) < .005)) wrong.push(`${name} ${made.error ?? made.w / made.h}`)
  }
  const sizeless = []
  for (const attributes of ['', 'width="100%" height="50%"', 'viewBox="0 0 0 10"', 'viewBox="0 0 NaN 10"', 'viewBox="0 0 1000 1"', 'width="1e300" height="1e300"', 'width="-5" height="5"']) {
    const made = await svg(svgFile(svgWalls, attributes))
    if (!/no usable size/.test(made.error)) sizeless.push(`${attributes}: ${made.error ?? 'opened'}`)
  }
  report(!wrong.length && !sizeless.length, `SVG sizes are understood in every unit, and files without one are refused ${wrong.join('; ')} ${sizeless.join('; ')}`)

  const hostile = await svg(hostileSvg(), places)
  // Without its escape, this is no function a browser knows; the other one lost its name too
  const copied = (await copyOf(hostileSvg())).replace('u72l("https://example.com/h.svg#m")', '').replace('none("https://example.com/s.png" 1x)', '')
  await tab.waitForTimeout(300)
  const hacked = await tab.evaluate(() => 'hacked' in globalThis)
  const left = /example[.]com|hacked|javascript|script|foreignObject|iframe|animate|filter|data:|@import|font-face|image-set|xml-stylesheet|onload|onclick|\\/i.exec(copied)
  report(hostile.colors === plain.colors && !left && !hacked && !dialogs && !far.length, `nothing in an SVG can run, or load anything from another server ${hostile.error ?? ''} ${left?.[0] ?? ''} ${far.join()}`)

  // What real drawing programs write has to survive that
  const png = await tab.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 8
    const context = canvas.getContext('2d')
    context.fillStyle = '#ff0000'
    context.fillRect(0, 0, 8, 8)
    return canvas.toDataURL('image/png')
  })
  const real = await svg(`<?xml version="1.0" encoding="utf-8"?>
<!-- Generator -->
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [ <!ENTITY ns_svg "http://www.w3.org/2000/svg"> <!ENTITY ns_xlink "http://www.w3.org/1999/xlink"> ]>
<s:svg xmlns:s="&ns_svg;" xmlns:xlink="&ns_xlink;" xmlns:other="http://example.org/other" viewBox="0 0 100 100" other:version="1">
<other:settings/><s:metadata>text</s:metadata>
<s:style type="text/css"><![CDATA[ .green{fill:#00ff00} .cut{clip-path:url(#clip)} ]]></s:style>
<s:defs><s:rect id="part" width="20" height="20"/><s:linearGradient id="blue"><s:stop stop-color="#0000ff"/></s:linearGradient><s:clipPath id="clip"><s:rect width="10" height="10"/></s:clipPath></s:defs>
<s:g transform="translate(10 10)"><s:use xlink:href="#part" class="green"/></s:g>
<s:rect x="60" y="10" width="20" height="20" style="fill:url('#blue')"/>
<s:image x="10" y="60" width="20" height="20" xlink:href="${png}"/>
<s:switch><s:foreignObject width="20" height="20"/><s:rect x="60" y="60" width="20" height="20"/></s:switch>
<s:rect class="cut" width="50" height="50" fill="#ff00ff"/>
</s:svg>`, [[.2, .2], [.7, .2], [.2, .7], [.7, .7], [.05, .05], [.4, .4]])
  report(real.known && real.colors === '0.255.0.255,0.0.255.255,255.0.0.255,0.0.0.255,255.0.255.255,255.255.255.255', `styles, reused parts, gradients, clipped shapes, embedded pictures and short names stay (${real.error ?? real.colors})`)

  const nested = Array.from({ length: 12 }, (_, level) => `<g id="n${level + 1}">${`<use href="#n${level}"/>`.repeat(10)}</g>`).join('')
  const masks = Array.from({ length: 24 }, (_, level) => `<mask id="m${level + 1}">${`<rect width="9" height="9" mask="url( '#m${level}')"/>`.repeat(2)}</mask>`).join('')
  const hugePng = Buffer.from(png.split(',')[1], 'base64')
  hugePng.writeUInt32BE(30_000, 16)
  hugePng.writeUInt32BE(30_000, 20)
  const bombs = {
    'nested uses': svgFile(`<defs><rect id="n0" width="1" height="1"/>${nested}</defs><use href="#n12"/>`),
    'nested masks': svgFile(`${masks}<rect width="9" height="9" style="mask: url(#m24)"/>`),
    'a loop': svgFile('<g id="a"><use href="#b"/></g><g id="b"><use href="#a"/></g>'),
    'a long chain': svgFile(Array.from({ length: 6000 }, (_, i) => `<g id="c${i}"><use href="#c${i + 1}"/></g>`).join('')),
    'deep groups': svgFile(`${'<g>'.repeat(230)}${svgWalls}${'</g>'.repeat(230)}`),
    'entities in entities': `<!DOCTYPE svg [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;">]>${svgFile('<text>&b;</text>')}`,
    'a long entity': `<!DOCTYPE svg [<!ENTITY a "${'a'.repeat(5000)}">]>${svgFile('<text>&a;</text>')}`,
    'an outside entity': `<!DOCTYPE svg [<!ENTITY a SYSTEM "https://example.com/secret">]>${svgFile('<text>&a;</text>')}`,
    'many entities': `<!DOCTYPE svg [<!ENTITY a "aaaaaaaaaa">]>${svgFile(`<text>${'&a;'.repeat(20_000)}</text>`)}`,
    'a huge picture': svgFile(`<image width="9" height="9" href="data:image/png;base64,${hugePng.toString('base64')}"/>`),
  }
  const survived = []
  for (const [name, text] of Object.entries(bombs)) {
    const made = await svg(text)
    if (!/too complex/.test(made.error) || made.ms > 3000) survived.push(`${name}: ${made.error ?? 'opened'} ${Math.round(made.ms ?? 0)} ms`)
  }
  report(!survived.length && !far.length, `SVG files that would hang the browser are refused at once ${survived.join('; ')}`)

  // Long texts that slow patterns would never finish
  const long = {
    comments: svgFile(`<style>${'/*'.repeat(500_000)}</style>${svgWalls}`),
    addresses: svgFile(`<style>${'url('.repeat(400_000)}</style>${svgWalls}`),
    spaces: svgFile(`<g fill="url(${' '.repeat(1_000_000)}">${svgWalls}</g>`),
    fonts: svgFile(`<style>${'@font-face'.repeat(150_000)}</style>${svgWalls}`),
    size: svgFile(svgWalls, `width="${'1'.repeat(1_000_000)}x" viewBox="0 0 800 500"`),
    entities: `<!DOCTYPE svg [${'<!ENTITY a "'.repeat(100_000)}]>${svgFile(svgWalls)}`,
  }
  const slow = []
  for (const [name, text] of Object.entries(long)) {
    const start = Date.now()
    await svg(text)
    if (Date.now() - start > 8000) slow.push(`${name} ${Date.now() - start} ms`)
  }
  report(!slow.length, `long texts in an SVG never hang the page ${slow.join('; ')}`)

  const messages = []
  for (const [name, text, expected] of [
    ['damaged', '<svg xmlns="http://www.w3.org/2000/svg"><g>', /may be damaged/],
    ['a web page', `<html xmlns="http://www.w3.org/1999/xhtml">${svgFile(svgWalls)}</html>`, /may be damaged/],
    ['empty', svgFile(''), /is empty/],
    ['only a link', svgFile('<image href="https://example.com/plan.png" width="800" height="500"/>'), /is empty/],
    ['too large', svgFile(`<desc>${'a'.repeat(10.1 * 1024 * 1024)}</desc>`), /under 10 MB/],
  ]) {
    const made = await svg(text)
    if (!expected.test(made.error)) messages.push(`${name}: ${made.error ?? 'opened'}`)
  }
  const others = await tab.evaluate(async (texts) => {
    const { isSvg } = await import('/src/model/floorPlanSvg.ts')
    return (await Promise.all(texts.map((text) => isSvg(new Blob([text]))))).join()
  }, ['{"app":"<svg>"}', 'a <svg>', '<html></html>', '', `﻿\n${svgFile('')}`])
  report(!messages.length && others === 'false,false,false,false,true' && !far.length, `every refused SVG says why, and other files are not taken for one ${messages.join('; ')} ${others}`)

  // The same way as every other file: by its content, with the question, and nothing is replaced by a bad one
  await tab.evaluate(() => {
    window.__homescape.setMode('edit')
    window.__homescape.getState().layout.addLevel({})
  })
  const field = tab.getByLabel('Upload reference image')
  const planNow = () => tab.evaluate(() => Object.values(window.__homescape.floorPlan().plans).map((plan) => `${plan.name} ${plan.source.width} ${plan.image.width}`).join())
  await field.waitFor()
  const hint = await tab.locator('[data-reference-plan]').textContent(), accepted = await field.getAttribute('accept')
  await field.setInputFiles({ name: 'Ground floor.svg', mimeType: '', buffer: Buffer.from(hostileSvg()) })
  const first = await tab.waitForFunction(() => Object.values(window.__homescape.floorPlan().plans)[0]).then(planNow)
  await tab.screenshot({ path: 'shots/floor-plan-svg.png' })
  await tab.locator('[data-reference-plan] [data-guide-step="image"]').click()
  await field.setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(svgFile('')) })
  await tab.locator('[data-replace-confirm]').click()
  const refusal = await tab.locator('[data-upload-error]').waitFor({ timeout: 10_000 }).then(() => tab.locator('[data-upload-error]').textContent(), () => '')
  const kept = await planNow()
  await field.setInputFiles({ name: 'plan', mimeType: '', buffer: avif })
  await tab.locator('[data-replace-confirm]').click()
  const replaced = await tab.waitForFunction(() => Object.values(window.__homescape.floorPlan().plans)[0]?.name === 'plan', null, { timeout: 10_000 }).then(planNow, () => '')
  report(/AVIF or SVG/.test(hint) && /[.]avif,[.]svg/.test(accepted) && !/heic/.test(accepted) && first === `Ground floor ${plain.w} 2048` && /is empty/.test(refusal) && kept === first && replaced === 'plan 128 128', `SVG and AVIF files open like other images, whatever they are called (${first}; ${refusal}; ${replaced})`)
  const after = await tab.evaluate(() => ['hacked' in globalThis, document.querySelector('foreignObject, svg script') !== null].join())
  report(after === 'false,false' && !dialogs && !far.length && !problems.length, `no errors, requests or scripts with the new formats ${after} ${far.join()} ${problems.join('; ')}`)
  await formatContext.close()
}

await context.close()

await browser.close()
if (failures) process.exit(1)
