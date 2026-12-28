import { BlockList, isIP } from 'node:net';

const nearby = new BlockList();
for (const [network, bits] of [
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
] as const) {
  nearby.addSubnet(network, bits, 'ipv4');
}
nearby.addAddress('::1', 'ipv6');
nearby.addSubnet('fc00::', 7, 'ipv6');
nearby.addSubnet('fe80::', 10, 'ipv6');

/**
 * Whether plain HTTP is allowed for this address: private network addresses, localhost, `.local` names and single word
 * host names. The same rule a till applies (spec 0008, AC-3; `crates/sync-protocol/src/address.rs`), because the shop's
 * tills must be able to use what the dashboard uses.
 */
export function allowsPlainHttp(url: string): boolean {
  const host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const version = isIP(host);
  if (version !== 0) return nearby.check(host, version === 4 ? 'ipv4' : 'ipv6');
  return host === 'localhost' || host.endsWith('.local') || (host !== '' && !host.includes('.'));
}
