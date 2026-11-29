/**
 * `chronicle hint --hook` — хук PostToolUseFailure Claude Code: упала команда Bash —
 * ищем по строкам ошибки в базе ловушек и подсказываем агенту сильные совпадения.
 * Агенту не нужно помнить про recall; при слабом совпадении, сбое сети и повторе — тишина.
 */
import type { SearchHit } from '../app/knowledge.ts';
import { errorLines } from '../domain/error-lines.ts';

/** Вход хука (лишние поля игнорируются) */
export interface HintInput {
  tool_name?: string;
  tool_input?: { command?: unknown };
  error?: unknown;
  session_id?: string;
  cwd?: string;
}

export interface HintOutput {
  hookSpecificOutput: { hookEventName: 'PostToolUseFailure'; additionalContext: string };
}

export interface HintDeps {
  /** Поиск по строкам ошибки (многострочный запрос) */
  search(q: string): Promise<SearchHit[]>;
  /** Уже подсказанные в этой сессии записи */
  seen: { has(id: string): boolean; add(id: string): unknown };
}

/**
 * Порог «сильного» совпадения (строгая релевантность хука, `knowledge.ts`): на 194 реальных
 * упавших командах (2026-11-29) при 0.9 подсказка была у ~7%, почти все по делу; ниже — в основном шум.
 */
export const MIN_HINT_SCORE = 0.9;
const MAX_HINTS = 2;

export async function hint(input: HintInput, deps: HintDeps): Promise<HintOutput | null> {
  if (input.tool_name !== 'Bash' || typeof input.error !== 'string') return null;
  const command = typeof input.tool_input?.command === 'string' ? input.tool_input.command : '';
  if (/^\s*chronicle\b/.test(command)) return null;
  const lines = errorLines(input.error);
  if (lines.length === 0) return null;

  let hits: SearchHit[];
  try {
    hits = await deps.search(lines.join('\n'));
  } catch {
    return null;
  }
  const fresh = hits.filter((h) => h.score >= MIN_HINT_SCORE && !deps.seen.has(h.id)).slice(0, MAX_HINTS);
  if (fresh.length === 0) return null;
  for (const h of fresh) deps.seen.add(h.id);

  const additionalContext = [
    'chronicle: в базе ловушек есть похожее на эту ошибку:',
    ...fresh.map((h) => `• [${h.id}] ${h.title} — \`chronicle show ${h.id}\``),
    'Если подходит — открой запись и примени решение; нет — чини как обычно.',
  ].join('\n');
  return { hookSpecificOutput: { hookEventName: 'PostToolUseFailure', additionalContext } };
}
