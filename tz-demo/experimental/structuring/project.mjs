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
  const byId = new Map();
  for (const result of results) {
    if (!byId.has(result.id)) byId.set(result.id, []);
    byId.get(result.id).push(result);
  }
  const reportOf = (result) => {
    if (typeof result.reportPath !== 'string' || !result.reportPath.trim()) return null;
    return {
      href: `/api/nw/report?path=${encodeURIComponent(result.reportPath)}`,
      name: typeof result.reportName === 'string' && result.reportName.trim() ? result.reportName : 'отчёт.pdf',
      ready: true,
      size: 0,
    };
  };
  const stripReport = (result) => {
    const { reportPath, reportName, ...rest } = result;
    void reportPath;
    void reportName;
    return rest;
  };
  const byHouse = {};
  for (const record of records) {
    const all = byId.get(record.id) ?? [];
    if (!all.length) continue;
    const versioned = all.filter((result) => result.versionKey);
    const list = versioned.length ? versioned : all;
    const legacy = list.length === 1 && !list[0].versionKey;
    if (legacy) {
      record.result = stripReport(list[0]);
      const report = reportOf(list[0]);
      if (report) record.report = report;
    } else {
      record.results = list.map((result) => {
        const rest = stripReport(result);
        const report = reportOf(result);
        return report ? { ...rest, report } : rest;
      });
      const latest = list.reduce((left, right) => (Date.parse(right.checkedAt || 0) >= Date.parse(left.checkedAt || 0) ? right : left));
      record.result = stripReport(latest);
      const report = reportOf(latest);
      if (report) record.report = report;
    }
    for (const result of list) {
      const stats = byHouse[result.house] ?? { checked: 0, pass: 0, partial: 0, fail: 0, na: 0, nd: 0, pending: 0 };
      stats.checked += 1;
      if (Object.hasOwn(stats, result.verdict)) stats[result.verdict] += 1;
      byHouse[result.house] = stats;
    }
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
