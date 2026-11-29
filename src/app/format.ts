/** Текстовое представление записи знаний — для CLI и MCP. */
import type { SearchLog } from './knowledge.ts';
import type { KnowledgeEntry } from './store.ts';

export function formatEntry(e: KnowledgeEntry): string {
  const lines = [`# ${e.title}`, '', `- **${e.id}** (${e.kind}, ${e.projectId ?? 'global'})`];
  if (e.symptoms.length > 0) lines.push('', '## Симптомы', ...e.symptoms.map((s) => `- \`${s}\``));
  lines.push('', '## Причина', e.cause, '', '## Решение', e.fix);
  if (e.tags.length > 0) lines.push('', `Теги: ${e.tags.join(', ')}`);
  return lines.join('\n');
}

/** Журнал поисков для `chronicle searches`: итог и по строке на поиск; «—» — промах. */
export function formatSearchLog(log: SearchLog, opts: { days: number; timeZone: string }): string {
  const head = `Поиски за ${opts.days} дн.: ${log.total}`;
  if (log.total === 0) return head;
  const share = Math.round((log.misses / log.total) * 100);
  const rows = log.items.map((s) => [
    new Date(s.at).toLocaleString('sv-SE', { timeZone: opts.timeZone }).slice(0, 16),
    s.projectId ?? 'global',
    s.source,
    s.hits === 0 ? '—' : `${s.hits} · ${s.topId} ${s.topScore}`,
    s.query,
  ]);
  const widths = [0, 1, 2, 3].map((i) => Math.max(...rows.map((r) => (r[i] ?? '').length)));
  const lines = rows.map((r) =>
    r.map((cell, i) => (i < widths.length ? cell.padEnd(widths[i] ?? 0) : cell)).join('  '),
  );
  return [`${head}, промахов ${log.misses} (${share}%)`, ...lines].join('\n');
}
