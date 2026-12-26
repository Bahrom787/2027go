/**
 * The core of synchronisation between devices: a three-way merge of two copies of the data.
 *
 * `base` is the state both devices agreed on at their last synchronisation; `mine` and `theirs` are the
 * states of this device and of the other one now. A change made on one side only is taken as it is.
 * When both sides changed the same record in different ways, nothing is chosen silently: the record is
 * reported as a conflict, this device's version stays in the result, and the person picks.
 *
 * The merge knows nothing about the meaning of the data. It walks the structure: a list of records that
 * carry an `id` is merged record by record; anything else (a number, a text, a settings object, a list of
 * plain values) is merged as one value. So a field added in a later version of the app is merged without
 * any change here. The result is passed through the same check as any imported data before it is used.
 *
 * Nothing here sends or receives anything: transport and encryption are separate layers, see docs/SYNC.md.
 */

export interface Conflict {
  /** Where the value lives, e.g. `tasks` or `kb.notes`. */
  path: string;
  /** The record's id; empty for a plain value. */
  id: string;
  kind: 'changed-both' | 'changed-here-deleted-there' | 'deleted-here-changed-there';
  /** For a record changed on both devices: the fields whose values differ. The other fields are already merged. */
  fields: string[];
  /** The whole record (or value) as this device would keep it, and as the other device would; null where it was deleted. */
  mine: unknown;
  theirs: unknown;
}

export interface MergeResult<T> {
  data: T;
  conflicts: Conflict[];
  /** How many records and values were taken from the other device, and how many of this device's changes were kept. */
  taken: number;
  kept: number;
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isRecordList = (v: unknown): v is (Rec & { id: string })[] => Array.isArray(v) && v.length > 0 && v.every((x) => isRec(x) && typeof x.id === 'string');

/** Text that is the same for equal values whatever the order of their fields. */
export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (isRec(value)) return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
  // A value that is not there is not the same as an empty one.
  return value === undefined ? '\u0000' : JSON.stringify(value);
}
const same = (a: unknown, b: unknown) => stable(a) === stable(b);

interface Run {
  conflicts: Conflict[];
  taken: number;
  kept: number;
}
const list = (v: unknown) => (isRecordList(v) ? v : []);
const bothLists = (a: unknown, b: unknown) => (isRecordList(a) || isRecordList(b)) && (Array.isArray(a) || a === undefined) && (Array.isArray(b) || b === undefined);

/**
 * Merges one record changed on both devices, field by field. Fields changed on one side only are taken;
 * fields changed on both sides in different ways are listed, and `prefer` decides whose value stands.
 */
function mergeRecord(was: Rec | undefined, here: Rec, there: Rec, prefer: 'mine' | 'theirs'): { value: Rec; fields: string[] } {
  const value: Rec = {};
  const fields: string[] = [];
  for (const key of new Set([...Object.keys(here), ...Object.keys(there)])) {
    const a = here[key];
    const b = there[key];
    const w = was?.[key];
    let chosen: unknown;
    if (same(a, b)) chosen = a;
    else if (same(w, a)) chosen = b;
    else if (same(w, b)) chosen = a;
    else {
      chosen = prefer === 'mine' ? a : b;
      let merged = false;
      if (bothLists(a, b)) {
        // A list of records inside a record (stages of a goal, steps of a project) is merged record by record;
        // if that leaves nothing to ask about, the field is not a conflict.
        const sub: Run = { conflicts: [], taken: 0, kept: 0 };
        const inner = mergeList(key, list(w), list(a), list(b), sub);
        if (sub.conflicts.length === 0) {
          chosen = inner;
          merged = true;
        }
      }
      if (!merged) fields.push(key);
    }
    if (chosen !== undefined) value[key] = chosen;
  }
  return { value, fields };
}

function mergeList(path: string, base: (Rec & { id: string })[], mine: (Rec & { id: string })[], theirs: (Rec & { id: string })[], run: Run): unknown[] {
  const b = new Map(base.map((x) => [x.id, x]));
  const m = new Map(mine.map((x) => [x.id, x]));
  const t = new Map(theirs.map((x) => [x.id, x]));
  const out: unknown[] = [];
  // This device's order is kept; records that exist only on the other device follow in their order.
  for (const id of [...m.keys(), ...[...t.keys()].filter((key) => !m.has(key))]) {
    const was = b.get(id);
    const here = m.get(id);
    const there = t.get(id);
    if (here && there) {
      if (same(here, there)) out.push(here);
      else if (was && same(was, here)) {
        out.push(there);
        run.taken++;
      } else if (was && same(was, there)) {
        out.push(here);
        run.kept++;
      } else {
        const kept = mergeRecord(was, here, there, 'mine');
        out.push(kept.value);
        if (kept.fields.length > 0) run.conflicts.push({ path, id, kind: 'changed-both', fields: kept.fields, mine: kept.value, theirs: mergeRecord(was, here, there, 'theirs').value });
        else run.taken++;
      }
    } else if (here) {
      if (!was) {
        out.push(here);
        run.kept++;
      } else if (same(was, here)) run.taken++; // deleted there, untouched here: the deletion is taken
      else {
        out.push(here);
        run.conflicts.push({ path, id, kind: 'changed-here-deleted-there', fields: [], mine: here, theirs: null });
      }
    } else if (there) {
      if (!was) {
        out.push(there);
        run.taken++;
      } else if (same(was, there)) run.kept++; // deleted here, untouched there: the deletion stays
      else run.conflicts.push({ path, id, kind: 'deleted-here-changed-there', fields: [], mine: null, theirs: there });
    }
  }
  return out;
}

function mergeValue(path: string, base: unknown, mine: unknown, theirs: unknown, run: Run): unknown {
  if (same(mine, theirs)) return mine;
  if (same(base, mine)) {
    run.taken++;
    return theirs;
  }
  if (same(base, theirs)) {
    run.kept++;
    return mine;
  }
  if (bothLists(mine, theirs)) return mergeList(path, list(base), list(mine), list(theirs), run);
  if (isRec(mine) && isRec(theirs)) {
    const was = isRec(base) ? base : {};
    const out: Rec = {};
    for (const key of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const value = mergeValue(path ? `${path}.${key}` : key, was[key], mine[key], theirs[key], run);
      if (value !== undefined) out[key] = value;
    }
    return out;
  }
  run.conflicts.push({ path, id: '', kind: 'changed-both', fields: [], mine, theirs });
  return mine;
}

/**
 * Merges this device's data with the other device's. `base` is null at the very first synchronisation:
 * then records that exist on one side only are all kept, and records that differ are conflicts.
 */
export function mergeData<T>(base: T | null, mine: T, theirs: T): MergeResult<T> {
  const run: Run = { conflicts: [], taken: 0, kept: 0 };
  const data = mergeValue('', base ?? undefined, mine, theirs, run) as T;
  return { data, conflicts: run.conflicts, taken: run.taken, kept: run.kept };
}

/**
 * Applies the person's choices to the merged data: for every conflict, `theirs` puts the other device's
 * version in place of this device's. A conflict that is not on the list keeps this device's version.
 */
export function resolveConflicts<T>(data: T, conflicts: Conflict[], choices: ('mine' | 'theirs')[]): T {
  let out: unknown = structuredClone(data);
  conflicts.forEach((conflict, i) => {
    if (choices[i] !== 'theirs') return;
    const keys = conflict.path === '' ? [] : conflict.path.split('.');
    const set = (node: unknown, depth: number): unknown => {
      if (depth === keys.length) {
        if (!conflict.id) return conflict.theirs;
        const list = Array.isArray(node) ? node : [];
        const without = list.filter((x) => !(isRec(x) && x.id === conflict.id));
        if (conflict.theirs === null) return without;
        const at = list.findIndex((x) => isRec(x) && x.id === conflict.id);
        return at < 0 ? [...list, conflict.theirs] : list.map((x, n) => (n === at ? conflict.theirs : x));
      }
      const rec = isRec(node) ? node : {};
      const key = keys[depth] as string;
      return { ...rec, [key]: set(rec[key], depth + 1) };
    };
    out = set(out, 0);
  });
  return out as T;
}
