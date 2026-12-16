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

export function parseCodeFenceInfo(info?: string): CodeFenceInfo
export function runnerForFence(fence: CodeFenceInfo, enabled?: boolean): string
export function matchCodeFenceOpen(line: string): CodeFenceMarker | null
export function isCodeFenceClose(line: string, fence: Pick<CodeFenceMarker, 'char' | 'length'> | null): boolean
export function splitCodeFenceSegments(source: string): CodeFenceSegment[]
