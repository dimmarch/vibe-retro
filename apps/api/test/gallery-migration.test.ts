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
const E = '00000000-0000-4000-8000-00000000000e';
const F = '00000000-0000-4000-8000-00000000000f';
const G = '00000000-0000-4000-8000-000000000010';
const X = '11111111-1111-4111-8111-111111111111.webp';
const Y = '22222222-2222-4222-8222-222222222222.webp';
const Z = '33333333-3333-4333-8333-333333333333.webp';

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
        ($1, 'A', 'upload', $8, $5, '2026-01-01T00:00:00Z', '2026-03-05T00:00:00Z'),
        ($2, 'B', 'upload', $8, $5, '2026-02-01T00:00:00Z', '2026-02-02T00:00:00Z'),
        ($3, 'C', 'preset', 'human-1', $5, '2026-01-15T00:00:00Z', '2026-01-15T00:00:00Z'),
        ($4, 'D', 'upload', $9, $5, '2026-01-20T00:00:00Z', '2026-01-21T00:00:00Z'),
        ($6, 'E', 'upload', 'legacy.png', $5, '2026-01-10T00:00:00Z', '2026-01-10T00:00:00Z'),
        ($7, 'G', 'upload', $10, $5, '2026-01-05T00:00:00Z', '2026-01-06T00:00:00Z'),
        ($11, 'F', 'upload', $10, $5, '2026-01-05T00:00:00Z', '2026-01-07T00:00:00Z')`,
      [A, B, C, D, outfit, E, G, X, Y, Z, F],
    );
    await applyMigration(pglite, gallery!);
  });
  afterAll(() => pglite.close());

  it('moves every used upload into the gallery, authored by its earliest user', async () => {
    const { rows } = await pglite.query<{ ref: string; author_id: string; deleted_at: Date | null }>(
      'SELECT ref, author_id, deleted_at FROM photos ORDER BY ref',
    );
    expect(rows).toEqual([
      { ref: X, author_id: A, deleted_at: null },
      { ref: Y, author_id: D, deleted_at: null },
      { ref: Z, author_id: F, deleted_at: null },
    ]);
  });

  it('skips upload refs that are not issued uploads', async () => {
    const { rows } = await pglite.query(`SELECT ref FROM photos WHERE ref = 'legacy.png' OR author_id = $1`, [E]);
    expect(rows).toEqual([]);
  });

  it('breaks a created_at tie by the smaller user id', async () => {
    const { rows } = await pglite.query<{ author_id: string }>('SELECT author_id FROM photos WHERE ref = $1', [Z]);
    expect(rows).toEqual([{ author_id: F }]);
  });

  it("takes created_at from the author's updated_at", async () => {
    const { rows } = await pglite.query<{ created_at: Date; updated_at: Date }>(
      `SELECT p.created_at, u.updated_at FROM photos p JOIN users u ON u.id = $1 WHERE p.ref = $2`,
      [A, X],
    );
    expect(rows[0]!.created_at.toISOString()).toBe(rows[0]!.updated_at.toISOString());
    expect(rows[0]!.created_at.toISOString()).toBe('2026-03-05T00:00:00.000Z');
  });
});
