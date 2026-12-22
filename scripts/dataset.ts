import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';

const archive = resolve('local-input/1797832421911-twiggy_genie_v1.zip');
const expectedHash = 'c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f';

export function loadDataset() {
  if (!existsSync(archive)) throw new Error('Missing organizer ZIP. See README for setup.');
  const bytes = readFileSync(archive);
  const hash = createHash('sha256').update(bytes).digest('hex');
  if (hash !== expectedHash) throw new Error('Organizer ZIP checksum mismatch.');

  // Read only the official JSON files in memory, without relying on the OS tar utility.
  const files = unzipSync(bytes, {
    filter: entry => /^twiggy_genie_v1\/(restaurants|dishes|intents)\.json$/.test(entry.name)
  });
  function readRows(name: string) {
    const file = files[`twiggy_genie_v1/${name}.json`];
    if (!file) throw new Error(`Missing ${name}.json`);
    const rows = JSON.parse(strFromU8(file));
    if (!Array.isArray(rows)) throw new Error(`Invalid ${name}.json`);
    return rows;
  }

  const restaurants = readRows('restaurants');
  const dishes = readRows('dishes');
  const intents = readRows('intents');
  const restaurantIds = new Set(restaurants.map(r => r.id));
  if (restaurants.length !== 120 || restaurantIds.size !== 120 ||
      dishes.length !== 3000 || new Set(dishes.map(d => d.id)).size !== 3000 ||
      intents.length !== 40 || dishes.some(d => !restaurantIds.has(d.restaurant_id))) {
    throw new Error('Dataset IDs/counts/relationships do not match organizer v1.');
  }
  return { restaurants, dishes, intents, hash };
}
