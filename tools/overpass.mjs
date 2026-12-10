// Download an Overpass query once, with retries and mirrors, and cache it on disk.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const CACHE = new URL('./.cache/', import.meta.url);

export async function overpass(name, query) {
  await mkdir(CACHE, { recursive: true });
  const file = new URL(`${name}.json`, CACHE);
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {}
  for (let attempt = 0; attempt < 9; attempt++) {
    const url = SERVERS[attempt % SERVERS.length];
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': 'road-data-script/1.0' },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(150_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.remark) throw new Error(json.remark);
      await writeFile(file, JSON.stringify(json));
      return json;
    } catch (err) {
      console.log(`${name}: ${new URL(url).host} failed (${err.message}), retrying`);
      await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
    }
  }
  throw new Error(`Could not download ${name}`);
}
