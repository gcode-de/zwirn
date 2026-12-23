// Regenerates src/server/labels.json. Only needed when types or prompts change.
// Needs the text half of FashionSigLIP in models/ and the tokenizer package:
//   fashion-siglip-text.onnx, fashion-siglip-tokenizer.json, fashion-siglip-tokenizer-config.json
import { readFileSync, writeFileSync } from 'node:fs';
import * as ort from 'onnxruntime-node';
// @ts-ignore dev-only, install with `pnpm add -D @huggingface/tokenizers`
import { Tokenizer } from '@huggingface/tokenizers';
import type { Pattern, TypeId } from '../src/style/catalog.ts';

const TYPE_PROMPTS: Record<TypeId, string[]> = {
  tshirt: ['a short sleeve crew neck t-shirt', 'a graphic print t-shirt', 'a plain tee'],
  longsleeve: ['a long sleeve t-shirt', 'a thin long sleeve jersey top'],
  polo: ['a polo shirt with collar and short button placket'],
  tanktop: ['a sleeveless tank top', 'a sleeveless undershirt'],
  hemd: ['a long sleeve button-down shirt', 'a dress shirt with collar', 'a flannel checked shirt'],
  kurzarmhemd: ['a short sleeve button-up shirt with collar', 'a short sleeve linen shirt with buttons'],
  bluse: ['a womens blouse', 'a chiffon blouse', 'a womens button-up blouse', 'a tunic top'],
  traegertop: ['a womens camisole top with thin straps', 'a sleeveless womens top', 'a cropped top'],
  hoodie: ['a hooded sweatshirt', 'a zip-up hoodie'],
  sweatshirt: ['a crew neck sweatshirt'],
  pullover: ['a knitted sweater', 'a wool jumper', 'a turtleneck sweater'],
  cardigan: ['a knitted cardigan with buttons'],
  overshirt: ['a heavy cotton overshirt jacket with chest pockets', 'a corduroy shirt jacket'],
  jeansjacke: ['a denim jacket', 'a blue jean trucker jacket'],
  sakko: ['a mens blazer', 'a suit jacket with lapels', 'a sport coat'],
  blazer: ['a womens blazer', 'a tailored womens suit jacket'],
  fleecejacke: ['a fleece jacket with zipper', 'a zip-up polar fleece'],
  lederjacke: ['a leather biker jacket', 'a leather jacket'],
  bomberjacke: ['a bomber jacket with ribbed cuffs'],
  uebergangsjacke: ['a light zip jacket', 'a harrington jacket'],
  regenjacke: ['a waterproof rain jacket with hood', 'a windbreaker'],
  steppweste: ['a quilted puffer vest', 'a sleeveless body warmer'],
  winterjacke: ['a padded winter puffer jacket', 'a warm winter parka with hood'],
  mantel: ['a long wool overcoat', 'a trench coat'],
  kleid: ['a womens dress', 'a summer dress', 'a long maxi dress', 'an evening dress', 'a knitted sweater dress'],
  jumpsuit: ['a womens jumpsuit', 'a playsuit romper'],
  badeanzug: ['a womens swimsuit', 'a bikini'],
  jeans: ['blue denim jeans', 'black denim jeans'],
  chino: ['cotton chino trousers', 'casual khaki pants'],
  stoffhose: ['formal suit trousers', 'dress pants'],
  rock: ['a womens skirt', 'a pleated midi skirt', 'a denim mini skirt'],
  leggings: ['a pair of leggings', 'womens yoga tights'],
  jogginghose: ['jogging sweatpants with elastic cuffs', 'track pants'],
  shorts: ['cotton bermuda shorts', 'chino shorts'],
  jeansshorts: ['denim shorts'],
  sportshorts: ['athletic sports shorts'],
  badehose: ['swim trunks'],
  sneaker: ['casual leather sneakers', 'canvas sneakers', 'low top trainers'],
  laufschuhe: ['running shoes with thick sole'],
  schnuerschuhe: ['leather derby dress shoes', 'oxford lace-up shoes'],
  loafer: ['leather loafers', 'moccasin slip-on shoes'],
  pumps: ['high heel pumps', 'stiletto heels', 'womens block heel shoes'],
  ballerinas: ['ballet flats', 'womens flat ballerina shoes'],
  stiefel: ['knee high leather boots', 'tall womens boots'],
  boots: ['leather ankle boots', 'chelsea boots'],
  wanderschuhe: ['hiking boots', 'trekking shoes'],
  sandalen: ['sandals', 'flip flops', 'slides'],
  sonnenbrille: ['a pair of sunglasses'],
  cap: ['a baseball cap'],
  hut: ['a straw fedora hat', 'a panama hat with brim'],
  muetze: ['a knitted beanie hat'],
  schal: ['a scarf'],
  guertel: ['a leather belt'],
  handschuhe: ['a pair of leather gloves', 'a pair of knitted gloves'],
  tasche: ['a leather briefcase bag', 'a small crossbody bag', 'a backpack'],
};
const PATTERN_PROMPTS: Record<Pattern, string[]> = {
  uni: ['a plain solid color garment', 'a garment in one color without pattern'],
  gestreift: ['a striped garment', 'a garment with stripes'],
  kariert: ['a checked plaid garment', 'a tartan checkered garment'],
  print: ['a garment with a printed graphic on the chest', 'a garment with a logo or text print'],
  gemustert: ['a garment with an all-over floral pattern', 'a camouflage patterned garment', 'a garment with small dots pattern'],
  meliert: ['a heathered melange grey garment'],
};
const MATERIAL_PROMPTS: Record<string, string[]> = {
  Baumwolle: ['cotton jersey fabric', 'cotton twill fabric'], Denim: ['denim fabric'], Leinen: ['linen fabric'], Wolle: ['wool fabric', 'tweed fabric'],
  Strick: ['chunky knit fabric', 'fine knit fabric'], Leder: ['smooth leather'], Wildleder: ['suede leather'], Canvas: ['canvas fabric'],
  Synthetik: ['shiny nylon fabric', 'technical polyester sportswear fabric'], Cord: ['corduroy fabric'], Fleece: ['fleece fabric'],
};

const dir = process.env.ZWIRN_MODELS ?? 'models';
const json = (f: string) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
const tokenizer = new Tokenizer(json('fashion-siglip-tokenizer.json'), json('fashion-siglip-tokenizer-config.json'));
const session = await ort.InferenceSession.create(`${dir}/fashion-siglip-text.onnx`);

async function embed(text: string): Promise<string> {
  const ids: number[] = tokenizer.encode(text.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '')).ids.slice(0, 64);
  while (ids.length < 64) ids.push(1);
  const { text_embeds } = await session.run({ input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, 64]) });
  const v = text_embeds.data as Float32Array;
  const max = Math.max(...v.map(Math.abs));
  return Buffer.from(Int8Array.from(v, (x) => Math.round((x / max) * 127)).buffer).toString('base64');
}
async function group(prompts: Record<string, string[]>) {
  const out: [string, string][] = [];
  for (const [id, list] of Object.entries(prompts)) for (const p of list) out.push([id, await embed(`a photo of ${p}`)]);
  return out;
}
writeFileSync('src/server/labels.json', JSON.stringify({ type: await group(TYPE_PROMPTS), pattern: await group(PATTERN_PROMPTS), material: await group(MATERIAL_PROMPTS) }));
