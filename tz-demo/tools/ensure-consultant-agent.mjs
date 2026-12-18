// Добавляет кастомного агента «Консультант по документации» (custom/agent-11) в хранилище пресетов
// сайта NW с резервной копией файла. Запуск: node tz-demo/tools/ensure-consultant-agent.mjs [путь]
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const file = process.argv[2] ?? join(homedir(), '.dsh-north-waterfront', 'storages', 'custom_agent_presets.json');
const data = JSON.parse(readFileSync(file, 'utf8'));
const agents = data?.tables?.agents;
if (!agents || typeof agents !== 'object') throw new Error(`в ${file} нет tables.agents`);
const entry = {
  id: 'custom/agent-11',
  slug: 'agent-11',
  name: 'Консультант по документации',
  description: 'ответы на вопросы по проектной документации дома',
  instructions: 'Ты — консультант по проектной документации выбранного дома. Отвечай на вопросы пользователя инструментами работы с чертежами и ТЗ дома. Каждое значение подкрепляй адресом: файл, лист, раздел, таблица, ось. Если данных в документации нет — честно скажи, что не найдено. Требование задания о PDF-отчёте не выполняй, если пользователь прямо не просит отчёт: ответь текстом по существу вопроса.',
  tools: ['drawing5', 'todo'],
  isOrchestrator: false,
  delegates: [],
  orchestratorMaxIterations: 3,
  orchestratorMaxParallel: 3,
  orchestratorAutoReport: true,
  hidden: false,
  version: 1,
  updatedAt: new Date().toISOString(),
};
const existing = agents['custom/agent-11'];
if (existing && existing.name !== entry.name) throw new Error('идентификатор custom/agent-11 занят другим агентом');
if (!existing) {
  copyFileSync(file, `${file}.bak-assistant-${Date.now()}`);
  agents['custom/agent-11'] = entry;
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  console.log('Добавлен custom/agent-11 «Консультант по документации»');
} else {
  console.log('custom/agent-11 уже настроен');
}
