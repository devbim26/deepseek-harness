// Клиент сайта «Чертежей NW» для режима «Документация»: запуск кастомного агента
// через /plugins/checks/api/start и опрос /plugins/checks/api/run?id=.
const fail = (status, message) => Object.assign(new Error(message), { status });

export const TASK_LIMIT = 6000;
const HISTORY_ENTRIES = 4;

/**
 * Собирает задачу агенту: вопрос и последние реплики диалога в пределах TASK_LIMIT.
 * @param {string} question вопрос пользователя.
 * @param {{role?: string, text?: string}[]} [history] предыдущие реплики.
 * @returns {string} текст задачи для сайта NW.
 */
export function composeConsultantTask(question, history = []) {
  const base = `Вопрос по проектной документации: ${String(question ?? '').trim()}`;
  const entries = (Array.isArray(history) ? history : [])
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const role = item.role === 'assistant' ? 'Ассистент' : item.role === 'user' ? 'Пользователь' : '';
      const text = typeof item.text === 'string' ? item.text.replace(/\s+/g, ' ').trim() : '';
      return role && text ? { role, text } : null;
    })
    .filter(Boolean)
    .slice(-HISTORY_ENTRIES);
  if (!entries.length) return base;
  const header = '\n\nКонтекст предыдущих сообщений:\n';
  let budget = TASK_LIMIT - base.length - header.length;
  const kept = [];
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    const line = `${entry.role}: ${entry.text}`;
    const allowance = budget - (kept.length ? 1 : 0);
    if (line.length > allowance) {
      if (!kept.length && allowance > 60) kept.push(`${line.slice(0, allowance - 1)}…`);
      break;
    }
    kept.push(line);
    budget -= line.length + (kept.length > 1 ? 1 : 0);
  }
  if (!kept.length) return base;
  kept.reverse();
  return `${base}${header}${kept.join('\n')}`;
}

/**
 * @param {{nwUrl: string, agentId?: string, timeoutMs?: number, fetchImpl?: typeof fetch}} options
 * @returns {{agentId: string, start: Function, run: Function}}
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
      const suffix = path === 'start' ? ` Проверьте кастомного агента ${agentId} на сайте NW (/plugins/checks/api/agents).` : '';
      throw fail(502, `Сайт NW: ${message}.${suffix}`);
    }
    if (!payload || typeof payload !== 'object') throw fail(502, 'Сайт NW вернул пустой ответ');
    return payload;
  }

  return {
    agentId,
    async start({ question, history = [], quarter, house }) {
      const task = composeConsultantTask(question, history);
      const payload = await request('start', { method: 'POST', body: { agents: [{ id: agentId }], task, quarter, house } });
      const runId = payload?.run?.id;
      if (typeof runId !== 'string' || !runId) throw fail(502, 'Сайт NW не вернул идентификатор прогона');
      return { runId };
    },
    async run(runId) {
      const payload = await request(`run?id=${encodeURIComponent(runId)}`);
      const step = payload?.run?.steps?.[0];
      if (!step || typeof step !== 'object') throw fail(404, `Прогон ${runId} не найден на сайте NW`);
      const agentName = typeof step.agentName === 'string' ? step.agentName : '';
      if (step.status === 'done') return { status: 'done', agentName, answer: typeof step.answer === 'string' ? step.answer : '' };
      if (step.status === 'failed') return { status: 'failed', agentName, error: typeof step.error === 'string' && step.error.trim() ? step.error : 'консультант не закончил работу' };
      if (step.status === 'running') return { status: 'running', agentName };
      return { status: 'queued', agentName };
    },
  };
}
