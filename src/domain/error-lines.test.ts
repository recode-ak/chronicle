import { describe, expect, it } from 'bun:test';
import { errorLines } from './error-lines.ts';

describe('errorLines — строки ошибки из вывода упавшей команды', () => {
  it('берёт строки с признаками ошибки, без кода выхода', () => {
    const out = 'Exit code 127\nstarting deploy\nbash: line 1: bun: command not found\ndone';
    expect(errorLines(out)).toEqual(['bash: line 1: bun: command not found']);
  });

  it('без признаков ошибки — пусто (grep без совпадений, test -f)', () => {
    expect(errorLines('Exit code 1')).toEqual([]);
    expect(errorLines('Exit code 1\n\n')).toEqual([]);
    expect(errorLines('Exit code 2\nsome output\nmore output')).toEqual([]);
  });

  it('отбрасывает общие строки обёрток: script exited, итог тестов', () => {
    const out = [
      'Exit code 1',
      'src/a.test.ts:',
      "error: Cannot find module './x' from 'src/a.ts'",
      ' 1 fail',
      'error: script "test" exited with code 1',
    ].join('\n');
    expect(errorLines(out)).toEqual(["error: Cannot find module './x' from 'src/a.ts'"]);
  });

  it('снимает ANSI-цвета, схлопывает пробелы, убирает дубли, режет длинное', () => {
    const red = '\u001b[31merror:\u001b[0m   failed  to resolve   dmg-core';
    const long = `TypeError: cannot read ${'x'.repeat(400)}`;
    const lines = errorLines(`${red}\n${red}\n${long}`);
    expect(lines[0]).toBe('error: failed to resolve dmg-core');
    expect(lines).toHaveLength(2);
    expect(lines[1]?.length).toBe(200);
  });

  it('короче трёх слов — не ошибка, а строка кода или путь', () => {
    expect(
      errorLines('Exit code 1\nsrc/domain/errors.ts\nAssertionError\n  "level": "error",\ntype DomainError,'),
    ).toEqual([]);
  });

  it('служебные отказы харнесса (auto mode) — не ошибка команды', () => {
    const out =
      'Permission for this action was denied by the Claude Code auto mode classifier. Reason: [Destructive]\n' +
      'The server-side auto mode classifier gave no verdict (error), so auto mode cannot determine the safety';
    expect(errorLines(out)).toEqual([]);
  });

  it('по-русски тоже', () => {
    expect(errorLines('Exit code 128\nfatal: неоднозначный аргумент «HEAD~3»: неизвестная редакция')).toEqual([
      'fatal: неоднозначный аргумент «HEAD~3»: неизвестная редакция',
    ]);
  });

  it('разведка «файла нет» (ls, cat) — не ловушка', () => {
    const out =
      "ls: невозможно получить доступ к 'x': Нет такого файла или каталога\ncat: y: No such file or directory";
    expect(errorLines(out)).toEqual([]);
  });

  it('не больше пяти строк — первые', () => {
    const out = Array.from({ length: 8 }, (_, i) => `error: bad thing ${i}`).join('\n');
    expect(errorLines(out)).toEqual([0, 1, 2, 3, 4].map((i) => `error: bad thing ${i}`));
  });
});
