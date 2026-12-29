# ESC/POS Printer Skill

An agent skill for generating, debugging, and reasoning about ESC/POS thermal printer command streams. It ranks its evidence: results seen on paper first, then the target printer's own manual, then a general command reference.

## What It Does

Gives your AI agent deep knowledge of the ESC/POS protocol, including:

- **79 commands** with exact hex byte sequences, parameter ranges, and bit maps
- What depends on the printer model, what is standard, and where manuals and real printers disagree
- Why photos print with white lines, and how to work out the fix
- A `printers/` folder with results seen on paper, one file per model. The first is a POS-80 printer (80-V-LL / VOZY G80)
- 1D barcodes (UPC-A/E, EAN, CODE39/93/128, ITF, CODABAR) and 2D symbols (QR Code, PDF417)
- Real-time hardware status queries, ASB, and error recovery
- pL/pH calculation rules for GS ( k payloads

## Install

| Agent | Command |
|---|---|
| Claude Code | `npx skills add Lordgrimz/escpos-skill -a claude-code` |
| Cursor | `npx skills add Lordgrimz/escpos-skill -a cursor` |
| Windsurf | `npx skills add Lordgrimz/escpos-skill -a windsurf` |
| Copilot | `npx skills add Lordgrimz/escpos-skill -a github-copilot` |
| Cline | `npx skills add Lordgrimz/escpos-skill -a cline` |
| Codex | `npx skills add Lordgrimz/escpos-skill -a codex` |
| Gemini CLI | `npx skills add Lordgrimz/escpos-skill -a gemini-cli` |
| Any agent | `npx skills add Lordgrimz/escpos-skill` |


## Repo Structure

```
escpos-skill/
├── SKILL.md                            # Main skill, for any printer
├── printers/
│   └── 80-v-ll.md                      # Paper-tested results for the 80-V-LL / VOZY G80
├── references/
│   ├── 01-control-flow.md              # HT, LF, FF, ESC @, ESC L, GS V, ESC i/m, ...
│   ├── 02-text-formatting.md           # ESC !, ESC E, GS !, GS B, ESC t, ...
│   ├── 03-positioning-layout.md        # ESC $, ESC a, ESC W, GS L, GS P, ...
│   ├── 04-hardware-status.md           # DLE EOT, DLE ENQ, ESC p, GS a, GS r, ...
│   ├── 05-images-graphics.md           # ESC *, GS v 0, FS p, FS q, ...
│   ├── 06-barcodes-2d.md              # GS k, GS ( k QR/PDF417, GS H/f/h/w, ...
│   └── 07-libraries.md                # Settings for four common libraries
├── benchmark.json                      # 6 test prompts for accuracy validation
├── LICENSE
└── README.md
```

## How It Works

1. **SKILL.md** is loaded when the agent detects ESC/POS-related queries (thermal printers, receipt printing, barcode commands, etc.)
2. The agent names the printer first, and opens its file in `printers/` when there is one
3. For full parameter details, the agent reads the relevant **reference file** which contains complete JSON command objects with byte sequences, parameter ranges, bit maps, and usage instructions

## Accuracy

Files 01 to 06 in `references/` copy one manual (`Commande ESCPOS.pdf`) for one 180 dpi printer. Command bytes are standard; cut types, distance units, image densities and code-page numbers differ between printers.

`printers/80-v-ll.md` was tested on one printer (model 80-V-LL, firmware 80.E-Z09-AA) on 26 December 2026: codes were decoded from photos of the paper, and line spacing was measured against a printed ruler. Exceptions: the notes on `ESC W` and on images ignoring page mode come from earlier tests on the same printer. Bluetooth prints were sent from a laptop, not a phone. The cash drawer, stored logos and buzzer are untested.

## Adding a Printer

Add `printers/<model>.md` with results you have seen on paper, and one line for it in section 1 of `SKILL.md` that says how to recognise the model. Leave out anything copied from a manual without a test.

## License

MIT
