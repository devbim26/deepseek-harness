// Вердикт ответа агента: одна фраза в первой строке ответа. Модуль общий для конвейера проверки
// (оценка ответа и эскалация) и сервера демо (обновление результата записи после повторного анализа).
export const VERDICTS = Object.freeze(['соответствует', 'частично', 'не соответствует', 'не проверено', 'неприменимо']);

// Вердикт ответа в коды карточки записи: соответствие, частичное, отклонение, источники не найдены, условие отсутствует.
export const VERDICT_CODES = Object.freeze({
  'соответствует': 'pass', 'частично': 'partial', 'не соответствует': 'fail', 'не проверено': 'nd', 'неприменимо': 'na',
});

/**
 * Вердикт из первой строки ответа агента.
 * @param {string} answer Текст ответа агента.
 * @returns {string|null} Вердикт или null, если строка не распознана.
 */
export function pickVerdict(answer) {
  const first = String(answer ?? '').trim().split('\n', 1)[0] ?? '';
  const line = first.toLowerCase().replace(/ё/g, 'е');
  if (line.includes('соответствует частично')) return 'частично';
  if (line.includes('не соответствует') || line.includes('отклонение')) return 'не соответствует';
  if (line.includes('не проверено')) return 'не проверено';
  if (line.includes('неприменимо') || line.includes('не применимо')) return 'неприменимо';
  if (line.includes('соответствует')) return 'соответствует';
  return null;
}
