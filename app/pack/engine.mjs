// The engine as the installer carries it: a Python of its own with the engine and what it needs
// installed, in app/build-engine. Needs uv. Versions are the ones in engine/uv.lock.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const app = join(dirname(fileURLToPath(import.meta.url)), '..')
const engine = join(app, '..', 'engine')
const out = join(app, 'build-engine')
const VERSION = '3.12'
const uv = (args, cwd = engine) => execFileSync('uv', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim()

uv(['python', 'install', VERSION])
// uv's own copy, never a virtual environment that happens to be here
const base = realpathSync(dirname(uv(['python', 'find', '--managed-python', '--system', VERSION])))
if (!existsSync(join(base, 'Lib', 'os.py'))) throw new Error(`not a whole Python: ${base}`)
rmSync(out, { recursive: true, force: true })
const unused = ['tcl', 'include', 'libs', 'Lib/test', 'Lib/idlelib', 'Lib/tkinter', 'Lib/turtledemo', 'Lib/ensurepip', 'Lib/site-packages', 'Lib/EXTERNALLY-MANAGED'].map((p) => join(base, p))
cpSync(base, out, { recursive: true, dereference: true, filter: (src) => !unused.includes(src) && !src.endsWith('__pycache__') })

const tmp = mkdtempSync(join(tmpdir(), 'kataki-pack-'))
try {
  const python = join(out, 'python.exe')
  const into = ['--target', join(out, 'Lib', 'site-packages'), '--python-version', VERSION, '--python-platform', 'x86_64-pc-windows-msvc']
  uv(['export', '--locked', '--no-dev', '--no-emit-project', '--output-file', join(tmp, 'requirements.txt')])
  uv(['build', '--wheel', '--out-dir', tmp])
  const wheel = readdirSync(tmp).find((f) => f.endsWith('.whl'))
  // into the copy's folder, never into an interpreter; only wheels, checked against the lock's hashes
  uv(['pip', 'install', ...into, '--no-build', '--require-hashes', '-r', join(tmp, 'requirements.txt')])
  uv(['pip', 'install', ...into, '--no-deps', join(tmp, wheel)])
  for (const commands of ['Scripts', 'Lib/site-packages/bin']) rmSync(join(out, commands), { recursive: true, force: true }) // command-line tools nothing here runs
  // compiled now: an installed program should not write beside itself
  execFileSync(python, ['-I', '-m', 'compileall', '-q', '--invalidation-mode', 'unchecked-hash', join(out, 'Lib')], { stdio: 'inherit' })
  execFileSync(python, ['-I', '-m', 'kataki', 'serve', '--help'], { stdio: 'ignore' })
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
if (!existsSync(join(out, 'Lib', 'site-packages', 'kataki', 'schema.sql'))) throw new Error('the engine was built without its schema')
console.log(`engine: ${out}`)
