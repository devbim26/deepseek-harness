// Клиент сервера демо: задачи агента, настройка агента, задания проверки, файл отчёта и вложения.
// Модуль обращается к HTTP-контракту демо; Telegram здесь не знают.
export const createDemo = ({ baseUrl }) => {
  const json = async (path, init) => {
    const response = await fetch(new URL(path, baseUrl), init);
    const payload = await response.json().catch(() => undefined);
    if (!response.ok) {
      const error = new Error(typeof payload?.error === 'string' ? payload.error : `демо ответил ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return payload;
  };

  return {
    async agentTasks() {
      return json('/api/agent-tasks');
    },
    async typicalTask(recordId) {
      return json(`/api/agent-tasks/typical/${encodeURIComponent(recordId)}`);
    },
    async agentSettings() {
      return json('/api/agent-settings');
    },
    async createJob({ recordId, agentId, task, quarter, house }) {
      return json('/api/nw/jobs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ recordId, agentId, task, quarter, house }),
      });
    },
    async createQuery({ agentId, task, quarter, house }) {
      return json('/api/nw/query', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ agentId, task, quarter, house }),
      });
    },
    async jobs() {
      const payload = await json('/api/nw/jobs');
      return Array.isArray(payload?.jobs) ? payload.jobs : [];
    },
    async report(path) {
      const response = await fetch(new URL(`/api/nw/report?path=${encodeURIComponent(path)}&download=1`, baseUrl));
      if (!response.ok) throw new Error(`демо не отдал отчёт ${path}: HTTP ${response.status}`);
      return { bytes: new Uint8Array(await response.arrayBuffer()), name: path.split('/').at(-1) ?? 'отчёт.pdf' };
    },
    async attachment(path) {
      const response = await fetch(new URL(`/api/nw/attachment?path=${encodeURIComponent(path)}`, baseUrl));
      if (!response.ok) throw new Error(`демо не отдало вложение ${path}: HTTP ${response.status}`);
      return {
        bytes: new Uint8Array(await response.arrayBuffer()),
        contentType: response.headers.get('content-type') ?? 'application/octet-stream',
        name: path.replace(/\\/g, '/').split('/').at(-1) ?? 'attachment',
      };
    },
  };
};
