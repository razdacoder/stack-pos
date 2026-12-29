# Reference: Library Settings

From the bytes each library produced without a printer, December 2026. QR codes, a 384-dot image and double-size text from all four also printed correctly on the 80-V-LL / VOZY G80.

All four send the same `GS ( k` QR function codes, and all four ask for a **full** cut by default through `GS V`. Choose the partial cut when the printer has no full cut.

| Library | Change for an 80 mm, 576-dot printer |
|---|---|
| python-escpos 3.1 | The default profile has no paper width, so `center=True` on images does nothing: choose an 80 mm, 576-dot profile such as `RP-F10-80mm`. Use `native=True` for `GS ( k` QR codes |
| escpos-php 5.0 | Barcodes get no height, width or caption settings: set them yourself. The default cut is `GS V 65 3` |
| node-thermal-printer 4.7.0 | Set `characterSet`. `openCashDrawer()` leaves out the pulse times, so the printer takes the next bytes as timings: send `1B 70 00 32 32` as raw bytes instead |
| receipt-printer-encoder 4.0.1 | It assumes 42 columns, sends images as `ESC *` columns and cuts without feeding. Use `{columns: 48, imageMode: 'raster', feedBeforeCut: 4, newline: '\n'}` |

Only receipt-printer-encoder sends `FS .` (`1C 2E`, leave Chinese mode). With the others, send it after `ESC @` when a printer starts in Chinese mode and accented letters come out as Chinese characters.
