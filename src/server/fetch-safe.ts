// Fetches user-supplied links without letting them reach the home network.
import { lookup } from 'node:dns';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

const blocked = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]] as const) blocked.addSubnet(net, bits, 'ipv4');
// Only global unicast (2000::/3) is allowed for IPv6, minus tunnels and documentation
const v6 = new BlockList();
v6.addSubnet('2000::', 3, 'ipv6');
for (const [net, bits] of [['2002::', 16], ['2001::', 32], ['2001:db8::', 32]] as const) blocked.addSubnet(net, bits, 'ipv6');

export const isPublicAddress = (ip: string) => {
  const kind = isIP(ip);
  if (kind === 4) return !blocked.check(ip, 'ipv4');
  return kind === 6 && v6.check(ip, 'ipv6') && !blocked.check(ip, 'ipv6');
};

export class FetchError extends Error {}

// Checked at connect time, so a name cannot change its address after the check
const guardedLookup: LookupFunction = (host, opts, cb) => {
  lookup(host, { ...opts, all: true }, (err, list) => {
    if (err) return cb(err, '', 4);
    const ok = list.filter((a) => isPublicAddress(a.address));
    if (!ok.length) return cb(new FetchError('Diese Adresse ist nicht erlaubt.'), '', 4);
    if (opts.all) (cb as unknown as (e: null, l: typeof ok) => void)(null, ok);
    else cb(null, ok[0].address, ok[0].family);
  });
};

function open(url: URL, accept: string): Promise<IncomingMessage> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new FetchError('Nur http- und https-Links funktionieren.');
  if (url.username || url.password || (url.port && !['80', '443'].includes(url.port)) || (isIP(host) && !isPublicAddress(host))) throw new FetchError('Diese Adresse ist nicht erlaubt.');
  return new Promise((ok, fail) => {
    const req = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, {
      lookup: guardedLookup, timeout: 15e3,
      headers: { accept, 'accept-language': 'de,en;q=0.8', 'user-agent': 'Mozilla/5.0 (compatible; Stilkompass/1.0)' },
    }, ok);
    req.on('timeout', () => req.destroy(new FetchError('Der Shop antwortet nicht.')));
    req.on('error', (e) => fail(e instanceof FetchError ? e : new FetchError('Der Link ist nicht erreichbar.')));
    req.end();
  });
}

async function get(link: string, accept: string, max: number): Promise<{ url: URL; type: string; body: Buffer }> {
  let url: URL;
  try { url = new URL(link); } catch { throw new FetchError('Das ist kein gültiger Link.'); }
  for (let hop = 0; hop < 5; hop++) {
    const res = await open(url, accept);
    const code = res.statusCode ?? 0;
    if (code >= 300 && code < 400 && res.headers.location) {
      res.destroy();
      url = new URL(res.headers.location, url);
      continue;
    }
    if (code !== 200) {
      res.destroy();
      throw new FetchError(code === 403 || code === 429 ? 'Der Shop blockt automatische Abrufe. Speicher das Bild und lade es hier hoch.' : `Der Link liefert Fehler ${code}.`);
    }
    const chunks: Buffer[] = [];
    let size = 0;
    const deadline = setTimeout(() => res.destroy(new Error('slow')), 30e3);
    try {
      for await (const c of res as AsyncIterable<Buffer>) {
        size += c.length;
        if (size > max) throw new FetchError('Die Datei ist zu groß.');
        chunks.push(c);
      }
    } catch (e) {
      throw e instanceof FetchError ? e : new FetchError('Der Link ist nicht erreichbar.');
    } finally {
      clearTimeout(deadline);
      res.destroy();
    }
    return { url, type: (res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase(), body: Buffer.concat(chunks) };
  }
  throw new FetchError('Der Link leitet zu oft weiter.');
}

const unescape = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** Finds the product picture and title in a shop page. */
export function productFrom(html: string, base: URL): { image?: URL; title?: string } {
  const metas = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attr = (n: string) => tag.match(new RegExp(`\\b${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'))?.slice(1).find((v) => v !== undefined);
    const k = (attr('property') ?? attr('name'))?.toLowerCase(), v = attr('content');
    if (k && v && !metas.has(k)) metas.set(k, unescape(v));
  }
  let image: string | undefined, title: string | undefined;
  for (const [, json] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const root = JSON.parse(json);
      const nodes = [root, ...(Array.isArray(root) ? root : []), ...(Array.isArray(root?.['@graph']) ? root['@graph'] : [])];
      const p = nodes.find((n) => [n?.['@type']].flat().some((t) => t === 'Product' || t === 'ProductGroup'));
      const img = [p?.image ?? p?.hasVariant?.[0]?.image].flat()[0];
      image ??= typeof img === 'string' ? img : (img?.contentUrl ?? img?.url);
      title ??= typeof p?.name === 'string' ? p.name : undefined;
    } catch { /* broken JSON-LD is common, the meta tags still help */ }
  }
  image ??= metas.get('og:image:secure_url') ?? metas.get('og:image') ?? metas.get('twitter:image');
  title ??= metas.get('og:title') ?? html.match(/<title[^>]*>([^<]*)/i)?.[1]?.trim();
  let url: URL | undefined;
  try { url = image ? new URL(image, base) : undefined; } catch { /* unusable address */ }
  return { image: url, title: title && unescape(title).slice(0, 200) };
}

export async function fetchImage(link: string): Promise<{ image: Buffer; title?: string }> {
  const MAX = 20 * 2 ** 20;
  const first = await get(link, 'text/html,image/*;q=0.9,*/*;q=0.5', MAX);
  if (first.type.startsWith('image/')) return { image: first.body };
  const { image, title } = productFrom(first.body.toString('utf8'), first.url);
  if (!image) throw new FetchError('Auf der Seite ist kein Produktbild zu finden.');
  const pic = await get(image.href, 'image/webp,image/jpeg,image/png,image/*;q=0.8', MAX);
  if (!pic.type.startsWith('image/')) throw new FetchError('Das Produktbild lässt sich nicht laden.');
  return { image: pic.body, title };
}
