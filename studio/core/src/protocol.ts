/** What the Pi's server facet and the engine process say to each other: messages over the child's IPC channel, bytes and calls over HTTP on its socket. Types only. */
import type { Config } from './config.ts'

/** A subscription used through a sign-in the Pi keeps. */
export type SignInService = 'grok' | 'chatgpt'
/** How each stands: `ready` ones can be asked for a token; `plan`: signed in, but the plan makes no media. */
export type SignInStates = Readonly<Record<SignInService, { state: 'none' | 'ready' | 'again' | 'plan' | 'custom'; plan?: string }>>
/** One request's token; `account`: ChatGPT's account id, which goes beside it. */
export interface SignInToken { token: string; account?: string }

/** Studio's settings the engine works with (never a key). */
export type EngineConfig = Config & { openrouterBaseURL?: string; replicateBaseURL?: string; googleBaseURL?: string; captureAgentMedia?: boolean; replicatePinned?: string; hyperframesCli?: string; hyperframesNpx?: boolean }

/** An asset as a tool's answer names it. */
export interface ToolAsset { id: string; kind: 'image' | 'video' | 'audio'; ext: string; mime: string; bytes: number; sha256: string }

/** A finished job somebody asked to be told of. */
export interface Finished { jobId: string; session: string; conversation?: string; state: string; op: string; text: string; assets: ToolAsset[] }

export type ToEngine =
  | { kind: 'config'; config: EngineConfig }
  | { kind: 'signIns'; signIns: SignInStates }
  /** The answer to a `key` question; `value` left out: there is none, or `error` says why it can't be read. */
  | { kind: 'key'; id: number; value?: string; error?: string }
  | { kind: 'has'; id: number; there: boolean }
  | { kind: 'token'; id: number; token?: SignInToken; error?: string }
  /** The finished job was told: forget it. */
  | { kind: 'told'; jobId: string }

export type FromEngine =
  | { kind: 'ready' }
  /** One key's value, for the request at hand; `has`: only whether there is one. */
  | { kind: 'key'; id: number; ref: string }
  | { kind: 'has'; id: number; ref: string }
  | { kind: 'token'; id: number; service: SignInService }
  /** A change for open pages: a job's view or a new asset. */
  | { kind: 'frame'; frame: { event: 'job' | 'asset'; data: unknown } }
  | { kind: 'finished'; finished: Finished }
  | { kind: 'log'; level: 'warn' | 'info'; text: string }

export interface ImportCounts { assets: number; images: number; videos: number; audio: number; bytes: number; collections: number; jobs: number; deleted: number }
/** `added`: the assets new here, those deleted there (and so here) not counted. */
export interface ImportReport { source: ImportCounts; before: ImportCounts; after: ImportCounts; added: number; missingFiles: number }
