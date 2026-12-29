import { evenKeys, keyBetween } from './fractional-index';
import { planPosition } from './ordering';

describe('keyBetween', () => {
  it('creates a first key and keys at both ends', () => {
    const first = keyBetween(null, null);
    expect(keyBetween(first, null) > first).toBe(true);
    expect(keyBetween(null, first) < first).toBe(true);
  });

  it('returns a key strictly between two neighbours, even adjacent ones', () => {
    for (const [a, b] of [['a', 'b'], ['a', 'a1'], ['az', 'b'], ['i', 'i1'], ['1', '2'], ['zz', 'zzz1']]) {
      const k = keyBetween(a, b);
      expect(k > a && k < b).toBe(true);
      expect(k.endsWith('0')).toBe(false);
    }
  });

  it('rejects keys that are out of order or invalid', () => {
    expect(() => keyBetween('b', 'a')).toThrow();
    expect(() => keyBetween('a', 'a')).toThrow();
    expect(() => keyBetween('a0', null)).toThrow();
    expect(() => keyBetween('A', null)).toThrow();
  });

  it('keeps the order after 2000 random inserts', () => {
    // Mirrors a real list: insert at a random index, compare with a plain array.
    let seed = 42;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    const keys: string[] = [];
    for (let n = 0; n < 2000; n++) {
      const i = Math.floor(rnd() * (keys.length + 1));
      keys.splice(i, 0, keyBetween(keys[i - 1] ?? null, keys[i] ?? null));
    }
    expect(keys.every((k, i) => i === 0 || keys[i - 1] < k)).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('stays short when always appending or always prepending', () => {
    let last: string | null = null;
    let first: string | null = null;
    for (let n = 0; n < 500; n++) {
      last = keyBetween(last, null);
      first = keyBetween(null, first);
    }
    expect(last!.length).toBeLessThan(25);
    expect(first!.length).toBeLessThan(45);
  });
});

describe('evenKeys', () => {
  it('returns increasing unique keys', () => {
    const keys = evenKeys(100);
    expect(keys.every((k, i) => i === 0 || keys[i - 1] < k)).toBe(true);
  });
});

describe('planPosition', () => {
  const list = (...positions: string[]) => positions.map((position, i) => ({ id: `c${i}`, position }));

  it('appends when no anchor is given', () => {
    const plan = planPosition(list('i', 'j'), {});
    expect(plan.position > 'j').toBe(true);
    expect(plan.rebalanced).toEqual([]);
  });

  it('puts the item after or before the anchor', () => {
    const s = list('i', 'j', 'k');
    const after = planPosition(s, { afterId: 'c0' }).position;
    expect(after > 'i' && after < 'j').toBe(true);
    const before = planPosition(s, { beforeId: 'c0' }).position;
    expect(before < 'i').toBe(true);
  });

  it('works on an empty list', () => {
    expect(planPosition([], {}).position).toBeTruthy();
  });

  it('rebalances when two neighbours share a position', () => {
    const s = list('i', 'i', 'j');
    const plan = planPosition(s, { afterId: 'c0' });
    expect(plan.rebalanced.length).toBeGreaterThan(0);
    const all = [...s.map((x) => ({ ...x, ...(plan.rebalanced.find((r) => r.id === x.id) ?? {}) }))];
    const c0 = all[0].position;
    const c1 = all[1].position;
    expect(c0 < plan.position && plan.position < c1).toBe(true);
  });

  it('rejects unknown anchors and both anchors at once', () => {
    expect(() => planPosition(list('i'), { afterId: 'nope' })).toThrow();
    expect(() => planPosition(list('i'), { afterId: 'c0', beforeId: 'c0' })).toThrow();
  });
});
