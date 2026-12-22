import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { PoolClient } from 'pg';
import { vi } from 'vitest';
import { loadDataset } from '../scripts/dataset.js';

// Only the test worker imports this adapter. Never depend on session settings
// surviving a pooled connection, or fall back to tables in the public schema.
const base = await vi.importActual<typeof import('../src/db.js')>('../src/db.js');
const name = 'guards_' + randomUUID().replaceAll('-', '');
let created = false;
export async function transaction<T>(work: (tx: PoolClient) => Promise<T>) {
  return base.transaction(async (tx) => {
    await tx.query('SET LOCAL search_path TO ' + name);
    return work(tx);
  });
}
export function query(sql: string, params: unknown[] = []) {
  return transaction((tx) => tx.query(sql, params));
}
export const pool = { query };

export async function initialize() {
  const { restaurants, dishes } = loadDataset();
  await base.transaction(async (tx) => {
    await tx.query('CREATE SCHEMA ' + name);
    await tx.query('SET LOCAL search_path TO ' + name);
    await tx.query(readFileSync('migrations/001_initial.sql', 'utf8'));
    await tx.query(
      'INSERT INTO restaurants SELECT * FROM jsonb_populate_recordset(NULL::restaurants,$1::jsonb)',
      [JSON.stringify(restaurants)],
    );
    await tx.query('INSERT INTO dishes SELECT * FROM jsonb_populate_recordset(NULL::dishes,$1::jsonb)', [
      JSON.stringify(dishes),
    ]);
  });
  created = true;
}
export async function dispose() {
  if (created) await base.query('DROP SCHEMA ' + name + ' CASCADE');
}
