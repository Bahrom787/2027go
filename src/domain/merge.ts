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
  /** The record's id (or its date, for lists kept by date); empty for a plain value. */
  id: string;
  /** Which field identifies the record in its list. */
  key: 'id' | 'date' | '';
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

/** Places where a question would be pointless: both devices' additions are added up, or the further marker wins. */
export interface MergeRules {
  /** Paths of numbers that both devices add to (a count of the day): the two increases are summed. */
  sum?: RegExp[];
  /** Fields of records, by the path of their list, where the larger value is taken. */
  maxFields?: Record<string, string[]>;
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
type Key = 'id' | 'date';
/** How the records of a list are told apart: by `id`, or by `date` where there is one record a day (sleep, values of an indicator). */
function listKey(v: unknown): Key | null {
  if (!Array.isArray(v) || v.length === 0 || !v.every(isRec)) return null;
  for (const key of ['id', 'date'] as const) {
    const seen = new Set(v.map((x) => x[key]));
    if (v.every((x) => typeof x[key] === 'string') && seen.size === v.length) return key;
  }
  return null;
}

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
  rules: MergeRules;
}
const list = (v: unknown, key: Key) => (listKey(v) === key ? (v as Rec[]) : []);
const empty = (v: unknown) => v === undefined || (Array.isArray(v) && v.length === 0);
/** The key two values can be merged by as lists of records; null when they are not such lists. */
function sharedKey(a: unknown, b: unknown): Key | null {
  const key = listKey(a) ?? listKey(b);
  if (!key) return null;
  return (empty(a) || listKey(a) === key) && (empty(b) || listKey(b) === key) ? key : null;
}

/**
 * Merges one record changed on both devices, field by field. Fields changed on one side only are taken;
 * fields changed on both sides in different ways are listed, and `prefer` decides whose value stands.
 */
function mergeRecord(was: Rec | undefined, here: Rec, there: Rec, prefer: 'mine' | 'theirs', larger: string[] = []): { value: Rec; fields: string[] } {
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
      const inside = sharedKey(a, b);
      if (larger.includes(key) && typeof a === 'number' && typeof b === 'number') {
        chosen = Math.max(a, b);
        merged = true;
      } else if (inside) {
        // A list of records inside a record (stages of a goal, values of an indicator) is merged record by record;
        // if that leaves nothing to ask about, the field is not a conflict.
        const sub: Run = { conflicts: [], taken: 0, kept: 0, rules: {} };
        const inner = mergeList(key, inside, list(w, inside), list(a, inside), list(b, inside), sub);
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

function mergeList(path: string, key: Key, base: Rec[], mine: Rec[], theirs: Rec[], run: Run): unknown[] {
  const b = new Map(base.map((x) => [x[key] as string, x]));
  const m = new Map(mine.map((x) => [x[key] as string, x]));
  const t = new Map(theirs.map((x) => [x[key] as string, x]));
  const larger = run.rules.maxFields?.[path] ?? [];
  const out: unknown[] = [];
  // Order matters for some lists (tiles on the home screen, analytics blocks). The order of the records both sides
  // still hold is compared with the base: if only the other device moved them, its order is taken; otherwise this
  // device's order is kept. Records that exist on one side only follow in that side's order.
  const common = new Set([...b.keys()].filter((id) => m.has(id) && t.has(id)));
  const order = (list: Rec[]) => list.map((x) => x[key] as string).filter((id) => common.has(id)).join('\u0000');
  const theirsLead = order(mine) === order(base) && order(theirs) !== order(base);
  const [first, second] = theirsLead ? [t, m] : [m, t];
  for (const id of [...first.keys(), ...[...second.keys()].filter((other) => !first.has(other))]) {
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
        const kept = mergeRecord(was, here, there, 'mine', larger);
        out.push(kept.value);
        if (kept.fields.length > 0) run.conflicts.push({ path, id, key, kind: 'changed-both', fields: kept.fields, mine: kept.value, theirs: mergeRecord(was, here, there, 'theirs', larger).value });
        else run.taken++;
      }
    } else if (here) {
      if (!was) {
        out.push(here);
        run.kept++;
      } else if (same(was, here)) run.taken++; // deleted there, untouched here: the deletion is taken
      else {
        out.push(here);
        run.conflicts.push({ path, id, key, kind: 'changed-here-deleted-there', fields: [], mine: here, theirs: null });
      }
    } else if (there) {
      if (!was) {
        out.push(there);
        run.taken++;
      } else if (same(was, there)) run.kept++; // deleted here, untouched there: the deletion stays
      else run.conflicts.push({ path, id, key, kind: 'deleted-here-changed-there', fields: [], mine: null, theirs: there });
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
  const key = sharedKey(mine, theirs);
  if (key) return mergeList(path, key, list(base, key), list(mine, key), list(theirs, key), run);
  if (typeof mine === 'number' && typeof theirs === 'number' && run.rules.sum?.some((rule) => rule.test(path))) {
    // Both devices added to the same count: the increases are summed.
    const was = typeof base === 'number' ? base : 0;
    run.taken++;
    return was + (mine - was) + (theirs - was);
  }
  if (isRec(mine) && isRec(theirs)) {
    const was = isRec(base) ? base : {};
    const out: Rec = {};
    for (const key of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const value = mergeValue(path ? `${path}.${key}` : key, was[key], mine[key], theirs[key], run);
      if (value !== undefined) out[key] = value;
    }
    return out;
  }
  run.conflicts.push({ path, id: '', key: '', kind: 'changed-both', fields: [], mine, theirs });
  return mine;
}

/**
 * Merges this device's data with the other device's. `base` is null at the very first synchronisation:
 * then records that exist on one side only are all kept, and records that differ are conflicts.
 */
export function mergeData<T>(base: T | null, mine: T, theirs: T, rules: MergeRules = {}): MergeResult<T> {
  const run: Run = { conflicts: [], taken: 0, kept: 0, rules };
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
        const field = conflict.key || 'id';
        const without = list.filter((x) => !(isRec(x) && x[field] === conflict.id));
        if (conflict.theirs === null) return without;
        const at = list.findIndex((x) => isRec(x) && x[field] === conflict.id);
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

/**
 * How many records differ between two states: added, changed or removed ones, and plain values that differ.
 * Used to tell the person how much is waiting to be sent.
 */
export function countChanges(before: unknown, after: unknown): number {
  if (same(before, after)) return 0;
  const key = sharedKey(before, after);
  if (key) {
    const was = new Map(list(before, key).map((x) => [x[key] as string, x]));
    const now = new Map(list(after, key).map((x) => [x[key] as string, x]));
    let count = 0;
    for (const [id, record] of now) if (!was.has(id) || !same(was.get(id), record)) count++;
    for (const id of was.keys()) if (!now.has(id)) count++;
    return count;
  }
  if (isRec(before) && isRec(after)) {
    let count = 0;
    for (const field of new Set([...Object.keys(before), ...Object.keys(after)])) count += countChanges(before[field], after[field]);
    return count;
  }
  return 1;
}
