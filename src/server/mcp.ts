// A small MCP endpoint (Streamable HTTP, stateless), so that Claude, Codex or OpenCode can read
// and extend the wardrobe, for example with pictures prepared elsewhere.
import { patchAttrs, personal, toPiece, type Item, type Settings } from '../shared.ts';
import { MATERIALS, TYPE_IDS, TYPES } from '../style/catalog.ts';
import { colorName } from '../style/color.ts';
import { findGaps } from '../style/gaps.ts';
import { diverse, generate, learnTaste } from '../style/outfits.ts';
import { OCCASIONS, type OccasionId } from '../style/score.ts';
import { fetchImage } from './fetch-safe.ts';
import type { Store } from './store.ts';

export interface McpDeps {
  store: Store;
  userId: string;
  settings: Settings;
  ratings: { ids: string[]; value: 1 | -1 }[];
  saveOutfit: (name: string, ids: string[]) => void;
}

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
const obj = (properties: object, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
const str = (description: string) => ({ type: 'string', description });

const TOOLS = [
  { name: 'kleidung_auflisten', description: 'Listet den Kleiderschrank mit IDs und Eigenschaften.', annotations: { readOnlyHint: true }, inputSchema: obj({ typ: { type: 'string', enum: TYPE_IDS, description: 'Nur dieser Typ' } }) },
  { name: 'kleidung_hinzufuegen', description: 'Fügt ein Teil hinzu, per Bild-Link, Shop-Link oder Base64-Bild. Freistellen und Erkennen laufen danach automatisch, das Teil landet im Eingang zur Prüfung.', inputSchema: obj({ link: str('Link zu einem Bild oder einer Produktseite'), bild_base64: str('Bild als Base64, ohne data:-Präfix'), name: str('Name des Teils') }) },
  { name: 'kleidung_aendern', description: 'Ändert Eigenschaften eines Teils.', inputSchema: obj({ id: str('ID des Teils'), eigenschaften: { type: 'object', description: `Felder: type (${TYPE_IDS.join('|')}), name, colors [{hex, share}], pattern, material (${MATERIALS.join('|')}), fit, formality 1-5, warmth 0-10, brand, size, price, note, favorite, rain, trail (Schuhe taugen zum Wandern), active (nur für Sport, Wandern und Zuhause)` } }, ['id', 'eigenschaften']) },
  { name: 'bild_ersetzen', description: 'Ersetzt das Bild eines Teils durch ein besseres, zum Beispiel eine erzeugte Frontalansicht. Transparente Bilder bleiben wie sie sind, andere werden freigestellt. Das Originalfoto bleibt erhalten.', inputSchema: obj({ id: str('ID des Teils'), link: str('Link zum Bild'), bild_base64: str('Bild als Base64') }, ['id']) },
  { name: 'outfits_vorschlagen', description: 'Schlägt die besten Outfits für Anlass und Wetter vor.', annotations: { readOnlyHint: true }, inputSchema: obj({ anlass: { type: 'string', enum: Object.keys(OCCASIONS) }, t_min: { type: 'number' }, t_max: { type: 'number' }, regen: { type: 'boolean' }, mit: { type: 'array', items: { type: 'string' }, description: 'IDs, die dabei sein müssen' }, anzahl: { type: 'integer', minimum: 1, maximum: 10 } }) },
  { name: 'outfit_speichern', description: 'Speichert ein Outfit.', inputSchema: obj({ name: str('Name'), ids: { type: 'array', items: { type: 'string' } } }, ['name', 'ids']) },
  { name: 'luecken_finden', description: 'Nennt fehlende Teile, die die meisten neuen Outfits ermöglichen.', annotations: { readOnlyHint: true }, inputSchema: obj({}) },
];

const line = (i: Item) => ({ id: i.id, name: i.attrs.name, typ: TYPES[i.attrs.type].label, farben: i.attrs.colors.map((c) => colorName(c.hex)), muster: i.attrs.pattern, material: i.attrs.material, status: i.status, ...(i.attrs.brand && { marke: i.attrs.brand }) });

class ToolError extends Error {}

async function picture(a: Record<string, unknown>) {
  if (typeof a.link === 'string') return fetchImage(a.link);
  if (typeof a.bild_base64 === 'string') return { image: Buffer.from(a.bild_base64.replace(/^data:[^,]*,/, ''), 'base64'), title: undefined };
  throw new ToolError('Gib link oder bild_base64 an.');
}

async function run(name: string, a: Record<string, unknown>, d: McpDeps): Promise<unknown> {
  const items = () => d.store.list(d.userId);
  const wardrobe = () => items().filter((i) => i.status === 'active').map(toPiece);
  const base = personal(d.settings, learnTaste(d.ratings));
  const need = (id: unknown) => { const i = typeof id === 'string' && d.store.get(d.userId, id); if (!i) throw new ToolError('Kein Teil mit dieser ID.'); return i; };
  switch (name) {
    case 'kleidung_auflisten': return items().filter((i) => i.status !== 'archived' && (!a.typ || i.attrs.type === a.typ)).map(line);
    case 'kleidung_hinzufuegen': {
      const { image, title } = await picture(a);
      return line(await d.store.add(d.userId, image, typeof a.name === 'string' ? a.name : title));
    }
    case 'kleidung_aendern': {
      const i = need(a.id);
      patchAttrs(i.attrs, a.eigenschaften);
      return line(d.store.update(d.userId, i.id, { attrs: a.eigenschaften })!);
    }
    case 'bild_ersetzen': {
      const i = need(a.id);
      const done = await d.store.replaceImage(d.userId, i.id, (await picture(a)).image);
      if (!done) throw new ToolError('Das Teil wird gerade noch verarbeitet. Versuch es gleich noch einmal.');
      return line(done);
    }
    case 'outfits_vorschlagen': {
      const num = (v: unknown) => (typeof v === 'number' ? v : undefined);
      const ctx = { ...base, occasion: (Object.hasOwn(OCCASIONS, String(a.anlass)) ? a.anlass : 'alltag') as OccasionId, tMin: num(a.t_min), tMax: num(a.t_max), rain: a.regen === true };
      const names = new Map(items().map((i) => [i.id, i.attrs.name]));
      return diverse(generate(wardrobe(), { ctx, fixed: Array.isArray(a.mit) ? a.mit.map(String) : [] }), Math.min(10, num(a.anzahl) ?? 3))
        .map((o) => ({ punkte: o.score, teile: o.pieces.map((p) => ({ id: p.id, name: names.get(p.id) })), warum: o.reasons.slice(0, 4).map((r) => (r.good ? '' : 'Achtung: ') + r.text) }));
    }
    case 'outfit_speichern': {
      const ids = (Array.isArray(a.ids) ? a.ids : []).map((id) => need(id).id);
      if (ids.length < 2) throw new ToolError('Ein Outfit braucht mindestens zwei Teile.');
      d.saveOutfit(String(a.name).slice(0, 80) || 'Outfit', ids);
      return 'Gespeichert.';
    }
    case 'luecken_finden': return findGaps(wardrobe(), base, 6).map((g) => ({ teil: g.name, neue_outfits: g.newOutfits, hilft_bei: g.helps.map((h) => h.situation.label) }));
    default: throw new ToolError(`Unbekanntes Werkzeug: ${name}`);
  }
}

interface Rpc { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> }

/** Answers one JSON-RPC message. `undefined` means: notification, nothing to say. */
export async function handleMcp(msg: Rpc, deps: McpDeps, isUserError: (e: unknown) => boolean): Promise<object | undefined> {
  if (msg?.jsonrpc !== '2.0' || typeof msg.method !== 'string') return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  if (msg.id === undefined) return undefined;
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id: msg.id, result });
  switch (msg.method) {
    case 'initialize': {
      const wanted = String(msg.params?.protocolVersion);
      return ok({
        protocolVersion: VERSIONS.includes(wanted) ? wanted : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: 'zwirn', version: '0.1.0' },
        instructions: 'Kleiderschrank des Nutzers. IDs kommen aus kleidung_auflisten. Neue Teile landen im Eingang und werden dort vom Nutzer bestätigt.',
      });
    }
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: TOOLS });
    case 'tools/call': {
      try {
        const result = await run(String(msg.params?.name), (msg.params?.arguments ?? {}) as Record<string, unknown>, deps);
        return ok({ content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result) }] });
      } catch (e) {
        if (!(e instanceof ToolError) && !isUserError(e)) throw e;
        return ok({ content: [{ type: 'text', text: (e as Error).message }], isError: true });
      }
    }
    default: return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } };
  }
}
