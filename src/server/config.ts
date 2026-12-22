import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const env = process.env;
// ONNX Runtime ships with usage telemetry to Microsoft. Must be set here, on the main thread:
// native code does not see variables a worker sets.
env.ORT_DISABLE_TELEMETRY = '1';
/** Reads NAME or the file named by NAME_FILE (Podman secrets). */
const secret = (name: string) => env[name] || (env[`${name}_FILE`] ? readFileSync(env[`${name}_FILE`]!, 'utf8').trim() : undefined);

export const config = {
  host: env.SK_HOST ?? '127.0.0.1',
  port: Number(env.SK_PORT ?? 4180),
  dataDir: resolve(env.SK_DATA ?? 'data'),
  modelDir: resolve(env.SK_MODELS ?? 'models'),
  webDir: resolve(env.SK_WEB ?? 'dist'),
  revision: env.SK_REVISION ?? 'dev',
  user: env.SK_USER ?? 'admin',
  password: secret('SK_PASSWORD'),
  /** Threads for the local models. Leave some for everything else on the host. */
  threads: Number(env.SK_THREADS ?? 4),
  ai: {
    key: secret('SK_AI_KEY'),
    /** Google's request format. Works with OpenCode Console and, with another base, with Google directly. */
    base: env.SK_AI_BASE ?? 'https://opencode.ai/inference/google/v1beta',
    visionModel: env.SK_AI_VISION_MODEL ?? 'gemini-3.8-flash',
    imageModel: env.SK_AI_IMAGE_MODEL ?? 'gemini-nano-banana-3',
  },
};
