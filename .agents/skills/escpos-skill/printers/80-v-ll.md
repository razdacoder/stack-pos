# 80-V-LL / VOZY G80

One unit (firmware `80.E-Z09-AA`), checked on paper. 576 dots per line, 48 columns in Font A, 203 dpi (8 dots per mm).

| To do this | Send | What the paper showed |
|---|---|---|
| Cut | `1D 56 42 03` (feeds to the cutter, then cuts) | Always a partial cut: `ESC i`, `ESC m` and `GS V` with 0, 1, 65 and 66 all leave one point joined. No command gave a full cut |
| Set the space between text lines | `ESC J n` in place of the LF; it prints the line and feeds n × 0.125 mm (`1B 4A 28` = 5 mm) | `ESC 3 n` has no effect on text. LF after normal-height text feeds 3.75 mm (30 units), and more after taller text |
| QR code | `GS ( k`, or `1B 5A 00 n k dL dH data` (`ESC Z`: k = dots per module) | `GS ( k` scans at 5 dots per module, `ESC Z` at 6. `ESC Z` takes n as a number: 0 = L, 1 = M, 2 = Q, 3 = H. The letter `M` does not scan |
| PDF417 | A QR code instead | PDF417 prints and scans, but reads back as question marks |
| Photo | One `GS v 0` for the whole image, 72 bytes wide, already dithered to 1 bit; then `1B 4A 1E`, `1D 56 42 03` | No clear lines over USB. Several `GS v 0` bands add lines over Bluetooth |
| Photo over Bluetooth | A 288-dot raster with `GS v 0` m = 3 (`1D 76 30 03 24 00 yL yH`), Stucki dithering, with the stored print speed at level 6 | No lines on two photos, sent from a laptop. Small text gets rougher. A full 576-dot raster shows a white line every 96 rows. At level 6 a full raster needs about 54 KB/s and this one about 14, while about 18 arrive (Bluetooth Low Energy from one laptop; phones not measured). Not tested at other speed levels. Sending faster, `GS 8 L` + `GS ( L`, double width (`GS v 0` with m = 1) and `GS s 0` do not remove the lines. Over USB, `GS s` 0, 1 and 3 did not slow printing. The stored speed (vendor Setup Tool, levels 0 to 6) takes effect after switching off and on: level 6 prints at about 95 mm/s, levels 0, 1 and 3 at about 115 |
| Tones in a photo | In areas that need detail, at most about 60% ink with a clustered-dot halftone, 45% with Floyd-Steinberg | They stop getting darker at about 70% and 50%. Solid black prints blotchy and lighter than 60% |
| Place things side by side | Tabs (`ESC D`) and `ESC a`, or draw the block as one image | `ESC W` prints garbage, and images ignore page mode |
| Accents and `€` | `ESC t` 0 = PC437, 2 = PC850, 16 = WPC1252, 19 = PC858 (`€` = `D5`) | Correct. Chinese mode is off at power-on. None of these four has `₱`: print `PHP` or an image |
| Check it is ready | `DLE EOT` 1 to 4 (`10 04 n`) | Answers over USB, in hex `16 12 12 12` when ready. Test the bits: online is bit 3 of reply 1 at 0, paper present is bits 5 and 6 of reply 4 at 0. Bit 2 of reply 1 follows the cash drawer |

Not tested: `ESC $`, cash drawer, stored logos (`FS q` / `FS p`), buzzer.

Most vendor commands starting `1F 1B` or `1B 4E` write permanent settings, and `1F 1B 16 0B` can start a firmware upgrade. Change settings with the vendor's Setup Tool. `1F 11 04` is safe to send: it prints the self-test page.
