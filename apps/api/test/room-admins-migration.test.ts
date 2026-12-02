import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

const drizzleDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../drizzle');
const files = readdirSync(drizzleDir)
  .filter((f) => /^\d{4}_.*\.sql$/.test(f))
  .sort();

async function apply(pglite: PGlite, file: string): Promise<void> {
  for (const stmt of readFileSync(path.join(drizzleDir, file), 'utf8').split('--> statement-breakpoint')) {
    if (stmt.trim()) await pglite.exec(stmt);
  }
}

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

describe('room_admins migration', () => {
  it('makes every existing room admin a row of room_admins', async () => {
    const pglite = new PGlite();
    const target = files.find((f) => f.startsWith('0007_'));
    expect(target).toBeDefined();
    for (const f of files.filter((f) => f < '0007_')) await apply(pglite, f);
    const outfit = JSON.stringify({ top: 'hoodie', topColor: 'red', bottom: 'jeans', bottomColor: 'blue' });
    await pglite.query(
      `INSERT INTO users (id, name, avatar_kind, avatar_ref, outfit) VALUES ($1, 'A', 'preset', 'p', $3), ($2, 'B', 'preset', 'p', $3)`,
      [A, B, outfit],
    );
    await pglite.query(
      `INSERT INTO rooms (id, name, created_by, admin_id) VALUES ('Room0001', 'R1', $1, $1), ('Room0002', 'R2', $1, $2)`,
      [A, B],
    );
    await apply(pglite, target!);
    const { rows } = await pglite.query<{ room_id: string; user_id: string }>(
      'SELECT room_id, user_id FROM room_admins ORDER BY room_id',
    );
    expect(rows).toEqual([
      { room_id: 'Room0001', user_id: A },
      { room_id: 'Room0002', user_id: B },
    ]);
    await pglite.close();
  });
});
