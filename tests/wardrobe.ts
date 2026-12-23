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

/** A fictional woman's wardrobe with dresses and skirts. */
export const hers: Piece[] = [
  p('h-t-weiss', 'tshirt', S.weiß), p('h-t-streifen', 'longsleeve', S.navy, { pattern: 'gestreift' }), p('h-top-schwarz', 'traegertop', S.schwarz), p('h-bluse-weiss', 'bluse', S.weiß), p('h-bluse-blau', 'bluse', S.hellblau),
  p('h-pulli-beige', 'pullover', S.beige, { material: 'Strick' }), p('h-cardigan-grau', 'cardigan', S.grau, { material: 'Wolle' }), p('h-hoodie', 'hoodie', '#a9acb0'),
  p('h-blazer-navy', 'blazer', S.navy, { material: 'Wolle' }), p('h-jeansjacke', 'jeansjacke', '#5d7da3', denim), p('h-mantel', 'mantel', S.beige, { material: 'Wolle' }), p('h-winterjacke', 'winterjacke', S.schwarz, { material: 'Synthetik' }),
  p('h-kleid-schwarz', 'kleid', S.schwarz, { formality: 3.8 }), p('h-kleid-blumen', 'kleid', S.navy, { pattern: 'gemustert' }), p('h-jumpsuit', 'jumpsuit', S.oliv), p('h-bikini', 'badeanzug', S.weinrot, { material: 'Synthetik' }),
  p('h-jeans', 'jeans', '#26324a', denim), p('h-stoffhose', 'stoffhose', S.schwarz), p('h-rock-schwarz', 'rock', S.schwarz), p('h-rock-jeans', 'rock', '#5a7ba6', denim), p('h-leggings', 'leggings', S.schwarz, { material: 'Synthetik' }), p('h-shorts', 'shorts', S.beige),
  p('h-sneaker', 'sneaker', S.weiß, { material: 'Leder' }), p('h-pumps', 'pumps', S.schwarz, { material: 'Leder' }), p('h-ballerinas', 'ballerinas', S.beige, { material: 'Leder' }), p('h-stiefel', 'stiefel', S.braun, { material: 'Leder' }), p('h-sandalen', 'sandalen', S.braun, { material: 'Leder' }), p('h-laufschuhe', 'laufschuhe', S.weiß),
];
