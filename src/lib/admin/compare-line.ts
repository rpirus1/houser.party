/** The compare-page line of the Publish summary (P-01e). No imports: the client screen uses it. */
export interface CompareChange {
  /** The comparison's slug and title. */
  slug: string;
  title: string;
  side: 'a' | 'b';
  /** The track now chosen; `null`: "follow #1". */
  to: { id: string; title: string; artist: string } | null;
}

/** "Afro house vs organic house: side A → Title (Artist)" or "→ follow #1". */
export function compareLine(c: CompareChange): string {
  const to = c.to ? `${c.to.title}${c.to.artist ? ` (${c.to.artist})` : ''}` : 'follow #1';
  return `${c.title}: side ${c.side.toUpperCase()} → ${to}`;
}
