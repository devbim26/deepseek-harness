// Пределы модуля структуризации проверок: размеры документов, длины полей и результатов.
// Меняются здесь, чтобы валидация, промпты и потребители (сервер/страница) опирались на один источник.
import { LIMITS as AGENT_TASK_LIMITS } from '../../tools/agent-tasks.mjs';

/** Пределы входа, полей документа, промптов и результатов структуризации. */
export const LIMITS = Object.freeze({
  documentBytes: 512 * 1024,
  documentId: 64,
  documentName: 160,
  documentShort: 8,
  documentTitle: 300,
  sourceFile: 260,
  sourceVersion: 32,
  sourceText: 256 * 1024,
  sectionNum: 16,
  sectionTitle: 300,
  sections: 100,
  checksPerSection: 200,
  checksPerDocument: 1000,
  checkId: 32,
  short: 300,
  rule: 500,
  quote: 8000,
  task: AGENT_TASK_LIMITS.task,
  prompt: AGENT_TASK_LIMITS.prompt,
  common: AGENT_TASK_LIMITS.common,
  resultFact: 600,
  resultEvidence: 600,
  resultNote: 1000,
  resultJobId: 128,
  resultAnswer: 64_000,
  resultHouse: 64,
  resultReportPath: 500,
  resultReportName: 260,
  resultVersionKey: 128,
  resultVersionLabel: 64,
  resultsPerDocument: 5000,
});

export { AGENT_TASK_LIMITS };
