import { toCommandError } from './commands.js';

/** What someone at the till can do about a failed command, by its error code. */
const MESSAGES: Readonly<Record<string, string>> = {
  address_invalid: 'That is not a server address. It looks like shop.example.com.',
  address_needs_https: 'This address needs a secure connection. Start it with https://.',
  server_unreachable: 'No Stackpos server answered at that address. Check the address and the network.',
  pairing_code_invalid: 'That code did not work. It may be mistyped, used or over 15 minutes old. Ask for a new one.',
  already_paired: 'This till is already paired.',
  not_paired: 'This till is not paired yet.',
  till_locked: 'This till was switched off, so it can no longer sell.',
  keychain_unavailable: "The computer's password store did not answer. Unlock it, then try again.",
  store_unreadable: "This till's saved data can't be read.",
  store_readable: "This till's data is fine, so nothing was put aside.",
  staff_unavailable: 'This person can no longer log in at this till.',
  store_write_failed: 'The sale was not saved. Check the free space on this computer, then try again.',
  store_failed: "The till's saved data had a problem. Try again.",
  upgrade_required: 'This app is too old for the server. Update Stackpos Till, then try again.',
  server_behind: 'The server is older than this app. Ask for the server to be updated.',
  not_logged_in: 'Log in first.',
  permission_missing: 'You are not allowed to do this. Ask a manager.',
  order_missing: 'This till does not have that sale any more.',
  no_printer: 'No printer is set up at this till.',
  no_drawer: 'No cash drawer is set up at this till.',
  printers_unavailable: "This computer can't list its printers right now. Try again.",
  printer_address_invalid: "The printer has to be on the shop's own network. Its address looks like 192.168.1.50.",
  printer_unreachable: "The till can't reach the printer. Check that it is on and connected.",
  printer_no_paper: 'The printer is out of paper.',
  printer_cover_open: "The printer's cover is open.",
  printer_error: 'The printer reported an error. Switch it off and on, then try again.',
  printer_busy: 'Too many prints are waiting. Give the printer a moment.',
  too_many_requests: 'Too many tries. Wait a minute, then try again.',
};

/** The words to show for a failed command. An unknown code falls back to the core's own message. */
export function commandMessage(reason: unknown): string {
  const { code, message } = toCommandError(reason).body;
  return MESSAGES[code] ?? message;
}
