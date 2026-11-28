/**
 * Загрузка реестра требований ТЗ: чтение файла реестра одной ревизии и
 * манифеста ревизий в корне данных ТЗ, проверка записей и подписи ревизии. Формат
 * данных — демо-реестр NW (`tz-demo/data/revisions/<n>/registry.json` и
 * `tz-demo/data/tz-revisions.json`); инструмент данные только читает.
 *
 * @module @deepseek-ai/dsh-tool-tz/registry
 */

import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { HarnessError } from '@deepseek-ai/dsh-error'

/** Коды ожидаемых отказов загрузки реестра ТЗ. */
export type TzRegistryErrorCode =
  | 'TZ_REGISTRY_UNREADABLE'
  | 'TZ_REGISTRY_INVALID'
  | 'TZ_MANIFEST_UNREADABLE'
  | 'TZ_REVISION_MISMATCH'

/**
 * Отказ загрузки реестра ТЗ: стабильный `code` и русское сообщение с
 * конкретикой (путь, число битых записей, идентификатор записи). Дошедшее до
 * инструмента исключение классифицируется как `isError`-результат с кодом.
 */
export class TzRegistryError extends HarnessError {
  /** Стабильный код отказа, читаемый потребителями результата. */
  override readonly code: TzRegistryErrorCode

  constructor(message: string, code: TzRegistryErrorCode, options?: ErrorOptions) {
    super(message, code, options)
    this.code = code
  }
}

/** Запись реестра ревизии ТЗ — все 13 полей демо-реестра. */
export interface TzRecord {
  /** Идентификатор требования вида `ТЗ5-0010`. */
  id: string
  /** Номер ревизии последнего изменения формулировки; у файла одной ревизии — один номер. */
  rev: number
  /** Номер пункта ТЗ, например `1.5`. */
  section: string
  /** Название пункта. */
  title: string
  /** Код части документа, например `R1`. */
  part: string
  /** Название части, например `Раздел 1 «Общие данные»`. */
  partName: string
  /** Страница ТЗ с требованием. */
  page: number
  /** Раздел проекта: АР, КР, ОВ, ВК, ЭОМ, СС, АППЗ, ГО, Общие, Эксплуатация. */
  domain: string
  /** Класс проверяемости A–E. */
  cls: string
  /** Критичность: blocking, recommended, approval. */
  severity: string
  /** Признак согласования требования. */
  approval: boolean
  /** Формулировка требования (до 140 символов). */
  short: string
  /** Правило проверки (до 140 символов). */
  rule: string
  /** Дословная цитата из текста ТЗ. */
  quote: string
}

/** Запись манифеста ревизий `tz-revisions.json`. */
export interface TzRevisionEntry {
  /** Номер ревизии. */
  n: number
  /** Название документа ТЗ. */
  name: string
  /** Дата ревизии в виде ДД.ММ.ГГГГ. */
  date: string
  /** Полное число страниц документа. */
  pages: number
  /** Номер первой страницы основного текста. */
  firstTextPage: number
  /** Число страниц основного текста. */
  textPages: number
  /** Число страниц приложений. */
  appendices: number
}

/** Загруженный реестр: записи одной ревизии и её подпись из манифеста. */
export interface TzRegistry {
  /** Номер ревизии, которой принадлежат записи. */
  rev: number
  /** Подпись ревизии из манифеста: номер, название, дата. */
  revision: TzRevisionEntry
  /** Записи реестра в порядке файла. */
  records: TzRecord[]
}

/** Все обязательные поля записи и их примитивные типы (число страницы — целое). */
const REQUIRED_FIELDS: ReadonlyArray<readonly [keyof TzRecord, 'string' | 'number' | 'boolean']> = [
  ['id', 'string'],
  ['rev', 'number'],
  ['section', 'string'],
  ['title', 'string'],
  ['part', 'string'],
  ['partName', 'string'],
  ['page', 'number'],
  ['domain', 'string'],
  ['cls', 'string'],
  ['severity', 'string'],
  ['approval', 'boolean'],
  ['short', 'string'],
  ['rule', 'string'],
  ['quote', 'string'],
]

/** Имя файла манифеста ревизий; лежит в корне данных ТЗ, на два уровня выше
 * файла реестра (`data/revisions/<n>/registry.json` ↔ `data/tz-revisions.json`). */
export const MANIFEST_FILENAME = 'tz-revisions.json'

/**
 * Читает файл реестра и манифест ревизий в корне данных ТЗ (на два уровня
 * выше файла реестра), проверяет записи и подпись ревизии.
 * Отказы: файл или манифест не читаются как JSON (сообщение называет путь),
 * записи — не массив или с битыми полями (отказ с числом битых), `rev` записи
 * вне манифеста или у файла несколько ревизий (отказ с `id`).
 *
 * @param registryPath - путь к файлу реестра одной ревизии.
 * @param signal - сигнал отмены чтения.
 * @returns загруженный реестр с подписью ревизии.
 */
export async function loadRegistry(registryPath: string, signal?: AbortSignal): Promise<TzRegistry> {
  const manifestPath = resolve(dirname(registryPath), '../..', MANIFEST_FILENAME)
  const rawRecords = await readJsonFile(registryPath, 'Реестр ТЗ', 'TZ_REGISTRY_UNREADABLE', signal)
  const manifest = await readJsonFile(manifestPath, 'Манифест ревизий ТЗ', 'TZ_MANIFEST_UNREADABLE', signal)

  if (!Array.isArray(rawRecords)) {
    throw new TzRegistryError(`Реестр ТЗ ${registryPath}: ожидается массив записей`, 'TZ_REGISTRY_INVALID')
  }
  const broken = rawRecords.filter(record => !isWellFormedRecord(record))
  if (rawRecords.length === 0 || broken.length > 0) {
    throw new TzRegistryError(
      rawRecords.length === 0
        ? `Реестр ТЗ ${registryPath} пуст`
        : `Реестр ТЗ ${registryPath}: ${broken.length} записей с неполными или повреждёнными полями`,
      'TZ_REGISTRY_INVALID',
    )
  }
  const records = rawRecords as TzRecord[]

  const entries = manifest as TzRevisionEntry[]
  for (const record of records) {
    if (!entries.some(entry => entry.n === record.rev)) {
      throw new TzRegistryError(
        `Реестр ТЗ ${registryPath}: запись ${record.id} ссылается на ревизию ${record.rev}, которой нет в манифесте ${manifestPath}`,
        'TZ_REVISION_MISMATCH',
      )
    }
  }
  let first: TzRecord | undefined
  let other: TzRecord | undefined
  const revsSeen = new Set<number>()
  for (const record of records) {
    if (revsSeen.has(record.rev)) continue
    if (first === undefined) {
      first = record
    } else {
      other = record
    }
    revsSeen.add(record.rev)
  }
  if (first !== undefined && other !== undefined) {
    throw new TzRegistryError(
      `Реестр ТЗ ${registryPath}: записи принадлежат разным ревизиям (${first.rev} у ${first.id}, ${other.rev} у ${other.id})`,
      'TZ_REVISION_MISMATCH',
    )
  }
  // Массив непуст по проверке выше; индексная защита называет инвариант вместо утверждения.
  const head = records[0]
  if (head === undefined) {
    throw new TzRegistryError(`Реестр ТЗ ${registryPath} пуст`, 'TZ_REGISTRY_INVALID')
  }
  const revision = entries.find(entry => entry.n === head.rev)
  if (revision === undefined) {
    throw new TzRegistryError(
      `Реестр ТЗ ${registryPath}: в манифесте ${manifestPath} нет ревизии ${head.rev}`,
      'TZ_REVISION_MISMATCH',
    )
  }
  return { rev: head.rev, revision, records }
}

/**
 * Читает один JSON-файл данных ТЗ; отказ называет путь и причину.
 *
 * @param path - путь к файлу.
 * @param label - человеческое имя файла для сообщений («Реестр ТЗ»).
 * @param code - код отказа, если файл не читается.
 * @param signal - сигнал отмены чтения.
 * @returns разобранное JSON-значение.
 */
async function readJsonFile(
  path: string,
  label: string,
  code: Extract<TzRegistryErrorCode, 'TZ_REGISTRY_UNREADABLE' | 'TZ_MANIFEST_UNREADABLE'>,
  signal?: AbortSignal,
): Promise<unknown> {
  let text: string
  try {
    text = await readFile(path, { encoding: 'utf8', signal })
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new TzRegistryError(`${label} ${path} не читается: ${reason}`, code, { cause: error })
  }
  try {
    return JSON.parse(text) as unknown
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new TzRegistryError(`${label} ${path} не читается как JSON: ${reason}`, code, { cause: error })
  }
}

/**
 * Проверяет, что значение — объект со всеми 13 полями записи нужных примитивных типов.
 *
 * @param value - элемент массива реестра.
 * @returns true, если все обязательные поля на месте и типы совпадают.
 */
function isWellFormedRecord(value: unknown): value is TzRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return REQUIRED_FIELDS.every(([field, type]) => {
    const actual = record[field]
    if (type === 'number') return typeof actual === 'number' && Number.isInteger(actual)
    return typeof actual === type
  })
}
