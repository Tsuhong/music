import { existsSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { join, sep } from 'node:path';
import { generatePublic } from './public-data.mjs';
import { root } from '../config.mjs';
import { emptyEditorialPath } from '../../shared/utils/editorial.mjs';
import { semanticSnapshot, snapshotPath } from './semantic-graph.mjs';
import { atomicWrite } from '../storage/database.mjs';
import { normalizeExportSegments } from './export-segments.mjs';

if (process.argv.includes('--finish-export')) {
  const output = realpathSync(join(root, 'web', 'out'));
  const expected = join(realpathSync(root), 'web', 'out');
  if (output !== expected) throw new Error('静态输出目录无效');
  for (const section of ['reviews', 'quarterly']) {
    const placeholder = join(output, 'music', section, emptyEditorialPath);
    if (!existsSync(placeholder)) continue;
    const target = realpathSync(placeholder);
    if (target !== placeholder || !target.startsWith(output + sep)) throw new Error('静态输出路径无效');
    rmSync(target, { recursive: true, force: true });
  }
  normalizeExportSegments(output);
} else {
  console.log('公开数据已生成', await generatePublic());
  if (process.argv.includes('--save-semantic-layout')) {
    const graph = JSON.parse(readFileSync(join(root, 'web', 'public', 'data', 'semantic-graph.json'), 'utf8'));
    atomicWrite(snapshotPath(root), JSON.stringify(semanticSnapshot(graph)) + '\n');
  }
}
