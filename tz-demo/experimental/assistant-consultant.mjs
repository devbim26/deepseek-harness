// Клиент сайта «Чертежей NW» для режима «Документация»: быстрая консультация
// через /plugins/checks/api/consult/start и опрос /plugins/checks/api/consult/run?id=.
// Проверки при этом остаются на своих маршрутах /start и /run.
const fail = (status, message) => Object.assign(new Error(message), { status });

export const TASK_LIMIT = 12000;
const HEALTH_TIMEOUT_MS = 3000;

/**
 * Обрезает строку до предела с многоточием.
 * @param {string} value исходный текст.
 * @param {number} limit предел длины.
 * @returns {string} текст не длиннее предела.
 */
const clip = (value, limit) => (value.length <= limit ? value : `${value.slice(0, Math.max(0, limit - 1))}…`);

/**
 * Собирает задачу консультанту: вопрос и контекст загруженной документации в пределах TASK_LIMIT.
 * Каждый вопрос запускается в новой сессии, поэтому история диалога в задачу не входит.
 * @param {string} question вопрос пользователя.
 * @param {string} [context] текст с выбранным объектом и списком загруженных документов.
 * @returns {string} текст задачи для сайта NW.
 */
export function composeConsultantTask(question, context = '') {
  const base = `Консультационный вопрос (не проверка): ${String(question ?? '').trim()}`;
  const contextText = typeof context === 'string' ? context.trim() : '';
  const contextBlock = contextText ? `\n\n${contextText}` : '';
  const head = base + contextBlock;
  if (head.length <= TASK_LIMIT) return head;
  const allowance = TASK_LIMIT - base.length - 2;
  return allowance > 20 ? `${base}\n\n${clip(contextText, allowance)}` : clip(base, TASK_LIMIT);
}

/**
 * @param {{nwUrl: string, agentId?: string, timeoutMs?: number, fetchImpl?: typeof fetch}} options
 * @returns {{agentId: string, start: Function, run: Function, health: () => Promise<boolean>}}
 */
export function createConsultantClient({ nwUrl, agentId = 'custom/agent-11', timeoutMs = 15_000, fetchImpl = fetch } = {}) {
  let root;
  try { root = new URL(String(nwUrl || '')); } catch { throw new Error(`адрес сайта NW не разобран: ${nwUrl}`); }
  if (!/^https?:$/.test(root.protocol)) throw new Error(`адрес сайта NW должен быть http(s): ${nwUrl}`);
  const apiRoot = new URL('/plugins/checks/api/', root).href;

  async function request(path, { method = 'GET', body } = {}) {
    let response;
    try {
      response = await fetchImpl(`${apiRoot}${path}`, {
        method,
        headers: { accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timeout = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      throw fail(timeout ? 504 : 502, timeout ? 'Сайт NW не ответил вовремя' : `Сайт NW недоступен: ${error?.message ?? String(error)}`);
    }
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const message = typeof payload?.error === 'string' && payload.error.trim() ? payload.error.trim() : `сайт NW ответил ${response.status}`;
      const suffix = path === 'consult/start' ? ` Проверьте кастомного агента ${agentId} на сайте NW (/plugins/checks/api/agents).` : '';
      throw fail(502, `Сайт NW: ${message}.${suffix}`);
    }
    if (!payload || typeof payload !== 'object') throw fail(502, 'Сайт NW вернул пустой ответ');
    return payload;
  }

  return {
    agentId,
    async start({ question, context = '' }) {
      const task = composeConsultantTask(question, context);
      const payload = await request('consult/start', { method: 'POST', body: { agentId, task } });
      const runId = payload?.runId;
      if (typeof runId !== 'string' || !runId) throw fail(502, 'Сайт NW не вернул идентификатор консультации');
      return { runId };
    },
    async run(runId) {
      const payload = await request(`consult/run?id=${encodeURIComponent(runId)}`);
      const status = typeof payload?.status === 'string' ? payload.status : '';
      const agentName = typeof payload?.agentName === 'string' ? payload.agentName : '';
      if (status === 'done') return { status: 'done', agentName, answer: typeof payload?.answer === 'string' ? payload.answer : '' };
      if (status === 'failed') return { status: 'failed', agentName, error: typeof payload?.error === 'string' && payload.error.trim() ? payload.error : 'консультант не закончил работу' };
      if (status === 'running') return { status: 'running', agentName };
      return { status: 'queued', agentName };
    },
    async health() {
      try {
        const response = await fetchImpl(`${apiRoot}agents`, {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(Math.max(1, Math.min(timeoutMs, HEALTH_TIMEOUT_MS))),
        });
        return response.ok;
      } catch (error) {
        void error;
        return false;
      }
    },
  };
}
