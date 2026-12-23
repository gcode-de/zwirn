// Optional cloud help through one key: finer attributes, and a clean front view from a crooked photo.
// Talks Google's generateContent format, which OpenCode Console and Google itself both accept.
import sharp from 'sharp';
import { FITS, isTypeId, MATERIALS, PATTERNS, TYPE_IDS, TYPES, type Fit, type ItemColor, type Pattern, type TypeId } from '../style/catalog.ts';
import { isHex } from '../style/color.ts';
import { config } from './config.ts';

/** Message is safe to show to the user. */
export class AiError extends Error {
  /** Every further request would fail the same way */
  fatal = false;
}
const fatal = (text: string) => Object.assign(new AiError(text), { fatal: true });
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
interface Reply { candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean; inlineData?: { mimeType: string; data: string } }[] } }[]; promptFeedback?: { blockReason?: string } }

async function call(key: string, model: string, parts: Part[], generationConfig: object, timeout: number, tries = 3): Promise<Reply> {
  const direct = config.ai.base.includes('googleapis.com');
  let res: Response;
  try {
    res = await fetch(`${config.ai.base}/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(direct ? { 'x-goog-api-key': key } : { authorization: `Bearer ${key}` }) },
      body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig }),
      signal: AbortSignal.timeout(timeout),
    });
  } catch (e) {
    throw new AiError((e as Error).name === 'TimeoutError' ? 'Die KI hat zu lange gebraucht. Versuch es noch einmal.' : 'Die KI ist gerade nicht erreichbar.');
  }
  if (res.ok) return res.json() as Promise<Reply>;
  const body = (await res.text()).slice(0, 500);
  console.error(`AI ${model} HTTP ${res.status}: ${body}`);
  if (res.status === 400) throw Object.assign(new AiError('Die KI hat die Anfrage nicht verstanden.'), { status: 400 });
  // The key is fine, but the model is switched off in the workspace
  if (res.status === 403 || (res.status === 401 && /model/i.test(body))) throw fatal(`Dein KI-Schlüssel darf „${model}“ nicht nutzen. ${direct ? 'Prüf die Freigaben des Schlüssels.' : 'Schalte das Modell in der OpenCode Console unter API › Models frei.'}`);
  if (res.status === 401) throw fatal('Der KI-Schlüssel wurde abgelehnt. Prüf ihn in den Einstellungen.');
  if (res.status === 402) throw fatal('Dein KI-Guthaben ist aufgebraucht.');
  // Many pictures at once run into limits, a short break is usually enough
  if ((res.status === 429 || res.status === 503) && tries > 1) {
    await sleep(Math.min(60, Number(res.headers.get('retry-after')) || config.ai.pause * (4 - tries)) * 1000);
    return call(key, model, parts, generationConfig, timeout, tries - 1);
  }
  if (res.status === 429) throw new AiError('Zu viele KI-Anfragen auf einmal. Warte kurz und versuch es noch einmal.');
  throw new AiError(`Die KI antwortet mit Fehler ${res.status}.`);
}

const jpeg = async (img: Buffer, max: number): Promise<Part> => ({
  inlineData: { mimeType: 'image/jpeg', data: (await sharp(img).rotate().resize(max, max, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality: 85 }).toBuffer()).toString('base64') },
});

export interface Described {
  type: TypeId; name: string; brand: string; colors: ItemColor[]; pattern: Pattern; material: string; fit: Fit; formality: number;
}

const describePrompt = (among: TypeId[]) => `Du katalogisierst Kleidung für einen digitalen Kleiderschrank. Beschreibe genau das eine Kleidungsstück, das im Mittelpunkt des Fotos steht.
- type: der passendste Typ. Bedeutung: ${among.map((id) => `${id}=${TYPES[id].label}`).join(', ')}.
- name: kurzer deutscher Name mit Farbe, zum Beispiel "Navyfarbenes Leinenhemd". Höchstens 40 Zeichen, keine Werbesprache.
- brand: Marke nur, wenn sie lesbar oder am Logo eindeutig ist, sonst leer.
- colors: ein bis drei Hauptfarben als Hex-Wert mit Flächenanteil. Gib die echte Stofffarbe bei neutralem Tageslicht an, rechne Schatten, Farbstich und Untergrund heraus. Größte Fläche zuerst.
- pattern: uni, wenn höchstens ein kleines Logo zu sehen ist. print bei großem Aufdruck. meliert bei Melange.
- material: Merino oder Funktionsstoff nur, wenn Glanz, Struktur, Etikett oder Marke dafür sprechen (etwa Icebreaker, Smartwool, Odlo).
- formality: 1 = Sport und Sofa, 2 = Freizeit, 3 = Smart Casual, 4 = Büro mit Sakko, 5 = Anzug. Eine Nachkommastelle ist erlaubt.`;

export async function describe(key: string, photo: Buffer, hint?: string, among: TypeId[] = TYPE_IDS): Promise<Described> {
  const schema = {
    type: 'OBJECT',
    properties: {
      type: { type: 'STRING', enum: among }, name: { type: 'STRING' }, brand: { type: 'STRING' },
      colors: { type: 'ARRAY', items: { type: 'OBJECT', properties: { hex: { type: 'STRING' }, share: { type: 'NUMBER' } }, required: ['hex', 'share'] } },
      pattern: { type: 'STRING', enum: Object.keys(PATTERNS) }, material: { type: 'STRING', enum: [...MATERIALS] },
      fit: { type: 'STRING', enum: Object.keys(FITS) }, formality: { type: 'NUMBER' },
    },
    required: ['type', 'name', 'brand', 'colors', 'pattern', 'material', 'fit', 'formality'],
  };
  const task = describePrompt(among);
  const text = hint ? `${task}\nTitel aus dem Shop, nur als Hinweis auf Marke und Material: ${JSON.stringify(hint.slice(0, 200))}` : task;
  const r = await call(key, config.ai.visionModel, [await jpeg(photo, 1024), { text }], { responseMimeType: 'application/json', responseSchema: schema }, 60e3);
  const raw = r.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? '').join('') ?? '';
  let d: Record<string, unknown>;
  try {
    d = JSON.parse(raw.replace(/^```(?:json)?|```$/g, ''));
  } catch {
    throw new AiError('Die KI hat keine brauchbare Beschreibung geliefert.');
  }
  if (!isTypeId(d.type)) throw new AiError('Die KI hat das Teil nicht erkannt.');
  const colors = (Array.isArray(d.colors) ? d.colors : []).filter((c) => isHex(c?.hex)).slice(0, 3).map((c) => ({ hex: String(c.hex).toLowerCase(), share: Math.min(1, Math.max(0, Number(c.share) || 0)) }));
  return {
    type: d.type, name: String(d.name ?? '').slice(0, 60), brand: String(d.brand ?? '').slice(0, 40), colors,
    pattern: Object.hasOwn(PATTERNS, String(d.pattern)) ? (d.pattern as Pattern) : 'uni',
    material: (MATERIALS as readonly string[]).includes(String(d.material)) ? String(d.material) : 'Mischgewebe',
    fit: Object.hasOwn(FITS, String(d.fit)) ? (d.fit as Fit) : 'normal',
    formality: Math.round(Math.min(5, Math.max(1, Number(d.formality) || TYPES[d.type].formality)) * 10) / 10,
  };
}

/** What is known about the piece besides its photo. */
export interface About { type: TypeId; name: string; brand?: string; blurred?: boolean }

function studioPrompt({ type, name, brand, blurred }: About): string {
  const { slot } = TYPES[type];
  const view = slot === 'shoes' ? 'Zeige das Paar nebeneinander, leicht schräg von vorn oben, beide Schuhe vollständig.'
    : slot === 'glasses' ? 'Zeige die Brille aufgeklappt, exakt von vorn.'
    : type === 'rock' ? 'Zeige den Rock exakt von vorn, senkrecht hängend, Bund oben, vollständig bis zum Saum.'
    : slot === 'dress' ? 'Zeige das Teil exakt von vorn, aufrecht und symmetrisch, wie auf einer unsichtbaren Puppe, vollständig vom Ausschnitt bis zum Saum.'
    : slot === 'bottom' ? 'Zeige die Hose exakt von vorn, senkrecht hängend, Bund oben, beide Beine gerade und vollständig bis zum Saum.'
    : slot === 'extra' ? 'Zeige das Teil exakt von vorn.'
    : 'Zeige das Teil exakt von vorn, aufrecht und symmetrisch, wie auf einer unsichtbaren Puppe. Ärmel hängen locker neben dem Körper.';
  const known = JSON.stringify([name, brand].filter(Boolean).join(', ').slice(0, 140));
  return `Mach aus diesem Foto ein sauberes Produktfoto genau dieses Kleidungsstücks (${TYPES[type].label}). ${view}
Im Katalog heißt es ${known}. Zeig nur dieses eine Teil, auch wenn mehr zu sehen ist.${blurred ? '\nDas Foto ist klein und unscharf. Gib Stoff, Nähte und Kanten scharf und natürlich wieder. Wo etwas nicht zu erkennen ist, bleib schlicht.' : ''}
Behalte alles, was das Teil ausmacht: exakte Farbe, Waschung, Stoffstruktur, Muster, Aufdruck, Logo, Nähte, Knöpfe, Taschen, Kragen und Länge. Erfinde keine Details dazu und lass keine weg. Glätte nur Falten vom Liegen.
Weiches, gleichmäßiges Studiolicht ohne harte Schatten. Kein Mensch, kein Bügel, kein Hintergrund, kein Text, kein Schatten auf dem Boden. Das Teil füllt das Bild fast aus und ist nirgends angeschnitten.`;
}

/** Returns an image, transparent if the model can do that. The caller checks. */
export async function frontView(key: string, photo: Buffer, about: About): Promise<Buffer> {
  const slot = TYPES[about.type].slot;
  const aspectRatio = slot === 'bottom' || slot === 'dress' ? '2:3' : slot === 'shoes' || slot === 'glasses' ? '4:3' : '4:5';
  const parts = [await jpeg(photo, 1536), { text: studioPrompt(about) }];
  const image = { aspectRatio, imageSize: '1K' };
  let r: Reply;
  try {
    r = await call(key, config.ai.imageModel, parts, { responseModalities: ['IMAGE'], imageConfig: { ...image, background: 'TRANSPARENT', imageOutputOptions: { mimeType: 'image/png' } } }, 240e3);
  } catch (e) {
    // Older image models do not know transparency; white works with the local cut-out
    if ((e as { status?: number }).status !== 400) throw e;
    r = await call(key, config.ai.imageModel, [parts[0], { text: `${studioPrompt(about)}\nHintergrund: reines Weiß.` }], { responseModalities: ['IMAGE'], imageConfig: image }, 240e3);
  }
  const out = r.candidates?.[0]?.content?.parts?.findLast((p) => p.inlineData && !p.thought)?.inlineData;
  if (!out) throw new AiError(r.promptFeedback?.blockReason ? 'Die KI wollte dieses Foto nicht bearbeiten.' : 'Die KI hat kein Bild geliefert. Versuch es noch einmal.');
  return Buffer.from(out.data, 'base64');
}
