import dns from 'node:dns/promises';
import net from 'node:net';

const privateV4 = ip => {
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
};
const privateV6 = ip => {
  const s = ip.toLowerCase();
  if (s.startsWith('::ffff:')) return privateV4(s.slice(7));
  return s === '::1' || s === '::' || s.startsWith('fc') || s.startsWith('fd') || s.startsWith('fe80');
};

/** Throws unless the URL is http(s) and every address its host resolves to is public (SSRF guard). */
export async function assertPublicUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new Error('invalid URL'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('only http(s) URLs are allowed');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  for (const { address } of addrs)
    if (net.isIPv4(address) ? privateV4(address) : privateV6(address)) throw new Error('refusing to fetch a private address');
  return u;
}

/** fetch with a timeout, manual redirects (each hop re-checked) and a byte cap on the body. */
export async function safeFetch(url, { timeoutMs = 12000, maxBytes = 1_500_000, headers = {}, maxRedirects = 4 } = {}) {
  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    await assertPublicUrl(current);
    const res = await fetch(current, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      current = new URL(res.headers.get('location'), current).href;
      continue;
    }
    const chunks = []; let size = 0;
    if (res.body) for await (const c of res.body) {
      size += c.length;
      if (size > maxBytes) { chunks.push(c.subarray(0, c.length - (size - maxBytes))); break; }
      chunks.push(c);
    }
    return { status: res.status, headers: res.headers, body: Buffer.concat(chunks), url: current };
  }
  throw new Error('too many redirects');
}
