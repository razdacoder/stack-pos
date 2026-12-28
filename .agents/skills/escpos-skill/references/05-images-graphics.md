# Reference: Images & Graphics Commands

Commands for printing inline bit images, downloaded RAM images, raster images, and NV (non-volatile) stored images.

> Copied from one manual for one 180 dpi printer (`Commande ESCPOS.pdf`). The bytes are standard; check cut types, distance units, densities and code pages against the target printer. A file in `printers/` for that model wins over this one.

---

## Inline / One-shot Images

### ESC * m nL nH d1...dk

```json
{
  "command_name": "ESC *",
  "function_title": "Select bit-image mode",
  "byte_sequence": {
    "ascii": "ESC * m nL nH d1...dk",
    "hex": ["1B", "2A", "m", "nL", "nH", "d1...dk"],
    "decimal": [27, 42, "m", "nL", "nH", "d1...dk"]
  },
  "parameters": [
    {
      "variable": "m",
      "range": "m = 0, 1, 32, or 33",
      "logic_mapping": {
        "0": "8-dot single-density; vertical 8 dots at 60 DPI; horizontal 90 DPI; k = nL + 256*nH",
        "1": "8-dot double-density; vertical 8 dots at 60 DPI; horizontal 180 DPI; k = nL + 256*nH",
        "32": "24-dot single-density; vertical 24 dots at 180 DPI; horizontal 90 DPI; k = (nL + 256*nH) x 3",
        "33": "24-dot double-density; vertical 24 dots at 180 DPI; horizontal 180 DPI; k = (nL + 256*nH) x 3"
      }
    },
    {
      "variable": "nL,nH",
      "range": "0 <= nL <= 255; 0 <= nH <= 3",
      "logic_mapping": "Horizontal dot count = nL + (256 x nH)."
    },
    {
      "variable": "d",
      "range": "0 <= d <= 255",
      "logic_mapping": "Bit-image payload bytes. Set bit = 1 to print a dot, 0 to leave blank. If more data is sent than fits the requested width, excess data is ignored."
    }
  ],
  "context_rules": "Universal bit-image command. Densities above are for 180 dpi printers; a 203 dpi printer prints 203 and 101.5 dpi, and 67.7 dpi vertically for m = 0 and 1. If m is invalid, nL and following data are treated as normal data. After printing, the printer returns to normal data processing. This command is not affected by emphasized, double-strike, underline, character size, or white/black reverse modes; upside-down mode still applies. If GS L and GS W define too narrow a print area, the printer extends the area to the right first and then reduces the left margin if needed.",
  "agent_instructions": "Use this for classic ESC/POS column-format bit images. Compute the width bytes, choose the density mode explicitly, and send exactly the payload length that mode requires."
}
```


## Downloaded (RAM) Images — volatile, cleared on reset

### GS * x y d1...d(x*y*8)

```json
{
  "command_name": "GS *",
  "function_title": "Define downloaded bit image",
  "byte_sequence": {
    "ascii": "GS * x y d1...d(x*y*8)",
    "hex": ["1D", "2A", "x", "y", "d1...d(x*y*8)"],
    "decimal": [29, 42, "x", "y", "d1...d(x*y*8)"]
  },
  "parameters": [
    {
      "variable": "x",
      "range": "1 <= x <= 255",
      "logic_mapping": "Horizontal image size in dots = x x 8."
    },
    {
      "variable": "y",
      "range": "1 <= y <= 48 and x x y <= 1536",
      "logic_mapping": "Vertical image size in dots = y x 8."
    },
    {
      "variable": "d",
      "range": "0 <= d <= 255",
      "logic_mapping": "Downloaded bit-image payload. Bit 1 prints a dot; bit 0 leaves it blank."
    }
  ],
  "context_rules": "RAM-image command. If x x y falls outside the supported range, the command is disabled. Downloaded bit images are cleared by ESC @, ESC &, FS q, reset, or power-off.",
  "agent_instructions": "Use this to load a temporary downloaded bit image when you want a reusable image for the current power cycle without consuming NV memory."
}
```


### GS / m

```json
{
  "command_name": "GS /",
  "function_title": "Print downloaded bit image",
  "byte_sequence": {
    "ascii": "GS / m",
    "hex": ["1D", "2F", "m"],
    "decimal": [29, 47, "m"]
  },
  "parameters": [
    {
      "variable": "m",
      "range": "0 <= m <= 3 or 48 <= m <= 51",
      "logic_mapping": {
        "0_or_48": "Normal, 180 DPI vertical / 180 DPI horizontal",
        "1_or_49": "Double-width, 180 DPI vertical / 90 DPI horizontal",
        "2_or_50": "Double-height, 90 DPI vertical / 180 DPI horizontal",
        "3_or_51": "Quadruple, 90 DPI vertical / 90 DPI horizontal"
      }
    }
  ],
  "context_rules": "Requires a downloaded bit image already defined with GS *. In standard mode it is effective only when no data exists in the print buffer. It is not affected by emphasized, double-strike, underline, character-size, or reverse modes except upside-down. If GS L and GS W define too little width, the printer widens the current line or reduces the left margin.",
  "agent_instructions": "Use this to print a temporary downloaded image after loading it with GS *. Choose m according to the desired scaling."
}
```


## Raster Image (standard mode only)

### GS v 0 m xL xH yL yH d1...dk

```json
{
  "command_name": "GS v 0",
  "function_title": "Print raster bit image",
  "byte_sequence": {
    "ascii": "GS v 0 m xL xH yL yH d1...dk",
    "hex": ["1D", "76", "30", "m", "xL", "xH", "yL", "yH", "d1...dk"],
    "decimal": [29, 118, 48, "m", "xL", "xH", "yL", "yH", "d1...dk"]
  },
  "parameters": [
    {
      "variable": "m",
      "range": "0 <= m <= 3 or 48 <= m <= 51",
      "logic_mapping": {
        "0_or_48": "Normal, 180 DPI vertical / 180 DPI horizontal",
        "1_or_49": "Double-width, 180 DPI vertical / 90 DPI horizontal",
        "2_or_50": "Double-height, 90 DPI vertical / 180 DPI horizontal",
        "3_or_51": "Quadruple, 90 DPI vertical / 90 DPI horizontal"
      }
    },
    {
      "variable": "xL,xH",
      "range": "0 <= xL <= 255; 0 <= xH <= 255",
      "logic_mapping": "Horizontal payload width in bytes = xL + 256*xH."
    },
    {
      "variable": "yL,yH",
      "range": "0 <= yL <= 255; 0 <= yH <= 8",
      "logic_mapping": "Vertical dot rows = yL + 256*yH."
    },
    {
      "variable": "d",
      "range": "0 <= d <= 255; k = (xL + 256*xH) x (yL + 256*yH); k != 0",
      "logic_mapping": "Raster payload bytes. Bit 1 prints a dot; bit 0 leaves it blank."
    }
  ],
  "context_rules": "Raster-image command. Densities above are for 180 dpi printers; a 203 dpi printer prints 203 and 101.5 dpi. Effective in standard mode only when the print buffer is empty; not available in page mode. The PDF states it is unaffected by all text print modes. If the print area is narrower than the image's minimum required width, the printer widens only the current line. Data outside the print area is discarded dot by dot. ESC a justification still applies.",
  "agent_instructions": "Use this for raster graphics when the host can generate row-major image data directly. Send it only when no ordinary text is buffered ahead of it."
}
```


## NV (Non-Volatile) Stored Images — survives power-off, max 10 writes/day

### FS q n [xL xH yL yH d...]

```json
{
  "command_name": "FS q",
  "function_title": "Define NV bit image",
  "byte_sequence": {
    "ascii": "FS q n [xL xH yL yH d1...dk]1...[xL xH yL yH d1...dk]n",
    "hex": ["1C", "71", "n", "[xL xH yL yH d1...dk]1...n"],
    "decimal": [28, 113, "n", "[xL xH yL yH d1...dk]1...n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "1 <= n <= 255",
      "logic_mapping": "Number of NV images being defined in this batch. The first group becomes image 01H and numbering increases in order up to image n."
    },
    {
      "variable": "xL,xH",
      "range": "0 <= xL <= 255; 0 <= xH <= 3 when 1 <= (xL + 256*xH) <= 1023",
      "logic_mapping": "Horizontal image size in dots = (xL + 256*xH) x 8."
    },
    {
      "variable": "yL,yH",
      "range": "0 <= yL <= 255; the PDF text shows an additional constraint '0 <= yL <= 1' when 1 <= (yL + 256*yH) <= 288, which appears to be the upper-byte constraint for the height field",
      "logic_mapping": "Vertical image size in dots = (yL + 256*yH) x 8."
    },
    {
      "variable": "d",
      "range": "0 <= d <= 255; k = (xL + 256*xH) x (yL + 256*yH) x 8",
      "logic_mapping": "Definition payload. Bit 1 prints a dot and bit 0 leaves it blank. Total available NV definition area is 2 Mbits (256 KB)."
    }
  ],
  "context_rules": "Hardware-specific: requires non-volatile image memory. Standard-mode only at the beginning of a line; not effective in page mode. This command replaces all previously defined NV bit images as a batch, blocks mechanical operations while writing, and must not be interleaved with real-time commands. The printer performs a hardware reset after writing, so receive and print buffers are cleared and volatile assets such as downloaded bit images and user-defined characters must be redefined afterward. The PDF recommends writing NV memory no more than 10 times per day.",
  "agent_instructions": "Use this to preload persistent logos or other reusable graphics. Build the entire NV-image set in one batch, wait for the reset/write cycle to finish, then resume normal initialization before printing."
}
```


### FS p n m

```json
{
  "command_name": "FS p",
  "function_title": "Print NV bit image",
  "byte_sequence": {
    "ascii": "FS p n m",
    "hex": ["1C", "70", "n", "m"],
    "decimal": [28, 112, "n", "m"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "1 <= n <= 255",
      "logic_mapping": "Select the NV bit-image slot previously defined with FS q."
    },
    {
      "variable": "m",
      "range": "0 <= m <= 3 or 48 <= m <= 51",
      "logic_mapping": {
        "0_or_48": "Normal, 180 DPI vertical / 180 DPI horizontal",
        "1_or_49": "Double-width, 180 DPI vertical / 90 DPI horizontal",
        "2_or_50": "Double-height, 90 DPI vertical / 180 DPI horizontal",
        "3_or_51": "Quadruple, 90 DPI vertical / 90 DPI horizontal"
      }
    }
  ],
  "context_rules": "Hardware-specific: requires printer support for NV bit-image storage. Effective in standard mode only when the print buffer is empty; not effective in page mode. Not affected by text print modes except upside-down. If GS L and GS W define too little width, the printer expands the area for the current vertical line or reduces the left margin to fit it.",
  "agent_instructions": "Use this only after FS q has successfully stored one or more NV images. Choose the stored image slot with n and the output scaling with m."
}
```

