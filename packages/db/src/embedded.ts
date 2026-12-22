import type EmbeddedPostgresType from 'embedded-postgres';

export type EmbeddedPostgres = EmbeddedPostgresType;

/**
 * Loads `embedded-postgres` (an optional dependency) and checks that it ships PostgreSQL
 * binaries for this platform. Windows on ARM64 has none: use an external server instead.
 */
export async function loadEmbeddedPostgres(hint: string): Promise<typeof EmbeddedPostgresType> {
  const platform = `${process.platform}-${process.arch}`;
  const supported = ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-x64'];
  if (!supported.includes(platform)) {
    throw new Error(`embedded-postgres has no PostgreSQL binaries for ${platform}. ${hint}`);
  }
  try {
    const { default: EmbeddedPostgres } = await import('embedded-postgres');
    return EmbeddedPostgres;
  } catch (error) {
    throw new Error(`embedded-postgres is not installed or failed to load. ${hint}`, {
      cause: error,
    });
  }
}
