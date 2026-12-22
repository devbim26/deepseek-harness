// Читает каталог прогонов: checks.json, PDF протокола и приложения, вырезки PNG и отчёты проверок.
import { closeSync, existsSync, openSync, readFileSync, readdirSync, readSync, statSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { reportOutputFiles } from './reports.mjs';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Читает JSON-файл; отсутствие файла и ошибка разбора сообщают метку и путь.
 * @param {string} path Путь к JSON-файлу.
 * @param {string} label Метка файла для сообщений.
 * @returns {unknown} Разобранное значение JSON.
 */
export function readJson(path, label) {
  if (!existsSync(path)) {
    throw new Error(`${label}: нет файла ${path} — сначала запустите сборку реестра и генерацию результатов.`);
  }
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`${label}: файл не читается как JSON — ${error.message}`);
  }
}

function headBytes(path, length) {
  const descriptor = openSync(path, 'r');
  try {
    const head = Buffer.alloc(length);
    const read = readSync(descriptor, head, 0, length, 0);
    return head.subarray(0, read);
  } finally {
    closeSync(descriptor);
  }
}

function pdfSignature(path) {
  return headBytes(path, 4).toString('latin1');
}

// Вырезки прогона: PNG из каталога crops; страница ссылается на файлы и грузит их при раскрытии проверки.
function collectCrops(runDir, directory) {
  const cropsDir = resolve(runDir, 'crops');
  if (!existsSync(cropsDir)) return {};
  const crops = {};
  for (const entry of readdirSync(cropsDir, { withFileTypes: true })) {
    if (!entry.name.endsWith('.png')) continue;
    const path = resolve(cropsDir, entry.name);
    const info = statSync(path);
    if (!info.isFile()) throw new Error(`Реестр отчётов: прогон ${directory}: ${entry.name} не является обычным файлом`);
    if (!headBytes(path, 8).equals(PNG_SIGNATURE)) throw new Error(`Реестр отчётов: прогон ${directory}: ${entry.name} не начинается с сигнатуры PNG`);
    crops[entry.name.slice(0, -4)] = { size: info.size, signature: 'PNG' };
  }
  return crops;
}

// Отчёты проверок прогона: checks/_index.json пишет build-check-pdfs.mjs. Индекс связывает
// проверку с отдельным PDF; без индекса кнопки «Открыть/Скачать PDF» остаются выключенными.
function collectCheckReports(runDir, directory) {
  const checkDir = resolve(runDir, 'checks');
  const indexPath = resolve(checkDir, '_index.json');
  if (!existsSync(indexPath)) return {};
  const index = readJson(indexPath, `Отчёты проверок: ${indexPath}`);
  if (index === null || typeof index !== 'object' || Array.isArray(index)) {
    throw new Error(`Реестр отчётов: прогон ${directory}: checks/_index.json должен быть объектом «id → файл»`);
  }
  const reports = {};
  for (const [id, entry] of Object.entries(index)) {
    if (entry === null || typeof entry !== 'object' || typeof entry.file !== 'string' || !entry.file
      || entry.file === '.' || entry.file === '..' || /[\\/]/.test(entry.file)) {
      throw new Error(`Реестр отчётов: прогон ${directory}: у проверки ${id} некорректный файл отчёта`);
    }
    const path = resolve(checkDir, entry.file);
    if (!existsSync(path)) continue;
    const info = statSync(path);
    if (!info.isFile()) throw new Error(`Реестр отчётов: прогон ${directory}: checks/${entry.file} не является обычным файлом`);
    reports[id] = { name: entry.file, size: info.size, signature: pdfSignature(path) };
  }
  return reports;
}

/** Читает существующие прогоны каталога: документы, вырезки, отчёты проверок и метку каталога.
 * @param {string} runsDir Каталог прогонов; отсутствующий каталог даёт пустой список.
 * @returns {Promise<Array<{directory: string, data: object, files: object, dirTime: number, crops: object, checkReports: object}>>} Записи прогонов.
 */
export async function collectReports(runsDir) {
  const entries = await readdir(runsDir, { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const inputs = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const directory = entry.name;
    const runDir = resolve(runsDir, directory);
    const checksPath = resolve(runDir, 'checks.json');
    if (!existsSync(checksPath)) continue;
    const data = readJson(checksPath, `Отчёты: ${checksPath}`);
    const names = reportOutputFiles(data, directory);
    const files = {};
    for (const name of Object.values(names)) {
      const path = resolve(runDir, name);
      if (!existsSync(path)) continue;
      const info = statSync(path);
      if (!info.isFile()) throw new Error(`Реестр отчётов: прогон ${directory}: ${name} не является обычным файлом`);
      files[name] = { size: info.size, signature: pdfSignature(path) };
    }
    inputs.push({ directory, data, files, dirTime: statSync(runDir).mtimeMs, crops: collectCrops(runDir, directory), checkReports: collectCheckReports(runDir, directory) });
  }
  return inputs;
}
