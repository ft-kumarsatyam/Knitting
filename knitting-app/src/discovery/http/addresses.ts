// Only public internet addresses may be fetched: never this machine, the local network
// or a cloud metadata address.
import { BlockList, isIP } from 'node:net';

const notPublic = new BlockList();

for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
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
  notPublic.addSubnet(network, prefix, 'ipv4');
}

const globalIpv6 = new BlockList();

globalIpv6.addSubnet('2000::', 3, 'ipv6');

const specialIpv6 = new BlockList();

// Documentation, Teredo and 6to4: the last two can carry a private IPv4 address inside.
specialIpv6.addSubnet('2001:db8::', 32, 'ipv6');
specialIpv6.addSubnet('2001::', 32, 'ipv6');
specialIpv6.addSubnet('2002::', 16, 'ipv6');

export const isPublicAddress = (address: string): boolean => {
  const bare = address.replace(/^\[|\]$/g, '');
  const family = isIP(bare);

  if (family === 4) return !notPublic.check(bare, 'ipv4');

  return family === 6 && globalIpv6.check(bare, 'ipv6') && !specialIpv6.check(bare, 'ipv6');
};
