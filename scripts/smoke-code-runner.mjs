import { createSmokeRunner } from './sandkasten-smoke.mjs'

const { run, site, base } = createSmokeRunner()

async function runLanguage({ language, source, expectedStdout }) {
  const job = await run({ language, source })
  if (job.status !== 'JOB_STATUS_SUCCEEDED') {
    throw new Error(language + ' run failed with ' + job.status)
  }
  if (job.stdout?.trim() !== expectedStdout) throw new Error('Unexpected ' + language + ' stdout')
}

await runLanguage({
  language: 'go',
  expectedStdout: 'sandkasten-smoke {"runner":"sandkasten"}',
  source: `package main

import (
  "encoding/json"
  "fmt"
)

func main() {
  data, err := json.Marshal(map[string]string{"runner": "sandkasten"})
  if err != nil {
    panic(err)
  }
  fmt.Printf("sandkasten-smoke %s\\n", data)
}
`,
})

await runLanguage({
  language: 'python',
  expectedStdout: 'sandkasten-smoke 42',
  source: 'print("sandkasten-smoke", 6 * 7)',
})

console.log(`Sandkasten Go/Python smoke passed from ${site} via ${base}`)
