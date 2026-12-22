import { EngineError } from '@forgepay/engine';
import { BlockList, isIP } from 'node:net';

// Merchants choose where webhooks go, so without limits they could aim them at
// machines only our server can reach: its own ports, a neighbour on the private
// network, or a cloud provider's settings address. This is known as SSRF.

const privateV4 = new BlockList();
for (const [network, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // shared by internet providers and some clouds
  ['127.0.0.0', 8], // this machine
  ['169.254.0.0', 16], // includes cloud settings addresses
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  privateV4.addSubnet(network, bits, 'ipv4');
}

// For IPv6 only the public range is allowed, minus the parts of it that are
// reserved or that wrap an IPv4 address.
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
const reservedV6 = new BlockList();
reservedV6.addSubnet('2001::', 23, 'ipv6');
reservedV6.addSubnet('2001:db8::', 32, 'ipv6');
reservedV6.addSubnet('2002::', 16, 'ipv6');
reservedV6.addSubnet('3fff::', 20, 'ipv6');

export function isPublicAddress(address: string): boolean {
  switch (isIP(address)) {
    case 4:
      return !privateV4.check(address, 'ipv4');
    case 6:
      return publicV6.check(address, 'ipv6') && !reservedV6.check(address, 'ipv6');
    default:
      return false;
  }
}

/** The host without the brackets that IPv6 addresses have in a URL. */
export const hostOf = (url: URL) => url.hostname.replace(/^\[|\]$/g, '');

/**
 * Refuses addresses that can never be right, with a message for the merchant.
 * A name can still lead to a private address, so that is checked when sending.
 */
export function checkWebhookUrl(text: string, allowPrivate: boolean): string {
  const refuse = (message: string) => new EngineError('WEBHOOK_URL_NOT_ALLOWED', message);
  const url = new URL(text);
  if (url.username || url.password) {
    throw refuse('Leave the user name and password out of the address.');
  }
  url.hash = '';
  if (allowPrivate && url.protocol === 'http:') return url.href;
  if (url.protocol !== 'https:') throw refuse('The address must start with https://.');
  if (allowPrivate) return url.href;
  if (url.port) throw refuse('Use the normal https port, with no port number in the address.');
  const host = hostOf(url);
  const isPrivate = isIP(host)
    ? !isPublicAddress(host)
    : !host.includes('.') || /\.(local|localhost|internal)\.?$/.test(host);
  if (isPrivate) throw refuse('The address must be reachable from the internet.');
  return url.href;
}
