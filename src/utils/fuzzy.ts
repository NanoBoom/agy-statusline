export interface FuzzySearchRecord<T> {
  item: T;
  nameLower: string;
  typeLower: string;
  searchText: string;
  sortText: string;
  nameMask?: number;
  typeMask?: number;
  searchMask?: number;
}

export function letterMask(s: string): number {
  let mask = 0;
  for (let i = 0; i < s.length; i++) {
    const d = s.charCodeAt(i) - 97;
    if ((d >>> 0) < 26) mask |= 1 << d;
  }
  return mask;
}

function scoreMatch(target: string, q: string): number {
  if (target === q) return 1000;
  if (target.startsWith(q)) return 500;
  const subIdx = target.indexOf(q);
  if (subIdx >= 0) return 300 - subIdx;

  let qi = 0, consecutive = 0, score = 0;
  const tLen = target.length, qLen = q.length;
  let ti = target.indexOf(q[0]);
  if (ti === -1) return -1;
  for (; ti < tLen && qi < qLen; ti++) {
    if (target.charCodeAt(ti) === q.charCodeAt(qi)) {
      consecutive++;
      score += 10 + consecutive * 5;
      qi++;
    } else consecutive = 0;
  }
  return qi === qLen ? score : -1;
}

export function filterFuzzySearchRecords<T>(records: FuzzySearchRecord<T>[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return records.map((r) => r.item);
  const qMask = letterMask(q);

  const matched: { item: T; sortText: string; score: number }[] = [];
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const sm = r.searchMask ?? (r.searchMask = letterMask(r.searchText));
    if ((sm & qMask) !== qMask) continue;
    const nm = r.nameMask ?? (r.nameMask = letterMask(r.nameLower));
    const tm = r.typeMask ?? (r.typeMask = letterMask(r.typeLower));
    const ns = (nm & qMask) === qMask ? scoreMatch(r.nameLower, q) * 2 : -2;
    const ts = (tm & qMask) === qMask ? scoreMatch(r.typeLower, q) * 1.5 : -1.5;
    let best = ns > ts ? ns : ts;
    if (best < 1000) {
      const ss = scoreMatch(r.searchText, q);
      if (ss > best) best = ss;
    }
    if (best > 0) matched.push({ item: r.item, sortText: r.sortText, score: best });
  }
  matched.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.sortText < b.sortText ? -1 : a.sortText > b.sortText ? 1 : 0));
  return matched.map((m) => m.item);
}
