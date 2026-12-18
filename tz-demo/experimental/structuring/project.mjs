// Проекция документа требований в структуру главы страницы «Проверки»: дерево разделов, записи
// с настроенными проверками, счётчики, статусы по домам и задачи агенту. Файлы не читает.
import { typicalTask } from '../../tools/agent-tasks.mjs';

/**
 * Проецирует проверенный документ требований и его результаты в объект страницы.
 * @param {{raw: object, results: object[], version: string, file: string}} input Документ, результаты, версия и путь.
 * @returns {object} Документ для `/api/experiment-data`.
 */
export function projectDocument({ raw, results, version, file }) {
  const partId = `${raw.short}${raw.revision}`;
  const keys = new Map();
  const records = [];
  const tasks = {};
  for (const section of raw.sections) {
    const sectionKey = `${partId}|${section.num}`;
    keys.set(sectionKey, { total: 0, configured: 0 });
    for (const check of section.checks) {
      const record = {
        id: check.id,
        section: section.num,
        title: section.title,
        page: 1,
        domain: check.domain,
        cls: check.cls,
        severity: check.severity,
        approval: check.approval,
        short: check.short,
        rule: check.rule,
        quote: check.quote,
        configured: true,
      };
      records.push(record);
      tasks[record.id] = { text: check.task, typical: check.task === typicalTask(record) };
      keys.get(sectionKey).total += 1;
      keys.get(sectionKey).configured += 1;
    }
  }
  const byId = new Map(results.map((result) => [result.id, result]));
  const byHouse = {};
  for (const record of records) {
    const result = byId.get(record.id);
    if (!result) continue;
    const { reportPath, reportName, ...rest } = result;
    record.result = rest;
    if (typeof reportPath === 'string' && reportPath.trim()) {
      record.report = {
        href: `/api/nw/report?path=${encodeURIComponent(reportPath)}`,
        name: typeof reportName === 'string' && reportName.trim() ? reportName : 'отчёт.pdf',
        ready: true,
        size: 0,
      };
    }
    const stats = byHouse[result.house] ?? { checked: 0, pass: 0, partial: 0, fail: 0, na: 0, nd: 0, pending: 0 };
    stats.checked += 1;
    if (Object.hasOwn(stats, result.verdict)) stats[result.verdict] += 1;
    byHouse[result.house] = stats;
  }
  const total = records.length;
  for (const stats of Object.values(byHouse)) stats.pending = Math.max(0, total - stats.checked);
  const outline = {
    key: partId,
    num: raw.short,
    title: raw.name,
    page: 1,
    children: raw.sections.map((section) => ({
      key: `${partId}|${section.num}`,
      num: section.num,
      title: section.title,
      page: 1,
      children: [],
    })),
  };
  const counts = { [partId]: { total, configured: total }, ...Object.fromEntries(keys) };
  return {
    id: raw.documentId,
    kind: 'document',
    documentId: raw.documentId,
    name: raw.name,
    short: raw.short,
    revision: raw.revision,
    title: raw.title,
    sourceFile: raw.sourceFile,
    sourceVersion: raw.sourceVersion,
    chapters: [{
      part: { id: partId, name: raw.name, short: raw.short, topic: raw.title },
      outline,
      records,
      counts,
      stats: { total, configured: total, unchecked: 0, byHouse },
    }],
    tasks,
    tasksVersion: version,
    file,
  };
}
