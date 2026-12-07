// The one place a request leaves for the internet. Server side only.
// It follows no redirect: the fetcher checks each hop before asking again.
import { lookup as dnsLookup } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';

import { isPublicAddress } from 'src/discovery/http/addresses';
import { type Transport, TransportError } from 'src/discovery/http/fetcher';

// Checks the address that is actually connected to, so a name cannot resolve to a public
// address for the check and a private one for the request.
export const publicOnlyLookup =
  (resolve: typeof dnsLookup = dnsLookup): LookupFunction =>
  (hostname, options, callback) => {
    resolve(hostname, { ...options, all: true }, (error, addresses) => {
      const found = Array.isArray(addresses) ? addresses : [];

      if (error || found.length === 0) {
        callback(error ?? new TransportError('unreachable', 'the name does not resolve'), '', 4);
      } else if (found.some(({ address }) => !isPublicAddress(address))) {
        callback(new TransportError('unsafe address', 'the name points to a private address'), '', 4);
      } else if (options.all) {
        (callback as any)(null, found);
      } else {
        callback(null, found[0].address, found[0].family);
      }
    });
  };

const decode = (body: Buffer, encoding: string | undefined, maxBytes: number) => {
  const limit = { maxOutputLength: maxBytes };

  if (encoding === 'gzip') return gunzipSync(body, limit);
  if (encoding === 'br') return brotliDecompressSync(body, limit);

  return encoding === 'deflate' ? inflateSync(body, limit) : body;
};

export const createNodeTransport = (lookup: LookupFunction): Transport => (url, { headers, timeoutMs, maxBytes }) =>
  new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, '');

    // A literal address is connected to without any lookup, so it is checked here.
    if (isIP(host) !== 0 && !isPublicAddress(host)) {
      reject(new TransportError('unsafe address', 'that is a private address'));
      return;
    }

    const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
    // A new connection each time, so every request goes through the address check.
    const request = send(url, { method: 'GET', headers, lookup, agent: false }, (response) => {
      const chunks: Buffer[] = [];
      let size = 0;

      response.on('data', (chunk: Buffer) => {
        size += chunk.length;

        if (size <= maxBytes) {
          chunks.push(chunk);
          return;
        }

        // Rejected here: "end" can still arrive after the connection is dropped.
        clearTimeout(timer);
        reject(new TransportError('too large', 'the answer is too large'));
        request.destroy();
      });
      response.on('error', reject);
      response.on('end', () => {
        clearTimeout(timer);

        try {
          resolve({
            status: response.statusCode ?? 0,
            headers: Object.fromEntries(
              Object.entries(response.headers).map(([name, value]) => [name, String(value)]),
            ),
            body: decode(Buffer.concat(chunks), response.headers['content-encoding'], maxBytes).toString('utf8'),
          });
        } catch {
          reject(new TransportError('unreadable', 'the answer could not be unpacked'));
        }
      });
    });
    const timer = setTimeout(
      () => request.destroy(new TransportError('unreachable', 'no answer in time')),
      timeoutMs,
    );

    request.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    request.end();
  });

export const nodeTransport: Transport = createNodeTransport(publicOnlyLookup());
