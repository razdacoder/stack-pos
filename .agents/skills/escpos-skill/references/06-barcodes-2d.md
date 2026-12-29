# Reference: Barcodes & 2D Symbol Commands

Commands for 1D barcodes and 2D symbols (QR Code, PDF417).

> Copied from one manual for one 180 dpi printer (`Commande ESCPOS.pdf`). The bytes are standard; check cut types, distance units, densities and code pages against the target printer. A file in `printers/` for that model wins over this one.

---

## 1D Barcode Setup

### GS H n

```json
{
  "command_name": "GS H",
  "function_title": "Select printing position of HRI characters",
  "byte_sequence": {
    "ascii": "GS H n",
    "hex": ["1D", "48", "n"],
    "decimal": [29, 72, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 3 or 48 <= n <= 51",
      "logic_mapping": {
        "0_or_48": "Do not print HRI characters",
        "1_or_49": "Print HRI above barcode",
        "2_or_50": "Print HRI below barcode",
        "3_or_51": "Print HRI above and below barcode"
      }
    }
  ],
  "context_rules": "Universal barcode-text setting. HRI means Human Readable Interpretation. The font used for HRI is selected separately with GS f.",
  "agent_instructions": "Use this before GS k when barcodes should include or suppress human-readable text and you want that placement to be explicit."
}
```


### GS f n

```json
{
  "command_name": "GS f",
  "function_title": "Select font for HRI characters",
  "byte_sequence": {
    "ascii": "GS f n",
    "hex": ["1D", "66", "n"],
    "decimal": [29, 102, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "n = 0, 1, 48, or 49",
      "logic_mapping": {
        "0_or_48": "HRI Font A (12 x 24)",
        "1_or_49": "HRI Font B (9 x 24; 9 x 17 on the 80-V-LL)"
      }
    }
  ],
  "context_rules": "Universal barcode HRI font selector. HRI placement is controlled separately by GS H.",
  "agent_instructions": "Use this before GS k when the human-readable text under a barcode must use a specific font."
}
```


### GS h n

```json
{
  "command_name": "GS h",
  "function_title": "Set bar code height",
  "byte_sequence": {
    "ascii": "GS h n",
    "hex": ["1D", "68", "n"],
    "decimal": [29, 104, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "1 <= n <= 255",
      "logic_mapping": "Barcode height in vertical dots."
    }
  ],
  "context_rules": "Universal barcode dimension setting. Default height is 162 dots.",
  "agent_instructions": "Set this before GS k whenever barcode height must be explicit instead of relying on the printer default."
}
```


### GS w n

```json
{
  "command_name": "GS w",
  "function_title": "Set bar code width",
  "byte_sequence": {
    "ascii": "GS w n",
    "hex": ["1D", "77", "n"],
    "decimal": [29, 119, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "2 <= n <= 6",
      "logic_mapping": {
        "2": "Module width 0.282 mm; binary thick element 0.706 mm",
        "3": "Module width 0.423 mm; binary thick element 1.129 mm",
        "4": "Module width 0.564 mm; binary thick element 1.411 mm",
        "5": "Module width 0.706 mm; binary thick element 1.834 mm",
        "6": "Module width 0.847 mm; binary thick element 2.258 mm"
      }
    }
  ],
  "context_rules": "Universal barcode width setting. Multi-level barcodes in the PDF are UPC-A, UPC-E, JAN13/EAN13, JAN8/EAN8, CODE93, and CODE128. Binary-level barcodes are CODE39, ITF, and CODABAR. Default is n=3.",
  "agent_instructions": "Set this before GS k whenever barcode readability or scanner tolerance depends on a specific module width."
}
```

## 1D Barcode Print

### GS k

```json
{
  "command_name": "GS k",
  "function_title": "Print bar code",
  "byte_sequence": {
    "ascii": "1) GS k m d1...dk NUL; 2) GS k m n d1...dn",
    "hex": ["1D 6B m d1...dk 00", "1D 6B m n d1...dn"],
    "decimal": ["29 107 m d1...dk 0", "29 107 m n d1...dn"]
  },
  "parameters": [
    {
      "variable": "m",
      "range": "Form 1: 0 <= m <= 6; Form 2: 65 <= m <= 73",
      "logic_mapping": {
        "0_or_65": "UPC-A",
        "1_or_66": "UPC-E",
        "2_or_67": "EAN13",
        "3_or_68": "EAN8",
        "4_or_69": "CODE39",
        "5_or_70": "ITF",
        "6_or_71": "CODABAR",
        "72": "CODE93",
        "73": "CODE128"
      }
    },
    {
      "variable": "n_or_terminator_and_data",
      "range": "Form 1 ends with NUL and uses data-length rules built into the selected barcode. Form 2 uses explicit n followed by n data bytes.",
      "logic_mapping": "UPC-A/UPC-E require 11-12 digits, EAN13 12-13, EAN8 7-8, CODE39 1-255 allowed characters, ITF even-count digits, CODABAR allowed digits and A-D plus symbols, CODE93 1-255 bytes 0-127, CODE128 2-255 bytes 0-127. For CODE128, the data must start with a code-set selector {A, {B, or {C; special sequences are {S SHIFT, {1 FNC1, {2 FNC2, {3 FNC3, {4 FNC4, and {{ for a literal brace."
    }
  ],
  "context_rules": "Universal barcode command with strong symbology-specific validation. In standard mode the print buffer must be empty, so send LF after any text; otherwise the barcode data prints as text. If a data byte is out of range or the barcode is too wide, the printer only feeds paper. CODE128 data without a leading {A, {B or {C, with an unknown { pair, or with a character the chosen code set cannot hold, prints as ordinary text. After successful printing the print position returns to the beginning of the line. In page mode, barcode data is buffered rather than printed immediately. This command is not affected by normal text print modes except upside-down. Keep blank margin on both left and right sides of the barcode.",
  "agent_instructions": "Use this only after setting HRI placement, HRI font, barcode width, and barcode height if those matter. Validate the character set and length rules in host code before sending GS k so the printer does not drop the symbol or print its data as text."
}
```


---

## QR Code

> Workflow: set model → set module size → set error correction → store data → print

### GS ( k fn=65 (QR model)

```json
{
  "command_name": "GS ( k fn=65 (QR model)",
  "function_title": "Select the QR Code model",
  "byte_sequence": {
    "ascii": "GS ( k pL pH cn fn n1 n2",
    "hex": ["1D", "28", "6B", "04", "00", "31", "41", "n1", "n2"],
    "decimal": [29, 40, 107, 4, 0, 49, 65, "n1", "n2"]
  },
  "parameters": [
    {
      "variable": "n1",
      "range": "n1 = 49 or 50",
      "logic_mapping": {
        "49": "Select QR model 1",
        "50": "Select QR model 2"
      }
    },
    {
      "variable": "n2",
      "range": "n2 = 0",
      "logic_mapping": "Fixed trailing parameter for this subcommand."
    }
  ],
  "context_rules": "2D-symbol-engine command. Fixed header values from the PDF are pL=4, pH=0, cn=49, fn=65. Use only on printers that support the QR Code command set.",
  "agent_instructions": "Use this first in a QR workflow when you need to force model 1 or model 2 before choosing size, error correction, storing data, and printing."
}
```


### GS ( k fn=67 (QR size)

```json
{
  "command_name": "GS ( k fn=67 (QR size)",
  "function_title": "Set the QR Code module size",
  "byte_sequence": {
    "ascii": "GS ( k pL pH cn fn n",
    "hex": ["1D", "28", "6B", "03", "00", "31", "43", "n"],
    "decimal": [29, 40, 107, 3, 0, 49, 67, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "Range not stated in the extracted PDF block",
      "logic_mapping": "Module size in printer dots for the QR Code."
    }
  ],
  "context_rules": "2D-symbol-engine command. Fixed header values are pL=3, pH=0, cn=49, fn=67. The extracted PDF states the function but does not enumerate the allowed n range.",
  "agent_instructions": "Use this before storing QR data when you need an explicit module size. Do not assume an undocumented size range from this PDF alone."
}
```


### GS ( k fn=69 (QR error correction)

```json
{
  "command_name": "GS ( k fn=69 (QR error correction)",
  "function_title": "Select the QR Code error correction level",
  "byte_sequence": {
    "ascii": "GS ( k pL pH cn fn n",
    "hex": ["1D", "28", "6B", "03", "00", "31", "45", "n"],
    "decimal": [29, 40, 107, 3, 0, 49, 69, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "48 <= n <= 51",
      "logic_mapping": {
        "48": "Level L, approximately 7% recovery",
        "49": "Level M, approximately 15% recovery",
        "50": "Level Q, approximately 25% recovery",
        "51": "Level H, approximately 30% recovery"
      }
    }
  ],
  "context_rules": "2D-symbol-engine command. Fixed header values are pL=3, pH=0, cn=49, fn=69.",
  "agent_instructions": "Use this before storing QR data when symbol robustness matters. Pick the smallest recovery level that still matches the expected scan environment."
}
```


### GS ( k fn=80 (QR store)

```json
{
  "command_name": "GS ( k fn=80 (QR store)",
  "function_title": "Store QR Code data in the symbol storage area",
  "byte_sequence": {
    "ascii": "GS ( k pL pH cn fn m d1...dk",
    "hex": ["1D", "28", "6B", "pL", "pH", "31", "50", "30", "d1...dk"],
    "decimal": [29, 40, 107, "pL", "pH", 49, 80, 48, "d1...dk"]
  },
  "parameters": [
    {
      "variable": "pL,pH",
      "range": "3 < (pL + 256*pH) < 7093; 0 <= pL < 256; 0 <= pH < 28",
      "logic_mapping": "Payload size includes m and data. Data length k = (pL + 256*pH) - 3."
    },
    {
      "variable": "m",
      "range": "m = 48",
      "logic_mapping": "Fixed selector for QR data storage."
    },
    {
      "variable": "d",
      "range": "0 <= d < 255",
      "logic_mapping": "QR symbol data bytes to store in the symbol storage area."
    }
  ],
  "context_rules": "2D-symbol-engine command. Fixed header values are cn=49 and fn=80. This command only stores data; it does not encode or print the symbol yet.",
  "agent_instructions": "Use this after choosing QR model, module size, and error correction. Compute pL and pH from the data length plus 3, then send the exact QR payload bytes."
}
```


### GS ( k fn=81 (QR print)

```json
{
  "command_name": "GS ( k fn=81 (QR print)",
  "function_title": "Print QR Code data from the symbol storage area",
  "byte_sequence": {
    "ascii": "GS ( k pL pH cn fn m",
    "hex": ["1D", "28", "6B", "03", "00", "31", "51", "m"],
    "decimal": [29, 40, 107, 3, 0, 49, 81, "m"]
  },
  "parameters": [
    {
      "variable": "m",
      "range": "m = 48",
      "logic_mapping": "Fixed selector for QR print."
    }
  ],
  "context_rules": "2D-symbol-engine command. Fixed header values are pL=3, pH=0, cn=49, fn=81. It encodes and prints the symbol currently stored with the QR store subcommand.",
  "agent_instructions": "Use this after the QR data has been stored successfully. Treat it as the final commit step of the QR workflow."
}
```


---

## PDF417

> On the 80-V-LL / VOZY G80 these commands print a symbol that scans as question marks. Use a QR code there.

> Workflow: set columns → set rows → set module width → set module height → set error correction → store data → print

### GS ( k fn=65 (PDF417 columns)

```json
{
  "command_name": "GS ( k fn=65 (PDF417 columns)",
  "function_title": "Set the number of columns in the PDF417 data area",
  "byte_sequence": {
    "ascii": "GS ( k pL pH cn fn n",
    "hex": ["1D", "28", "6B", "03", "00", "30", "41", "n"],
    "decimal": [29, 40, 107, 3, 0, 48, 65, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 30",
      "logic_mapping": "n = 0 enables automatic processing; otherwise set the explicit number of PDF417 data-area columns."
    }
  ],
  "context_rules": "2D-symbol-engine command. Fixed header values are pL=3, pH=0, cn=48, fn=65.",
  "agent_instructions": "Use this before storing PDF417 data when the host wants to constrain symbol width. Use n=0 to let the printer choose automatically."
}
```


### GS ( k fn=66 (PDF417 rows)

```json
{
  "command_name": "GS ( k fn=66 (PDF417 rows)",
  "function_title": "Set the number of rows in the PDF417 data area",
  "byte_sequence": {
    "ascii": "GS ( k pL pH cn fn n",
    "hex": ["1D", "28", "6B", "03", "00", "30", "42", "n"],
    "decimal": [29, 40, 107, 3, 0, 48, 66, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "n = 0 or 3 <= n <= 90",
      "logic_mapping": "n = 0 enables automatic processing; otherwise set the explicit number of PDF417 rows."
    }
  ],
  "context_rules": "2D-symbol-engine command. Fixed header values are pL=3, pH=0, cn=48, fn=66.",
  "agent_instructions": "Use this before storing PDF417 data when the host wants to constrain symbol height. Use n=0 to let the printer choose automatically."
}
```


### GS ( k fn=67 (PDF417 module width)

```json
{
  "command_name": "GS ( k fn=67 (PDF417 module width)",
  "function_title": "Set the PDF417 module width",
  "byte_sequence": {
    "ascii": "GS ( k pL pH cn fn n",
    "hex": ["1D", "28", "6B", "03", "00", "30", "43", "n"],
    "decimal": [29, 40, 107, 3, 0, 48, 67, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "2 <= n <= 8",
      "logic_mapping": "Width of one PDF417 module in dots."
    }
  ],
  "context_rules": "2D-symbol-engine command. Fixed header values are pL=3, pH=0, cn=48, fn=67.",
  "agent_instructions": "Use this before storing PDF417 data when scanner tolerance or physical label width requires a specific module width."
}
```


### GS ( k fn=68 (PDF417 module height)

```json
{
  "command_name": "GS ( k fn=68 (PDF417 module height)",
  "function_title": "Set the PDF417 module height",
  "byte_sequence": {
    "ascii": "GS ( k pL pH cn fn n",
    "hex": ["1D", "28", "6B", "03", "00", "30", "44", "n"],
    "decimal": [29, 40, 107, 3, 0, 48, 68, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "2 <= n <= 8",
      "logic_mapping": "Module height = module width x n."
    }
  ],
  "context_rules": "2D-symbol-engine command. Fixed header values are pL=3, pH=0, cn=48, fn=68.",
  "agent_instructions": "Use this with the PDF417 module-width command when you need explicit aspect-ratio control."
}
```


### GS ( k fn=69 (PDF417 error correction)

```json
{
  "command_name": "GS ( k fn=69 (PDF417 error correction)",
  "function_title": "Set the PDF417 error correction level",
  "byte_sequence": {
    "ascii": "GS ( k pL pH cn fn m n",
    "hex": ["1D", "28", "6B", "04", "00", "30", "45", "m", "n"],
    "decimal": [29, 40, 107, 4, 0, 48, 69, "m", "n"]
  },
  "parameters": [
    {
      "variable": "m",
      "range": "m = 48 or 49",
      "logic_mapping": {
        "48": "Use the 48-56 range for n",
        "49": "Use the 1-40 range for n"
      }
    },
    {
      "variable": "n",
      "range": "48 <= n <= 56 when m = 48; 1 <= n <= 40 when m = 49",
      "logic_mapping": "Error correction selector for the PDF417 symbol."
    }
  ],
  "context_rules": "2D-symbol-engine command. Fixed header values are pL=4, pH=0, cn=48, fn=69.",
  "agent_instructions": "Use this before storing PDF417 data when the symbol needs a specific redundancy level instead of the printer default."
}
```


### GS ( k fn=80 (PDF417 store)

```json
{
  "command_name": "GS ( k fn=80 (PDF417 store)",
  "function_title": "Store PDF417 data in the symbol storage area",
  "byte_sequence": {
    "ascii": "GS ( k pL pH cn fn m d1...dk",
    "hex": ["1D", "28", "6B", "pL", "pH", "30", "50", "m", "d1...dk"],
    "decimal": [29, 40, 107, "pL", "pH", 48, 80, "m", "d1...dk"]
  },
  "parameters": [
    {
      "variable": "pL,pH",
      "range": "4 <= (pL + 256*pH) <= 65535; 0 <= pL <= 255; 0 <= pH <= 255",
      "logic_mapping": "Data length k = (pL + 256*pH) - 3."
    },
    {
      "variable": "m",
      "range": "m = 48",
      "logic_mapping": "Fixed selector for PDF417 data storage."
    },
    {
      "variable": "d",
      "range": "0 <= d <= 255",
      "logic_mapping": "PDF417 symbol data bytes; the printer processes ((pL + 256*pH) - 3) bytes after m as symbol data."
    }
  ],
  "context_rules": "2D-symbol-engine command. Fixed header values are cn=48 and fn=80. This only stores the PDF417 data; it does not print the symbol.",
  "agent_instructions": "Use this after setting PDF417 dimensions and error correction. Compute pL and pH from the payload length plus 3, then send the exact symbol bytes."
}
```


### GS ( k fn=81 (PDF417 print)

```json
{
  "command_name": "GS ( k fn=81 (PDF417 print)",
  "function_title": "Print PDF417 data from the symbol storage area",
  "byte_sequence": {
    "ascii": "GS ( k pL pH cn fn m",
    "hex": ["1D", "28", "6B", "03", "00", "30", "51", "m"],
    "decimal": [29, 40, 107, 3, 0, 48, 81, "m"]
  },
  "parameters": [
    {
      "variable": "m",
      "range": "m = 48",
      "logic_mapping": "Fixed selector for PDF417 print."
    }
  ],
  "context_rules": "2D-symbol-engine command. The PDF shows pL=3 and pH=0 in the range statement, while the decimal example line shows 4 for pL; use the explicit range statement from the block as the authoritative value when implementing from this PDF alone. Fixed header values are cn=48 and fn=81.",
  "agent_instructions": "Use this after PDF417 data has been stored successfully. Treat it as the final print step for the PDF417 workflow."
}
```