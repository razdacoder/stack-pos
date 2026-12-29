# Reference: Text Formatting Commands

Commands that control character appearance, fonts, size, and code pages.

> Copied from one manual for one 180 dpi printer (`Commande ESCPOS.pdf`). The bytes are standard; check cut types, distance units, densities and code pages against the target printer. A file in `printers/` for that model wins over this one.

---

### ESC ! n

```json
{
  "command_name": "ESC !",
  "function_title": "Select print mode(s)",
  "byte_sequence": {
    "ascii": "ESC ! n",
    "hex": ["1B", "21", "n"],
    "decimal": [27, 33, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 255",
      "logic_mapping": {
        "bit_0": {
          "0": "Font A (12 x 24)",
          "1": "Font B (9 x 24; 9 x 17 on the 80-V-LL)"
        },
        "bits_1_2": "Undefined",
        "bit_3": {
          "0": "Emphasized mode off",
          "1": "Emphasized mode on"
        },
        "bit_4": {
          "0": "Double-height off",
          "1": "Double-height on"
        },
        "bit_5": {
          "0": "Double-width off",
          "1": "Double-width on"
        },
        "bit_6": "Undefined",
        "bit_7": {
          "0": "Underline off",
          "1": "Underline on"
        }
      }
    }
  ],
  "context_rules": "Universal packed mode byte. Double-height plus double-width produces quadruple-size characters. Underline thickness still comes from ESC -. ESC E, ESC -, and GS ! can override overlapping state later, and the last command wins. Emphasized mode affects alphanumeric and Kanji; the other print modes in this block affect alphanumeric only.",
  "agent_instructions": "Use this when you want one explicit mode byte for font, emphasis, width, height, and underline. Build n from the documented bits and send it before the text whose style you want to change."
}
```


### ESC SP n

```json
{
  "command_name": "ESC SP",
  "function_title": "Set right-side character spacing",
  "byte_sequence": {
    "ascii": "ESC SP n",
    "hex": ["1B", "20", "n"],
    "decimal": [27, 32, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 255",
      "logic_mapping": "Right-side spacing = n x motion unit. In standard mode use the horizontal motion unit from GS P. In page mode use the horizontal unit when ESC T sets the start position to upper-left or lower-right, and the vertical unit when ESC T sets it to upper-right or lower-left. Maximum spacing is 35.983 mm; larger values clamp automatically."
    }
  ],
  "context_rules": "Universal. Maintained independently in standard and page modes. Double-width mode doubles the spacing; enlarged characters multiply spacing by n; this does not affect Kanji settings. Changing GS P later does not retroactively recalculate previously set spacing.",
  "agent_instructions": "Use this when layout needs consistent extra tracking after each character. Set it before emitting text, and remember that page-mode axis selection depends on the current ESC T orientation."
}
```


### ESC - n

```json
{
  "command_name": "ESC -",
  "function_title": "Turn underline mode on or off",
  "byte_sequence": {
    "ascii": "ESC - n",
    "hex": ["1B", "2D", "n"],
    "decimal": [27, 45, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "n = 0, 1, 2, 48, 49, or 50",
      "logic_mapping": {
        "0_or_48": "Underline off",
        "1_or_49": "Underline on, 1-dot thickness",
        "2_or_50": "Underline on, 2-dot thickness"
      }
    }
  ],
  "context_rules": "Universal. The printer can underline characters and right-side character spacing, but not spaces created by HT, 90-degree rotated characters, or white/black reverse characters. Changing character size does not change underline thickness. ESC ! can also toggle underline state; the last command wins. Does not affect Kanji printing.",
  "agent_instructions": "Use this when you need explicit underline thickness rather than the packed ESC ! mode byte. Send it before the text span to underline."
}
```


### ESC E n

```json
{
  "command_name": "ESC E",
  "function_title": "Turn emphasized mode on or off",
  "byte_sequence": {
    "ascii": "ESC E n",
    "hex": ["1B", "45", "n"],
    "decimal": [27, 69, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 255",
      "logic_mapping": {
        "effective_bits": "LSB only",
        "0": "Emphasized mode off",
        "1": "Emphasized mode on",
        "other_bits": "Ignored"
      }
    }
  ],
  "context_rules": "Universal. ESC ! can also control emphasized mode; whichever command is received last takes effect.",
  "agent_instructions": "Use this when you want a simple explicit emphasis toggle instead of rebuilding an ESC ! bitmask."
}
```


### ESC G n

```json
{
  "command_name": "ESC G",
  "function_title": "Turn double-strike mode on or off",
  "byte_sequence": {
    "ascii": "ESC G n",
    "hex": ["1B", "47", "n"],
    "decimal": [27, 71, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 255",
      "logic_mapping": {
        "effective_bits": "LSB only",
        "0": "Double-strike off",
        "1": "Double-strike on",
        "other_bits": "Ignored"
      }
    }
  ],
  "context_rules": "Universal. The manual states the printer output is the same in double-strike mode and emphasized mode.",
  "agent_instructions": "Use this only when you need the printer's explicit double-strike mode; otherwise ESC E is functionally equivalent on this device according to the PDF."
}
```


### ESC M n

```json
{
  "command_name": "ESC M",
  "function_title": "Select character font",
  "byte_sequence": {
    "ascii": "ESC M n",
    "hex": ["1B", "4D", "n"],
    "decimal": [27, 77, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "n = 0, 1, 48, or 49",
      "logic_mapping": {
        "0_or_48": "Font A (12 x 24)",
        "1_or_49": "Font B (9 x 24; 9 x 17 on the 80-V-LL)"
      }
    }
  ],
  "context_rules": "Universal. ESC ! can also select the active font; the last command received is the one that takes effect.",
  "agent_instructions": "Use this when you want a direct font switch without changing any of the other packed mode bits in ESC !."
}
```


### ESC R n

```json
{
  "command_name": "ESC R",
  "function_title": "Select international character set",
  "byte_sequence": {
    "ascii": "ESC R n",
    "hex": ["1B", "52", "n"],
    "decimal": [27, 82, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 13",
      "logic_mapping": {
        "0": "U.S.A.",
        "1": "France",
        "2": "Germany",
        "3": "U.K.",
        "4": "Denmark I",
        "5": "Sweden",
        "6": "Italy",
        "7": "Spain I",
        "8": "Japan",
        "9": "Norway",
        "10": "Denmark II",
        "11": "Spain II",
        "12": "Latin America",
        "13": "Range-allowed in the PDF, but not enumerated in the extracted table"
      }
    }
  ],
  "context_rules": "Universal character-table variant selector for international symbols inside the active code table. Default is U.S.A.",
  "agent_instructions": "Use this when the printer must render region-specific punctuation or currency variants from the international character set mapping."
}
```


### ESC V n

```json
{
  "command_name": "ESC V",
  "function_title": "Turn 90-degree clockwise rotation mode on or off",
  "byte_sequence": {
    "ascii": "ESC V n",
    "hex": ["1B", "56", "n"],
    "decimal": [27, 86, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 1 or 48 <= n <= 49",
      "logic_mapping": {
        "0_or_48": "Rotation off",
        "1_or_49": "Rotate characters 90 degrees clockwise"
      }
    }
  ],
  "context_rules": "Universal setting, but the PDF says it affects printing in standard mode while the setting is always retained. Underline does not apply to rotated characters. In rotation mode, double-width and double-height scale along the opposite axes from normal mode.",
  "agent_instructions": "Use this when you need rotated text in standard-mode printing. Set it before emitting the affected text and clear it afterward to avoid rotating later lines by accident."
}
```


### ESC { n

```json
{
  "command_name": "ESC {",
  "function_title": "Turn upside-down printing mode on or off",
  "byte_sequence": {
    "ascii": "ESC { n",
    "hex": ["1B", "7B", "n"],
    "decimal": [27, 123, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 255",
      "logic_mapping": {
        "effective_bits": "LSB only",
        "0": "Upside-down printing off",
        "1": "Upside-down printing on",
        "other_bits": "Ignored"
      }
    }
  ],
  "context_rules": "Standard-mode only at the beginning of a line. In page mode the printer only updates internal state and does not affect page-mode printing. When enabled, the printer rotates each line 180 degrees before printing it.",
  "agent_instructions": "Use this only when the physical media orientation requires inverted line output. Set it at the start of a line and clear it when the inverted section ends."
}
```


### ESC t n

```json
{
  "command_name": "ESC t",
  "function_title": "Select character code table",
  "byte_sequence": {
    "ascii": "ESC t n",
    "hex": ["1B", "74", "n"],
    "decimal": [27, 116, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "Source manual: 0 <= n <= 5, 16 <= n <= 26, or n = 255. Other printers list more pages; the self-test page usually prints the list",
      "logic_mapping": {
        "0": "PC437 [U.S.A., Standard Europe]",
        "1": "Katakana",
        "2": "PC850 [Multilingual]",
        "3": "PC860 [Portuguese]",
        "4": "PC863 [Canadian-French]",
        "5": "PC865 [Nordic]",
        "16": "WPC1252 (not named in the source manual; proven on the 80-V-LL)",
        "17": "PC866 [Cyrillic #2]",
        "19": "PC858 with the euro sign at D5 (not named in the source manual; proven on the 80-V-LL)",
        "255": "Space page",
        "18_and_20_to_26": "The range is allowed by the PDF, but the extracted command table does not enumerate the numeric-to-page mapping for these values. The PDF separately lists factory-default code pages CP737, CP852, CP857, CP862, CP864, CP866, CP1252, CP1253, and ISO8859 by language."
      }
    }
  ],
  "context_rules": "Universal code-page selector. Default is n=0.",
  "agent_instructions": "Use this before printing bytes above ASCII 0x7F so the printer decodes them with the intended code page. Only use numeric IDs that are explicitly documented for your target printer."
}
```


### GS ! n

```json
{
  "command_name": "GS !",
  "function_title": "Select character size",
  "byte_sequence": {
    "ascii": "GS ! n",
    "hex": ["1D", "21", "n"],
    "decimal": [29, 33, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 255",
      "logic_mapping": {
        "bits_0_3": "Character height multiplier. 00h=1x, 01h=2x, 02h=3x, 03h=4x, 04h=5x, 05h=6x, 06h=7x, 07h=8x.",
        "bits_4_7": "Character width multiplier. 00h=1x, 10h=2x, 20h=3x, 30h=4x, 40h=5x, 50h=6x, 60h=7x, 70h=8x."
      }
    }
  ],
  "context_rules": "Universal. Effective for all characters except HRI characters. In standard mode the vertical direction follows paper feed and the horizontal direction is perpendicular to paper feed; 90-degree rotation swaps those directions. In page mode, scaling follows character orientation. ESC ! can also control double-width and double-height, and the last command wins.",
  "agent_instructions": "Use this when you need independent width and height multipliers beyond the packed flags in ESC !. Build n from the desired low-nibble height and high-nibble width."
}
```


### GS B n

```json
{
  "command_name": "GS B",
  "function_title": "Turn white/black reverse printing mode on or off",
  "byte_sequence": {
    "ascii": "GS B n",
    "hex": ["1D", "42", "n"],
    "decimal": [29, 66, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 255",
      "logic_mapping": {
        "effective_bits": "LSB only",
        "0": "Reverse printing off",
        "1": "Reverse printing on",
        "other_bits": "Ignored"
      }
    }
  ],
  "context_rules": "Universal for built-in and user-defined characters. Reverse mode also applies to spacing from ESC SP, but not to bit images, downloaded/NV images, barcodes, HRI characters, or skipped space from HT, ESC $, and ESC \\. It does not affect line spacing. Reverse mode has higher priority than underline, so underline is suspended while reverse mode is active.",
  "agent_instructions": "Use this to invert text foreground/background for emphasis blocks. Do not expect it to invert barcodes or graphics."
}
```


### ESC % n

```json
{
  "command_name": "ESC %",
  "function_title": "Select or cancel user-defined character set",
  "byte_sequence": {
    "ascii": "ESC % n",
    "hex": ["1B", "25", "n"],
    "decimal": [27, 37, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 255",
      "logic_mapping": {
        "effective_bits": "LSB only",
        "0": "Cancel user-defined character set and use the internal character set",
        "1": "Select the user-defined character set",
        "other_bits": "Ignored"
      }
    }
  ],
  "context_rules": "Universal character-set selector. It only chooses between internal glyphs and glyphs previously defined with ESC &; it does not define any character data by itself.",
  "agent_instructions": "Use this immediately before printing when you need the printer to use custom glyphs already loaded with ESC &. Clear it again when you want normal ROM characters back."
}
```


### ESC & y c1 c2 [x d...]

```json
{
  "command_name": "ESC &",
  "function_title": "Define user-defined characters",
  "byte_sequence": {
    "ascii": "ESC & y c1 c2 [x1 d1...d(y*x1)]...[xk d1...d(y*xk)]",
    "hex": ["1B", "26", "y", "c1", "c2", "x1", "d1...d(y*x1)", "...", "xk", "d1...d(y*xk)"],
    "decimal": [27, 38, "y", "c1", "c2", "x1", "d1...d(y*x1)", "...", "xk", "d1...d(y*xk)"]
  },
  "parameters": [
    {
      "variable": "y",
      "range": "y = 3",
      "logic_mapping": "Fixed vertical byte count for each character definition."
    },
    {
      "variable": "c1,c2",
      "range": "32 <= c1 <= c2 <= 126",
      "logic_mapping": "Define one or more consecutive character codes from c1 through c2. If you only need one glyph, set c1 = c2."
    },
    {
      "variable": "x and d",
      "range": "For each glyph: 0 <= x <= 12 in Font A; 0 <= x <= 9 in Font B; 0 <= d <= 255",
      "logic_mapping": "x is the horizontal dot count for that glyph. Each glyph consumes y x x bytes of dot data. Set a bit to 1 to print a dot and 0 to leave it blank; data runs horizontally left to right and unused right-side dots stay blank."
    }
  ],
  "context_rules": "Universal RAM glyph-definition command. Definitions are font-specific, so select the target font first. Executing ESC & clears any downloaded bit image, and definitions are cleared by ESC @, ESC ?, FS q, GS *, reset, or power-off. When defining Font B characters, only the most significant bit of the third byte in the vertical direction is effective according to the PDF.",
  "agent_instructions": "Use this to preload custom text glyphs when simple graphics would be too heavy. Select the intended font first, send the consecutive code range, then transmit each glyph's width byte followed by its dot data."
}
```


### ESC ? n

```json
{
  "command_name": "ESC ?",
  "function_title": "Cancel user-defined characters",
  "byte_sequence": {
    "ascii": "ESC ? n",
    "hex": ["1B", "3F", "n"],
    "decimal": [27, 63, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "32 <= n <= 126",
      "logic_mapping": "Cancel the user-defined glyph for the specified character code in the font currently selected by ESC !."
    }
  ],
  "context_rules": "Universal RAM-glyph cleanup command. If no user-defined character exists for the requested code, the command is ignored. After cancellation, the printer falls back to the internal ROM pattern for that code.",
  "agent_instructions": "Use this to free or revert specific custom character slots without wiping the entire user-defined character set. Select the intended font first so you clear the correct glyph bank."
}
```

