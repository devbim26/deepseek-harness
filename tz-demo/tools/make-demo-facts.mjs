#!/usr/bin/env node
// Демонстрационные результаты прогона: правдоподобные «факт», вердикт и доказательство для записей классов A–C.
// Ручные задания из data/demo-facts.manual.json привязываются по тексту правила и перекрывают автоматические —
// так задают заметные на презентации отклонения и неприменимые условия. Остальным записям присваивается «соответствует».
// Использование: node tz-demo/tools/make-demo-facts.mjs [номер ревизии] → data/revisions/<ревизия>/demo-facts.json; без номера — последняя ревизия манифеста
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { currentRevision, loadRevision, readRegistry, ROOT } from './lib.mjs';

const DATA = resolve(ROOT, 'tz-demo', 'data');
const readJson = (name) => JSON.parse(readFileSync(resolve(DATA, name), 'utf8'));
const arg = process.argv[2];
if (arg !== undefined && !/^\d+$/.test(arg)) {
  console.error('Использование: make-demo-facts.mjs [номер ревизии]');
  process.exit(1);
}
const revision = loadRevision(arg === undefined ? currentRevision() : Number(arg));
const registry = readRegistry(revision);
if (!registry) {
  console.error(`Нет реестра ревизии ${revision.n} — сначала соберите его: node tz-demo/tools/build-registry.mjs ${revision.n}`);
  process.exit(1);
}
const MANUAL = resolve(DATA, 'demo-facts.manual.json');
const manual = existsSync(MANUAL) ? readJson('demo-facts.manual.json') : [];

// Источник доказательства по разделу проекта.
const EVIDENCE = Object.freeze({
  'АР': '7.3-АР изм. 5',
  'КР': '7.3-КЖ',
  'ОВ': '7.3-ОВ',
  'ВК': '7.3-ВК',
  'ЭОМ': '7.3-ЭОМ',
  'СС': '7.3-СС',
  'АППЗ': '7.3-АППЗ',
  'ГО': '7.3-ИТМГО',
  'Общие': 'ТЭП и общие данные',
  'Эксплуатация': 'Эксплуатационный паспорт',
});
const UNIT = new RegExp(String.raw`\[([^\]]+)\]|(?<=\d)\s?(м|мм|см|км|кВт|Вт|А|В|л|л/с|м³/ч|м3/ч|°C|°С|%|дБ|дБА|шт|эт|с|мин|ч|кг|т|МПа|кПа|Гкал/ч|м²|м2)\b`);
const NUMBER = String.raw`(\d+(?:[.,]\d+)?)`;
const OPERATOR = String.raw`(>=|<=|≥|≤|==|=|>|<)`;
const decimalsOf = (number) => (number.split(/[.,]/)[1] ?? '').length;
const boundsOf = (rule) => [...rule.matchAll(new RegExp(`${OPERATOR}\\s*${NUMBER}`, 'g'))]
  .map(([, operator, number]) => ({ operator: operator.replace('≥', '>=').replace('≤', '<='), value: Number(number.replace(',', '.')), decimals: decimalsOf(number) }));
const phraseBounds = (rule) => [
  ...[...rule.matchAll(new RegExp(String.raw`не (?:менее|ниже)\s*${NUMBER}`, 'g'))].map(([, number]) => ({ operator: '>=', value: Number(number.replace(',', '.')), decimals: decimalsOf(number) })),
  ...[...rule.matchAll(new RegExp(String.raw`не (?:более|выше)\s*${NUMBER}`, 'g'))].map(([, number]) => ({ operator: '<=', value: Number(number.replace(',', '.')), decimals: decimalsOf(number) })),
];

// Распознаёт вид правила: диапазон, нижняя или верхняя граница, равенство, наличие, отсутствие, условие.
function parseRule(rule) {
  const text = rule.replace(/\s+/g, ' ');
  const unitMatch = UNIT.exec(text);
  const unit = unitMatch ? (unitMatch[1] ?? unitMatch[2]) : '';
  const bounds = [...boundsOf(text), ...phraseBounds(text)];
  const numeric = bounds.filter((b) => b.operator !== '=' && b.operator !== '==');
  const equal = bounds.find((b) => b.operator === '=' || b.operator === '==');
  if (numeric.some((b) => b.operator === '>=' || b.operator === '>') && numeric.some((b) => b.operator === '<=' || b.operator === '<')) return { kind: 'range', lo: Math.min(...numeric.map((b) => b.value)), hi: Math.max(...numeric.map((b) => b.value)), decimals: Math.max(...numeric.map((b) => b.decimals)), unit };
  const lower = numeric.find((b) => b.operator === '>=' || b.operator === '>');
  if (lower) return { kind: 'min', lo: lower.value, decimals: lower.decimals, unit };
  const upper = numeric.find((b) => b.operator === '<=' || b.operator === '<');
  if (upper) return { kind: 'max', hi: upper.value, decimals: upper.decimals, unit };
  if (equal) return { kind: 'eq', value: equal.value, decimals: equal.decimals, unit };
  if (/нет\(/.test(text)) return { kind: 'absence', unit };
  if (/в составе проекта есть\(/.test(text)) return { kind: 'member', unit };
  if (/если/.test(text)) return { kind: 'conditional', unit };
  if (/есть\(/.test(text)) return { kind: 'presence', unit };
  return { kind: 'other', unit };
}

const format = (value, decimals) => value.toFixed(decimals).replace('.', ',');
const withUnit = (value, parsed) => `${format(value, parsed.decimals)}${parsed.unit ? ` ${parsed.unit}` : ''}`;
const idNumber = (id) => Number(id.replace(/\D/g, ''));

// Число «факт» внутри нормы: около середины диапазона или с небольшим отступом от границы.
function passingFact(parsed) {
  const step = 10 ** -parsed.decimals;
  if (parsed.kind === 'eq') return withUnit(parsed.value, parsed);
  if (parsed.kind === 'range') return withUnit(Math.min(Math.max(Number(format(parsed.lo + (parsed.hi - parsed.lo) * 0.55, parsed.decimals).replace(',', '.')), parsed.lo + step), parsed.hi - step), parsed);
  if (parsed.kind === 'min') return withUnit(Math.max(Number(format(parsed.lo * 1.04 + (parsed.lo === 0 ? 1 : 0), parsed.decimals).replace(',', '.')), parsed.lo + step), parsed);
  return withUnit(Math.min(Number(format(parsed.hi * 0.94, parsed.decimals).replace(',', '.')), parsed.hi - step), parsed);
}

const TEXT_FACT = { presence: 'Есть', absence: 'Отсутствует', member: 'Входит в состав', conditional: 'Условие выполнено — требование учтено', other: 'Соответствует' };

// Ручные задания привязываются по тексту правила: ровно одна запись реестра на каждое задание.
const unresolved = [];
const manualByRule = new Map();
for (const entry of manual) {
  const hits = registry.filter((record) => record.rule === entry.match);
  if (hits.length !== 1) {
    unresolved.push(`«${entry.match}» — ${hits.length} записей`);
    continue;
  }
  manualByRule.set(entry.match, entry);
}

const facts = registry
  .filter((record) => ['A', 'B', 'C'].includes(record.cls))
  .map((record) => {
    const override = manualByRule.get(record.rule);
    if (override) return { id: record.id, verdict: override.verdict, fact: override.fact, evidence: override.evidence, ...(override.note ? { note: override.note } : {}) };
    const parsed = parseRule(record.rule);
    const numeric = ['range', 'min', 'max', 'eq'].includes(parsed.kind);
    const evidence = record.cls === 'C'
      ? `Состав проекта · ${EVIDENCE[record.domain] ?? '7.3'}`
      : `${EVIDENCE[record.domain] ?? '7.3'} · лист ${3 + idNumber(record.id) % 34}`;
    return { id: record.id, verdict: 'pass', fact: numeric ? passingFact(parsed) : TEXT_FACT[parsed.kind], evidence };
  });
writeFileSync(resolve(revision.dir, 'demo-facts.json'), `${JSON.stringify(facts, null, 1)}\n`);

const count = (verdict) => facts.filter((fact) => fact.verdict === verdict).length;
console.log(`Демо-результаты: ${facts.length} записей (A–C) · соответствует ${count('pass')} · отклонений ${count('fail')} · неприменимо ${count('na')}; ручных заданий применено ${manualByRule.size} из ${manual.length}`);
if (unresolved.length) {
  console.log(`Ручные задания без единственного совпадения (${unresolved.length}): ${unresolved.join('; ')}`);
  process.exit(1);
}
