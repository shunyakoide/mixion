// Builds src/fonts/ja/*.woff2: Noto Sans JP cut down to the characters Mixion's own source shows.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import subsetFont from 'subset-font'

const SRC = 'src'
const OUT = 'src/fonts/ja'
const FONTS = 'node_modules/@expo-google-fonts/noto-sans-jp'
const WEIGHTS = { 400: '400Regular', 500: '500Medium', 700: '700Bold' }

async function sourceFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true })
  return entries.filter((e) => e.isFile() && /\.(ts|tsx)$/.test(e.name)).map((e) => join(e.parentPath, e.name))
}

// Every non-ASCII character in the source: the Japanese strings, plus the few symbols they use in case Instrument Sans lacks one.
const chars = new Set()
for (const file of await sourceFiles(SRC)) {
  for (const c of await readFile(file, 'utf8')) if (c.codePointAt(0) > 0x7e) chars.add(c)
}
const text = [...chars].sort().join('')

await mkdir(OUT, { recursive: true })
for (const [weight, name] of Object.entries(WEIGHTS)) {
  const full = await readFile(join(FONTS, name, `NotoSansJP_${name}.ttf`))
  const woff2 = await subsetFont(full, text, { targetFormat: 'woff2' })
  await writeFile(join(OUT, `noto-sans-jp-${weight}.woff2`), woff2)
  console.log(`noto-sans-jp-${weight}.woff2: ${chars.size} characters, ${(woff2.length / 1024).toFixed(1)} KB`)
}
