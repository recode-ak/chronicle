import { describe, expect, it } from 'bun:test';
import { formatSearchLog } from './format.ts';

describe('formatSearchLog', () => {
  it('итог и строки: время, проект, источник, число находок, запрос', () => {
    const text = formatSearchLog(
      {
        total: 4,
        misses: 1,
        items: [
          {
            at: '2026-11-29T05:12:00.000Z',
            person: 'nur',
            source: 'cli',
            projectId: 'u7-school',
            query: 'bun: command not found',
            hits: 0,
            topId: null,
            topScore: null,
          },
          {
            at: '2026-11-28T05:12:00.000Z',
            person: 'nur',
            source: 'mcp',
            projectId: null,
            query: 'pasted_content',
            hits: 2,
            topId: 'K-1',
            topScore: 0.8,
          },
        ],
      },
      { days: 7, timeZone: 'Asia/Oral' },
    );
    expect(text).toBe(
      [
        'Поиски за 7 дн.: 4, промахов 1 (25%)',
        '2026-11-29 10:12  u7-school  cli  —            bun: command not found',
        '2026-11-28 10:12  global     mcp  2 · K-1 0.8  pasted_content',
      ].join('\n'),
    );
  });

  it('пустой журнал', () => {
    expect(formatSearchLog({ total: 0, misses: 0, items: [] }, { days: 30, timeZone: 'Asia/Oral' })).toBe(
      'Поиски за 30 дн.: 0',
    );
  });
});
