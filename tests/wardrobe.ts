import type { Piece, TypeId } from '../src/style/catalog.ts';
import { SWATCHES } from '../src/style/color.ts';

const p = (id: string, type: TypeId, hex: string, x: Partial<Piece> = {}): Piece => ({ id, type, colors: [{ hex, share: 1 }], pattern: 'uni', fit: 'normal', material: 'Baumwolle', ...x });
const S = SWATCHES;
const denim = { material: 'Denim' };

/** A plausible, fictional man's wardrobe, casual to smart casual. */
export const wardrobe: Piece[] = [
  p('t-weiss', 'tshirt', S.weiß), p('t-navy', 'tshirt', S.navy), p('t-grau', 'tshirt', '#a9acb0'), p('t-schwarz', 'tshirt', S.schwarz), p('t-print', 'tshirt', S.weiß, { pattern: 'print' }), p('t-weinrot', 'tshirt', S.weinrot),
  p('polo-navy', 'polo', S.navy), p('hemd-hellblau', 'hemd', S.hellblau), p('hemd-karo', 'hemd', S.rot, { pattern: 'kariert' }),
  p('pulli-grau', 'pullover', S.grau, { material: 'Wolle' }), p('hoodie-oliv', 'hoodie', S.oliv),
  p('jeansjacke', 'jeansjacke', '#5d7da3', denim), p('sakko-navy', 'sakko', S.navy, { material: 'Wolle' }), p('winterjacke', 'winterjacke', S.schwarz, { material: 'Synthetik' }),
  p('jeans-dunkel', 'jeans', '#26324a', denim), p('jeans-hell', 'jeans', '#7f9dbf', denim), p('chino-beige', 'chino', S.beige), p('chino-navy', 'chino', S.navy), p('jogger', 'jogginghose', S.grau),
  p('shorts-beige', 'shorts', S.beige), p('shorts-navy', 'shorts', S.navy), p('badehose', 'badehose', S.blau, { material: 'Synthetik' }),
  p('sneaker-weiss', 'sneaker', S.weiß, { material: 'Leder' }), p('sneaker-schwarz', 'sneaker', S.schwarz), p('boots-braun', 'boots', S.braun, { material: 'Leder' }), p('derby-braun', 'schnuerschuhe', S.braun, { material: 'Leder' }), p('laufschuhe', 'laufschuhe', S.orange),
  p('brille', 'sonnenbrille', S.schwarz),
];
export const byId = (...ids: string[]) => ids.map((id) => {
  const f = wardrobe.find((x) => x.id === id);
  if (!f) throw new Error(`unknown ${id}`);
  return f;
});
