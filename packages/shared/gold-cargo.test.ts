import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import {
  CARGO_PROPS,
  cargoElephant,
  cargoCamel,
  cargoPropRig,
  treasuryCollection,
  nativeCargoActors,
  type CargoFace,
} from './gold-cargo';
import {
  rigMatrices,
  caravanTile,
  CARAVAN,
  caravanModel,
} from './royal-caravan';
import { forbiddenName } from './rules';

const origin = (m: Float32Array) => [m[12], m[13], m[14]];
const transform = (m: Float32Array, p: number[]) =>
  [0, 1, 2].map(
    (i) => m[i] * p[0] + m[i + 4] * p[1] + m[i + 8] * p[2] + m[i + 12],
  );
const distance = (a: number[], b: number[]) =>
  Math.hypot(...a.map((v, i) => v - b[i]));
describe('the loaded elephant and detailed gold cargo', () => {
  it('keeps anonymous assets, original material artwork and all model exports intact', () => {
    const rules = JSON.parse(
      readFileSync('content/rules/never-depict.json', 'utf8'),
    );
    for (const id of [...CARGO_PROPS, 'elephant-loaded', 'camel-loaded'])
      expect(forbiddenName(id.replaceAll('-', ' '), rules)).toBe(false);
    const source = 'art/sprites/source/gold-cargo/',
      inventory = JSON.parse(readFileSync(source + 'inventory.json', 'utf8'));
    expect(
      createHash('sha256')
        .update(readFileSync(source + inventory.file))
        .digest('hex'),
    ).toBe(inventory.sha256);
    const folder = 'web/public/models/gold-cargo/',
      manifest = JSON.parse(readFileSync(folder + 'manifest.json', 'utf8'));
    expect(manifest.models).toHaveLength(CARGO_PROPS.length + 3);
    expect(manifest.people).toHaveLength(10);
    expect(manifest.revision).toBe('raw-gold-v5');
    for (const texture of manifest.textures) {
      const bytes = readFileSync(folder + texture.file);
      expect(bytes.length).toBe(texture.bytes);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(
        texture.sha256,
      );
    }
    for (const m of [...manifest.models, ...manifest.peopleRecords]) {
      const bytes = readFileSync(folder + m.file);
      expect(bytes.length).toBe(m.bytes);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(m.sha256);
      const json = JSON.parse(
        bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString(),
      );
      expect(json.asset.version).toBe('2.0');
      for (const image of json.images) {
        const file = resolve(folder, dirname(m.file), image.uri);
        expect(file.startsWith(resolve(folder, 'textures') + '/')).toBe(true);
        expect(readFileSync(file).subarray(0, 4).toString('hex')).toBe(
          '89504e47',
        );
      }
      expect(
        json.materials.some(
          (m: { pbrMetallicRoughness?: { baseColorTexture?: unknown } }) =>
            !!m.pbrMetallicRoughness?.baseColorTexture,
        ),
      ).toBe(true);
      for (const material of json.materials)
        if (/^(eye|ivory):/.test(material.name))
          expect(
            material.pbrMetallicRoughness?.baseColorTexture,
          ).toBeUndefined();
      expect(json.buffers.every((b: { uri?: string }) => !b.uri)).toBe(true);
      if (m.id === 'raw-gold') {
        const metal = json.materials.find((material: { name: string }) =>
          material.name.startsWith('raw-gold:'),
        );
        const rock = json.materials.find((material: { name: string }) =>
          material.name.startsWith('ore:'),
        );
        expect(metal.pbrMetallicRoughness.metallicFactor).toBeGreaterThan(0.8);
        expect(rock.pbrMetallicRoughness.metallicFactor).toBe(0);
      }
      if (m.id.endsWith('-loaded'))
        expect(m.animations).toEqual(['Walk', 'Rest']);
    }
  });
  it('matches the marked elephant with compact ears, medium tusks, a gold forehead cloth and an enclosed domed howdah', () => {
    const rig = rigMatrices(
      cargoElephant(0, { rest: true, at: [0, 0, 0], heading: 0 }),
    );
    const find = (name: string) =>
      [...rig.values()].find((v) => v.node.name === name)!.node;
    expect(find('gold-forehead-caparison').faces!.length).toBeGreaterThan(0);
    expect(find('enclosed-arched-cabin').faces!.length).toBeGreaterThan(0);
    expect(find('domed-pavilion-roof').faces!.length).toBeGreaterThan(0);
    expect(find('standard-cloth').faces!.some((f) => f.uv)).toBe(true);
    const ear = find('ear-1').faces!.flatMap((f) => f.points);
    expect(Math.max(...ear.map((p) => p[0]))).toBeLessThan(28);
    expect(
      Math.max(...ear.map((p) => p[1])) - Math.min(...ear.map((p) => p[1])),
    ).toBeLessThan(50);
    const tusk = find('ivory-tusk-1').faces!.flatMap((f) => f.points);
    expect(Math.max(...tusk.map((p) => p[2]))).toBeLessThan(63);
  });
  it('closes both animal loops with stable cached geometry and finite joint transforms', () => {
    for (const build of [cargoElephant, cargoCamel]) {
      const initial = rigMatrices(build(0));
      for (const t of [12, 36.5, 80, 140, 201.5, 239.99, 240]) {
        const next = rigMatrices(build(t));
        expect([...next.keys()]).toEqual([...initial.keys()]);
        for (const [key, value] of next) {
          expect([...value.matrix].every(Number.isFinite)).toBe(true);
          expect(value.node.faces).toBe(initial.get(key)!.node.faces);
          if (t === 240) expect(value.matrix).toEqual(initial.get(key)!.matrix);
        }
      }
    }
  });
  it('heaps coins above the container rims and keeps the loose treasury spill on the ground', () => {
    for (const [id, rim, crest] of [
      ['gold-basket', 22, 29],
      ['gold-bowl', 7.6, 13],
      ['treasure-chest', 12, 19],
    ] as const) {
      const points = [...rigMatrices(cargoPropRig(id)).values()]
        .filter((item) => item.node.name !== 'chest-lid')
        .flatMap((item) => (item.node.faces || []) as CargoFace[])
        .filter((f) => f.cargoMaterial === 'gold')
        .flatMap((f) => f.points);
      expect(Math.max(...points.map((p) => p[1]))).toBeGreaterThan(crest);
      expect(points.filter((p) => p[1] > rim + 2).length).toBeGreaterThan(500);
    }
    const spill = [...rigMatrices(treasuryCollection()).values()].find(
      (item) => item.node.name === 'gold-overflow-and-counted-stacks',
    )!.node.faces!;
    const points = spill.flatMap((f) => f.points);
    expect(Math.min(...points.map((p) => p[1]))).toBeGreaterThanOrEqual(-1e-6);
    expect(Math.min(...points.map((p) => p[1]))).toBeLessThan(0.05);
    expect(Math.max(...points.map((p) => p[2]))).toBeGreaterThan(60);
    for (const t of [0, 91.5, 240]) {
      const native = [...rigMatrices(nativeCargoActors(t)).keys()];
      expect(
        native.some((key) => key.endsWith('/gold-overflow-and-counted-stacks')),
      ).toBe(true);
      const animal = [...rigMatrices(cargoElephant(t)).keys()];
      expect(
        animal.some((key) => key.endsWith('/gold-overflow-and-counted-stacks')),
      ).toBe(false);
    }
  });
  it('shows actual granular dust in leather pouches and larger sacks, with grounded spills', () => {
    for (const id of ['gold-pouches', 'gold-dust-sacks'] as const) {
      const faces = [...rigMatrices(cargoPropRig(id)).values()].flatMap(
        (v) => v.node.faces || [],
      ) as CargoFace[];
      const dust = faces.filter((f) => f.cargoMaterial === 'gold-dust');
      expect(dust.length).toBeGreaterThan(1000);
      const points = faces.flatMap((f) => f.points);
      expect(Math.min(...points.map((p) => p[1]))).toBeGreaterThanOrEqual(
        -1e-6,
      );
      expect(dust.some((f) => f.points.some((p) => p[1] < 0.15))).toBe(true);
      expect(
        dust.some((f) =>
          f.points.some((p) => p[1] > (id === 'gold-pouches' ? 9 : 25)),
        ),
      ).toBe(true);
      expect(faces.some((f) => f.cargoMaterial === 'leather' && f.uv)).toBe(
        true,
      );
      expect(faces.some((f) => f.cargoMaterial === 'rope')).toBe(true);
      if (id === 'gold-dust-sacks')
        expect(faces.some((f) => f.cargoMaterial === 'canvas' && f.uv)).toBe(
          true,
        );
    }
    for (const t of [0, 127.5, 240])
      expect(
        [...rigMatrices(nativeCargoActors(t)).keys()].some((key) =>
          key.includes('/gold-dust-sacks'),
        ),
      ).toBe(true);
  });
  it('models grounded natural nuggets, gold-bearing rock and a filled leather sack', () => {
    const faces = [...rigMatrices(cargoPropRig('raw-gold')).values()].flatMap(
      (v) => v.node.faces || [],
    ) as CargoFace[];
    for (const material of ['raw-gold', 'ore', 'leather'])
      expect(faces.some((f) => f.cargoMaterial === material)).toBe(true);
    const points = faces.flatMap((f) => f.points);
    expect(Math.min(...points.map((p) => p[1]))).toBeGreaterThanOrEqual(-1e-6);
    expect(
      faces.some(
        (f) =>
          f.cargoMaterial === 'raw-gold' && f.points.some((p) => p[1] > 17),
      ),
    ).toBe(true);
    expect(
      faces.some(
        (f) =>
          f.cargoMaterial === 'raw-gold' && f.points.some((p) => p[1] < 0.1),
      ),
    ).toBe(true);
    expect(
      faces.some(
        (f) => f.cargoMaterial === 'ore' && f.points.some((p) => p[1] > 7),
      ),
    ).toBe(true);
    for (const t of [0, 127.5, 240])
      expect(
        [...rigMatrices(nativeCargoActors(t)).keys()].some((key) =>
          key.endsWith('/raw-gold-cargo'),
        ),
      ).toBe(true);
  });
  it('plants support feet in world space while the walking animal turns', () => {
    for (const [build, prefix, cycles, offset] of [
      [cargoElephant, 'elephant-foot-', 10, 0.25],
      [cargoCamel, 'camel-hoof-', 8, 0.08],
    ] as const) {
      let verified = 0;
      for (let t = 2; t < 238; t += 9) {
        const before = rigMatrices(build(t)),
          after = rigMatrices(build(t + 0.05));
        const feet = [...before].filter(([key]) =>
          key.split('/').at(-1)!.startsWith(prefix),
        );
        expect(feet).toHaveLength(4);
        expect(Math.min(...feet.map(([, v]) => v.matrix[13]))).toBeCloseTo(
          0,
          5,
        );
        for (const [key, value] of feet) {
          const name = key.split('/').at(-1)!;
          const match = name.slice(prefix.length).match(/^(-?1)-(-?1)$/)!;
          const phase =
              (Number(match[1]) === 1 ? 0.5 : 0) +
              (Number(match[2]) === 1 ? offset : 0),
            u = ((((t / 240) * cycles + phase) % 1) + 1) % 1;
          if (u > 0.05 && u < 0.5) {
            expect(
              distance(origin(value.matrix), origin(after.get(key)!.matrix)),
            ).toBeLessThan(0.001);
            verified++;
          }
        }
      }
      expect(verified).toBeGreaterThan(10);
    }
  });
  it('keeps paired panniers and the howdah attached to the moving spine', () => {
    for (const t of [0, 28.5, 70, 140, 201.5]) {
      const entries = [...rigMatrices(cargoElephant(t))];
      const find = (suffix: string) =>
        entries.find(([key]) => key.endsWith(suffix))![1].matrix;
      const spine = find('/elephant-spine');
      expect(
        distance(origin(find('/howdah-mount')), transform(spine, [0, 35, 0])),
      ).toBeLessThan(0.001);
      for (const side of [-1, 1])
        expect(
          distance(
            origin(find('/elephant-pannier-' + side)),
            transform(spine, [side * 52, -31, -14]),
          ),
        ).toBeLessThan(0.001);
    }
  });
  it('models the small visible details as solid, finite surfaces with separate materials', () => {
    const used = new Set<string>();
    const invalid: string[] = [];
    let faces = 0;
    for (const id of CARGO_PROPS) {
      const model = rigMatrices(cargoPropRig(id));
      for (const item of model.values())
        for (const f of (item.node.faces || []) as CargoFace[]) {
          faces++;
          used.add(f.cargoMaterial);
          if (
            !f.points.every((p) => p.every(Number.isFinite)) ||
            !(f.normals?.every((n) => n.every(Number.isFinite)) ?? true)
          )
            invalid.push(id + ':' + faces);
        }
    }
    expect(faces).toBeGreaterThan(10000);
    expect(invalid).toEqual([]);
    for (const material of [
      'gold',
      'wicker',
      'wood',
      'rope',
      'brocade',
      'leather',
    ])
      expect(used.has(material)).toBe(true);
  });
  it('fits the cleared plot, covers the canopy in culling bounds and keeps the roaming elephant supported', () => {
    const model = rigMatrices(nativeCargoActors(0));
    let top = 0;
    const min = [Infinity, Infinity],
      max = [-Infinity, -Infinity];
    for (const item of model.values())
      for (const f of item.node.faces || [])
        for (const p of f.points) {
          const world = transform(item.matrix, p);
          top = Math.max(top, world[1]);
          const tile = caravanTile(world[0], world[2]);
          for (let i = 0; i < 2; i++) {
            min[i] = Math.min(min[i], tile[i]);
            max[i] = Math.max(max[i], tile[i]);
          }
        }
    expect(top).toBeGreaterThan(220);
    expect(caravanModel('mali-gold-caravan')!.height).toBeGreaterThan(top);
    for (let i = 0; i < 2; i++) {
      expect(min[i]).toBeGreaterThanOrEqual(CARAVAN.tile[i]);
      expect(max[i]).toBeLessThanOrEqual(
        CARAVAN.tile[i] + CARAVAN.footprint[i],
      );
    }
    const feet = [...model].filter(([key]) =>
      key.split('/').at(-1)!.startsWith('elephant-foot-'),
    );
    expect(feet).toHaveLength(4);
    // It walks its own circuit now: at every tick most feet stay planted.
    for (let t = 0; t < 240; t += 3) {
      const grounded = [...rigMatrices(nativeCargoActors(t))].filter(
        ([key, v]) =>
          key.split('/').at(-1)!.startsWith('elephant-foot-') &&
          v.matrix[13] === 0,
      );
      expect(grounded.length, `tick ${t}`).toBeGreaterThanOrEqual(2);
    }
  }, 20000);
});
