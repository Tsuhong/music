import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = dirname(dirname(fileURLToPath(import.meta.url)));
export const config = JSON.parse(readFileSync(join(root, 'config', 'music.json'), 'utf8'));
try {
  process.loadEnvFile(join(root, '.env'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

export function basePath() {
  const path = process.env.MUSIC_BASE_PATH ?? config.basePath;
  if (typeof path !== 'string' || !/^(?:\/[a-zA-Z0-9_-]+)*$/.test(path)) throw new Error('MUSIC_BASE_PATH 必须为空或为 /项目名');
  return path;
}
