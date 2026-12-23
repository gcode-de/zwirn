// Downloads the two local models, pinned to a revision and checked by hash.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.ZWIRN_MODELS ?? 'models';
const MODELS = [
  { // MIT, github.com/ZhengPeng7/BiRefNet
    file: 'birefnet-512-fp16.onnx', sha256: '1b254749feb1edf83667a4c9da710cc1962a1980b8d0b2f4432100278c9ac0af',
    url: 'https://huggingface.co/onnx-community/BiRefNet_512x512-ONNX/resolve/b0b30aff33d009f6bcd7dacdc3cdcf2f8f42175b/onnx/model_fp16.onnx',
  },
  { // Apache-2.0, github.com/marqo-ai/marqo-FashionCLIP
    file: 'fashion-siglip-vision-int8.onnx', sha256: 'f1009cfce0eedd409f601e8351eedab72e8529641105eee6517821a9a634a2f4',
    url: 'https://huggingface.co/Marqo/marqo-fashionSigLIP/resolve/c56244cc94f92419e8369fa71efdaf403b124ce8/onnx/vision_model_quantized.onnx',
  },
];
const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex');

mkdirSync(dir, { recursive: true });
for (const m of MODELS) {
  const path = join(dir, m.file);
  if (existsSync(path) && hash(readFileSync(path)) === m.sha256) { console.log(`${m.file} ist da`); continue; }
  console.log(`${m.file} wird geladen`);
  const res = await fetch(m.url);
  if (!res.ok) throw new Error(`${m.file}: HTTP ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  if (hash(data) !== m.sha256) throw new Error(`${m.file}: Prüfsumme stimmt nicht`);
  writeFileSync(`${path}.part`, data);
  renameSync(`${path}.part`, path);
}
