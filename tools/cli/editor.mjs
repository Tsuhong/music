import { spawnSync } from 'node:child_process';

export function openEditor(path) {
  const command = process.env.MUSIC_EDITOR || process.env.VISUAL || process.env.EDITOR ||
    (process.platform === 'win32' ? 'notepad.exe' : 'vi');
  const args = JSON.parse(process.env.MUSIC_EDITOR_ARGS ?? '[]');
  if (!Array.isArray(args) || args.some(arg => typeof arg !== 'string')) {
    throw new Error('MUSIC_EDITOR_ARGS 須為 JSON 字串陣列');
  }
  const result = spawnSync(command, [...args, path], { stdio: 'inherit' });
  return result.status === 0;
}
