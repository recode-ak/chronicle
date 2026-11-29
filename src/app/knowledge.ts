import { queryScore, similarity, stems } from '../domain/similarity.ts';
import type { KnowledgeEntry, ProjectRef, Store, StoredSearch } from './store.ts';

export interface SearchHit {
  id: string;
  /** 'global' или ID проекта */
  scope: string;
  kind: KnowledgeEntry['kind'];
  title: string;
  score: number;
}

/** Откуда пришёл поиск: CLI (`chronicle search`), MCP (`knowledge_search`), хук упавшей команды (`chronicle hint`) */
export type SearchSource = 'cli' | 'mcp' | 'hook';

/** Кто ищет — для журнала поисков */
export interface Searcher {
  person: string | null;
  source: SearchSource;
}

export interface SearchQuery extends Searcher {
  q: string;
  /** Откуда ищут: по нему определяется проект; записи чужих проектов не показываются */
  project: ProjectRef;
  limit?: number;
  minScore?: number;
}

/** Текст записи для поиска: дословные симптомы — главный ключ. */
export function entryText(e: Pick<KnowledgeEntry, 'id' | 'title' | 'symptoms' | 'tags'>): string {
  return [e.id, e.title, ...e.symptoms, ...e.tags].join(' ');
}

/** Симптом короче — слишком общий («No such file or directory»), чтобы его вхождение в запрос считать совпадением */
const MIN_SYMPTOM_IN_QUERY = 30;

/**
 * Релевантность запроса записи, 0..1. Многострочный запрос (вывод упавшей команды) — по лучшей строке.
 * Дословный симптом записи внутри запроса — 1: в выводе вокруг ошибки бывают пути и числа этого запуска.
 */
function relevance(q: string, e: KnowledgeEntry, source: SearchSource): number {
  const lower = q.toLowerCase();
  if (e.symptoms.some((s) => s.length >= MIN_SYMPTOM_IN_QUERY && lower.includes(s.toLowerCase()))) return 1;
  const lines = q.split('\n').filter((l) => l.trim() !== '');
  if (source === 'hook') return symptomScore(lines, e.symptoms);
  const text = entryText(e);
  return lines.length <= 1 ? queryScore(q, text) : Math.max(...lines.map((l) => queryScore(l, text)));
}

/**
 * Строгая релевантность для хука (агент не просил подсказку — шум недопустим): лучшая взаимная
 * схожесть строки ошибки с дословным симптомом записи. Доля слов запроса в тексте записи
 * (обычный поиск) здесь даёт ложные совпадения: «ls: … Нет такого файла» находит что угодно.
 */
function symptomScore(lines: string[], symptoms: string[]): number {
  let best = 0;
  for (const line of lines) {
    const ls = stems(line);
    for (const s of symptoms) best = Math.max(best, similarity(ls, stems(s)));
  }
  return best;
}

/** Нечёткий поиск из рабочего каталога агента: проект определяется по remote или host+path. */
export function searchKnowledge(store: Store, query: SearchQuery): SearchHit[] {
  return searchEntries(store, { ...query, projectId: store.matchProject(query.project) });
}

/**
 * Нечёткий поиск по активным записям проекта (null — только общие) и общего scope;
 * учитывает попадание в выдачу и пишет поиск в журнал (пустой — тоже: так видны промахи).
 */
export function searchEntries(
  store: Store,
  query: Searcher & { q: string; projectId: string | null; limit?: number; minScore?: number },
): SearchHit[] {
  const { q, projectId, limit = 10, minScore = 0.4 } = query;

  const hits = store
    .activeEntries(projectId)
    .map((e) => ({
      id: e.id,
      scope: e.projectId ?? 'global',
      kind: e.kind,
      title: e.title,
      score: relevance(q, e, query.source),
    }))
    .filter((h) => h.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  store.markFound(hits.map((h) => h.id));
  const top = hits[0];
  store.insertSearch({
    person: query.person,
    source: query.source,
    projectId,
    query: q,
    hits: hits.length,
    topId: top?.id ?? null,
    topScore: top ? Math.round(top.score * 1000) / 1000 : null,
  });
  return hits;
}

export interface SearchLog {
  /** Поисков с даты */
  total: number;
  /** Из них пустых */
  misses: number;
  /** Новые первыми; при missesOnly — только пустые */
  items: StoredSearch[];
}

/** Журнал поисков с даты: сколько искали, сколько промахов и что именно. */
export function searchLog(store: Store, query: { from: string; missesOnly?: boolean; limit?: number }): SearchLog {
  const all = store.searchesSince(query.from);
  const misses = all.filter((s) => s.hits === 0);
  return {
    total: all.length,
    misses: misses.length,
    items: (query.missesOnly ? misses : all).slice(0, query.limit ?? 50),
  };
}

/** Запись целиком; учитывает открытие. */
export function getEntry(store: Store, id: string): KnowledgeEntry | null {
  if (!store.getEntry(id)) return null;
  store.markOpened(id);
  return store.getEntry(id);
}

/** Отметка пользы вне отчёта сегмента; false — записи нет. */
export function recordUsage(store: Store, id: string, helped: boolean | null): boolean {
  if (!store.getEntry(id)) return false;
  store.insertUsage(id, null, helped);
  return true;
}
