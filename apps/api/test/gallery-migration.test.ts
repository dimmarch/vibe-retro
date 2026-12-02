import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const drizzleDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../drizzle');
const migrationFiles = readdirSync(drizzleDir)
  .filter((f) => /^\d{4}_.*\.sql$/.test(f))
  .sort();

async function applyMigration(pglite: PGlite, file: string): Promise<void> {
  const sql = readFileSync(path.join(drizzleDir, file), 'utf8');
  for (const stmt of sql.split('--> statement-breakpoint')) {
    if (stmt.trim()) await pglite.exec(stmt);
  }
}

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';
const D = '00000000-0000-4000-8000-00000000000d';

describe('photos_gallery migration', () => {
  let pglite: PGlite;
  beforeAll(async () => {
    pglite = new PGlite();
    const gallery = migrationFiles.find((f) => f.startsWith('0006_'));
    expect(gallery).toBe('0006_photos_gallery.sql');
    for (const file of migrationFiles.filter((f) => f < '0006_')) await applyMigration(pglite, file);
    const outfit = JSON.stringify({ top: 'hoodie', topColor: 'red', bottom: 'jeans', bottomColor: 'blue' });
    await pglite.query(
      `INSERT INTO users (id, name, avatar_kind, avatar_ref, outfit, created_at, updated_at) VALUES
        ($1, 'A', 'upload', 'x.webp', $5, '2026-01-01T00:00:00Z', '2026-03-05T00:00:00Z'),
        ($2, 'B', 'upload', 'x.webp', $5, '2026-02-01T00:00:00Z', '2026-02-02T00:00:00Z'),
        ($3, 'C', 'preset', 'human-1', $5, '2026-01-15T00:00:00Z', '2026-01-15T00:00:00Z'),
        ($4, 'D', 'upload', 'y.webp', $5, '2026-01-20T00:00:00Z', '2026-01-21T00:00:00Z')`,
      [A, B, C, D, outfit],
    );
    await applyMigration(pglite, gallery!);
  });
  afterAll(() => pglite.close());

  it('moves every used upload into the gallery, authored by its earliest user', async () => {
    const { rows } = await pglite.query<{ ref: string; author_id: string; deleted_at: Date | null }>(
      'SELECT ref, author_id, deleted_at FROM photos ORDER BY ref',
    );
    expect(rows).toEqual([
      { ref: 'x.webp', author_id: A, deleted_at: null },
      { ref: 'y.webp', author_id: D, deleted_at: null },
    ]);
  });

  it("takes created_at from the author's updated_at", async () => {
    const { rows } = await pglite.query<{ created_at: Date; updated_at: Date }>(
      `SELECT p.created_at, u.updated_at FROM photos p JOIN users u ON u.id = $1 WHERE p.ref = 'x.webp'`,
      [A],
    );
    expect(rows[0]!.created_at.toISOString()).toBe(rows[0]!.updated_at.toISOString());
    expect(rows[0]!.created_at.toISOString()).toBe('2026-03-05T00:00:00.000Z');
  });
});
