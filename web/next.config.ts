import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

try { process.loadEnvFile(resolve('..', '.env')); }
catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}

const settings = JSON.parse(readFileSync(resolve('..', 'config', 'music.json'), 'utf8'));
const basePath = process.env.MUSIC_BASE_PATH ?? settings.basePath;
if (typeof basePath !== 'string' || !/^(?:\/[a-zA-Z0-9_-]+)*$/.test(basePath)) {
  throw new Error('MUSIC_BASE_PATH must be empty or /repository');
}
const nextConfig: NextConfig = {
  allowedDevOrigins: ['localhost', '127.0.0.1'],
  devIndicators: false,
  output: 'export',
  trailingSlash: true,
  basePath,
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
};

export default function configure(phase: string): NextConfig {
  if (phase !== PHASE_DEVELOPMENT_SERVER || !basePath) return nextConfig;

  return {
    ...nextConfig,
    output: undefined,
    async redirects() {
      return [{ source: '/', destination: `${basePath}/music/`, basePath: false, permanent: false }];
    },
  };
}
