/**
 * Форматирование ответа `tz_search` (модель-видимый русский текст) и
 * хост-презентация вызова (render intent `card: 'generic'`). Форматирование —
 * чистая функция результата; презентация — чистая функция аргументов, без
 * I/O и обращения к состоянию сессии, чтобы проигрывание журнала совпадало с
 * живым вызовом.
 *
 * @module @deepseek-ai/dsh-tool-tz/format
 */

import type { GenericCallView } from '@deepseek-ai/dsh-tools'
import { TZ_SEARCH_LIMIT } from './search.ts'

/** Каноническое значение ответа `tz_search` (схема `output.schema` в index.ts). */
export interface TzSearchValue {
  /** Подпись ревизии из манифеста. */
  revision: { rev: number; name: string; date: string }
  /** Полное число совпадений. */
  total: number
  /** Совпавшие записи, до 20. */
  records: Array<{
    id: string
    partName: string
    section: string
    title: string
    page: number
    short: string
    rule: string
    quote: string
    approval: boolean
  }>
}

/**
 * Модель-видимый текст ответа: подпись ревизии, каждая запись с адресом
 * (часть, пункт, страница), формулировкой, правилом и цитатой, помеченной как
 * дословная; при усечении — счётчик «найдено N, показаны первые 20, уточните
 * запрос»; при нуле совпадений — прямой ответ об отсутствии.
 *
 * @param query - исходный запрос вызова.
 * @param value - каноническое значение ответа.
 * @returns модель-видимый текст.
 */
export function formatTzSearchOutput(query: string, value: TzSearchValue): string {
  const header = `Ревизия ТЗ ${value.revision.rev} «${value.revision.name}» от ${value.revision.date}.`
  if (value.records.length === 0) return `${header} По запросу «${query}» ничего не найдено.`
  const truncated = value.total > value.records.length
  const counts = truncated
    ? `Найдено ${value.total}, показаны первые ${TZ_SEARCH_LIMIT}, уточните запрос.`
    : `Найдено требований: ${value.total}.`
  const rows = value.records.map(record => [
    `${record.id} · ${record.partName} · п. ${record.section} · стр. ${record.page}`,
    `Требование: ${record.short}`,
    `Правило: ${record.rule}`,
    `Цитата (дословно): «${record.quote}»`,
    `Согласовано: ${record.approval ? 'да' : 'нет'}`,
  ].join('\n'))
  return [header, counts, ...rows].join('\n\n')
}

/**
 * Хост-презентация начатого вызова: generic-карта поиска с запросом в
 * заголовке. Результат использует штатный generic-фолбэк completed-карты.
 *
 * @param args - сырые аргументы вызова.
 * @returns generic-карта вызова.
 */
export function presentTzSearchCall(args: { query?: string }): GenericCallView {
  return { card: 'generic', title: `tz_search: ${args.query ?? ''}`, kind: 'search', rawInput: args.query }
}
