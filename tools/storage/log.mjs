import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../config.mjs';

const dir = join(root, 'local', 'logs');
const file = join(dir, 'music.jsonl');

export function log(action, status, message) {
  try {
    mkdirSync(dir, { recursive: true });
    appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), action, status, message }) + '\n');
  } catch (error) {
    process.stderr.write('日志写入失败: ' + error.code + '\n');
  }
}

export function logs() {
  try {
    return readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).slice(-100).reverse().map(line => JSON.parse(line));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}
