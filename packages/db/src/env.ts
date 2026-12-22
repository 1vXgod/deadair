import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Loads the repository's root `.env` file into process.env (variables that are already
 * set win). Walks up from the current directory, so it works from any package.
 */
export function loadRootEnv(startDir: string = process.cwd()): string | undefined {
  let dir = startDir;
  for (let i = 0; i < 6; i++) {
    const candidate = join(dir, '.env');
    if (existsSync(candidate) && existsSync(join(dir, 'pnpm-workspace.yaml'))) {
      process.loadEnvFile(candidate);
      return candidate;
    }
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return undefined;
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
  return undefined;
}
