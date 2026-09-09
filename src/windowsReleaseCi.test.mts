import { match, strictEqual } from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

const workflowUrl = new URL('../.github/workflows/build-windows-electron.yml', import.meta.url)

test('Windows release workflow builds the server-mode installer and publishes it as an artifact', async () => {
  const workflow = await readFile(workflowUrl, 'utf8')

  match(workflow, /workflow_dispatch:/)
  match(workflow, /tags:\s*\r?\n\s*- ['"]v\*['"]/)
  match(workflow, /runs-on:\s*windows-latest/)
  match(workflow, /node-version:\s*['"]22['"]/)
  match(workflow, /VITE_API_URL:\s*\$\{\{\s*vars\.VITE_API_URL\s*\}\}/)
  match(workflow, /run:\s*npm ci/)
  match(workflow, /run:\s*npm run build:electron:internal/)
  match(workflow, /uses:\s*actions\/upload-artifact@v4/)
  match(workflow, /path:\s*release\/\*\.exe/)
  match(workflow, /if-no-files-found:\s*error/)

  strictEqual(/AI_API_KEY|DATABASE_URL|POSTGRES_PASSWORD/.test(workflow), false)
})
