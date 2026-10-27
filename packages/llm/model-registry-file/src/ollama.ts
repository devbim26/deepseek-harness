/**
 * Minimal Ollama HTTP client: model listing, create-from-gguf, and removal.
 * The wire is Ollama's own API (`/api/tags`, `/api/create`, `/api/delete`);
 * no CLI binary and no shell are involved.
 *
 * @module @deepseek-ai/dsh-model-registry-file/ollama
 */

/** Typed engine failure; `code` is the stable taxonomy. */
export class OllamaError extends Error {
  /** UNREACHABLE — transport/refusal to reach; FAILED — engine answered an error. */
  readonly code: 'UNREACHABLE' | 'FAILED'
  /** Last status or error line the engine streamed (create), when one did. */
  readonly detail?: string

  /**
   * @param code - the stable failure taxonomy member.
   * @param message - human diagnostic.
   * @param detail - last engine status/error line, when one did stream.
   */
  constructor(code: OllamaError['code'], message: string, detail?: string) {
    super(message)
    this.code = code
    if (detail !== undefined) this.detail = detail
  }
}

/** Client options. */
export interface OllamaClientOptions {
  /** Engine base URL without trailing slash (e.g. `http://127.0.0.1:11434`). */
  readonly baseUrl: string
  /** Fetch override for tests. */
  readonly fetchImpl?: typeof fetch
}

/** Installed-model listing. */
export interface OllamaTags {
  /** Engine-reported version header, when present. */
  readonly version?: string
  /** Model name (tag-stripped) → digest. */
  readonly models: ReadonlyMap<string, string>
}

/** One configured engine. */
export class OllamaClient {
  private readonly baseUrl: string
  private readonly doFetch: typeof fetch

  /** @param options - base URL and optional fetch override (tests). */
  constructor(options: OllamaClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '')
    this.doFetch = options.fetchImpl ?? fetch
  }

  /**
   * List installed models.
   * @param signal - cancellation for the request.
   * @returns the tag-stripped name → digest map plus the engine version.
   */
  async tags(signal?: AbortSignal): Promise<OllamaTags> {
    const response = await this.request('/api/tags', { method: 'GET' }, signal)
    const body = await response.json() as { models?: Array<{ name?: string; digest?: string }> }
    const models = new Map<string, string>()
    const listed = Array.isArray(body.models) ? body.models : []
    for (const model of listed) {
      if (typeof model.name !== 'string' || model.name.length === 0) continue
      models.set(model.name.replace(/:[^:]*$/, ''), typeof model.digest === 'string' ? model.digest : '')
    }
    const version = response.headers.get('ollama') ?? undefined
    return { ...version === undefined ? {} : { version }, models }
  }

  /**
   * Create one model from a downloaded gguf plus its modelfile.
   * @param name - model name (= manifest id).
   * @param ggufPath - absolute host path of the verified gguf.
   * @param modelfile - manifest modelfile body.
   * @param signal - cancellation for the whole streaming create.
   */
  async create(name: string, ggufPath: string, modelfile: string, signal?: AbortSignal): Promise<void> {
    const response = await this.request('/api/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: name, from: ggufPath, modelfile }),
    }, signal)
    if (!response.ok) {
      const text = await response.text()
      throw new OllamaError('FAILED', `ollama create "${name}" answered ${String(response.status)}`, errorDetail(text))
    }
    const reader = response.body?.getReader()
    if (reader === undefined) return
    const decoder = new TextDecoder()
    let buffer = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let newline: number
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim()
        buffer = buffer.slice(newline + 1)
        if (line.length === 0) continue
        const parsed = JSON.parse(line) as { status?: string; error?: string }
        if (parsed.error !== undefined) {
          throw new OllamaError('FAILED', `ollama create "${name}" failed`, parsed.error)
        }
        if (parsed.status === 'success') return
      }
    }
    throw new OllamaError('FAILED', `ollama create "${name}" ended without a success status`)
  }

  /**
   * Remove one model.
   * @param name - model name (= manifest id).
   * @param signal - cancellation for the request.
   */
  async remove(name: string, signal?: AbortSignal): Promise<void> {
    await this.request(`/api/delete?name=${encodeURIComponent(name)}`, { method: 'DELETE' }, signal)
  }

  /**
   * One request with the shared UNREACHABLE/FAILED mapping. A 400 stays with
   * the caller: Ollama reports request-level failures as ndjson error lines
   * in the body, which `create` reads for its detail field.
   * @param path - engine-relative path with query.
   * @param init - fetch init.
   * @param signal - cancellation for the request.
   */
  private async request(path: string, init: RequestInit, signal?: AbortSignal): Promise<Response> {
    let response: Response
    try {
      response = await this.doFetch(`${this.baseUrl}${path}`, {
        ...init,
        ...signal === undefined ? {} : { signal },
      })
    } catch (error: unknown) {
      throw new OllamaError(
        'UNREACHABLE',
        `could not reach ollama at ${this.baseUrl}`,
        error instanceof Error ? error.message : String(error),
      )
    }
    if (!response.ok && response.status !== 400) {
      throw new OllamaError('FAILED', `${path} answered ${String(response.status)}`)
    }
    return response
  }
}

/** The error field of the last ndjson line of an error body, or that line verbatim. */
function errorDetail(text: string): string | undefined {
  const lines = text.split('\n').map(line => line.trim()).filter(line => line.length > 0)
  const last = lines.at(-1)
  if (last === undefined) return undefined
  try {
    const parsed = JSON.parse(last) as { error?: string }
    return typeof parsed.error === 'string' ? parsed.error : last
  } catch {
    return last
  }
}
