---
name: escpos-skill
description: >
  ESC/POS thermal and POS receipt printers: build, debug or explain the bytes a printer receives,
  or configure a library that sends them. Use for receipts, barcodes, QR codes, photos and logos,
  paper cuts, cash drawers, code pages and printer status.
  Includes what one POS-80 printer (80-V-LL / VOZY G80, USB 0416:5011) really does on paper.
---

# ESC/POS

Printers that claim ESC/POS differ from each other and from their own manuals. Rank the evidence: **paper** (a result seen printed on that model) beats that model's manual, which beats the general files in `references/`.

## 1. Name the printer

Ask for the model, or read the self-test page (on most printers: hold FEED while switching on).

- **Listed in `printers/`**: read that file before writing any bytes. For that exact model it wins over the manual, because its results were seen on paper.
  - `printers/80-v-ll.md`: the self-test shows `80-V-LL`, or the Bluetooth name is `VOZY G80`. For an unconfirmed "POS-80" or USB ID `0416:5011`, read it as a guess only and say so: many printers share that name and ID, and another one documents a full cut. Its own manual wins over the guess. Ask for the self-test page.
- **Any other printer**: its own manual decides.
- **No model and no manual**: keep to `ESC @`, `ESC a`, `ESC E`, `GS !`, LF, `ESC d`, `GS k` and `GS v 0`, which all seven vendor manuals we compared document. Tell the user what depends on the model: paper width, cutter and cut type, distance units, barcode widths, code pages, QR, PDF417 and page mode.

## 2. Where manuals and printers disagree

A printer can accept a command and still not do what its manual says. Check these on paper for any new model:

- **Cut**: a "full cut" command can leave the paper joined. For a partial cut on most models, `GS V 1` (`1D 56 01`) cuts where the paper is, so feed first, and `GS V 66 n` (`1D 56 42 n`) feeds to the cutter by itself, so a feed before it only adds blank paper.
- **Line spacing**: `ESC 3 n` can be ignored. `ESC J n` in place of the LF is the alternative. The unit differs by printer.
- **2D codes**: PDF417 can print and still scan as the wrong text. Scan one before relying on it, or use a QR code.
- **Page mode** (`ESC L`, `ESC W`): can be accepted and have no effect, or print garbage.
- **Status**: test the bits of a `DLE EOT` reply, not the whole byte. The cash drawer changes one of them.

**White lines across a photo** often mean the paper stopped to wait for data. Gaps between `ESC *` strips or between bands look the same. To keep moving, the print head needs

`KB/s = print speed (mm/s) x dots per mm x bytes per row / 1000`

A 576-dot photo (72 bytes per row) at 95 mm/s and 8 dots per mm needs about 55 KB/s. Bluetooth Low Energy delivered about 18 on the one printer we measured. When the connection is slower, send less data: `GS v 0` with m = 1 doubles dots sideways (half the data), m = 3 doubles them both ways (a quarter; halve the dots per mm in the formula, because each row prints twice). Sending faster from the host does not help when the limit is inside the printer. Splitting the photo into several `GS v 0` bands added lines on the one printer we tested, so split only when the photo is taller than the printer allows.

**Dark photos**: thermal dots spread, so shadows merge well before 100% ink. Brighten the photo before dithering, and print a strip of known ink steps to find where the printer stops getting darker.

## 3. Build the bytes

Open the file that covers a command when you need its exact ranges, bit maps or mode rules:

| File | Commands |
|---|---|
| `references/01-control-flow.md` | HT, LF, CR, FF, CAN, ESC @, ESC FF, ESC L, ESC S, ESC i, ESC m, GS V, GS :, GS ^ |
| `references/02-text-formatting.md` | ESC !, ESC E, ESC G, ESC M, ESC -, ESC SP, ESC t, ESC R, ESC V, ESC {, GS !, GS B, ESC %, ESC &, ESC ? |
| `references/03-positioning-layout.md` | ESC 2, ESC 3, ESC D, ESC $, ESC \, ESC a, ESC J, ESC d, ESC T, ESC W, GS $, GS \, GS L, GS W, GS P |
| `references/04-hardware-status.md` | DLE EOT, DLE ENQ, DLE DC4, ESC =, ESC p, ESC c 3, ESC c 4, ESC c 5, GS I, GS a, GS b, GS r |
| `references/05-images-graphics.md` | ESC *, GS *, GS /, GS v 0, FS p, FS q |
| `references/06-barcodes-2d.md` | GS k, GS H, GS f, GS h, GS w, GS ( k for QR and PDF417 |
| `references/07-libraries.md` | Settings to change in python-escpos, escpos-php, node-thermal-printer and receipt-printer-encoder |

Files 01 to 06 copy **one manual for one 180 dpi printer**. The bytes are standard. The cut types, distance units (1/180 and 1/360 inch), 4.23 mm line spacing, barcode widths in mm, image densities and code-page numbers belong to that printer, so take them from the target printer.

Two rules that are easy to miss:

- `GS k` and `GS v 0` need an empty line buffer. End the text line with LF first.
- `FS q` writes flash memory and resets the printer. Send it at most 10 times a day, then initialise again.

## 4. Check on paper

The printer accepting the bytes proves nothing about the print. Call a layout, code or cut working only after someone has scanned it or looked at the paper, and say so when nobody has.
