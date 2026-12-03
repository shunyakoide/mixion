/**
 * The layer rule from CONTRIBUTING: `src/domain` is pure and depends on
 * nothing else in src; `src/lib` and `src/workers` build on it and never
 * reach up into the screens or the stores; `src/app` holds the stores and
 * reaches down only, so a screen can import a store but a store never
 * imports a screen. The three screens under `src/features` do not import
 * each other; what two of them share lives in `src/features/shared`. A worker or a test that imports from a screen folder is how
 * the rule used to break.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = resolve(__dirname, '../src')

/** Which top-level folders each layer may import from (besides itself and packages). */
const ALLOWED: Record<string, string[]> = {
  domain: [],
  lib: ['domain'],
  workers: ['domain', 'lib'],
  i18n: ['lib'],
  components: [],
  app: ['domain', 'lib', 'workers', 'i18n', 'components'],
}

/** Layers that run in a worker or in Node tests, so they must not pull in the UI runtime. */
const NO_UI_RUNTIME = ['domain', 'lib', 'workers']
const UI_PACKAGES = /^(react|react-dom|zustand)(\/|$)/

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(name) ? [p] : []
  })
}

/** Import specifiers of a file, static and dynamic, relative and package alike. */
function allImports(file: string): string[] {
  const text = readFileSync(file, 'utf8')
  return [...text.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)].map((m) => m[1])
}

/** Relative import specifiers of a file. */
function imports(file: string): string[] {
  return allImports(file).filter((spec) => spec.startsWith('.'))
}

/** The source file an import resolves to: as written, with .ts or .tsx, or a folder's index; null for anything else (an asset, say). */
function sourceFile(path: string): string | null {
  for (const p of [path, `${path}.ts`, `${path}.tsx`, join(path, 'index.ts')]) {
    if (/\.tsx?$/.test(p) && existsSync(p) && statSync(p).isFile()) return p
  }
  return null
}

function layerOf(file: string): string {
  return relative(SRC, file).split('/')[0]
}

/** `features/print` for a file under it, `''` for anything else, `features/shared` included. */
function featureOf(file: string): string {
  const [top, feature] = relative(SRC, file).split('/')
  return top === 'features' && feature && feature !== 'shared' ? `${top}/${feature}` : ''
}

describe('src layers', () => {
  for (const [layer, allowed] of Object.entries(ALLOWED)) {
    it(`${layer} imports only from ${[layer, ...allowed].join(', ')}`, () => {
      const offences: string[] = []
      for (const file of walk(join(SRC, layer))) {
        for (const spec of imports(file)) {
          const target = layerOf(resolve(dirname(file), spec))
          if (target !== layer && !allowed.includes(target)) offences.push(`${relative(SRC, file)} → ${spec}`)
        }
      }
      expect(offences).toEqual([])
    })
  }

  for (const layer of NO_UI_RUNTIME) {
    it(`${layer} does not import react or zustand`, () => {
      const offences: string[] = []
      for (const file of walk(join(SRC, layer))) {
        for (const spec of allImports(file)) {
          if (UI_PACKAGES.test(spec)) offences.push(`${relative(SRC, file)} → ${spec}`)
        }
      }
      expect(offences).toEqual([])
    })
  }

  // A store keeps codes and the screen words them, so a language switch reaches what is already shown (src/app/describe.ts).
  it('the stores do not import i18n, directly or through other files', () => {
    const offences: string[] = []
    for (const store of walk(join(SRC, 'app'))) {
      if (!/\bcreate</.test(readFileSync(store, 'utf8'))) continue
      const seen = new Set([store])
      const queue = [store]
      for (const file of queue) {
        for (const spec of imports(file)) {
          const target = sourceFile(resolve(dirname(file), spec))
          if (!target || seen.has(target)) continue
          seen.add(target)
          if (layerOf(target) === 'i18n') offences.push(`${relative(SRC, store)} → … → ${relative(SRC, file)} → ${spec}`)
          else queue.push(target)
        }
      }
    }
    expect(offences).toEqual([])
  })

  it('the print, scan and animate screens do not import each other', () => {
    const offences: string[] = []
    for (const file of walk(join(SRC, 'features'))) {
      const own = featureOf(file)
      for (const spec of imports(file)) {
        const target = featureOf(resolve(dirname(file), spec))
        if (target && target !== own) offences.push(`${relative(SRC, file)} → ${spec}`)
      }
    }
    expect(offences).toEqual([])
  })
})
