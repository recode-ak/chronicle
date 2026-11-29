/** Строки ошибки из вывода упавшей команды — запросы к базе ловушек (хук `chronicle hint`). */

/** Признаки ошибки в строке (англ. и рус. сообщения инструментов) */
const ERROR =
  /error|fail|fatal|denied|not found|cannot|can't|unable|invalid|exception|refused|timed? ?out|no such|unknown|unexpected|missing|ошибк|не найден|не удалось|невозможно|нет такого|отказ/i;

/** Общие строки обёрток: сами по себе ничего не говорят о причине */
const NOISE = [
  /^Exit code \d+$/,
  /^error: script ".*" exited with code \d+$/,
  /^\d+ fail$/,
  /^Ran \d+ tests?/,
  // отказы самого харнесса Claude Code: агент видит их и так, это не ошибка команды
  /auto mode classifier/,
  // разведка: агент проверяет, есть ли файл, — это не ловушка
  /^(ls|cat|stat|head|tail|cd|wc|file|du): .*(No such file or directory|Нет такого файла или каталога)$/,
];

/** Короче — строка кода, путь или имя класса, а не сообщение об ошибке */
const MIN_WORDS = 3;

// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI-последовательности цвета
const ANSI = /\u001b\[[0-9;]*m/g;

const MAX_LINES = 5;
const MAX_LENGTH = 200;

/** До пяти первых различных строк с признаками ошибки; пусто — подсказывать нечего. */
export function errorLines(output: string): string[] {
  const lines = new Set<string>();
  for (const raw of output.split('\n')) {
    const line = raw.replace(ANSI, '').replace(/\s+/g, ' ').trim().slice(0, MAX_LENGTH);
    if (!ERROR.test(line) || NOISE.some((n) => n.test(line)) || line.split(' ').length < MIN_WORDS) continue;
    lines.add(line);
    if (lines.size === MAX_LINES) break;
  }
  return [...lines];
}
