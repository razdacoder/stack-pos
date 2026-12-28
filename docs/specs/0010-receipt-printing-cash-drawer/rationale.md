# 0010. Receipt printing and cash drawer: rationale

The reasoning behind [index.md](index.md). You don't need it to build.

## Context

> ⚠️ Premise note: The scope asks for a receipt "on a supported printer", but there is no printer to test on yet. Software can prove the bytes, not the paper. So the build closes on a fake printer, and the spec keeps a real printer test open as a condition for the first shop.

Specs 0001 to 0009 end with a cash sale that is saved and synced. The customer gets nothing in hand, and the cashier opens the drawer with a key. This feature closes the first slice.

These forces shape it:

- **Thermal printers differ.** They share a command language, ESC/POS, but not their fonts, code pages (character tables), widths or honesty about errors. Most lack the naira sign, and few can print Yoruba or Hausa letters.
- **A sale must never wait for hardware.** Printers run out of paper, get switched off and hang.
- **The drawer hangs off the printer** and opens on a printer command. It guards cash, so opening it without a sale needs a permission and a record.
- **Money is formatted in TypeScript.** The screens use `Intl` with the business locale. Rust has nothing equal.
- **Spec 0001 wants one printing crate** that the worker can later use for PDFs and labels.
- **Shops use what they have.** That includes USB printers with a maker's driver, network printers, and older serial or Bluetooth ones.

Personal data scope: a cashier's name on paper (NDPA). No customer data.

## Options considered

### Option 1: TypeScript builds the content, Rust draws a picture, with a text mode

Core makes a document of ready made text. Rust lays it out, draws it and sends it. Slow printers can get plain text from the same document.

**Pros**:
- Right characters and one look on every printer.
- Amounts come from the same code as the screen.
- The document and the drawing can both be reused for PDFs.

**Cons**:
- Needs text layout and font files in Rust.
- Two outputs to maintain.
- About 58 KB for a 10 cm receipt, against 1 KB of text.

### Option 2: Plain ESC/POS text only

Send characters and let the printer draw them.

**Pros**:
- The least code, and fast on any connection.
- Sharp text in the printer's own font.

**Cons**:
- No naira sign on most printers, and broken names.
- Every printer looks different, so support questions grow.
- PDFs and labels would need a second layout.

### Option 3: The webview draws the receipt

React renders it, and the pixels go to Rust.

**Pros**:
- Easy to style, with a true preview.
- No text drawing in Rust.

**Cons**:
- The worker has no webview, so spec 0001's shared crate falls apart.
- WebView2 and WebKitGTK draw text differently, so approved images can't be compared.

### Option 4: The system's print dialog

Print a page through the installed driver.

**Pros**:
- Almost no code, and works with any printer.

**Cons**:
- A dialog for each sale, or settings that differ per system.
- No way to open the drawer or ask about paper, and no network or serial printers without a driver.

## Rationale

Characters decide it. A receipt that turns `₦12,500.00` into `?12,500.00` fails in the first market, and only a picture is right on every printer. That rules out text as the main output. Text stays as a setting because the engineer wants serial printers, and at 9600 baud a picture takes about a minute.

Splitting content from drawing follows the money rule. If Rust formatted amounts, there would be two formatters to keep equal. With a document of finished text, Rust can't get an amount wrong. The same split lets the server build the document later, where Node has `Intl` too.

Drawing in the webview looked easier, but it would end the shared crate and make image tests depend on the machine. The system dialog can't open a drawer.

### Smaller calls

| Question | Pick and why | Runner up |
|---|---|---|
| Printer commands | our own encoder: about ten commands, checked byte for byte | the `escpos` crate, whose own connections overlap with ours |
| Text drawing | `cosmic-text`: places the marks in `Ṣọlá` | `ab_glyph`, which has no shaping |
| Installed printers | the `printers` crate behind our own trait | the `windows` crate plus `lp -o raw` |
| Typeface | Noto Sans: `₦`, `₵`, wide language cover, digits of equal width | Figtree, which covers fewer languages |
| Barcode | our own Code 128 table: about 100 fixed patterns and a checksum | the `barcoders` crate |
| Failed receipt | say so and wait for a press | automatic retry, which prints old receipts in front of the next customer |
| Queue | in memory, one thread, gone at restart | a stored queue, which brings the same surprise |
| Copy mark decided by | Rust, from a stored mark | the webview, which forgets on reload |
| Drawer after a sale | Rust checks the stored order, so a reprint can't open it | trust the screen |
| Fresh sale without login | 5 minutes: a sale can settle after the idle lock | require a login, which would leave a sale without drawer or receipt |
| Proof of printing | `GS r 1` before the cut, since the printer answers it in order | trust that bytes sent means printed |
| Drawer command | `ESC p`, which most printers support | `DLE DC4`, which acts at once but which fewer printers support |
| Drawer record | saved before the pulse, sent through the outbox | saved after, which can miss an opening |
| Branch permission | a new `branches.manage` | `branding.manage`, which would tie the footer to the logo and colours |
| Existing roles | one migration adds the new keys | wait for feature 14, which would leave today's shops without the button |
| Printer address | local addresses only | any address, which could send receipts out of the shop |
| 512 dot width | included: some 80 mm printers cut off a 576 dot line | 576 and 384 only |

### Cross check

A second model (Sonnet) read the draft and raised 13 gaps. The engineer chose to apply every recommended fix. The ones that changed the design: print marks live apart from the order rows, which every sync rewrites; wiping looks at all unsent events; no pulse goes to a printer that reports a problem; the picture never holds a live command; and the drawer has its own failure message.

### Tool search

Searched on 2026-12-28 with the engineer's consent. Installed: `escpos-skill`. Its registry entry shows 14 installs, and its security checks came back safe or low risk. Nothing credible was found for `cosmic-text`, `printers` or `serialport`. Two MCP servers were found and left for later.
