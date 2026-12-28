# Reference: Hardware & Status Commands

Commands for real-time status queries, error recovery, drawer control, sensor configuration, and ASB.

> Copied from one manual for one 180 dpi printer (`Commande ESCPOS.pdf`). The bytes are standard; check cut types, distance units, densities and code pages against the target printer. A file in `printers/` for that model wins over this one.

---

### DLE EOT n

```json
{
  "command_name": "DLE EOT",
  "function_title": "Real-time status transmission",
  "byte_sequence": {
    "ascii": "DLE EOT n",
    "hex": ["10", "04", "n"],
    "decimal": [16, 4, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "1 <= n <= 4",
      "logic_mapping": {
        "1": "Transmit printer status",
        "2": "Transmit off-line status",
        "3": "Transmit error status",
        "4": "Transmit paper-roll sensor status"
      }
    },
    {
      "variable": "response_byte",
      "range": "0 <= response_byte <= 255",
      "logic_mapping": {
        "when_n_equals_1": {
          "bit_0": "Fixed 0",
          "bit_1": "Fixed 1",
          "bit_2": "0 = drawer open/close signal LOW on connector pin 3; 1 = signal HIGH",
          "bit_3": "0 = on-line; 1 = off-line",
          "bit_4": "Fixed 1",
          "bits_5_6": "Undefined",
          "bit_7": "Fixed 0"
        },
        "when_n_equals_2": {
          "bit_0": "Fixed 0",
          "bit_1": "Fixed 1",
          "bit_2": "0 = cover closed; 1 = cover open",
          "bit_3": "0 = paper is not being fed by FEED button; 1 = paper is being fed by FEED button",
          "bit_4": "Fixed 1",
          "bit_5": "0 = no paper-end stop; 1 = printing stopped because paper end was detected",
          "bit_6": "0 = no error; 1 = error present",
          "bit_7": "Fixed 0"
        },
        "when_n_equals_3": {
          "bit_0": "Fixed 0",
          "bit_1": "Fixed 1",
          "bit_2": "Undefined",
          "bit_3": "0 = no auto-cutter error; 1 = auto-cutter error",
          "bit_4": "Fixed 1",
          "bit_5": "0 = no unrecoverable error; 1 = unrecoverable error",
          "bit_6": "0 = no auto-recoverable error; 1 = auto-recoverable error",
          "bit_7": "Fixed 0"
        },
        "when_n_equals_4": {
          "bit_0": "Fixed 0",
          "bit_1": "Fixed 1",
          "bits_2_3": "00 = paper near-end sensor reports paper adequate; 11 = paper near-end detected",
          "bit_4": "Fixed 1",
          "bits_5_6": "00 = paper present; 11 = paper roll end detected",
          "bit_7": "Fixed 0"
        }
      }
    }
  ],
  "context_rules": "Universal real-time status command. Executes immediately even when the printer is offline, the receive buffer is full, or an error exists. The printer transmits one byte without confirming host readiness. Do not embed the byte pattern inside another multi-byte command stream, and distinguish its reply from ASB traffic when GS a is enabled. Effective even if printing is disabled by ESC =.",
  "agent_instructions": "Use this when you need synchronous hardware state before acting, such as checking cover-open, paper state, or cutter errors. Send it as a standalone command and parse the returned byte using the bit map for the selected n value."
}
```


### DLE ENQ n

```json
{
  "command_name": "DLE ENQ",
  "function_title": "Real-time request to printer",
  "byte_sequence": {
    "ascii": "DLE ENQ n",
    "hex": ["10", "05", "n"],
    "decimal": [16, 5, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "1 <= n <= 2",
      "logic_mapping": {
        "1": "Recover from an error and restart printing from the line where the error occurred",
        "2": "Recover from an error after clearing the receive and print buffers"
      }
    }
  ],
  "context_rules": "Universal error-recovery command, but the manual states it is effective only when an auto-cutter error occurs. It executes immediately even if the printer is offline, disabled by ESC =, the receive buffer is full, or the serial-interface printer is in an error state. Do not embed the byte pattern inside another multi-byte command.",
  "agent_instructions": "Use this only as an explicit recovery action after detecting an auto-cutter error. Choose n=1 to resume the interrupted line, or n=2 when you want a hard recovery that discards buffered data."
}
```


### DLE DC4 n m t

```json
{
  "command_name": "DLE DC4",
  "function_title": "Generate pulse at real-time",
  "byte_sequence": {
    "ascii": "DLE DC4 n m t",
    "hex": ["10", "14", "n", "m", "t"],
    "decimal": [16, 20, "n", "m", "t"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "n = 1",
      "logic_mapping": "Fixed selector for this real-time pulse command."
    },
    {
      "variable": "m",
      "range": "m = 0 or 1",
      "logic_mapping": {
        "0": "Drawer kick-out connector pin 2",
        "1": "Drawer kick-out connector pin 5"
      }
    },
    {
      "variable": "t",
      "range": "1 <= t <= 8",
      "logic_mapping": "Pulse ON time = t x 100 ms; pulse OFF time = t x 100 ms."
    }
  ],
  "context_rules": "Hardware-specific: requires the drawer kick-out connector. Executes immediately even when offline, the receive buffer is full, the printer is disabled by ESC =, or an error status exists; however, if the printer is already outputting a pulse on the same pin via ESC p or DLE DC4, the command is ignored. If the printer is already in an error state when processed, it is ignored. Do not place this byte pattern inside another multi-byte command stream.",
  "agent_instructions": "Use this only for immediate drawer-kick pulses that must bypass the normal print buffer. Choose the connector pin with m, choose the dwell interval with t, and send the command by itself so it cannot be mistaken for data inside another sequence."
}
```


### ESC = n

```json
{
  "command_name": "ESC =",
  "function_title": "Select peripheral device",
  "byte_sequence": {
    "ascii": "ESC = n",
    "hex": ["1B", "3D", "n"],
    "decimal": [27, 61, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "1 <= n <= 255",
      "logic_mapping": {
        "bit_0": {
          "0": "Printer disabled",
          "1": "Printer enabled"
        },
        "bits_1_7": "Undefined"
      }
    }
  ],
  "context_rules": "Universal peripheral-selection gate. When the printer is disabled, it ignores all data except error-recovery commands DLE EOT, DLE ENQ, and DLE DC4 until re-enabled. Default is enabled.",
  "agent_instructions": "Use this only when you intentionally need to disable normal print-data handling while keeping real-time recovery/status commands alive."
}
```


### ESC p m t1 t2

```json
{
  "command_name": "ESC p",
  "function_title": "Generate pulse",
  "byte_sequence": {
    "ascii": "ESC p m t1 t2",
    "hex": ["1B", "70", "m", "t1", "t2"],
    "decimal": [27, 112, "m", "t1", "t2"]
  },
  "parameters": [
    {
      "variable": "m",
      "range": "m = 0, 1, 48, or 49",
      "logic_mapping": {
        "0_or_48": "Drawer kick-out connector pin 2",
        "1_or_49": "Drawer kick-out connector pin 5"
      }
    },
    {
      "variable": "t1",
      "range": "0 <= t1 <= 255",
      "logic_mapping": "Pulse ON time = t1 x 2 ms."
    },
    {
      "variable": "t2",
      "range": "0 <= t2 <= 255",
      "logic_mapping": "Pulse OFF time = t2 x 2 ms; if t2 < t1, OFF time becomes t1 x 2 ms."
    }
  ],
  "context_rules": "Hardware-specific: requires a drawer kick-out connector. This is the buffered pulse command, unlike the real-time DLE DC4 variant.",
  "agent_instructions": "Use this for normal drawer-kick pulses that can wait in the command stream with the rest of the job. Use DLE DC4 instead only when the pulse must happen in real time."
}
```


### ESC c 3 n

```json
{
  "command_name": "ESC c 3",
  "function_title": "Select paper sensor(s) to output paper-end signals",
  "byte_sequence": {
    "ascii": "ESC c 3 n",
    "hex": ["1B", "63", "33", "n"],
    "decimal": [27, 99, 51, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 255",
      "logic_mapping": {
        "bit_0": "0 = paper-roll near-end sensor disabled for paper-end output; 1 = enabled",
        "bit_1": "0 = paper-roll near-end sensor disabled for paper-end output; 1 = enabled",
        "bit_2": "0 = paper-roll end sensor disabled for paper-end output; 1 = enabled",
        "bit_3": "0 = paper-roll end sensor disabled for paper-end output; 1 = enabled",
        "bits_4_7": "Undefined"
      }
    }
  ],
  "context_rules": "Interface-specific. The PDF states this command works only on the parallel interface and is ignored on serial models. Multiple sensor bits may be enabled at once; if any selected sensor detects paper end, the paper-end signal is output. If all sensors are disabled, the paper-end signal always reports paper present.",
  "agent_instructions": "Use this only when your host monitors the parallel paper-end signal and you need to choose which physical sensors drive that signal."
}
```


### ESC c 4 n

```json
{
  "command_name": "ESC c 4",
  "function_title": "Select paper sensor(s) to stop printing",
  "byte_sequence": {
    "ascii": "ESC c 4 n",
    "hex": ["1B", "63", "34", "n"],
    "decimal": [27, 99, 52, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 255",
      "logic_mapping": {
        "bit_0": "0 = paper-roll near-end sensor disabled for stop-printing logic; 1 = enabled",
        "bit_1": "0 = paper-roll near-end sensor disabled for stop-printing logic; 1 = enabled",
        "bits_2_7": "Undefined"
      }
    }
  ],
  "context_rules": "Hardware-sensor command. If a selected paper sensor detects its stop condition, printing stops; when the paper-end sensor triggers, the printer goes offline after stopping. If either bit 0 or 1 is on, the paper-roll near-end sensor is used for the stop condition.",
  "agent_instructions": "Use this when your application prefers the printer itself to stop on near-end rather than just reporting status."
}
```


### ESC c 5 n

```json
{
  "command_name": "ESC c 5",
  "function_title": "Enable or disable panel buttons",
  "byte_sequence": {
    "ascii": "ESC c 5 n",
    "hex": ["1B", "63", "35", "n"],
    "decimal": [27, 99, 53, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 255",
      "logic_mapping": {
        "effective_bits": "LSB only",
        "0": "Panel buttons enabled",
        "1": "Panel buttons disabled",
        "other_bits": "Ignored"
      }
    }
  ],
  "context_rules": "Hardware-panel command. On this printer the affected button is FEED. If macro ready mode is active, FEED remains enabled regardless of this setting, but paper still cannot be fed with the button in that mode.",
  "agent_instructions": "Use this to lock out the local FEED button during controlled workflows where manual feeding would break alignment or state."
}
```


### GS I

```json
{
  "command_name": "GS I",
  "function_title": "Transmit printer ID",
  "byte_sequence": {
    "ascii": "GS I",
    "hex": ["not specified in the extracted PDF detail block"],
    "decimal": ["not specified in the extracted PDF detail block"]
  },
  "parameters": [],
  "context_rules": "The command index lists GS I as 'Transmit printer ID', but the extracted PDF text does not contain a matching technical block with format, ranges, or response-byte mapping. This source is therefore insufficient to generate a reliable implementation for GS I.",
  "agent_instructions": "Do not implement or emit GS I from this PDF alone. Use device-specific documentation if printer-ID transmission is required."
}
```


### GS a n

```json
{
  "command_name": "GS a",
  "function_title": "Enable or disable Automatic Status Back (ASB)",
  "byte_sequence": {
    "ascii": "GS a n",
    "hex": ["1D", "61", "n"],
    "decimal": [29, 97, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "0 <= n <= 255",
      "logic_mapping": {
        "bit_0": "0 = do not include drawer-kick connector pin 3 status in ASB; 1 = include it",
        "bit_1": "0 = do not include online/offline status in ASB; 1 = include it",
        "bit_2": "0 = do not include error status in ASB; 1 = include it",
        "bit_3": "0 = do not include paper-roll sensor status in ASB; 1 = include it",
        "bits_4_7": "Undefined"
      }
    },
    {
      "variable": "response_bytes",
      "range": "4 consecutive bytes whenever enabled status changes, and also immediately when the command enables any status item",
      "logic_mapping": {
        "byte_1": {
          "bit_0": "Fixed 0",
          "bit_1": "Fixed 0",
          "bit_2": "0 = drawer-kick connector pin 3 LOW; 1 = HIGH",
          "bit_3": "0 = on-line; 1 = off-line",
          "bit_4": "Fixed 1",
          "bit_5": "0 = cover closed; 1 = cover open",
          "bit_6": "0 = not feeding with PAPER FEED button; 1 = feeding with PAPER FEED button",
          "bit_7": "Fixed 0"
        },
        "byte_2": {
          "bits_0_2": "Undefined",
          "bit_3": "0 = no auto-cutter error; 1 = auto-cutter error",
          "bit_4": "Fixed 0",
          "bit_5": "0 = no unrecoverable error; 1 = unrecoverable error",
          "bit_6": "0 = no automatically recoverable error; 1 = automatically recoverable error",
          "bit_7": "Fixed 0"
        },
        "byte_3": {
          "bits_0_1": "00 = paper near-end sensor reports paper adequate; 11 = paper near end",
          "bits_2_3": "00 = paper-roll end sensor reports paper present; 11 = paper not present",
          "bit_4": "Fixed 0",
          "bits_5_6": "Undefined",
          "bit_7": "Fixed 0"
        },
        "byte_4": {
          "bits_0_3": "Undefined",
          "bit_4": "Fixed 0",
          "bits_5_6": "Undefined",
          "bit_7": "Fixed 0"
        }
      }
    }
  ],
  "context_rules": "Universal asynchronous status feature. If all items are disabled, ASB is disabled. The printer sends 4 bytes without checking host readiness, and those 4 bytes must be interpreted as a consecutive set. When printing is disabled by ESC =, the printer still sends ASB when the status changes. Differentiate ASB traffic from DLE EOT, GS I, and GS r replies.",
  "agent_instructions": "Use this when you need push-style hardware monitoring instead of polling. Enable only the status groups your host can parse, then treat every 4-byte ASB burst as one atomic status frame."
}
```


### GS b

```json
{
  "command_name": "GS b",
  "function_title": "Turn smoothing mode on or off",
  "byte_sequence": {
    "ascii": "GS b",
    "hex": ["not specified in the extracted PDF detail block"],
    "decimal": ["not specified in the extracted PDF detail block"]
  },
  "parameters": [],
  "context_rules": "The command index lists GS b as 'Turn smoothing mode on/off' and marks it Not available. The extracted PDF does not contain a technical section for format, parameters, or behavior.",
  "agent_instructions": "Do not emit GS b for this printer family from this PDF. Treat smoothing control as unsupported unless a device-specific manual says otherwise."
}
```


### GS r n

```json
{
  "command_name": "GS r",
  "function_title": "Transmit status",
  "byte_sequence": {
    "ascii": "GS r n",
    "hex": ["1D", "72", "n"],
    "decimal": [29, 114, "n"]
  },
  "parameters": [
    {
      "variable": "n",
      "range": "n = 1, 2, 49, or 50",
      "logic_mapping": {
        "1_or_49": "Transmit paper sensor status",
        "2_or_50": "Transmit drawer kick-out connector status"
      }
    },
    {
      "variable": "response_byte",
      "range": "0 <= response_byte <= 255",
      "logic_mapping": {
        "when_n_equals_1_or_49": {
          "bits_0_1": "00 = paper near-end sensor: paper adequate; 11 = paper near end",
          "bits_2_3": "00 = paper-roll end sensor: paper adequate; 11 = paper-roll end sensor: paper near end",
          "bit_4": "Fixed 0",
          "bits_5_6": "Undefined",
          "bit_7": "Fixed 0"
        },
        "when_n_equals_2_or_50": {
          "bit_0": "0 = drawer-kick connector pin 3 LOW; 1 = HIGH",
          "bits_1_3": "Undefined",
          "bit_4": "Fixed 0",
          "bits_5_6": "Undefined",
          "bit_7": "Fixed 0"
        }
      }
    }
  ],
  "context_rules": "Status query command. On serial interfaces, DTR/DSR mode waits until the host is ready, while XON/XOFF mode sends immediately. The command is executed when receive-buffer data is developed, so there can be lag. When GS a is enabled, you must differentiate GS r replies from ASB frames. The PDF notes that bits 2 and 3 of paper status do not report paper end because the printer goes offline when paper end is detected and the command then will not execute.",
  "agent_instructions": "Use this for non-real-time polled status when you only need paper or drawer state and do not need the immediate semantics of DLE EOT."
}
```

