// Системная проверка «Проверка актуальности норм»: находит загруженные PDF выбранного дома в
// NW_documents_raw, отправляет их в сервис standards.dev-bim.com (/process), опрашивает /result,
// сводит повторы норм по коду и хранит последние результаты в JSON-файле эксперимента.
// Страница и serve.mjs работают только через этот модуль.
import { openAsBlob, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve, sep } from 'node:path';

/** Ошибка системной проверки с HTTP-статусом ответа маршрута. */
export class StandardsError extends Error {
  /**
   * @param {number} status HTTP-статус ответа.
   * @param {string} message причина для пользователя.
   */
  constructor(status, message) {
    super(message);
    this.name = 'StandardsError';
    this.status = status;
  }
}

const sleep = (ms) => new Promise((resolvePromise) => { setTimeout(resolvePromise, ms); });
const activePhases = new Set(['queued', 'sent', 'running']);
const terminalStatuses = new Set(['completed', 'done', 'success', 'finished']);
const failedStatuses = new Set(['failed', 'error']);
const USER_AGENT = 'NW-Standards-Check/1.0';
const DOC_LIMIT = 64;

const safeField = (value, limit = 300) => {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit);
};

const safePage = (value) => {
  const number = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
  return Number.isInteger(number) && number > 0 ? number : null;
};

const statusOfItem = (item) => {
  if (item?.status === 'active' || item?.status === 'inactive' || item?.status === 'not_found') return item.status;
  if (item?.is_active === true) return 'active';
  if (item?.is_active === false) return 'inactive';
  return 'not_found';
};

/**
 * Сводит ответ сервиса стандартов: уникальные нормы по коду, страницы упоминаний и счётчики.
 * @param {object} payload Ответ /result или /process сервиса standards.dev-bim.com.
 * @returns {{mentions: number, total: number, standards: object[], counts: {active: number, inactive: number, notFound: number}}}
 *   Уникальные нормы, число упоминаний и счётчики по статусам.
 */
export function summarizeStandards(payload) {
  const raw = Array.isArray(payload?.standards) ? payload.standards : [];
  const sourceMentions = Number(payload?.total_standards);
  const mentions = Number.isFinite(sourceMentions) && sourceMentions >= 0 ? Math.trunc(sourceMentions) : raw.length;
  const byCode = new Map();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const code = safeField(item.code, 120);
    if (!code) continue;
    const status = statusOfItem(item);
    const page = safePage(item.page);
    let entry = byCode.get(code);
    if (!entry) {
      entry = {
        code,
        name: safeField(item.name ?? item.title),
        status,
        is_active: status === 'active',
        replacement_code: safeField(item.replacement_code),
        replacement_final: safeField(item.replacement_final),
        type_group: safeField(item.type_group, 64),
        pages: new Set(),
      };
      byCode.set(code, entry);
    } else if (entry.status !== 'inactive' && status === 'inactive') {
      entry.status = 'inactive';
      entry.is_active = false;
      if (!entry.replacement_final) entry.replacement_final = safeField(item.replacement_final);
      if (!entry.replacement_code) entry.replacement_code = safeField(item.replacement_code);
    }
    if (page !== null) entry.pages.add(page);
  }
  const standards = [...byCode.values()]
    .map((entry) => ({ ...entry, pages: [...entry.pages].sort((a, b) => a - b).slice(0, 100) }))
    .sort((a, b) => a.code.localeCompare(b.code, 'ru'));
  const counts = {
    active: standards.filter((item) => item.status === 'active').length,
    inactive: standards.filter((item) => item.status === 'inactive').length,
    notFound: standards.filter((item) => item.status === 'not_found').length,
  };
  return { mentions: Math.max(0, mentions), total: standards.length, standards, counts };
}

/** Проверяет, что имя файла — один безопасный сегмент пути без разделителей и управляющих символов. */
export function safeFileName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 180
    && name === name.trim() && basename(name) === name && !/[\\/:*?"<>|\u0000-\u001f]/.test(name);
}

const localPathOf = (dir, file) => {
  if (!safeFileName(file)) return '';
  const path = resolve(dir, file);
  if (path !== dir && !path.startsWith(`${dir}${sep}`)) return '';
  try {
    return existsSync(path) ? path : '';
  } catch {
    return '';
  }
};

/**
 * Создаёт сервис системной проверки актуальности норм: список загруженных PDF дома/ТЗ,
 * очередь заданий /process → опрос /result и хранилище сведённых результатов.
 * @param {object} options Настройки сервиса.
 * @param {string} options.backendUrl Адрес живого демо для чтения `/api/uploads`.
 * @param {string} options.standardsUrl Адрес сервиса standards.dev-bim.com.
 * @param {string} [options.apiKey] Bearer-ключ сервиса стандартов.
 * @param {string} options.drawingsDir Папка PDF-документов дома (NW_documents_raw/drawings).
 * @param {string} options.tzDir Папка PDF-документов требований (NW_documents_raw/TZ).
 * @param {string} options.resultsPath Файл сохранённых результатов проверки.
 * @param {number} [options.jobSlots] Предел одновременных прогонов в сервисе стандартов.
 * @param {number} [options.pollMs] Пауза опроса /result.
 * @param {number} [options.timeoutMs] Срок ожидания результата одной проверки.
 * @param {number} [options.requestTimeoutMs] Предел ожидания ответа /process и /result.
 * @param {number} [options.uploadsTtlMs] Сколько миллисекунд кэшировать дерево /api/uploads.
 * @param {typeof fetch} [options.fetchImpl] Функция fetch (подменяется в тестах).
 * @returns {object} Сервис с методами состояния, запуска и обработки заданий.
 */
export function createStandardsChecks({
  backendUrl,
  standardsUrl,
  apiKey = '',
  drawingsDir,
  tzDir,
  resultsPath,
  jobSlots = 2,
  pollMs = 2000,
  timeoutMs = 15 * 60_000,
  requestTimeoutMs = 120_000,
  uploadsTtlMs = 5_000,
  fetchImpl = fetch,
}) {
  const backend = new URL(backendUrl);
  const service = new URL(standardsUrl);
  if (!/^https?:$/.test(service.protocol)) throw new Error(`адрес сервиса стандартов должен быть http(s): ${standardsUrl}`);
  if (!Number.isInteger(jobSlots) || jobSlots < 1) throw new Error('jobSlots должен быть положительным целым');
  const key = String(apiKey ?? '').trim();
  let treeCache = null;
  let treeFetchedAt = 0;

  const authHeaders = (extra = {}) => {
    const headers = { accept: 'application/json', 'user-agent': USER_AGENT, ...extra };
    if (key) headers.authorization = `Bearer ${key}`;
    return headers;
  };

  async function loadUploadsTree() {
    if (treeCache && Date.now() - treeFetchedAt < uploadsTtlMs) return treeCache;
    let response;
    try {
      response = await fetch(new URL('/api/uploads', backend), {
        headers: { accept: 'application/json', 'user-agent': USER_AGENT },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      const cause = error instanceof Error ? error.message : String(error);
      throw new StandardsError(502, `живой сервер демо ${backend.origin} не отвечает: ${cause}`);
    }
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      throw new StandardsError(502, body?.error ?? `живой сервер демо ${backend.origin} ответил ${response.status}`);
    }
    const tree = body?.tree;
    if (!tree || typeof tree !== 'object') {
      throw new StandardsError(502, `живой сервер демо ${backend.origin} не вернул дерево документов`);
    }
    treeCache = tree;
    treeFetchedAt = Date.now();
    return tree;
  }

  const makeDoc = ({ key: docKey, group, kind, file, version, versionLabel, documentId, pages, sheets, date, uploadedAt, sourcePath }) => ({
    key: docKey,
    group,
    kind,
    file,
    version,
    versionLabel,
    documentId,
    pages: pages ?? null,
    sheets: sheets ?? null,
    date: date ?? '',
    uploadedAt: uploadedAt ?? '',
    available: Boolean(sourcePath),
    sourcePath: sourcePath ?? '',
  });

  async function resolveDocuments(quarter, house) {
    const tree = await loadUploadsTree();
    const quarterNode = (Array.isArray(tree.quarters) ? tree.quarters : []).find((item) => item?.name === quarter);
    const houseNode = quarterNode?.houses?.find((item) => item?.name === house);
    if (!houseNode) throw new StandardsError(404, `нет дома «${house}» в квартале «${quarter}»`);
    const docs = [];
    const seen = new Set();
    const pushDoc = (doc) => {
      if (seen.has(doc.key)) return;
      seen.add(doc.key);
      docs.push(doc);
    };
    for (const version of Array.isArray(tree.tz?.versions) ? tree.tz.versions : []) {
      const file = String(version?.file ?? '').trim();
      if (!/\.pdf$/i.test(file)) continue;
      const ver = String(version?.version ?? `v${version?.n ?? 1}`);
      const id = String(version?.documentId ?? '');
      pushDoc(makeDoc({
        key: `ТЗ|${id || file}|${ver}`, group: 'ТЗ', kind: 'tz', file, version: ver,
        versionLabel: version?.n ? `ревизия ${version.n}` : ver, documentId: id,
        pages: version?.pages ?? null, date: version?.date ?? '', uploadedAt: version?.uploadedAt ?? '',
        sourcePath: localPathOf(tzDir, file),
      }));
    }
    for (const section of Array.isArray(houseNode.sections) ? houseNode.sections : []) {
      const code = String(section?.code ?? '').trim() || 'Прочее';
      for (const fileInfo of Array.isArray(section?.files) ? section.files : []) {
        const file = String(fileInfo?.file ?? '').trim();
        if (!/\.pdf$/i.test(file)) continue;
        const ver = String(fileInfo?.version ?? fileInfo?.label ?? 'v1');
        const id = String(fileInfo?.documentId ?? '');
        pushDoc(makeDoc({
          key: `${code}|${id || file}|${ver}`, group: code, kind: 'house', file, version: ver,
          versionLabel: String(fileInfo?.label ?? fileInfo?.version ?? 'v1'), documentId: id,
          sheets: fileInfo?.sheets ?? null, date: fileInfo?.date ?? '', uploadedAt: fileInfo?.uploadedAt ?? '',
          sourcePath: localPathOf(drawingsDir, file),
        }));
      }
    }
    docs.sort((a, b) => {
      if ((a.group === 'ТЗ') !== (b.group === 'ТЗ')) return a.group === 'ТЗ' ? -1 : 1;
      return a.group.localeCompare(b.group, 'ru', { numeric: true })
        || a.file.localeCompare(b.file, 'ru', { numeric: true })
        || a.version.localeCompare(b.version, 'ru', { numeric: true });
    });
    return docs;
  }

  const resultId = (item) => JSON.stringify([item.quarter, item.house, item.key]);

  function readResults() {
    if (!existsSync(resultsPath)) return [];
    try {
      const parsed = JSON.parse(readFileSync(resultsPath, 'utf8'));
      const list = Array.isArray(parsed?.results) ? parsed.results : Array.isArray(parsed) ? parsed : [];
      return list.filter((item) => item && typeof item === 'object'
        && typeof item.quarter === 'string' && typeof item.house === 'string' && typeof item.key === 'string');
    } catch (error) {
      console.warn(`Сохранённые результаты проверки норм ${resultsPath} не читаются: ${error.message}`);
      return [];
    }
  }

  function writeResult(entry) {
    const stored = new Map(readResults().map((item) => [resultId(item), item]));
    stored.set(resultId(entry), entry);
    const text = `${JSON.stringify({ version: 1, results: [...stored.values()] }, null, 2)}\n`;
    const tmp = `${resultsPath}.tmp`;
    mkdirSync(dirname(resultsPath), { recursive: true });
    writeFileSync(tmp, text, 'utf8');
    renameSync(tmp, resultsPath);
  }

  const jobs = new Map();
  const queue = [];
  const active = new Set();
  let jobSeq = 0;

  const jobView = (job) => ({
    id: job.id, key: job.key, group: job.group, file: job.file, version: job.version,
    documentId: job.documentId, quarter: job.quarter, house: job.house, phase: job.phase,
    taskId: job.taskId ?? '', progress: {
      currentPage: job.currentPage ?? 0, totalPages: job.totalPages ?? 0, found: job.found ?? 0,
    }, error: job.error ?? '', at: job.at, startedAt: job.startedAt ?? 0, doneAt: job.doneAt ?? 0,
  });

  const publicResult = (result) => ({
    key: result.key, group: result.group, file: result.file, version: result.version,
    versionLabel: result.versionLabel, documentId: result.documentId,
    status: result.status, checkedAt: result.checkedAt, taskId: result.taskId ?? '',
    mentions: result.mentions ?? 0, total: result.total ?? 0, standards: result.standards ?? [],
    counts: result.counts ?? { active: 0, inactive: 0, notFound: 0 }, error: result.error ?? '',
  });

  const serviceErrorText = async (response) => {
    const text = await response.text().catch(() => '');
    if (!text) return `сервис стандартов ${service.origin} ответил ${response.status}`;
    try {
      const parsed = JSON.parse(text);
      const detail = parsed?.error ?? parsed?.detail;
      if (typeof detail === 'string' && detail.trim()) return detail.trim().slice(0, 300);
    } catch (error) {
      // Не JSON — берём текст ответа как причину.
      void error;
    }
    return text.trim().slice(0, 300) || `сервис стандартов ${service.origin} ответил ${response.status}`;
  };

  function finishJob(job, phase, fields = {}) {
    Object.assign(job, fields);
    job.phase = phase;
    job.doneAt = Date.now();
    active.delete(job.id);
    const checkedAt = new Date(job.doneAt).toISOString();
    let result;
    if (phase === 'done') {
      const summary = summarizeStandards(fields.payload ?? {});
      result = {
        quarter: job.quarter, house: job.house, key: job.key, group: job.group, file: job.file,
        version: job.version, versionLabel: job.versionLabel, documentId: job.documentId,
        status: 'done', checkedAt, taskId: job.taskId ?? '', error: '',
        mentions: summary.mentions, total: summary.total, standards: summary.standards, counts: summary.counts,
      };
    } else {
      result = {
        quarter: job.quarter, house: job.house, key: job.key, group: job.group, file: job.file,
        version: job.version, versionLabel: job.versionLabel, documentId: job.documentId,
        status: 'failed', checkedAt, taskId: job.taskId ?? '', error: job.error || 'проверка не завершилась',
        mentions: 0, total: 0, standards: [], counts: { active: 0, inactive: 0, notFound: 0 },
      };
    }
    try {
      writeResult(result);
    } catch (error) {
      console.warn(`Результат проверки норм ${job.key} не сохранён: ${error.message}`);
    }
    for (const [id, entry] of jobs) {
      if (jobs.size <= 200) break;
      if (!activePhases.has(entry.phase)) jobs.delete(id);
    }
    pumpJobs();
  }

  async function startJob(job) {
    job.phase = 'sent';
    job.startedAt = Date.now();
    active.add(job.id);
    let blob;
    try {
      blob = await openAsBlob(job.sourcePath, { type: 'application/pdf' });
    } catch (error) {
      finishJob(job, 'failed', { error: `PDF не прочитан: ${error.message}` });
      return;
    }
    let response;
    try {
      const form = new FormData();
      form.append('file', blob, job.file);
      response = await fetchImpl(new URL('/process', service), {
        method: 'POST', headers: authHeaders(), body: form,
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
    } catch (error) {
      const cause = error instanceof Error ? error.message : String(error);
      finishJob(job, 'failed', { error: `сервис стандартов ${service.origin} не отвечает: ${cause}` });
      return;
    }
    if (!response.ok) {
      finishJob(job, 'failed', { error: await serviceErrorText(response) });
      return;
    }
    const payload = await response.json().catch(() => null);
    const taskId = typeof payload?.task_id === 'string' ? payload.task_id.trim() : '';
    if (!taskId) {
      finishJob(job, 'failed', { error: `сервис стандартов ${service.origin} ответил без task_id` });
      return;
    }
    job.taskId = taskId;
    void pollJob(job);
  }

  async function pollJob(job) {
    while (active.has(job.id)) {
      await sleep(pollMs);
      if (!active.has(job.id)) return;
      if (Date.now() - job.startedAt > timeoutMs) {
        finishJob(job, 'failed', { error: `проверка не завершилась за ${Math.max(1, Math.round(timeoutMs / 60000))} мин — запустите снова` });
        return;
      }
      let response;
      try {
        response = await fetchImpl(new URL(`/result/${encodeURIComponent(job.taskId)}`, service), {
          headers: authHeaders(), signal: AbortSignal.timeout(30_000),
        });
      } catch {
        continue;
      }
      if (!response.ok) {
        finishJob(job, 'failed', { error: await serviceErrorText(response) });
        return;
      }
      const payload = await response.json().catch(() => null);
      if (!payload || typeof payload !== 'object') {
        finishJob(job, 'failed', { error: `сервис стандартов ${service.origin} вернул пустой результат` });
        return;
      }
      const status = String(payload.status ?? '').toLowerCase();
      job.currentPage = safePage(payload.current_page) ?? job.currentPage ?? 0;
      job.totalPages = safePage(payload.total_pages) ?? job.totalPages ?? 0;
      job.found = Number.isFinite(Number(payload.found_so_far)) ? Math.trunc(Number(payload.found_so_far)) : job.found ?? 0;
      if (terminalStatuses.has(status)) {
        finishJob(job, 'done', { payload });
        return;
      }
      if (failedStatuses.has(status)) {
        finishJob(job, 'failed', { error: safeField(payload.error) || 'сервис стандартов не завершил проверку' });
        return;
      }
      job.phase = 'running';
    }
  }

  function pumpJobs() {
    while (active.size < jobSlots && queue.length) {
      const job = jobs.get(queue.shift());
      if (job && job.phase === 'queued') void startJob(job).catch((error) => finishJob(job, 'failed', { error: error.message }));
    }
  }

  async function stateFor(quarter, house) {
    const docs = await resolveDocuments(quarter, house);
    const activeJobs = [...jobs.values()]
      .filter((job) => job.quarter === quarter && job.house === house && activePhases.has(job.phase))
      .map(jobView)
      .sort((a, b) => a.at - b.at);
    const results = readResults()
      .filter((item) => item.quarter === quarter && item.house === house)
      .map(publicResult);
    return {
      quarter, house,
      documents: docs.map(({ sourcePath, ...doc }) => doc),
      jobs: activeJobs,
      results,
    };
  }

  async function startJobs({ quarter, house, keys }) {
    const uniqueKeys = [...new Set(keys)];
    if (uniqueKeys.length > DOC_LIMIT) throw new StandardsError(400, `не больше ${DOC_LIMIT} документов за один запуск`);
    const docs = await resolveDocuments(quarter, house);
    const byKey = new Map(docs.map((doc) => [doc.key, doc]));
    const selected = [];
    for (const key of uniqueKeys) {
      const doc = byKey.get(key);
      if (!doc) throw new StandardsError(404, `документ «${key}» не найден среди загруженных документов дома`);
      if (!doc.sourcePath) {
        throw new StandardsError(400, `PDF «${doc.file}» не найден локально в NW_documents_raw — проверка недоступна`);
      }
      selected.push(doc);
    }
    const views = [];
    for (const doc of selected) {
      const existing = [...jobs.values()].find((job) => job.quarter === quarter && job.house === house
        && job.key === doc.key && activePhases.has(job.phase));
      if (existing) {
        views.push(jobView(existing));
        continue;
      }
      const job = {
        id: `std-${jobSeq += 1}`, quarter, house, key: doc.key, group: doc.group, file: doc.file,
        version: doc.version, versionLabel: doc.versionLabel, documentId: doc.documentId,
        sourcePath: doc.sourcePath, phase: 'queued', taskId: '', error: '',
        currentPage: 0, totalPages: 0, found: 0, at: Date.now(), startedAt: 0, doneAt: 0,
      };
      jobs.set(job.id, job);
      queue.push(job.id);
      views.push(jobView(job));
    }
    pumpJobs();
    return views;
  }

  return { resolveDocuments, stateFor, startJobs };
}

export const STANDARDS_LIMITS = Object.freeze({ documents: DOC_LIMIT });
