// Дома бота: статические дома демо, дома, добавленные через бота, и раздел из разобранного PDF drawing5.
// Модуль не знает Telegram и не обращается к сети: только преобразования данных для бота.

/**
 * Привести имя квартала к виду «Квартал N».
 * @param {unknown} raw введённое название квартала.
 * @returns {string} нормализованное название или пустая строка.
 */
export const normalizeQuarterName = (raw) => {
  const text = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!text) return '';
  if (/^\d+$/.test(text)) return `Квартал ${text}`;
  if (/^\d+\s*кв\.?$/i.test(text)) return `Квартал ${text.match(/^\d+/)[0]}`;
  const named = /^квартал\s+(.+)$/i.exec(text);
  return named ? `Квартал ${named[1]}` : text;
};

/**
 * Имя дома для показа в боте: без префикса «Здание» и лишних пробелов.
 * @param {unknown} raw введённое имя дома.
 * @returns {string} имя дома или пустая строка.
 */
export const normalizeHouseName = (raw) => {
  const text = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!text) return '';
  return text.replace(/^здание\s+/i, '').trim();
};

/**
 * Имя здания в drawing5 по имени дома бота: «8.1» → «Здание 8.1».
 * @param {string} name имя дома.
 * @returns {string} имя здания для «Чертежей».
 */
export const drawingHouseName = (name) => `Здание ${String(name).trim()}`;

/**
 * Сравнить имена без учёта регистра и пробелов по краям.
 * @param {unknown} a первое имя.
 * @param {unknown} b второе имя.
 * @returns {boolean} true, если имена совпадают.
 */
export const sameName = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

/**
 * Слить статические кварталы и дома демо с добавленными через бота.
 * @param {Array<object>} baseHouses кварталы с домами из buildings.json.
 * @param {Array<object>} savedHouses добавленные через бота дома из состояния.
 * @returns {Array<object>} кварталы с домами для клавиатуры и задания агенту.
 */
export const mergeHouses = (baseHouses, savedHouses = []) => {
  const groups = (baseHouses ?? []).map((quarter) => ({
    quarter: quarter.quarter,
    houses: (quarter.houses ?? []).map((house) => ({
      name: house.name,
      sections: Array.isArray(house.sections) ? house.sections : [],
    })),
  }));
  for (const saved of savedHouses ?? []) {
    if (typeof saved?.quarter !== 'string' || typeof saved?.name !== 'string') continue;
    if (!saved.quarter.trim() || !saved.name.trim()) continue;
    let group = groups.find((item) => sameName(item.quarter, saved.quarter));
    if (!group) {
      group = { quarter: saved.quarter, houses: [] };
      groups.push(group);
    }
    if (group.houses.some((house) => sameName(house.name, saved.name))) continue;
    group.houses.push({
      name: saved.name,
      sections: Array.isArray(saved.sections) ? saved.sections : [],
    });
  }
  return groups;
};

/**
 * Домен раздела комплекта для строки «Материалы»: «КЖ1» относится к «КР».
 * @param {unknown} sectionName название раздела.
 * @returns {string} домен записи реестра.
 */
export const domainOfSection = (sectionName) => {
  const mark = String(sectionName ?? '').trim();
  const upper = mark.toUpperCase();
  if (/^КЖ\d*$/.test(upper)) return 'КР';
  return upper || 'Прочее';
};

/**
 * Раздел дома из состояния документа drawing5 после разбора.
 * @param {object} document состояние документа из `get_document`.
 * @returns {{mark: string, domain: string, files: Array<object>}} раздел для дома бота.
 */
export const sectionFromDocument = (document) => {
  const mark = String(document?.section_name ?? '').trim() || 'Прочее';
  const sheetsRaw = Number(document?.sheets_total);
  const sheets = Number.isFinite(sheetsRaw) && sheetsRaw > 0 ? sheetsRaw : 0;
  return {
    mark,
    domain: domainOfSection(mark),
    files: [{
      label: String(document?.version_label ?? '').trim() || 'v1',
      sheets,
      file: String(document?.name ?? '').trim() || 'document.pdf',
      documentId: String(document?.document_id ?? '').trim(),
    }],
  };
};

/**
 * Разделы дома из ответа list_sections drawing5: «раздел → версии комплектов».
 * @param {Array<object>} sections ответ инструмента list_sections.
 * @returns {Array<{mark: string, domain: string, files: Array<object>}>} разделы для дома бота.
 */
export const sectionsFromDrawing5 = (sections = []) => (Array.isArray(sections) ? sections : [])
  .map((section) => {
    const mark = String(section?.name ?? '').trim() || 'Прочее';
    const versions = Array.isArray(section?.versions) ? section.versions : [];
    return {
      mark,
      domain: domainOfSection(mark),
      files: versions.map((version) => {
        const sheetsRaw = Number(version?.sheets_total);
        const sheets = Number.isFinite(sheetsRaw) && sheetsRaw > 0 ? sheetsRaw : 0;
        return {
          label: String(version?.version ?? '').trim() || 'v1',
          sheets,
          file: String(version?.name ?? '').trim() || 'document.pdf',
          documentId: String(version?.document_id ?? '').trim(),
        };
      }),
    };
  })
  .filter((section) => section.files.length > 0);

/**
 * Дома бота из ответов drawing5: кварталы, здания с идентификаторами и нормализованными именами.
 * @param {Array<object>} developments кварталы из list_developments.
 * @param {Array<{developmentId: string, houses: Array<object>}>} housesByDevelopment здания по кварталам.
 * @returns {Array<{quarter: string, houses: Array<object>}>} кварталы и дома для списка бота.
 */
export const housesFromDrawing5 = (developments = [], housesByDevelopment = []) => {
  const housesByDev = new Map(housesByDevelopment.map((item) => [item.developmentId, item.houses ?? []]));
  return (Array.isArray(developments) ? developments : []).map((development) => {
    const quarter = String(development?.name ?? '').trim();
    const houses = (housesByDev.get(development.development_id) ?? []).map((house) => ({
      name: normalizeHouseName(house?.name) || String(house?.name ?? '').trim(),
      drawingName: String(house?.name ?? '').trim(),
      developmentId: development.development_id,
      houseId: house?.house_id,
      sections: [],
    }));
    return { quarter, houses };
  }).filter((group) => group.quarter !== '');
};
