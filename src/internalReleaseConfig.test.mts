import { deepStrictEqual, match, strictEqual } from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as {
  scripts?: Record<string, string>
  build?: {
    appId?: string
    productName?: string
    directories?: { output?: string }
    files?: string[]
    mac?: { target?: string | string[] }
    win?: { target?: string | string[] }
  }
}

test('internal Electron build requires a non-localhost API URL and server mode', async () => {
  const script = packageJson.scripts?.['build:electron:internal'] ?? ''
  match(script, /build-electron-internal/)

  const buildScript = await readFile(new URL('../scripts/build-electron-internal.mjs', import.meta.url), 'utf8')
  match(buildScript, /VITE_AUDIT_MODE:\s*'server'/)
  match(buildScript, /VITE_API_URL/)
  match(buildScript, /localhost/)
  match(buildScript, /electron-builder/)
})

test('Electron builder declares a distributable internal application', () => {
  strictEqual(packageJson.build?.appId, 'com.packcheck.desktop')
  strictEqual(packageJson.build?.productName, 'PackCheck')
  strictEqual(packageJson.build?.directories?.output, 'release')
  deepStrictEqual(packageJson.build?.files, ['dist/**/*', 'electron/**/*', 'package.json'])
  deepStrictEqual(packageJson.build?.mac?.target, ['dmg'])
  deepStrictEqual(packageJson.build?.win?.target, ['nsis'])
})
