import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseResumeData } from '../packages/resume-schema/src/index.ts';

export type Locale = 'en' | 'zh';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const privateDirectory = resolve(projectRoot, 'private-resume');
const fileFor = (locale: Locale) => resolve(privateDirectory, `resume.${locale}.json`);

export const readResume = (locale: Locale): unknown => {
  const file = fileFor(locale);
  if (!existsSync(file)) throw new Error(`Missing ${file}`);
  return JSON.parse(readFileSync(file, 'utf8'));
};

export const writeResume = (locale: Locale, value: unknown) => {
  const parsed = parseResumeData(value);
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Resume data is invalid.');
  mkdirSync(privateDirectory, { recursive: true });
  writeFileSync(fileFor(locale), `${JSON.stringify(parsed.data, null, 2)}\n`, 'utf8');
  return parsed.data;
};

export const mergeResumeSection = (currentValue: unknown, payload: unknown) => {
  if (!payload || typeof payload !== 'object' || !('section' in payload) || !('value' in payload)) {
    throw new Error('A section and its value are required.');
  }
  const sections = ['basics', 'education', 'experience', 'skills', 'projects'] as const;
  const section = sections.find((key) => key === payload.section);
  if (!section) throw new Error('Unknown resume section.');
  const current = parseResumeData(currentValue);
  if (!current.success) throw new Error('Local resume data is invalid.');
  const merged = parseResumeData({ ...current.data, [section]: payload.value });
  if (!merged.success) throw new Error(merged.error.issues[0]?.message ?? 'Resume section is invalid.');
  return { section, data: merged.data };
};

export const mergeResumeItem = (currentValue: unknown, payload: unknown) => {
  if (!payload || typeof payload !== 'object' || !('section' in payload)) throw new Error('A resume item is required.');
  const request = payload as Record<string, unknown>;
  const current = parseResumeData(currentValue);
  if (!current.success) throw new Error('Local resume data is invalid.');
  const section = ['basics', 'education', 'experience', 'skills', 'projects'].find((key) => key === request.section) as keyof typeof current.data | undefined;
  if (!section) throw new Error('Unknown resume section.');
  const operation = request.operation ?? 'save';
  if (!['save', 'remove', 'move'].includes(String(operation))) throw new Error('Unknown item operation.');
  const same = (first: unknown, second: unknown) => JSON.stringify(first) === JSON.stringify(second);
  const conflict = () => { throw new Error('该条目已在本地文件中更新，请刷新后重试。'); };
  if (section === 'basics') {
    if (operation !== 'save') throw new Error('Basic information can only be saved.');
    if (!same(current.data.basics, request.previous)) conflict();
    return mergeResumeSection(current.data, { section, value: request.value });
  }
  const entries: unknown[] = [...(current.data[section] ?? [])];
  if (request.length !== entries.length) conflict();
  const index = request.index;
  if (index === null && operation === 'save') {
    const insertAt = request.insertAt;
    if (typeof insertAt !== 'number' || !Number.isInteger(insertAt) || insertAt < 0 || insertAt > entries.length) throw new Error('Invalid insertion position.');
    entries.splice(insertAt, 0, request.value);
  } else {
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= entries.length) throw new Error('Invalid resume item index.');
    if (!same(entries[index], request.previous)) conflict();
    if (operation === 'remove') entries.splice(index, 1);
    else if (operation === 'move') {
      const target = request.targetIndex;
      if (typeof target !== 'number' || !Number.isInteger(target) || target < 0 || target >= entries.length) throw new Error('Invalid target item index.');
      if (!same(entries[target], request.targetPrevious)) conflict();
      entries.splice(target, 0, entries.splice(index, 1)[0]);
    } else entries[index] = request.value;
  }
  return mergeResumeSection(current.data, { section, value: entries });
};

export const writeResumeItem = (locale: Locale, payload: unknown) => {
  const { section, data } = mergeResumeItem(readResume(locale), payload);
  return writeResume(locale, data)[section];
};

