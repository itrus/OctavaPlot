/**
 * Shown in place of an analysis view when what it shows is gone: the analysis itself (deleted elsewhere), or its table (deleted, or, for
 * an analysis that needs an XY table, changed to another type).
 */
export function GoneNotice({ what, xy = false }: { what: 'analysis' | 'table'; xy?: boolean }) {
  if (what === 'analysis') return <div className="empty">This analysis no longer exists.</div>;
  return <div className="empty">The table of this analysis is gone{xy ? ', or is not an XY table' : ''}.</div>;
}
