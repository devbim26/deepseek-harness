// Типизированные ошибки модуля структуризации проверок: код, HTTP-статус для маршрутов и подробности.
// Все отказы модуля — StructuringError; потребители не разбирают текст ошибок для выбора статуса.

/** HTTP-статусы по кодам ошибок структуризации. */
export const ERROR_STATUS = Object.freeze({
  INVALID: 400,
  UNSAFE_INPUT: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  LIMIT: 413,
  PAYMENT_REQUIRED: 402,
  UPSTREAM: 502,
  INTERNAL: 500,
});

/**
 * Ошибка модуля структуризации.
 */
export class StructuringError extends Error {
  /**
   * @param {keyof typeof ERROR_STATUS} code Код ошибки.
   * @param {string} message Понятное пользователю сообщение на русском.
   * @param {{details?: object|null}} [options] Дополнительные сведения для диагностики.
   */
  constructor(code, message, options = {}) {
    super(message);
    this.name = 'StructuringError';
    this.code = ERROR_STATUS[code] ? code : 'INTERNAL';
    this.status = ERROR_STATUS[this.code];
    this.details = options.details ?? null;
  }
}

/**
 * Создаёт ошибку структуризации с заданным кодом.
 * @param {keyof typeof ERROR_STATUS} code Код ошибки.
 * @param {string} message Сообщение на русском.
 * @param {object|null} [details] Дополнительные сведения.
 * @returns {StructuringError} Ошибка с кодом и статусом.
 */
export const structuringError = (code, message, details = null) => new StructuringError(code, message, { details });

/**
 * HTTP-статус для ошибки: у StructuringError — его статус, у прочих — 500.
 * @param {unknown} error Ошибка маршрута.
 * @returns {number} HTTP-статус ответа.
 */
export const httpStatusOfError = (error) => (error instanceof StructuringError ? error.status : 500);
