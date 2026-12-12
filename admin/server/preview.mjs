import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { basePath, root } from '../../tools/config.mjs';
import { generatePublic } from '../../tools/build/public-data.mjs';

let child;
let starting;
const url = 'http://localhost:3001' + basePath() + '/';
const probe = 'http://127.0.0.1:3001' + basePath() + '/data/albums.json';

export function previewWebsite() {
  if (starting) return starting;
  starting = start().finally(() => { starting = undefined; });
  return starting;
}

async function online() {
  try {
    const response = await fetch(probe, { signal: AbortSignal.timeout(1000) });
    return response.ok && response.headers.get('content-type')?.includes('application/json');
  } catch {
    return false;
  }
}

async function start() {
  await generatePublic();
  if (await online()) return { url };
  if (!child) {
    child = spawn(process.execPath, [join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), 'dev',
      '--hostname', '127.0.0.1', '--port', '3001'], { cwd: join(root, 'web'), stdio: 'inherit', windowsHide: true });
    child.on('error', () => { child = undefined; });
    child.on('exit', () => { child = undefined; });
  }
  for (let i = 0; i < 30 && child; i++) {
    await new Promise(resolve => setTimeout(resolve, 300));
    if (await online()) return { url };
  }
  throw new Error('網頁預覽未能啓動，請檢查管理終端的輸出和端口 3001');
}

export function stopPreview() { child?.kill(); }
