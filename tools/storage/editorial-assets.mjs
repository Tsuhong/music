import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { managedImage } from '../../shared/utils/editorial.mjs';
import { markdownImages } from '../../shared/utils/markdown.mjs';

export const imageName = /^[a-f0-9]{64}\.webp$/;
export const imageRef = bytes => '/covers/editorial/' + createHash('sha256').update(bytes).digest('hex') + '.webp';
export const editorialCoverDir = workspace => join(workspace, 'data', 'covers', 'editorial');

export function assetRefs(db, strict = true) {
  const markdown = [
    ...(db['editorial/reviews'] ?? []).map(row => row.bodyMarkdown),
    ...(db['editorial/quarters'] ?? []).map(row => row.introduction),
    ...(db['editorial/quarters'] ?? []).flatMap(row => (row.groups ?? []).map(group => group.recommendationMarkdown)),
    ...(db['editorial/selections'] ?? []).map(row => row.recommendationMarkdown)
  ];
  const images = new Set(markdown.flatMap(markdownImages));
  if (strict) for (const ref of images) if (!managedImage(ref)) throw new Error('正文图片尚未关联：' + ref);
  for (const kind of ['editorial/reviews', 'editorial/selections', 'pop/tracks']) {
    for (const row of db[kind] ?? []) if (row.cover) images.add(row.cover);
  }
  return [...images].filter(managedImage);
}

export function readEditorialImage(dir, ref) {
  if (!managedImage(ref)) throw new Error('图片路径无效');
  if (!existsSync(dir)) return null;
  if (!lstatSync(dir).isDirectory()) throw new Error('编辑图片目录无效');
  const path = join(dir, basename(ref));
  if (!existsSync(path)) return null;
  if (!lstatSync(path).isFile()) throw new Error('编辑图片必须是常规文件');
  const bytes = readFileSync(path);
  if (bytes.length < 20 || bytes.toString('ascii', 0, 4) !== 'RIFF' ||
      bytes.toString('ascii', 8, 12) !== 'WEBP' || bytes.readUInt32LE(4) !== bytes.length - 8 ||
      imageRef(bytes) !== ref) throw new Error('编辑图片格式或内容校验失败：' + ref);
  return bytes;
}

export function validateEditorialAssets(workspace, db) {
  for (const ref of assetRefs(db)) {
    if (!readEditorialImage(editorialCoverDir(workspace), ref)) throw new Error('缺少公开图片：' + ref);
  }
}

export function prepareEditorialAssets(workspace, db, supplied, write) {
  const dir = editorialCoverDir(workspace);
  const archive = join(workspace, 'local', 'backups', 'editorial-assets');
  const missing = assetRefs(db).flatMap(ref => {
    if (readEditorialImage(dir, ref)) return [];
    const bytes = supplied.get(ref) ?? readEditorialImage(archive, ref);
    if (!bytes || imageRef(bytes) !== ref) throw new Error('缺少公开图片：' + ref);
    return [{ ref, bytes }];
  });
  for (const { ref, bytes } of missing) write(join(dir, basename(ref)), bytes);
}

export function pruneEditorialAssets(workspace, db, write) {
  const dir = editorialCoverDir(workspace);
  if (!existsSync(dir)) return;
  if (!lstatSync(dir).isDirectory()) throw new Error('编辑图片目录无效');
  const keep = new Set(assetRefs(db).map(ref => basename(ref)));
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !imageName.test(entry.name) || keep.has(entry.name)) continue;
    const ref = '/covers/editorial/' + entry.name;
    const bytes = readEditorialImage(dir, ref);
    write(join(workspace, 'local', 'backups', 'editorial-assets', entry.name), bytes);
    rmSync(join(dir, entry.name));
  }
}
