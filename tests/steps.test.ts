/**
 * The header steps' accessible names at the narrowest width, where only
 * unprefixed classes apply: a label hidden with `hidden` (display: none) drops
 * out of the name, one hidden with `sr-only` stays in it.
 */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { Steps } from '../src/app/Steps'
import { useAppStore } from '../src/app/store'
import { useScanStore } from '../src/app/scanStore'
import { useAnimateStore } from '../src/app/animateStore'
import { createProjectSettings } from '../src/domain/settings'
import { GRID_PRESETS } from '../src/domain/layout'
import { useLocaleStore } from '../src/i18n'

interface Node {
  tag: string
  attrs: Record<string, string>
  children: (Node | string)[]
}

/** Parses React's static markup, which always closes its tags and has no void elements here. */
function parse(html: string): Node {
  const root: Node = { tag: '#root', attrs: {}, children: [] }
  const stack = [root]
  for (const [, close, tag, rawAttrs, text] of html.matchAll(/<(\/?)([a-z]+)([^>]*)>|([^<]+)/g)) {
    const top = stack[stack.length - 1]
    if (text !== undefined) top.children.push(text.replace(/&amp;/g, '&'))
    else if (close) stack.pop()
    else {
      const attrs = Object.fromEntries([...rawAttrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(([, k, v]) => [k, v ?? '']))
      const node: Node = { tag, attrs, children: [] }
      top.children.push(node)
      stack.push(node)
    }
  }
  return root
}

const all = (n: Node): Node[] => [n, ...n.children.flatMap((c) => (typeof c === 'string' ? [] : all(c)))]
/** At the narrowest width only unprefixed classes and `max-*` / `@max-*` variants apply. */
const narrowHidden = (cls: string) => /^(@?max-[^:]+:)?(hidden|invisible)$/.test(cls)
const displayNone = (n: Node) => 'hidden' in n.attrs || (n.attrs.class ?? '').split(/\s+/).some(narrowHidden)
const text = (n: Node | string): string => (typeof n === 'string' ? n : n.children.map(text).join(''))

/** Text that counts toward a name: skips aria-hidden and hidden subtrees. */
function nameText(n: Node | string): string {
  if (typeof n === 'string') return n
  if (n.attrs['aria-hidden'] === 'true' || displayNone(n)) return ''
  return n.children.map(nameText).join('')
}

function buttons() {
  const root = parse(renderToStaticMarkup(createElement(Steps)))
  const byId = new Map(all(root).filter((n) => n.attrs.id).map((n) => [n.attrs.id, n]))
  return all(root)
    .filter((n) => n.tag === 'button')
    .map((b) => ({
      name: nameText(b).trim(),
      current: b.attrs['aria-current'],
      disabled: 'disabled' in b.attrs,
      description: (b.attrs['aria-describedby'] ?? '')
        .split(' ')
        .filter(Boolean)
        .map((id) => {
          const hint = byId.get(id)!
          // Hidden, so browsing past the button does not read the hint a second time.
          expect(displayNone(hint)).toBe(true)
          return text(hint)
        })
        .join(' '),
    }))
}

/** A server render reads a zustand store's initial state, so the tests write into that object. */
const given = <T extends object>(store: { getInitialState: () => T }, state: Partial<T>) => Object.assign(store.getInitialState(), state)

describe('header steps at the narrowest width', () => {
  beforeEach(() => {
    given(useLocaleStore, { locale: 'en' })
    given(useScanStore, { outputFrames: new Map(), settings: null })
    given(useAnimateStore, { exported: { mp4: null, gif: null } })
    given(useAppStore, { step: 'print', status: 'idle' })
  })

  it('names each step, with Animate locked and its reason as the description', () => {
    expect(buttons()).toEqual([
      { name: '01Print', current: 'step', disabled: false, description: '' },
      { name: '02Scan', current: undefined, disabled: false, description: '' },
      { name: '03Animate', current: undefined, disabled: true, description: 'Opens once at least one frame has been cut in Scan' },
    ])
  })

  it('keeps the name of a done step, whose badge is only a check mark, and says it is done', () => {
    given(useAppStore, { step: 'scan', status: 'done' })
    given(useScanStore, { outputFrames: new Map([[1, {} as never]]) })
    expect(buttons()).toEqual([
      { name: 'Print (done)', current: undefined, disabled: false, description: '' },
      { name: 'Scan (done)', current: 'step', disabled: false, description: '' },
      { name: '03Animate', current: undefined, disabled: false, description: '' },
    ])
  })

  it('says done in Japanese too', () => {
    given(useLocaleStore, { locale: 'ja' })
    given(useAppStore, { step: 'scan', status: 'done' })
    expect(buttons()[0].name).toBe('Print (済み)')
  })
})

describe('the Animate step is done', () => {
  const settings = createProjectSettings({ projectId: 'test', fps: 8, grid: GRID_PRESETS['2x2'], dims: { width: 640, height: 360 }, duration: 1 })
  const frame = (label: string) => ({ blob: new Blob([label]), source: 'scan' as const })
  const cut = new Map([[1, frame('f1')], [2, frame('f2')]])
  beforeEach(() => {
    given(useLocaleStore, { locale: 'en' })
    given(useAppStore, { step: 'animate', status: 'idle' })
    given(useAnimateStore, { exported: { mp4: null, gif: { name: 'a.gif', from: cut, settings } } })
  })
  const animate = () => buttons()[2].name

  it('while the cut frames are the ones exported', () => {
    given(useScanStore, { settings, outputFrames: new Map(cut) })
    expect(animate()).toBe('Animate (done)')
  })
  it('no longer once a page is removed or cut again', () => {
    given(useScanStore, { settings, outputFrames: new Map([[1, cut.get(1)!]]) })
    expect(animate()).toBe('03Animate')
    given(useScanStore, { settings, outputFrames: new Map([[1, cut.get(1)!], [2, frame('f2 again')]]) })
    expect(animate()).toBe('03Animate')
  })
})
