// The version shown in the panel, and the pre-commit hook that raises it on every commit.
import { assert, test } from 'orca/testing'
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VERSION } from './version'

const repo = fileURLToPath(new URL('..', import.meta.url))
const manifestVersion = (dir: string) => JSON.parse(readFileSync(join(dir, 'orca-plugin.json'), 'utf8')).version as string
const panelVersion = (dir: string) => /VERSION = '([^']*)'/.exec(readFileSync(join(dir, 'src/version.ts'), 'utf8'))![1]

test('the panel shows the version orca-plugin.json declares', () => {
  assert.equal(VERSION, manifestVersion(repo))
})

/** A throwaway repository with the hook, a manifest at `version` and its version.ts. */
function scratch(version: string) {
  const dir = mkdtempSync(join(tmpdir(), 'resurface-hook-'))
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...args], { cwd: dir, encoding: 'utf8' })
  mkdirSync(join(dir, '.githooks'))
  mkdirSync(join(dir, 'src'))
  copyFileSync(join(repo, '.githooks/pre-commit'), join(dir, '.githooks/pre-commit'))
  chmodSync(join(dir, '.githooks/pre-commit'), 0o755)
  const manifest = (v: string) => `{\n  "manifestVersion": 2,\n  "id": "resurface",\n  "version": "${v}",\n  "description": "x"\n}\n`
  writeFileSync(join(dir, 'orca-plugin.json'), manifest(version))
  writeFileSync(join(dir, 'src/version.ts'), `// v\nexport const VERSION = '${version}'\n`)
  git('init', '-q')
  git('config', 'core.hooksPath', '.githooks')
  return {
    dir,
    git,
    manifest,
    commit: (file: string, text: string) => {
      writeFileSync(join(dir, file), text)
      git('add', '-A')
      git('commit', '-q', '-m', `change ${file}`)
    },
    remove: () => rmSync(dir, { recursive: true, force: true })
  }
}

test('each commit raises the patch version in the manifest and version.ts', () => {
  const repo = scratch('0.1.0')
  try {
    repo.commit('a.txt', 'one')
    assert.equal(manifestVersion(repo.dir), '0.1.1')
    assert.equal(panelVersion(repo.dir), '0.1.1')
    repo.commit('a.txt', 'two')
    assert.equal(manifestVersion(repo.dir), '0.1.2')
    assert.equal(panelVersion(repo.dir), '0.1.2')
    // Both files are part of the commit, so nothing is left behind.
    assert.equal(repo.git('status', '--porcelain'), '')
    assert.match(repo.git('show', 'HEAD:orca-plugin.json'), /"version": "0\.1\.2"/)
  } finally {
    repo.remove()
  }
})

test('a commit that changes the version by hand keeps it, and version.ts follows', () => {
  const repo = scratch('0.1.0')
  try {
    repo.commit('a.txt', 'one')
    assert.equal(manifestVersion(repo.dir), '0.1.1')
    repo.commit('orca-plugin.json', repo.manifest('0.2.0'))
    assert.equal(manifestVersion(repo.dir), '0.2.0')
    assert.equal(panelVersion(repo.dir), '0.2.0')
    // The next ordinary commit counts on from there.
    repo.commit('a.txt', 'two')
    assert.equal(manifestVersion(repo.dir), '0.2.1')
    assert.equal(panelVersion(repo.dir), '0.2.1')
  } finally {
    repo.remove()
  }
})
