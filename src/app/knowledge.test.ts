import { beforeEach, describe, expect, it } from 'bun:test';
import { openStore, type SqliteStore } from '../infra/sqlite-store.ts';
import { getEntry, recordUsage, searchKnowledge, searchLog } from './knowledge.ts';
import type { NewEntry } from './store.ts';

const entry = (over: Partial<NewEntry>): NewEntry => ({
  id: 'K-1',
  projectId: null,
  kind: 'trap',
  title: 'Заголовок',
  symptoms: [],
  cause: 'причина',
  fix: 'решение',
  tags: [],
  ...over,
});

const school = { name: 'u7-school', host: 'laptop', path: '/school', remote: 'github.com/nurgeo/u7-school' };
const by = { person: 'nur', source: 'cli' } as const;
const hub = { name: 'u7-hub', host: 'laptop', path: '/hub', remote: 'github.com/nurgeo/u7-hub' };

describe('знания: поиск, просмотр, польза', () => {
  let store: SqliteStore;
  beforeEach(() => {
    store = openStore(':memory:');
    store.createProject(school);
    store.createProject(hub);
    store.insertEntry(
      entry({
        id: 'K-biome',
        projectId: 'u7-school',
        title: 'Biome схлопывает массивы JSON',
        symptoms: ['Formatter would have printed the following content'],
        tags: ['biome', 'json'],
      }),
    );
    store.insertEntry(
      entry({ id: 'K-ssh', title: 'ssh-деплой: bun не найден', symptoms: ['bash: line 1: bun: command not found'] }),
    );
    store.insertEntry(
      entry({ id: 'K-hub', projectId: 'u7-hub', title: 'markdown-it экранирует фигурные скобки json' }),
    );
  });

  it('ищет в своём проекте и в общем, но не в чужом проекте', () => {
    const res = searchKnowledge(store, { q: 'json', project: school, ...by });
    expect(res.map((r) => r.id)).toEqual(['K-biome']);
  });

  it('находит по дословному тексту ошибки', () => {
    const res = searchKnowledge(store, { q: 'zsh: bun: command not found', project: school, ...by });
    expect(res[0]?.id).toBe('K-ssh');
  });

  it('многострочный запрос: релевантность — по лучшей строке', () => {
    const line = 'zsh: bun: command not found';
    const [single] = searchKnowledge(store, { q: line, project: school, ...by });
    const q = `Exit code 127\nstarting deploy step one two three\n${line}`;
    expect(searchKnowledge(store, { q, project: school, ...by })[0]).toMatchObject({
      id: 'K-ssh',
      score: single?.score,
    });
  });

  it('симптом записи целиком внутри строки запроса — полное совпадение', () => {
    const q = 'deploy failed: bash: line 1: bun: command not found (retry 2)';
    expect(searchKnowledge(store, { q, project: school, ...by })[0]).toMatchObject({ id: 'K-ssh', score: 1 });
  });

  it('хук: строгая релевантность — по взаимной схожести с симптомом, а не по доле слов запроса', () => {
    const q = 'bun not found';
    const loose = searchKnowledge(store, { q, project: school, ...by })[0];
    const strict = searchKnowledge(store, { q, project: school, person: 'nur', source: 'hook' })[0];
    expect(loose?.score).toBe(1);
    expect(strict?.id).toBe('K-ssh');
    expect(strict?.score).toBeLessThan(0.9);
    const exact = searchKnowledge(store, {
      q: 'bash: line 7: bun: command not found',
      project: school,
      person: 'nur',
      source: 'hook',
    });
    expect(exact[0]?.score).toBeGreaterThanOrEqual(0.9);
  });

  it('без проекта (неизвестный путь) ищет только в общем', () => {
    const res = searchKnowledge(store, { q: 'json bun', project: { name: 'x', host: 'laptop', path: '/x' }, ...by });
    expect(res.map((r) => r.id)).toEqual(['K-ssh']);
  });

  it('не показывает архивные записи', () => {
    store.archiveEntry('K-biome');
    expect(searchKnowledge(store, { q: 'biome', project: school, ...by })).toEqual([]);
  });

  it('считает попадания в выдачу и открытия', () => {
    searchKnowledge(store, { q: 'biome', project: school, ...by });
    const e = getEntry(store, 'K-biome');
    expect(e?.found).toBe(1);
    expect(e?.opened).toBe(1);
  });

  it('записывает пользу и время последнего использования, неизвестную запись отклоняет', () => {
    expect(recordUsage(store, 'K-ssh', true)).toBe(true);
    expect(recordUsage(store, 'K-nope', true)).toBe(false);
    const e = getEntry(store, 'K-ssh');
    expect(e?.helped).toBe(1);
    expect(e?.lastUsedAt).not.toBeNull();
  });
});

describe('знания: журнал поисков', () => {
  let store: SqliteStore;
  beforeEach(() => {
    store = openStore(':memory:');
    store.createProject(school);
    store.insertEntry(entry({ id: 'K-ssh', title: 'ssh-деплой: bun не найден', symptoms: ['bun: command not found'] }));
  });

  it('пишет каждый поиск: кто, откуда, проект, сколько найдено, лучшее совпадение', () => {
    searchKnowledge(store, { q: 'bun: command not found', project: school, person: 'nur', source: 'mcp' });
    const [s] = searchLog(store, { from: '2000-01-01T00:00:00Z' }).items;
    expect(s).toMatchObject({ person: 'nur', source: 'mcp', projectId: 'u7-school', query: 'bun: command not found' });
    expect(s?.hits).toBe(1);
    expect(s?.topId).toBe('K-ssh');
    expect(s?.topScore).toBeGreaterThan(0.4);
  });

  it('пустой поиск тоже в журнале — промахи видны', () => {
    searchKnowledge(store, { q: 'совсем другое', project: school, ...by });
    const log = searchLog(store, { from: '2000-01-01T00:00:00Z' });
    expect(log.total).toBe(1);
    expect(log.misses).toBe(1);
    expect(log.items[0]).toMatchObject({ hits: 0, topId: null, topScore: null });
  });

  it('журнал — с даты, новые первыми; только промахи — по флагу', () => {
    searchKnowledge(store, { q: 'bun: command not found', project: school, ...by });
    searchKnowledge(store, { q: 'совсем другое', project: school, ...by });
    const all = searchLog(store, { from: '2000-01-01T00:00:00Z' });
    expect(all.items.map((i) => i.query)).toEqual(['совсем другое', 'bun: command not found']);
    expect(all).toMatchObject({ total: 2, misses: 1 });
    const misses = searchLog(store, { from: '2000-01-01T00:00:00Z', missesOnly: true });
    expect(misses.items.map((i) => i.query)).toEqual(['совсем другое']);
    expect(misses).toMatchObject({ total: 2, misses: 1 });
    expect(searchLog(store, { from: '2999-01-01T00:00:00Z' }).total).toBe(0);
  });
});
