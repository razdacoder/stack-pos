# Reference: Positioning & Layout Commands

Commands that control print position, area, margins, justification, and line spacing.

> Copied from one manual for one 180 dpi printer (`Commande ESCPOS.pdf`). The bytes are standard; check cut types, distance units, densities and code pages against the target printer. A file in `printers/` for that model wins over this one.

---

### ESC 2

```json
{
  "command_name": "ESC 2",
  "function_title": "Select default line spacing",
  "byte_sequence": {
    "ascii": "ESC 2",
    "hex": ["1B", "32"],
    "decimal": [27, 50]
  },
  "parameters": [],
  "context_rules": "Sets the printer's default line spacing: 4.23 mm (1/6 inch) in the source manual, 3.75 mm on the 80-V-LL. The setting is maintained independently for standard mode and page mode.",
  "agent_instructions": "Use this to restore the printer's default line spacing after custom spacing from ESC 3."
}
```


### ESC 3 n

```json
{
  "command_name": "ESC 3",
  "function_title": "Set line spacing",
  "byte_sequence": {
    "ascii": "ESC 3 n",
    "hex": ["1B", "33", "n"],
    "decimal": [27, 51, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 255",
      "logic_mapping": "Line spacing = n x motion unit. In standard mode use the vertical motion unit from GS P. In page mode use the vertical unit when ESC T sets the start position to upper-left or lower-right, and the horizontal unit when ESC T sets it to upper-right or lower-left. Feed amounts above 1016 mm clamp to 1016 mm."
    }
  ],
  "context_rules": "Standard, but the 80-V-LL ignores it for text (use ESC J there). The spacing value is maintained independently in standard and page modes. Changing GS P later does not retroactively change the current spacing value.",
  "agent_instructions": "Use this when you need a specific line pitch rather than the default. Set GS P first if your host logic depends on non-default motion units."
}
```


### ESC D [n1...nk] NUL

```json
{
  "command_name": "ESC D",
  "function_title": "Set horizontal tab positions",
  "byte_sequence": {
    "ascii": "ESC D n1...nk NUL",
    "hex": ["1B", "44", "n1...nk", "00"],
    "decimal": [27, 68, "n1...nk", 0]
  },
  "parameters": [
    {
      "variable": "n1...nk",
      "range": "Each n: 1 <= n <= 255; total tab count k: 0 <= k <= 32",
      "logic_mapping": "Each n is a column number measured from the beginning of the line. Tab position value = character width x n. Values must be sent in strictly ascending order and terminated with NUL. If a value is less than or equal to the previous value, tab definition stops and following bytes are treated as normal data. ESC D NUL clears all tab stops."
    }
  ],
  "context_rules": "Universal. Character width includes right-side spacing, and double-width characters use twice the normal width. Changing character width later does not alter stored tab positions. The character width is stored separately for standard mode and page mode. Each ESC D replaces the earlier tab stops. Default tabs are every 8 characters in Font A.",
  "agent_instructions": "Use this before HT when your layout needs fixed tab stops. Always send the positions in ascending order and terminate with NUL so the printer does not misread the sequence."
}
```


### ESC $ nL nH

```json
{
  "command_name": "ESC $",
  "function_title": "Set absolute print position",
  "byte_sequence": {
    "ascii": "ESC $ nL nH",
    "hex": ["1B", "24", "nL", "nH"],
    "decimal": [27, 36, "nL", "nH"]
  },
  "parameters": [
    {
      "variable": "nL,nH",
      "range": "0 <= nL <= 255; 0 <= nH <= 255",
      "logic_mapping": "value = nL + (256 x nH). Distance from line start = value x motion unit. In standard mode use the horizontal motion unit from GS P. In page mode use the horizontal unit when ESC T sets the start position to upper-left or lower-right, and the vertical unit when ESC T sets it to upper-right or lower-left. Positions outside the printable area are ignored."
    }
  ],
  "context_rules": "Universal absolute positioning command. GS P changes the motion-unit scale for future calculations but does not re-interpret previously sent positions.",
  "agent_instructions": "Use this when you need deterministic absolute placement from the beginning of the line or page-mode start axis. Precompute nL and nH from the target unit offset and current GS P scaling."
}
```


### ESC \\

```json
{
  "command_name": "ESC \\",
  "function_title": "Set relative print position",
  "byte_sequence": {
    "ascii": "ESC \\ nL nH",
    "hex": ["1B", "5C", "nL", "nH"],
    "decimal": [27, 92, "nL", "nH"]
  },
  "parameters": [
    {
      "variable": "nL,nH",
      "range": "0 <= nL <= 255; 0 <= nH <= 255",
      "logic_mapping": "Relative distance value = nL + (256*nH). Positive movement right uses N directly. Negative movement left uses two's-complement form: encoded_value = 65536 - N. Standard mode uses the horizontal motion unit; page mode uses the horizontal unit when ESC T starts at upper-left or lower-right and the vertical unit when ESC T starts at upper-right or lower-left."
    }
  ],
  "context_rules": "Universal relative positioning command. Any setting that exceeds the printable area is ignored.",
  "agent_instructions": "Use this for cursor-relative moves when absolute placement with ESC $ would be cumbersome. Encode negative moves with the 65536-N rule from the PDF."
}
```


### ESC a n

```json
{
  "command_name": "ESC a",
  "function_title": "Select justification",
  "byte_sequence": {
    "ascii": "ESC a n",
    "hex": ["1B", "61", "n"],
    "decimal": [27, 97, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 2 or 48 <= n <= 50",
      "logic_mapping": {
        "0_or_48": "Left justify",
        "1_or_49": "Center",
        "2_or_50": "Right justify"
      }
    }
  ],
  "context_rules": "Standard-mode only at the beginning of a line. In page mode the printer only updates an internal flag and does not apply live justification. Justification is performed inside the current print area and applies to spacing introduced by HT, ESC $, and ESC \\.",
  "agent_instructions": "Use this before printing a line or image block that must align to the current print area width. Send it at the start of the line, not mid-line."
}
```


### ESC J n

```json
{
  "command_name": "ESC J",
  "function_title": "Print and feed paper",
  "byte_sequence": {
    "ascii": "ESC J n",
    "hex": ["1B", "4A", "n"],
    "decimal": [27, 74, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 255",
      "logic_mapping": "Feed distance = n x motion unit. In standard mode use the vertical motion unit from GS P. In page mode use the vertical unit when ESC T sets the start position to upper-left or lower-right, and the horizontal unit when ESC T sets it to upper-right or lower-left. Feed values above 1016 mm clamp automatically."
    }
  ],
  "context_rules": "Universal buffered print-and-feed command. After printing it resets the print start position to the beginning of the line. It does not change the persistent line-spacing values set by ESC 2 or ESC 3.",
  "agent_instructions": "Use this when you need a one-shot print-and-feed distance without changing the printer's normal line-spacing configuration."
}
```


### ESC d n

```json
{
  "command_name": "ESC d",
  "function_title": "Print and feed n lines",
  "byte_sequence": {
    "ascii": "ESC d n",
    "hex": ["1B", "64", "n"],
    "decimal": [27, 100, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 255",
      "logic_mapping": "Feed n lines using the current line spacing. Total feed above 1016 mm clamps to 1016 mm."
    }
  ],
  "context_rules": "Universal. Prints the buffer, then feeds whole lines and resets the print start position to the beginning of the line. It does not modify the stored line-spacing value from ESC 2 or ESC 3.",
  "agent_instructions": "Use this when whole-line feed counts are simpler than motion-unit calculations with ESC J."
}
```


### ESC T n

```json
{
  "command_name": "ESC T",
  "function_title": "Select print direction in page mode",
  "byte_sequence": {
    "ascii": "ESC T n",
    "hex": ["1B", "54", "n"],
    "decimal": [27, 84, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 3 or 48 <= n <= 51",
      "logic_mapping": {
        "0_or_48": "Left to right, start at upper-left",
        "1_or_49": "Bottom to top, start at lower-left",
        "2_or_50": "Right to left, start at lower-right",
        "3_or_51": "Top to bottom, start at upper-right"
      }
    }
  ],
  "context_rules": "Page-mode orientation command. In standard mode it only updates internal state and does not change live printing. The selected start corner determines whether later commands use the horizontal or vertical motion unit for buffering and movement.",
  "agent_instructions": "Use this immediately after entering page mode and before setting positions. Every page-mode coordinate calculation should be based on the orientation selected here."
}
```


### ESC W xL xH yL yH dxL dxH dyL dyH

```json
{
  "command_name": "ESC W",
  "function_title": "Set printing area in page mode",
  "byte_sequence": {
    "ascii": "ESC W xL xH yL yH dxL dxH dyL dyH",
    "hex": ["1B", "57", "xL", "xH", "yL", "yH", "dxL", "dxH", "dyL", "dyH"],
    "decimal": [27, 87, "xL", "xH", "yL", "yH", "dxL", "dxH", "dyL", "dyH"]
  },
  "parameters": [
    {
      "variable": "xL,xH",
      "range": "0 <= xL <= 255; 0 <= xH <= 255",
      "logic_mapping": "Horizontal start x0 = (xL + 256*xH) x horizontal motion unit."
    },
    {
      "variable": "yL,yH",
      "range": "0 <= yL <= 255; 0 <= yH <= 255",
      "logic_mapping": "Vertical start y0 = (yL + 256*yH) x vertical motion unit."
    },
    {
      "variable": "dxL,dxH",
      "range": "0 <= dxL <= 255; 0 <= dxH <= 255; not both 0",
      "logic_mapping": "Area width dx = (dxL + 256*dxH) x horizontal motion unit."
    },
    {
      "variable": "dyL,dyH",
      "range": "0 <= dyL <= 255; 0 <= dyH <= 255; not both 0",
      "logic_mapping": "Area height dy = (dyL + 256*dyH) x vertical motion unit."
    }
  ],
  "context_rules": "Page-mode layout command. In standard mode it only changes internal flags. If a start position lies outside the printable area or either dimension is zero, command processing stops and following bytes are treated as normal data. If the requested area overflows the printable area, the printer shrinks width or height automatically. Default area is x=0, y=0, width bytes 0,2 and height bytes 126,6.",
  "agent_instructions": "Use this to define the rectangular canvas for page-mode buffering. Set ESC T first, then compute each coordinate pair from your desired motion-unit geometry."
}
```


### GS $ nL nH

```json
{
  "command_name": "GS $",
  "function_title": "Set absolute vertical print position in page mode",
  "byte_sequence": {
    "ascii": "GS $ nL nH",
    "hex": ["1D", "24", "nL", "nH"],
    "decimal": [29, 36, "nL", "nH"]
  },
  "parameters": [
    {
      "variable": "nL,nH",
      "range": "0 <= nL <= 255; 0 <= nH <= 255",
      "logic_mapping": "Absolute position value = nL + (256 x nH). Position distance = value x motion unit. When ESC T starts at upper-left or lower-right, this sets the vertical absolute position. When ESC T starts at upper-right or lower-left, this sets the horizontal absolute position."
    }
  ],
  "context_rules": "Page-mode only. The horizontal buffer start position does not move. If the computed position exceeds the current print area, the command is ignored. Motion-unit scale comes from GS P.",
  "agent_instructions": "Use this for page-mode absolute placement along the secondary axis while leaving the primary buffer coordinate unchanged."
}
```


### GS \\

```json
{
  "command_name": "GS \\",
  "function_title": "Set relative vertical print position in page mode",
  "byte_sequence": {
    "ascii": "GS \\ nL nH",
    "hex": ["1D", "5C", "nL", "nH"],
    "decimal": [29, 92, "nL", "nH"]
  },
  "parameters": [
    {
      "variable": "nL,nH",
      "range": "0 <= nL <= 255; 0 <= nH <= 255",
      "logic_mapping": "Relative movement value = nL + (256*nH). Downward movement uses N directly. Upward movement uses two's-complement form: encoded_value = 65536 - N. Use the vertical motion unit when ESC T starts at upper-left or lower-right, and the horizontal motion unit when ESC T starts at upper-right or lower-left."
    }
  ],
  "context_rules": "Page-mode only. Any movement outside the specified print area is ignored.",
  "agent_instructions": "Use this for page-mode relative moves along the vertical axis of the current orientation, especially when layering text or graphics from an evolving cursor position."
}
```


### GS L nL nH

```json
{
  "command_name": "GS L",
  "function_title": "Set left margin",
  "byte_sequence": {
    "ascii": "GS L nL nH",
    "hex": ["1D", "4C", "nL", "nH"],
    "decimal": [29, 76, "nL", "nH"]
  },
  "parameters": [
    {
      "variable": "nL,nH",
      "range": "0 <= nL <= 255; 0 <= nH <= 255",
      "logic_mapping": "Left margin = (nL + 256*nH) x horizontal motion unit. If the requested value exceeds the printable area, the printer uses the maximum printable value."
    }
  ],
  "context_rules": "Standard-mode only at the beginning of a line. In page mode the printer only updates internal flags and does not apply the margin to live printing. The horizontal motion unit from GS P is used, and results are truncated to the minimum mechanical pitch.",
  "agent_instructions": "Use this before line-oriented printing when you need a permanent left inset for the current print area."
}
```


### GS P x y

```json
{
  "command_name": "GS P",
  "function_title": "Set horizontal and vertical motion units",
  "byte_sequence": {
    "ascii": "GS P x y",
    "hex": ["1D", "50", "x", "y"],
    "decimal": [29, 80, "x", "y"]
  },
  "parameters": [
    {
      "variable": "x",
      "range": "0 <= x <= 255",
      "logic_mapping": "Horizontal motion unit = 1/x inch. x = 0 restores the printer's default: 180 in the source manual, different on other models."
    },
    {
      "variable": "y",
      "range": "0 <= y <= 255",
      "logic_mapping": "Vertical motion unit = 1/y inch. y = 0 restores the printer's default: 360 in the source manual, different on other models (the 80-V-LL feeds 0.125 mm per unit)."
    }
  ],
  "context_rules": "Scaling baseline for later positioning and feed commands. Some printers, the 80-V-LL included, do not document it. It does not retroactively alter previously stored values. In page mode, which axis a later command uses depends on the ESC T start corner. Results are truncated to the minimum mechanical pitch.",
  "agent_instructions": "Use this first when your host code wants to work in a motion-unit system other than the defaults. Compute all later n, nL/nH, and area values against the units set here."
}
```


### GS W nL nH

```json
{
  "command_name": "GS W",
  "function_title": "Set printing area width",
  "byte_sequence": {
    "ascii": "GS W nL nH",
    "hex": ["1D", "57", "nL", "nH"],
    "decimal": [29, 87, "nL", "nH"]
  },
  "parameters": [
    {
      "variable": "nL,nH",
      "range": "0 <= nL <= 255; 0 <= nH <= 255",
      "logic_mapping": "Printing area width = (nL + 256*nH) x horizontal motion unit. If left margin + width exceeds the printable area, width becomes printable_width - left_margin."
    }
  ],
  "context_rules": "Standard-mode only at the beginning of a line. In page mode it only updates internal flags. If the width is smaller than one character or one vertical line of an image, the printer expands the current line to fit or reduces the left margin as needed. Default width bytes are nL=0, nH=2.",
  "agent_instructions": "Use this together with GS L to define the standard-mode text and image region before printing a block of output."
}
```

