type CodeFenceInfo = {
  lang: string
  fileName: string
  runnable: boolean | null
}

export function parseCodeFenceInfo(info?: string): CodeFenceInfo
export function runnerForFence(fence: CodeFenceInfo, enabled?: boolean): string
