import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';

const files = readdirSync('dist', { recursive: true })
  .map(name => 'dist/' + name).filter(path => statSync(path).isFile());
assert.ok(files.length <= 20000, 'Cloudflare Pages Free file count exceeded');
for (const file of files) {
  assert.ok(statSync(file).size <= 25 * 1024 ** 2, file + ' exceeds 25 MiB');
}
assert.ok(readFileSync('dist/_headers').equals(readFileSync('public/_headers')));
const versions = readdirSync('dist/city');
assert.equal(versions.length, 1);
const base = 'dist/city/' + versions[0] + '/';
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const source = 'public/data/';
const manifest = json(base + 'manifest.json');
const masks = existsSync(source + 'road_masks.json') ? json(source + 'road_masks.json') : {};
assert.ok(!existsSync(base + 'road_masks.json'));
const same = path => assert.ok(readFileSync(base + path).equals(readFileSync(source + path)), path);
same('dem_global.json');
same('map2d.json');
for (const chunk of manifest.chunks) {
  same(chunk.file);
  same(chunk.texture);
  assert.equal(json(base + chunk.file).texture, chunk.texture);
  const mask = masks[chunk.cx + '_' + chunk.cz];
  if (mask) assert.ok(readFileSync(base + chunk.roadMask).equals(Buffer.from(mask, 'base64')));
  else assert.equal(chunk.roadMask, undefined);
  delete chunk.roadMask;
}
assert.deepEqual(manifest.chunks, json(source + 'manifest.json').chunks);

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const tree = readFileSync(new URL(import.meta.resolve('@dgreenheck/ez-tree')), 'utf8');
const original = [...tree.matchAll(/data:image\/\w+;base64,([\w+/=]+)/g)]
  .map(match => digest(Buffer.from(match[1], 'base64')));
const textures = files.filter(path => /tree-.*\.(jpeg|png)$/.test(path));
assert.ok(original.length > 0);
assert.deepEqual(new Set(textures.map(path => digest(readFileSync(path)))), new Set(original));
console.log(`Verified ${files.length} files, ${manifest.chunks.length} chunks, ${textures.length} tree textures`);
