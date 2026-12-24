/*
 * Small PDF files for the floor plan checks, written by hand: no tool and no sample file is needed, and damaged or
 * hostile ones can be made too.
 */

/**
 * A PDF. Pages have a size in points, drawing commands, and optionally more entries (`more`). `catalog` adds entries to
 * the document, `trailer` to its trailer, and `objects` adds numbered objects: the first one is number 3.
 */
export function makePdf(pages, { catalog = '', trailer = '', objects = [] } = {}) {
  const first = 3 + objects.length
  const all = [
    `<< /Type /Catalog /Pages 2 0 R ${catalog} >>`,
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${first + index * 2} 0 R`).join(' ')}] >>`,
    ...objects,
    ...pages.flatMap(({ w = 842, h = 595, draw = '', more = '' }, index) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${first + index * 2 + 1} 0 R ${more} >>`,
      stream('', draw),
    ]),
  ]
  let text = '%PDF-1.7\n'
  const offsets = all.map((body, index) => {
    const at = text.length
    text += `${index + 1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const start = text.length
  text += `xref\n0 ${all.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`
  text += `trailer\n<< /Size ${all.length + 1} /Root 1 0 R ${trailer} >>\nstartxref\n${start}\n%%EOF\n`
  return Buffer.from(text, 'latin1')
}

export const stream = (entries, data) => `<< ${entries} /Length ${data.length} >>\nstream\n${data}\nendstream`

/** Two rooms with a door between them, on a page of 842 x 595 points. `shift` moves them, to tell pages apart. */
export const planPage = (shift = 0) => {
  const walls = [[100, 100, 600, 10], [100, 450, 600, 10], [100, 100, 10, 360], [690, 100, 10, 360], [400, 100, 8, 150], [400, 290, 8, 170]]
  return `0 0 0 rg ${walls.map(([x, y, w, h]) => `${x + shift} ${y} ${w} ${h} re`).join(' ')} f`
}

/** Does everything a PDF can try: scripts when it opens, a link, a form action, and a picture from another server */
export const hostilePdf = () => makePdf([{ draw: `${planPage()} q 50 0 0 50 10 10 cm /Far Do Q`, more: '/Resources << /XObject << /Far 4 0 R >> >> /Annots [3 0 R] /AA << /O << /S /JavaScript /JS (globalThis.hacked = 1; app.alert\\(1\\)) >> >>' }], {
  catalog: '/OpenAction << /S /JavaScript /JS (globalThis.hacked = 1; app.alert\\(1\\)) >> /Names << /JavaScript << /Names [(a) << /S /JavaScript /JS (globalThis.hacked = 1) >>] >> >>',
  objects: [
    '<< /Type /Annot /Subtype /Link /Rect [0 0 842 595] /A << /S /URI /URI (https://example.com/track) >> >>',
    stream('/Type /XObject /Subtype /Image /Width 1 /Height 1 /BitsPerComponent 8 /ColorSpace /DeviceGray /F << /FS /URL /F (https://example.com/picture) >>', 'x'),
  ],
})

/** Needs a password that nobody knows */
export const lockedPdf = () => makePdf([{ draw: planPage() }], {
  trailer: `/ID [<00112233445566778899aabbccddeeff> <00112233445566778899aabbccddeeff>] /Encrypt << /Filter /Standard /V 1 /R 2 /P -4 /O <${'ab'.repeat(32)}> /U <${'cd'.repeat(32)}> >>`,
})

/** Its only picture has more pixels than are decoded. `draw` adds what a plotted sheet has around its picture. */
export const hugePicturePdf = (draw = '') => makePdf([{ draw: `q 800 0 0 500 20 20 cm /Big Do Q ${draw}`, more: '/Resources << /XObject << /Big 3 0 R >> >>' }], {
  objects: [stream('/Type /XObject /Subtype /Image /Width 20000 /Height 20000 /BitsPerComponent 1 /ColorSpace /DeviceGray', 'x')],
})

/** A sheet of 36 x 24 inches scanned at 400 dpi: one black picture of 137.6 million pixels inside a white margin */
export const largeScanPdf = () => makePdf([{ w: 2592, h: 1728, draw: 'q 2192 0 0 1328 200 200 cm /Scan Do Q', more: '/Resources << /XObject << /Scan 3 0 R >> >>' }], {
  objects: [stream('/Type /XObject /Subtype /Image /Width 14375 /Height 9574 /BitsPerComponent 1 /ColorSpace /DeviceGray /Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns 14375 /Rows 9574 /BlackIs1 true >>', `${'\xff'.repeat(1196)}\xfc\x00\x40\x04`)],
})

/** A black picture as scanners store it (CCITT group 4): 16 rows without a change, then the end mark */
export const scannedPdf = () => makePdf([{ draw: 'q 400 0 0 400 100 100 cm /Scan Do Q', more: '/Resources << /XObject << /Scan 3 0 R >> >>' }], {
  objects: [stream('/Type /XObject /Subtype /Image /Width 16 /Height 16 /BitsPerComponent 1 /ColorSpace /DeviceGray /Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns 16 /Rows 16 /BlackIs1 true >>', '\xff\xff\x00\x10\x01')],
})

/** Japanese text in a font that is not part of the file: needs a character map */
export const japanesePdf = () => makePdf([{ draw: `${planPage()} BT /F1 40 Tf 200 300 Td <82a082a2> Tj ET`, more: '/Resources << /Font << /F1 3 0 R >> >>' }], {
  objects: [
    '<< /Type /Font /Subtype /Type0 /BaseFont /MS-Gothic /Encoding /90ms-RKSJ-H /DescendantFonts [4 0 R] >>',
    '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /MS-Gothic /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /FontDescriptor 5 0 R >>',
    '<< /Type /FontDescriptor /FontName /MS-Gothic /Flags 4 /FontBBox [0 -137 1000 859] /ItalicAngle 0 /Ascent 859 /Descent -137 /CapHeight 769 /StemV 78 >>',
  ],
})
