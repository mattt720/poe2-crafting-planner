// Fetches GGG's own picture of everything the planner can use, into web/icons/, from the list its trade site names them by. Only for when something new
// comes in: node build/icons.mjs. It leaves the pictures we have alone, and says which names have none.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { nameListings } from '../prices.mjs';
import { gameData } from '../solve.mjs';
import { iconOf } from '../web/icons.mjs';

const LIST = 'https://www.pathofexile.com/api/trade2/data/static';
const PICTURES = 'https://web.poecdn.com';
const HEADERS = { 'user-agent': 'poe2-crafter/1.0' };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const BIGGEST = 100_000; // bytes. They're about 8,000
const root = join(import.meta.dirname, '..');
const own = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));

async function get(url) {
  const answer = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20_000) });
  if (!answer.ok) throw new Error(`${url} said ${answer.status}`);
  return answer;
}

const { names } = nameListings(own('crafts/frozen-prices.json'), gameData(), own('engine/currency.json'));
const { result } = await (await get(LIST)).json();
const images = new Map(result.flatMap((group) => group.entries).filter((e) => typeof e.image === 'string' && e.image.startsWith('/gen/image/')).map((e) => [e.text, e.image]));
const folder = join(root, 'web', 'icons');
mkdirSync(folder, { recursive: true });
const wanted = [...new Set(names.values())];
const missing = wanted.filter((name) => !images.has(name));
for (const name of wanted.filter((n) => images.has(n) && !existsSync(join(folder, iconOf(n))))) {
  const picture = Buffer.from(await (await get(PICTURES + images.get(name))).arrayBuffer());
  if (!picture.subarray(0, 4).equals(PNG) || picture.length > BIGGEST) throw new Error(`What came for ${name} isn't a small PNG.`);
  writeFileSync(join(folder, iconOf(name)), picture);
  await pause(150);
}
console.log(`${wanted.length - missing.length} of ${wanted.length} have a picture.${missing.length ? ` None for: ${missing.join(', ')}.` : ''}`);
