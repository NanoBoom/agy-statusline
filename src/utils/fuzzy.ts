export interface FuzzySearchRecord<T> {
  item: T;
  name: string;
  type: string;
  description: string;
  searchText: string;
  sortText: string;
  secondarySortText: string;
}

function scoreMatch(target: string, query: string): number {
  if (!query) return 1;
  const lowerTarget = target.toLowerCase();
  const lowerQuery = query.toLowerCase().trim();
  if (!lowerQuery) return 1;

  if (lowerTarget === lowerQuery) return 1000;
  if (lowerTarget.startsWith(lowerQuery)) return 500;
  const subIdx = lowerTarget.indexOf(lowerQuery);
  if (subIdx >= 0) return 300 - subIdx;

  // Subsequence fuzzy match
  let qi = 0;
  let consecutive = 0;
  let score = 0;
  for (let ti = 0; ti < lowerTarget.length && qi < lowerQuery.length; ti++) {
    if (lowerTarget[ti] === lowerQuery[qi]) {
      consecutive++;
      score += 10 + consecutive * 5;
      qi++;
    } else {
      consecutive = 0;
    }
  }
  return qi === lowerQuery.length ? score : -1;
}

export function filterFuzzySearchRecords<T>(
  records: FuzzySearchRecord<T>[],
  query: string,
): T[] {
  const trimmed = query.trim();
  if (!trimmed) {
    return records.map((r) => r.item);
  }

  return records
    .map((r) => {
      const nameScore = scoreMatch(r.name, trimmed);
      const typeScore = scoreMatch(r.type, trimmed);
      const textScore = scoreMatch(r.searchText, trimmed);
      const best = Math.max(nameScore * 2, typeScore * 1.5, textScore);
      return { record: r, score: best };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.record.sortText.localeCompare(b.record.sortText);
    })
    .map((entry) => entry.record.item);
}

export function getMatchSegments(
  text: string,
  query: string,
): { text: string; matched: boolean }[] {
  const q = query.trim().toLowerCase();
  if (!q) return [{ text, matched: false }];

  const lower = text.toLowerCase();
  const idx = lower.indexOf(q);
  if (idx >= 0) {
    const out: { text: string; matched: boolean }[] = [];
    if (idx > 0) out.push({ text: text.slice(0, idx), matched: false });
    out.push({ text: text.slice(idx, idx + q.length), matched: true });
    if (idx + q.length < text.length) {
      out.push({ text: text.slice(idx + q.length), matched: false });
    }
    return out;
  }

  return [{ text, matched: false }];
}
