// src/lib/merge3.ts
// Three-way merge for AIMS collections. When two people save the same shared
// collection at once (e.g. 8 am check-ins), the second save is rejected with
// a conflict; instead of making them choose whose work to lose, the client
// merges: base = the server copy it last saw, local = its own copy, remote =
// the server copy now. Records are matched by `id`. Edits on both sides are
// kept (field by field), additions on both sides are kept, and a record that
// one side deleted stays deleted unless the other side changed it.

type Json = unknown;

const same = (a: Json, b: Json): boolean => JSON.stringify(a) === JSON.stringify(b);
const isObj = (v: Json): v is Record<string, Json> => v !== null && typeof v === 'object' && !Array.isArray(v);
const idOf = (v: Json): string | null => (isObj(v) && (typeof v.id === 'string' || typeof v.id === 'number') ? String(v.id) : null);
const isIdArray = (v: Json): v is Record<string, Json>[] => Array.isArray(v) && v.every((x) => idOf(x) !== null);

export function merge3(base: Json, local: Json, remote: Json): Json {
  if (same(local, remote)) return local;
  if (base !== undefined && same(local, base)) return remote;
  if (base !== undefined && same(remote, base)) return local;

  // Lists of records with ids: merge record by record.
  if (isIdArray(local) && isIdArray(remote) && (base === undefined || base === null || isIdArray(base))) {
    const b = new Map((Array.isArray(base) ? base : []).map((x) => [idOf(x)!, x]));
    const l = new Map(local.map((x) => [idOf(x)!, x]));
    const r = new Map(remote.map((x) => [idOf(x)!, x]));
    const keep = new Map<string, Json>();
    for (const id of new Set([...l.keys(), ...r.keys()])) {
      const bi = b.get(id), li = l.get(id), ri = r.get(id);
      if (li !== undefined && ri !== undefined) keep.set(id, merge3(bi, li, ri));
      else if (li !== undefined) { if (!(bi !== undefined && same(li, bi))) keep.set(id, li); } // else: deleted remotely, untouched here
      else if (ri !== undefined) { if (!(bi !== undefined && same(ri, bi))) keep.set(id, ri); } // else: deleted here, untouched remotely
    }
    // Local order first; records only the other side has go where they sit remotely.
    const out: Json[] = local.filter((x) => keep.has(idOf(x)!)).map((x) => keep.get(idOf(x)!));
    remote.forEach((x, idx) => {
      const id = idOf(x)!;
      if (!l.has(id) && keep.has(id)) out.splice(Math.min(idx, out.length), 0, keep.get(id));
    });
    return out;
  }

  // Objects: merge key by key.
  if (isObj(local) && isObj(remote)) {
    const bo = isObj(base) ? base : {};
    const out: Record<string, Json> = {};
    for (const k of new Set([...Object.keys(local), ...Object.keys(remote)])) {
      const inL = k in local, inR = k in remote, inB = k in bo;
      if (inL && inR) out[k] = merge3(inB ? bo[k] : undefined, local[k], remote[k]);
      else if (inL) { if (!(inB && same(local[k], bo[k]))) out[k] = local[k]; }
      else if (inR) { if (!(inB && same(remote[k], bo[k]))) out[k] = remote[k]; }
    }
    return out;
  }

  // Plain lists without ids: keep everything from both, without duplicates.
  if (Array.isArray(local) && Array.isArray(remote)) {
    const seen = new Set(local.map((x) => JSON.stringify(x)));
    return [...local, ...remote.filter((x) => !seen.has(JSON.stringify(x)))];
  }

  // Both changed a single value: this person's change wins.
  return local;
}
