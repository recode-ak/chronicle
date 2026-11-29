import { describe, expect, it } from 'bun:test';
import type { SearchHit } from '../app/knowledge.ts';
import { hint } from './hint.ts';

const hit = (id: string, score: number): SearchHit => ({ id, scope: 'global', kind: 'trap', title: `T ${id}`, score });

const deps = (hits: SearchHit[]) => {
  const queries: string[] = [];
  const seen = new Set<string>();
  return {
    queries,
    seen,
    search: async (q: string) => {
      queries.push(q);
      return hits;
    },
  };
};

const failed = { tool_name: 'Bash', error: 'Exit code 127\nbash: line 1: bun: command not found', session_id: 's1' };

describe('hint — подсказка из базы ловушек при упавшей команде', () => {
  it('ищет по строкам ошибки и подсказывает сильные совпадения', async () => {
    const d = deps([hit('K-1', 1), hit('K-2', 0.9), hit('K-3', 0.8)]);
    const out = await hint(failed, d);
    expect(d.queries).toEqual(['bash: line 1: bun: command not found']);
    const ctx = out?.hookSpecificOutput.additionalContext ?? '';
    expect(out?.hookSpecificOutput.hookEventName).toBe('PostToolUseFailure');
    expect(ctx).toContain('[K-1] T K-1');
    expect(ctx).toContain('[K-2]');
    expect(ctx).not.toContain('K-3');
    expect(ctx).toContain('chronicle show K-1');
  });

  it('не Bash, нет строк ошибки, нет сильных совпадений — молчит', async () => {
    expect(await hint({ ...failed, tool_name: 'Read' }, deps([hit('K-1', 1)]))).toBeNull();
    const quiet = deps([hit('K-1', 1)]);
    expect(await hint({ ...failed, error: 'Exit code 1' }, quiet)).toBeNull();
    expect(quiet.queries).toEqual([]);
    expect(await hint(failed, deps([hit('K-3', 0.5)]))).toBeNull();
  });

  it('одну запись в сессии подсказывает один раз', async () => {
    const d = deps([hit('K-1', 1)]);
    expect(await hint(failed, d)).not.toBeNull();
    expect(await hint(failed, d)).toBeNull();
  });

  it('команды самого chronicle не подсказывает', async () => {
    const d = deps([hit('K-1', 1)]);
    expect(await hint({ ...failed, tool_input: { command: 'chronicle search "x"' } }, d)).toBeNull();
  });

  it('сервис недоступен — молчит, работу агента не ломает', async () => {
    const d = { seen: new Set<string>(), search: async () => Promise.reject(new Error('timeout')) };
    expect(await hint(failed, d)).toBeNull();
  });
});
