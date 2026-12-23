// Plain shapes for pieces without a photo: ideas to buy, and slots that are still empty.
import { TYPES, type TypeId } from '../style/catalog.ts';
import { lch } from '../style/color.ts';

const SHAPES = {
  tee: 'M34 14 C40 22 60 22 66 14 L78 18 L94 38 L80 48 L75 42 L75 92 L25 92 L25 42 L20 48 L6 38 L22 18 Z',
  long: 'M35 12 C41 19 59 19 65 12 L77 17 L86 40 L96 84 L83 87 L75 52 L75 92 L25 92 L25 52 L17 87 L4 84 L14 40 L23 17 Z',
  shirt: 'M36 10 L50 20 L64 10 L77 16 L86 40 L96 84 L83 87 L75 52 L75 94 L25 94 L25 52 L17 87 L4 84 L14 40 L23 16 Z M50 20 L50 94 M36 10 L42 26 L50 20 L58 26 L64 10',
  jacket: 'M37 9 L50 14 L63 9 L79 16 L88 40 L97 86 L83 89 L77 54 L77 94 L23 94 L23 54 L17 89 L3 86 L12 40 L21 16 Z M50 14 L50 94 M37 9 L40 34 L50 48 L60 34 L63 9 M31 66 L42 66 M58 66 L69 66',
  coat: 'M39 5 L50 9 L61 5 L75 11 L83 34 L90 74 L79 76 L74 48 L77 97 L23 97 L26 48 L21 76 L10 74 L17 34 L25 11 Z M50 9 L50 97 M39 5 L42 28 L50 40 L58 28 L61 5',
  vest: 'M36 9 L50 14 L64 9 L74 14 L72 40 L78 50 L78 94 L22 94 L22 50 L28 40 L26 14 Z M50 14 L50 94',
  trousers: 'M30 4 L70 4 L76 97 L56 97 L50 32 L44 97 L24 97 Z M30 11 L70 11',
  shorts: 'M22 20 L78 20 L88 78 L56 80 L50 48 L44 80 L12 78 Z M21 29 L79 29',
  shoe: 'M8 40 C18 46 28 42 34 34 L62 52 C76 58 92 58 94 70 L94 76 L8 76 Z M8 68 L94 68',
  boot: 'M22 14 L52 14 L52 46 C66 54 92 54 92 74 L92 82 L22 82 Z M22 74 L92 74',
  sandal: 'M8 70 L92 70 L92 78 L8 78 Z M26 70 C30 44 58 44 66 70 M20 70 C14 56 16 46 24 44',
  glasses: 'M6 40 L42 40 C44 62 34 68 24 68 C12 68 6 58 6 40 Z M58 40 L94 40 C94 58 88 68 76 68 C66 68 56 62 58 40 Z M42 44 L58 44',
  cap: 'M16 62 C16 34 34 22 52 22 C72 22 82 40 82 60 L98 68 C84 74 40 72 16 62 Z',
  hat: 'M4 66 C20 56 24 58 28 56 C28 30 38 22 50 28 C62 22 72 30 72 56 C76 58 80 56 96 66 C80 80 20 80 4 66 Z M28 56 C40 64 60 64 72 56',
  bag: 'M10 36 L90 36 L94 88 L6 88 Z M34 36 C34 12 66 12 66 36 M10 50 L90 50',
  strip: 'M6 42 L94 42 L94 58 L6 58 Z M6 42 L22 42 L22 58 L6 58 Z',
};
const FOR: Partial<Record<TypeId, keyof typeof SHAPES>> = {
  tshirt: 'tee', polo: 'tee', tanktop: 'vest', kurzarmhemd: 'tee', hemd: 'shirt', steppweste: 'vest', mantel: 'coat',
  shorts: 'shorts', jeansshorts: 'shorts', sportshorts: 'shorts', badehose: 'shorts', boots: 'boot', wanderschuhe: 'boot', sandalen: 'sandal',
  cap: 'cap', muetze: 'cap', schal: 'strip', guertel: 'strip', hut: 'hat', tasche: 'bag', handschuhe: 'strip',
};
const BY_SLOT = { top: 'long', mid: 'long', jacket: 'jacket', coat: 'jacket', bottom: 'trousers', shoes: 'shoe', glasses: 'glasses', extra: 'cap' } as const;

export function Silhouette({ type, color }: { type: TypeId; color: string }) {
  const [body, ...seams] = SHAPES[FOR[type] ?? BY_SLOT[TYPES[type].slot]].split(/ (?=M)/);
  const line = lch(color).l < 0.4 ? 'rgb(255 255 255 / .35)' : 'rgb(20 32 26 / .3)';
  return (
    <svg className="silhouette" viewBox="0 0 100 100" aria-hidden="true">
      <path d={body} fill={color} stroke={line} strokeWidth="1.2" strokeLinejoin="round" />
      <path d={seams.join(' ')} fill="none" stroke={line} strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}
