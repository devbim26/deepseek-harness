/**
 * Поиск по реестру требований ТЗ: одна нормализованная подстрока по
 * объединённому тексту полей записи. Нормализация — порт `normalize` из
 * `tz-demo/tools/lib.mjs`, той же, что проверяет дословность цитат реестра.
 *
 * @module @deepseek-ai/dsh-tool-tz/search
 */

import type { TzRecord, TzRegistry } from './registry.ts'

/** Максимум записей в одном ответе `tz_search`; сверх лимита — счётчик усечения. */
export const TZ_SEARCH_LIMIT = 20

/** Поля записи, конкатенацией которых образуется поисковый текст (решение 4 плана). */
const SEARCH_FIELDS: ReadonlyArray<keyof Pick<TzRecord, 'id' | 'section' | 'title' | 'short' | 'rule' | 'quote'>> = [
  'id',
  'section',
  'title',
  'short',
  'rule',
  'quote',
]

/**
 * Убирает различия OCR-слоя: регистр, ё, все пробелы, виды тире и кавычек.
 * Порт `normalize` из `tz-demo/tools/lib.mjs`; пробелы удаляются целиком,
 * поэтому запрос совпадает и через переносы строк исходного текста.
 *
 * @param text - исходный текст.
 * @returns нормализованный текст.
 */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/["\u201c\u201d\u201e\u00ab\u00bb]/g, '"')
    .replace(/[\u00ad\ufeff]/g, '')
    .replace(/\s+/g, '')
}

/**
 * Поисковый текст записи: конкатенация `id`, `section`, `title`, `short`,
 * `rule`, `quote` — набор полей решения 4 плана; демо-страница ищет ещё и по
 * `domain`, инструмент сознательно этого не повторяет.
 *
 * @param record - запись реестра.
 * @returns нормализованный поисковый текст.
 */
export function searchTextOf(record: TzRecord): string {
  return normalize(SEARCH_FIELDS.map(field => record[field]).join(' '))
}

/** Результат одного поиска: записи в порядке реестра и полное число совпадений. */
export interface TzSearchOutcome {
  /** Совпавшие записи, до {@link TZ_SEARCH_LIMIT}. */
  records: TzRecord[]
  /** Полное число совпадений, включая записи сверх лимита. */
  total: number
}

/**
 * Ищет подстроку по реестру: нормализованный запрос проверяется вхождением в
 * нормализованный поисковый текст каждой записи, в порядке файла.
 *
 * @param registry - загруженный реестр ревизии.
 * @param query - запрос в исходном виде; нормализуется той же функцией, что и записи.
 * @returns совпавшие записи (до лимита) и полное число совпадений.
 */
export function searchRecords(registry: TzRegistry, query: string): TzSearchOutcome {
  const needle = normalize(query)
  const found = registry.records.filter(record => searchTextOf(record).includes(needle))
  return { records: found.slice(0, TZ_SEARCH_LIMIT), total: found.length }
}
