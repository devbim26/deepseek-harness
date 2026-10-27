/**
 * Client-safe type surface of the model-registry capability seam: wire views,
 * the provider target contract, the seam's Cordis event, and its Remote error
 * taxonomy. Types only — no runtime code, nothing here reaches a Host-only
 * symbol, so a Client compilation face reads exactly the signatures the Host
 * emits.
 *
 * @module @deepseek-ai/dsh-model-registry/types
 */

/** One catalog entry as a configuration surface renders it. */
export interface RegistryModelView {
  /** Manifest id; doubles as the serving-engine model name and the `llm-pi-ai` model id. */
  readonly id: string
  /** Human-facing model name from the manifest. */
  readonly name: string
  /** Manifest description. */
  readonly description?: string
  /** Manifest semantic version string. */
  readonly version: string
  /** GGUF download size in bytes. */
  readonly sizeBytes: number
  /** Advised host RAM floor in GiB. */
  readonly minRamGb?: number
  /** Whether the serving engine reports this model installed. */
  readonly installed: boolean
  /** Serving engine's version identity for the installed model. */
  readonly installedVersion?: string
}

/** Serving-engine reachability as the panel reports it. */
export type RegistryEngineStatus =
  | { readonly reachable: true; readonly version?: string }
  | { readonly reachable: false; readonly reason: string }

/** One manifest entry a provider resolved; the install input. */
export interface RegistryModelEntry {
  /** Manifest id (serving-engine model name). */
  readonly id: string
  /** Human-facing model name. */
  readonly name: string
  /** Manifest description. */
  readonly description?: string
  /** Manifest semantic version string. */
  readonly version: string
  /** GGUF download URL (http/https). */
  readonly ggufUrl: string
  /** Lowercase hex SHA-256 of the GGUF file. */
  readonly sha256: string
  /** GGUF size in bytes. */
  readonly sizeBytes: number
  /** Modelfile body the engine receives beside the GGUF. */
  readonly modelfile: string
  /** Advised host RAM floor in GiB. */
  readonly minRamGb?: number
}

/** Catalog answer states; a panel renders each distinctly. */
export type RegistryCatalogView =
  | {
    readonly status: 'ready'
    /** True when the manifest came from cache after a failed refresh. */
    readonly stale: boolean
    readonly engine: RegistryEngineStatus
    readonly models: readonly RegistryModelView[]
  }
  | {
    readonly status: 'offline'
    readonly engine: RegistryEngineStatus
    /** Last successful catalog, served from cache. */
    readonly models: readonly RegistryModelView[]
  }
  | { readonly status: 'unconfigured'; readonly reason: string }
  | { readonly status: 'invalid'; readonly reason: string }

/** Install lifecycle phases a progress tick carries. */
export type ModelRegistryPhase = 'downloading' | 'verifying' | 'registering' | 'done' | 'failed'

/** One progress tick; every field is lossless JSON data (rides the Remote wire). */
export interface ModelRegistryProgress {
  readonly id: string
  readonly phase: ModelRegistryPhase
  readonly receivedBytes?: number
  readonly totalBytes?: number
  readonly bytesPerSecond?: number
  readonly error?: string
}

/** Progress sink the runtime hands an installing target; the runtime attaches the model id. */
export type ModelRegistryProgressSink = (tick: Omit<ModelRegistryProgress, 'id'>) => void

/** The serving target a provider package registers into `ctx.modelRegistry`. */
export interface ModelRegistryTarget {
  /** Registry-unique target id (diagnostics). */
  readonly id: string
  /** Answer the catalog, including the empty states a panel renders. */
  catalog(signal?: AbortSignal): Promise<RegistryCatalogView>
  /** Install one manifest id to completion, reporting ticks through the sink. */
  install(id: string, progress: ModelRegistryProgressSink, signal?: AbortSignal): Promise<void>
  /** Remove one installed model. */
  remove(id: string, signal?: AbortSignal): Promise<void>
}

/** Install/remove request as the Remote wire takes it. */
export interface ModelRegistryIdRequest {
  /** Manifest id of the model to install or remove. */
  readonly id: string
}

declare module '@deepseek-ai/cordis' {
  interface Events {
    /**
     * Install-lifecycle tick for one catalog model. Emitted between the
     * accepting `install` call and its terminal phase (`done` or `failed`);
     * never emitted outside an in-flight install.
     * @param progress - the tick; every field is lossless JSON data.
     * @mode emit
     */
    'model-registry/progress'(progress: ModelRegistryProgress): void
  }
}

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    'model-registry/not-configured': {}
    'model-registry/unknown-model': { readonly id: string }
    'model-registry/busy': { readonly id: string }
    'model-registry/manifest-invalid': { readonly reason: string }
    'model-registry/insufficient-space': { readonly requiredBytes: number; readonly availableBytes: number }
    'model-registry/checksum-mismatch': { readonly id: string }
    'model-registry/download-failed': { readonly reason: string }
    'model-registry/engine-unreachable': { readonly reason: string }
    'model-registry/engine-failed': { readonly reason: string; readonly detail?: string }
    'model-registry/settings-absent': {}
  }
}

export {}
