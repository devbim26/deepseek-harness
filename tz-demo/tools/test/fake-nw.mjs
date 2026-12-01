// Подставной сайт NW: каталог агентов, прогон со статусами по опросам и файл отчёта.
// Плагинные сообщения об ошибках воспроизводятся дословно — демо передаёт их без изменений.
// Ручки состояния: breakFirst — сброс соединения вместо одного ближайшего ответа маршрута;
// breakRuns — сколько ближайших опросов прогона сбрасывать подряд (повтор демо не спасает);
// holdRun — шаг навсегда остаётся running (для проверки таймаута); vanishRun — опрос прогона
// отвечает 404; runResult — чем завершается шаг (answer/reportPath/error) вместо успеха по умолчанию.
import { createServer } from 'node:http';

export const AGENT = 'custom/proverki-tz';
export const REPORT_PATH = 'NW/Квартал 7/отчёт.pdf';

export async function startFakeNw(t) {
  const state = { started: [], runs: new Map(), hits: { run: 0, start: 0 }, breakFirst: new Set(), breakRuns: 0, holdRun: false, vanishRun: false, runResult: null };
  const json = (res, status, payload) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(payload));
  };
  // Сброс соединения вместо ответа — как сайт, закрывший соединение keep-alive под запросом.
  const breaks = (req, route) => {
    state.hits[route] += 1;
    if (!state.breakFirst.delete(route)) return false;
    req.socket.resetAndDestroy();
    return true;
  };
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/plugins/checks/api/agents') {
      json(res, 200, { agents: [{ id: AGENT, name: 'Проверки ТЗ', description: 'проверка пунктов ТЗ', isOrchestrator: false }] });
    } else if (req.method === 'POST' && url.pathname === '/plugins/checks/api/start') {
      let raw = '';
      req.on('data', (chunk) => { raw += chunk; });
      req.on('end', () => {
        if (breaks(req, 'start')) return;
        const body = JSON.parse(raw);
        state.started.push(body);
        if (body.agents?.[0]?.id !== AGENT) {
          json(res, 400, { error: `агент «${body.agents?.[0]?.id ?? ''}» не найден в каталоге сайта` });
          return;
        }
        if (typeof body.task !== 'string' || body.task.trim() === '') {
          json(res, 400, { error: 'поле «задача» не должно быть пустым' });
          return;
        }
        const id = `run-test-${state.runs.size + 1}`;
        state.runs.set(id, { polls: 0, run: { id, status: 'running', steps: [{ agentId: body.agents[0].id, agentName: 'Проверки ТЗ', status: 'pending' }] } });
        json(res, 201, { run: state.runs.get(id).run });
      });
    } else if (req.method === 'GET' && url.pathname === '/plugins/checks/api/run') {
      if (breaks(req, 'run')) return;
      if (state.breakRuns > 0) {
        state.breakRuns -= 1;
        req.socket.resetAndDestroy();
        return;
      }
      if (state.vanishRun) {
        json(res, 404, { error: 'прогон не найден' });
        return;
      }
      const entry = state.runs.get(url.searchParams.get('id') ?? '');
      if (entry === undefined) {
        json(res, 404, { error: 'прогон не найден' });
        return;
      }
      entry.polls += 1;
      const step = entry.run.steps[0];
      if (entry.polls === 1 || state.holdRun) step.status = 'running';
      else if (entry.polls >= 2) {
        const result = state.runResult ?? {};
        if (result.error) {
          step.status = 'failed';
          step.error = result.error;
          entry.run.status = 'failed';
        } else {
          step.status = 'done';
          step.answer = result.answer ?? 'Соответствует: ширина 1,8 м — лист 7.';
          step.reportPath = result.reportPath ?? REPORT_PATH;
          step.reportName = 'отчёт.pdf';
          entry.run.status = 'done';
        }
      }
      json(res, 200, { run: entry.run });
    } else if (req.method === 'GET' && (url.pathname === '/plugins/reports/api/file' || url.pathname === '/plugins/reports/api/download')) {
      if (url.searchParams.get('path') !== REPORT_PATH) {
        json(res, 404, { error: 'файл отчёта не найден' });
        return;
      }
      const download = url.pathname.endsWith('/download');
      res.writeHead(200, {
        'content-type': download ? 'application/octet-stream' : 'application/pdf',
        'content-disposition': `${download ? 'attachment' : 'inline'}; filename="otchet.pdf"`,
      }).end('%PDF-1.4 подставной отчёт');
    } else {
      json(res, 404, { error: 'нет маршрута' });
    }
  });
  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => server.close(resolvePromise)));
  return { base: `http://127.0.0.1:${server.address().port}`, state };
}
