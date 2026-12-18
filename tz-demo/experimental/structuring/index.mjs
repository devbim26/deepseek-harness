// Фасад модуля структуризации проверок: единая точка входа для сервера и тестов.
// Внутреннее устройство (ошибки, лимиты, валидация, хранилище, проекция, промпты) — в соседних файлах.
// Правила и границы модуля — в README.md рядом.
export { ERROR_STATUS, StructuringError, structuringError, httpStatusOfError } from './errors.mjs';
export { LIMITS } from './limits.mjs';
export { parseDocumentText, safeText, validateDocument, validateResult, validateTaskText } from './validate.mjs';
export { projectDocument } from './project.mjs';
export {
  DOCUMENTS_DIR,
  RESULTS_DIRNAME,
  loadRequirementDocuments,
  findRequirementRecord,
  updateRequirementDocumentTask,
  saveRequirementDocumentResult,
} from './store.mjs';
export {
  STRUCTURING_PROMPT_VERSION,
  PROMPT_GENERATION_VERSION,
  buildStructuringPrompt,
  buildPromptGenerationRequest,
} from './prompts.mjs';
