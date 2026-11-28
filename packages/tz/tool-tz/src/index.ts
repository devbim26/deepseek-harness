/**
 * Модель-видимый инструмент `tz_search`: поиск по реестру требований одной
 * ревизии ТЗ. Плагин читает файл реестра из Config (`registryPath`) — внешнего
 * процесса и MCP-сервера нет; реестр загружается лениво при первом вызове и
 * кэшируется до конца процесса. Пользователи — агент клиентского сайта NW
 * (пресет standard) и кастомные агенты из белого списка пресета
 * `agent-preset-custom`; композиция — строка пресета в
 * `packages/bundle/web-app/client-north-waterfront.patch.yml`.
 *
 * @module @deepseek-ai/dsh-tool-tz
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { ToolArgsError, defineTool } from '@deepseek-ai/dsh-tools'
import { loadRegistry, type TzRegistry } from './registry.ts'
import { searchRecords } from './search.ts'
import { formatTzSearchOutput, presentTzSearchCall, type TzSearchValue } from './format.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'tool-tz'

/** Services required by the tool. */
export const inject = ['tools']

/** Plugin config: путь к файлу реестра ревизии ТЗ, задаётся композицией деплоя. */
export interface Config {
  /** Абсолютный или относительный путь к `registry.json` реестра одной ревизии;
   * манифест `tz-revisions.json` ищется на два уровня выше, в корне данных ТЗ. */
  registryPath: string
}

export const Config: z<Config> = z.object({
  registryPath: z.string().required(),
})

/**
 * Register the `tz_search` tool.
 *
 * @param ctx - plugin context; registrations are effects scoped to this plugin.
 * @param config - resolved plugin configuration from schemastery.
 */
export function apply(ctx: Context, config: Config): void {
  // Ленивый кэш на процесс: успешная загрузка переживает вызовы, отказ — нет,
  // поэтому файл, появившийся после отказа, подхватывается следующим вызовом.
  let cached: TzRegistry | undefined
  const load = async (signal: AbortSignal): Promise<TzRegistry> => {
    if (cached === undefined) cached = await loadRegistry(config.registryPath, signal)
    return cached
  }

  const tool = defineTool({
    name: 'tz_search',
    description: 'Ищет требования в реестре одной ревизии ТЗ (технического задания). '
      + 'Возвращает подпись ревизии и до 20 записей: ID, часть и пункт ТЗ, страницу, формулировку, правило проверки и дословную цитату; '
      + 'когда совпадений больше лимита, сообщает полное число и просит уточнить запрос.',
    parameters: {
      query: {
        type: 'string',
        required: true,
        description: 'Поисковая подстрока: ищет по идентификатору, пункту, названию, формулировке, правилу и цитате. '
          + 'Без учёта регистра, «ё», видов тире и кавычек; пробелы не влияют на совпадение.',
      },
    },
    isConcurrencySafe: () => true,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          revision: {
            type: 'object',
            required: true,
            additionalProperties: false,
            properties: {
              rev: { type: 'integer', required: true },
              name: { type: 'string', required: true },
              date: { type: 'string', required: true },
            },
          },
          total: { type: 'integer', required: true },
          records: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string', required: true },
                partName: { type: 'string', required: true },
                section: { type: 'string', required: true },
                title: { type: 'string', required: true },
                page: { type: 'integer', required: true },
                short: { type: 'string', required: true },
                rule: { type: 'string', required: true },
                quote: { type: 'string', required: true },
                approval: { type: 'boolean', required: true },
              },
            },
          },
        },
      },
      render: (args, value) => [{
        type: 'text',
        text: formatTzSearchOutput(args.query, value),
      }],
    },
    async execute(args, exec) {
      if (args.query.trim().length === 0) throw new ToolArgsError(['query должен быть непустой строкой'])
      const registry = await load(exec.signal)
      const { records, total } = searchRecords(registry, args.query)
      const value: TzSearchValue = {
        revision: {
          rev: registry.revision.n,
          name: registry.revision.name,
          date: registry.revision.date,
        },
        total,
        records: records.map(record => ({
          id: record.id,
          partName: record.partName,
          section: record.section,
          title: record.title,
          page: record.page,
          short: record.short,
          rule: record.rule,
          quote: record.quote,
          approval: record.approval,
        })),
      }
      return value
    },
    presentCall: presentTzSearchCall,
  })
  ctx.tools.register(tool)
}
