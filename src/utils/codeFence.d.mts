type CodeFenceInfo = {
  lang: string
  fileName: string
  runnable: boolean | null
}

export type CodeFenceMarker = {
  char: string
  length: number
  info: string
}

export type CodeFenceSegment = {
  fenced: boolean
  value: string
}

export type CodeFenceScanResult = {
  fenced: boolean
  opened: boolean
  closed: boolean
  containerDepth: number
}

export type CodeFenceScanner = {
  scan(line: string): CodeFenceScanResult
  readonly containerDepth: number
  readonly inFence: boolean
}

export function parseCodeFenceInfo(info?: string): CodeFenceInfo
export function runnerForFence(fence: CodeFenceInfo, enabled?: boolean): string
export function matchCodeFenceOpen(line: string): CodeFenceMarker | null
export function isCodeFenceClose(line: string, fence: Pick<CodeFenceMarker, 'char' | 'length'> | null): boolean
export function createCodeFenceScanner(): CodeFenceScanner
export function splitCodeFenceSegments(source: string): CodeFenceSegment[]
