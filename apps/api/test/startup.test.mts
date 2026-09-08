import { readFile } from 'node:fs/promises'
import { strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

const packageJsonPath = new URL('../package.json', import.meta.url)

test('API dev script loads the repository root env file with Node', async () => {
  const packageJson = JSON.parse(await readFile(packageJsonPath, 'utf8')) as {
    scripts?: { dev?: string }
  }

  strictEqual(packageJson.scripts?.dev, 'node --env-file=../.env src/server.ts')
})
