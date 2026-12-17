// Загружает reviewed-результаты и встраивает PNG-кропы, не меняя исходный JSON.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const fail = (message) => {
  throw new Error(`Структурированные результаты: ${message}`);
};

function cropOf(crop, index, id, base) {
  if (crop === null || typeof crop !== 'object' || Array.isArray(crop) || crop.file === undefined) return crop;
  const field = `crops[${index}].file`;
  if (typeof crop.file !== 'string' || !crop.file.trim()) fail(`запись ${id}: пустое или нетекстовое ${field}`);
  const path = resolve(base, crop.file);
  let bytes;
  try {
    bytes = readFileSync(path);
  } catch (error) {
    fail(`запись ${id}: ${field}, файл ${path} не читается: ${error.message}`);
  }
  if (bytes.length < PNG_SIGNATURE.length || !bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    fail(`запись ${id}: ${field}, файл ${path} не имеет PNG-сигнатуры`);
  }
  const { file, ...rest } = crop;
  return { ...rest, image: `data:image/png;base64,${bytes.toString('base64')}` };
}

/**
 * Читает reviewed-результаты; отсутствующий файл означает пустой список.
 * @param {string} path Путь к structured-results.json.
 * @returns {object[]} Результаты, у которых PNG crop.file заменён на image data URL.
 */
export function loadStructuredResults(path) {
  const jsonPath = resolve(path);
  if (!existsSync(jsonPath)) return [];
  let results;
  try {
    results = JSON.parse(readFileSync(jsonPath, 'utf8'));
  } catch (error) {
    fail(`файл ${jsonPath} не читается как JSON: ${error.message}`);
  }
  if (!Array.isArray(results)) fail(`файл ${jsonPath}: ожидался массив результатов`);
  return results.map((result) => {
    if (result === null || typeof result !== 'object' || Array.isArray(result) || !Array.isArray(result.crops)) return result;
    const id = typeof result.id === 'string' && result.id.trim() ? result.id : '?';
    return { ...result, crops: result.crops.map((crop, index) => cropOf(crop, index, id, dirname(jsonPath))) };
  });
}
