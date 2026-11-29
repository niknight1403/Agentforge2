import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import { publicAddress } from './control-store.mjs';

// Resolve at connection time and pin the socket to a checked public address.
// Refuse mixed public/private answers and never follow redirects.
export function fetchPublicWebPage(url) {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === 'https:' ? https : http;
    const req = transport.get(url, {
      signal: AbortSignal.timeout(20000),
      headers: { 'User-Agent': 'VillaForge/1.0', Accept: 'text/html,text/plain;q=0.9' },
      lookup(host, options, callback) {
        dns.lookup(host, { all: true }, (error, addresses) => {
          if (error) return callback(error);
          if (!addresses.length || addresses.some(({ address }) => !publicAddress(address))) return callback(new Error('Privates Netzwerk ist gesperrt.'));
          const address = addresses.find(item => item.family === 4) || addresses[0];
          callback(null, options?.all ? [address] : address.address, address.family);
        });
      }
    }, res => {
      if (res.statusCode < 200 || res.statusCode >= 300) { res.resume(); return resolve({ status: res.statusCode, text: '' }); }
      let bytes = 0;
      const chunks = [];
      res.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > 1024 * 1024) req.destroy(new Error('Web-Antwort zu gross.'));
        else chunks.push(chunk);
      });
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('error', reject);
  });
}
