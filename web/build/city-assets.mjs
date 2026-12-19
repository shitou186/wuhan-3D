import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../public/', import.meta.url));
const data = join(root, 'data');

// Dev and the offline pipeline keep the original editable dataset.
function prepareCity() {
  const manifest = JSON.parse(readFileSync(join(data, 'manifest.json'), 'utf8'));
  const masksPath = join(data, 'road_masks.json');
  const masks = existsSync(masksPath) ? JSON.parse(readFileSync(masksPath, 'utf8')) : {};
  const files = new Map();
  for (const name of readdirSync(data, { recursive: true })) {
    if (name === 'road_masks.json' || name === 'manifest.json') continue;
    const path = join(data, name);
    if (statSync(path).isFile()) files.set(name.replaceAll('\\', '/'), readFileSync(path));
  }
  for (const chunk of manifest.chunks) {
    if (!files.has(chunk.file) || !files.has(chunk.texture)) {
      throw new Error(`Missing city assets for ${chunk.file}`);
    }
    const key = `${chunk.cx}_${chunk.cz}`;
    if (masks[key]) {
      chunk.roadMask = `masks/${key}.png`;
      files.set(chunk.roadMask, Buffer.from(masks[key], 'base64'));
    }
  }
  for (const hero of manifest.hero_landmarks) {
    if (hero.glb_override?.startsWith('models/') && !existsSync(join(root, hero.glb_override))) {
      delete hero.glb_override;
    }
  }
  files.set('manifest.json', Buffer.from(JSON.stringify(manifest)));
  const hash = createHash('sha256');
  for (const name of [...files.keys()].sort()) {
    const bytes = files.get(name);
    hash.update(JSON.stringify([name, bytes.length])).update(bytes);
  }
  return { files, base: `city/${hash.digest('hex').slice(0, 16)}` };
}

export function cityAssets() {
  let city;
  return {
    name: 'wuhan-city-assets',
    apply: 'build',
    config() {
      city = prepareCity();
      return {
        build: { copyPublicDir: false },
        define: { __CITY_BASE__: JSON.stringify(`./${city.base}/`) },
      };
    },
    transform(code, id) {
      if (!id.endsWith('/@dgreenheck/ez-tree/build/ez-tree.es.js')) return;
      // Rollup resolves URLs relative to the module, including on subpaths.
      const extracted = code.replace(/"data:image\/(jpeg|png);base64,([\w+/=]+)"/g, (_, ext, encoded) => {
        const ref = this.emitFile({
          type: 'asset', name: `tree.${ext}`, source: Buffer.from(encoded, 'base64'),
        });
        return `import.meta.ROLLUP_FILE_URL_${ref}`;
      });
      if (extracted === code) this.error('Unexpected ez-tree texture format');
      return { code: extracted, map: null };
    },
    writeBundle({ dir }) {
      for (const name of readdirSync(root)) {
        if (name !== 'data') cpSync(join(root, name), join(dir, name), { recursive: true });
      }
      for (const [name, bytes] of city.files) {
        const path = join(dir, city.base, name);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, bytes);
      }
    },
  };
}

