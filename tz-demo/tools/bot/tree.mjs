// Дерево требований ТЗ и список домов для бота: части → разделы → записи реестра.
// Модуль читает файлы данных демо и отдаёт данные; ни Telegram, ни сервер демо он не знает.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Прочитать JSON-файл данных демо; ошибка чтения — с путём и названием файла. */
const readJson = (path, label) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`${label}: ${path} — ${error.message}`);
  }
};

/**
 * Короткое имя части: «Глава 1», «Раздел 1» — первая группа названия.
 * @param {string} name название части.
 * @param {string} id идентификатор части; возвращается, если название не разобрано.
 * @returns {string} короткое имя части.
 */
export const partShort = (name, id) => {
  const match = /^(Раздел \d+|Глава \d+)/.exec(name ?? '');
  return match ? match[1] : id;
};

/**
 * Дерево требований ТЗ: части → разделы → записи реестра.
 * @param {{dataDir: string, revision: number}} options папка данных демо и номер ревизии.
 * @returns {{revision: number, parts: Array<object>}} дерево требований.
 */
export const loadTree = ({ dataDir, revision }) => {
  const dir = resolve(dataDir, 'revisions', String(revision));
  const config = readJson(resolve(dir, 'config.json'), `Конфигурация ревизии ${revision}`);
  const records = readJson(resolve(dir, 'registry.json'), `Реестр ревизии ${revision}`);
  const titles = config.outlineTitles ?? {};
  const parts = (config.parts ?? []).map((part) => {
    const sections = [];
    for (const record of records.filter((item) => item.part === part.id)) {
      const key = `${part.id}|${record.section}`;
      let section = sections.find((item) => item.key === key);
      if (!section) {
        section = { key, title: titles[key] ?? record.title ?? record.section, records: [] };
        sections.push(section);
      }
      section.records.push(record);
    }
    return { id: part.id, name: part.name, short: partShort(part.name, part.id), sections };
  });
  return { revision, parts };
};

/**
 * Кварталы и дома из buildings.json.
 * @param {string} dataDir папка данных демо.
 * @returns {Array<object>} кварталы с домами и их разделами.
 */
export const loadHouses = (dataDir) => {
  const buildings = readJson(resolve(dataDir, 'buildings.json'), 'Список домов');
  return buildings.map((quarter) => ({
    quarter: quarter.name,
    houses: (quarter.houses ?? []).map((house) => ({ name: house.name, sections: house.sections ?? [] })),
  }));
};

/**
 * Номер текущей ревизии — последняя запись манифеста.
 * @param {string} dataDir папка данных демо.
 * @returns {number} номер ревизии.
 */
export const currentRevision = (dataDir) => {
  const manifest = readJson(resolve(dataDir, 'tz-revisions.json'), 'Манифест ревизий');
  const last = manifest.at(-1);
  if (!last || !Number.isInteger(last.n)) throw new Error('Манифест ревизий: нет последней ревизии');
  return last.n;
};

/**
 * Запись реестра по идентификатору.
 * @param {{parts: Array<object>}} tree дерево требований.
 * @param {string} id идентификатор записи.
 * @returns {object|null} запись или null.
 */
export const findRecord = (tree, id) => {
  for (const part of tree.parts) {
    for (const section of part.sections) {
      const record = section.records.find((item) => item.id === id);
      if (record) return record;
    }
  }
  return null;
};
