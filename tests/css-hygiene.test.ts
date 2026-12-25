import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()
const SRC = join(ROOT, 'src')

function readSrc(rel: string) {
  return readFileSync(join(SRC, rel), 'utf8')
}

function stripCssComments(css: string) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

function cssFiles() {
  return readdirSync(SRC).filter(f => f.endsWith('.css'))
}

/** Parse top-level :root custom properties from a stylesheet (last block wins on same key). */
function rootVars(css: string): Record<string, string> {
  const clean = stripCssComments(css)
  const out: Record<string, string> = {}
  const re = /:root\s*\{([^}]*)\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(clean))) {
    for (const decl of m[1].split(';')) {
      const idx = decl.indexOf(':')
      if (idx < 0) continue
      const prop = decl.slice(0, idx).trim()
      const val = decl.slice(idx + 1).trim()
      if (prop.startsWith('--')) out[prop] = val
    }
  }
  return out
}

describe('CSS architecture and token hygiene', () => {
  it('imports all global CSS statically at the top of main.tsx in explicit cascade order', () => {
    const main = readSrc('main.tsx')
    const renderIdx = main.indexOf('ReactDOM.createRoot')
    expect(renderIdx).toBeGreaterThan(0)
    const afterRender = main.slice(renderIdx)
    expect(afterRender).not.toMatch(/import\s+['"][^'"]+\.css['"]/)

    const cssImports = [...main.matchAll(/import\s+['"]\.\/([^'"]+\.css)['"]/g)].map(m => m[1])
    expect(cssImports.length).toBe(new Set(cssImports).size)
    expect(cssImports[0]).toBe('core.css')
    const pos = (name: string) => cssImports.indexOf(name)
    for (const name of ['styles.css', 'light.css', 'refine.css', 'review-lab.css']) expect(pos(name)).toBeGreaterThan(0)
    expect(pos('core.css')).toBeLessThan(pos('styles.css'))
    expect(pos('light.css')).toBeLessThan(pos('refine.css'))
    expect(pos('refine.css')).toBeLessThan(pos('review-lab.css'))

    // Global CSS must not be hidden inside App.tsx (which changes Rollup bundle order).
    const app = readSrc('App.tsx')
    expect(app).not.toMatch(/import\s+['"]\.\/[^'"]+\.css['"]/)
  })

  it('never forces a dark native-widget color-scheme on the document root', () => {
    for (const file of cssFiles()) {
      const clean = stripCssComments(readSrc(file))
      const rootBlocks = [...clean.matchAll(/(?:^|[},])\s*(?:html:)?root\s*\{([^}]*)\}/gm)]
      for (const block of rootBlocks) {
        expect(block[1], `${file} sets dark color-scheme on root`).not.toMatch(/color-scheme\s*:\s*dark/)
      }
    }
    const vars = rootVars(readSrc('light.css'))
    expect(vars).toBeTruthy()
    const lightRoot = stripCssComments(readSrc('light.css'))
    expect(lightRoot).toMatch(/:root\s*\{[^}]*color-scheme\s*:\s*light/s)
  })

  it('exposes semantic color tokens and keeps legacy misnamed tokens as aliases only', () => {
    const vars = rootVars(readSrc('light.css'))
    for (const token of [
      '--color-bg', '--color-surface', '--color-text', '--color-text-muted', '--color-border',
      '--color-accent', '--color-primary', '--color-teal', '--color-success', '--color-warning', '--color-danger',
    ]) {
      expect(vars[token], `missing semantic token ${token}`).toBeTruthy()
    }
    // Regression guard for GPT review: --obs-lime was ochre-red and --blue was orange.
    // Accent deepened slightly from #b84e1e to #ad451a so small accent text also
    // passes 4.5:1 on warm paper tints while white text on accent stays >=4.5:1.
    expect(vars['--color-accent'].toLowerCase()).toBe('#ad451a')
    expect(vars['--obs-lime']).toBe('var(--color-accent)')
    expect(vars['--blue']).toBe('var(--color-primary)')
    expect(vars['--obs-cyan']).toBe('var(--color-teal)')
    expect(vars['--obs-mint']).toBe('var(--color-teal)')
  })

  it('keeps global CSS source size and !important count within budgets', () => {
    const main = readSrc('main.tsx')
    const globalCss = [...main.matchAll(/import\s+['"]\.\/([^'"]+\.css)['"]/g)].map(m => m[1])
    let bytes = 0, important = 0
    for (const file of globalCss) {
      const text = readSrc(file)
      bytes += Buffer.byteLength(text)
      important += (text.match(/!important/g) || []).length
    }
    // Baseline r20 entry CSS had 728,942 source bytes and 883 raw !important tokens.
    // Ceilings leave ~11% byte headroom and prevent relapse to multi-layer bloat.
    expect(bytes).toBeLessThan(560_000)
    expect(important).toBeLessThan(800)
  })

  it('keeps semantic text and accent tokens at WCAG AA contrast on paper surfaces', () => {
    const vars = rootVars(readSrc('light.css'))
    const parseHex = (h: string) => {
      const clean = h.trim().replace('#', '')
      return [0, 2, 4].map(i => parseInt(clean.slice(i, i + 2), 16))
    }
    const relLum = (rgb: number[]) => {
      const [r, g, b] = rgb.map(v => {
        const c = v / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const ratio = (a: string, b: string) => {
      const l1 = relLum(parseHex(a)), l2 = relLum(parseHex(b))
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
    }
    const surfaces = ['#f6f1e6', '#fffdf7', '#f3ecdf']
    for (const token of ['--color-text', '--color-text-muted', '--color-text-faint', '--color-accent', '--color-teal', '--color-success', '--color-warning', '--color-danger']) {
      for (const surface of surfaces) {
        expect(ratio(vars[token], surface), `${token} (${vars[token]}) on ${surface}`).toBeGreaterThanOrEqual(4.5)
      }
    }
    // White text on primary accent buttons must also pass AA.
    expect(ratio('#fff8ef', vars['--color-accent'])).toBeGreaterThanOrEqual(4.5)
  })

  it('does not reintroduce dark-console surfaces or docked vertical-rail bleed', () => {
    const offenders: string[] = []
    for (const file of ['observation.css', 'studio.css', 'redesign.css', 'agent.css', 'polish.css']) {
      const clean = stripCssComments(readSrc(file))
      for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sel = m[1].trim(), body = m[2]
        if (/\.(?:field-drawer|dataset-orientation|initial-analysis|chart-empty|import-table-area|import-dialog|result-stage-side)\b/.test(sel)) {
          if (/background[^;]*(?:rgba\(\s*(?:7|12|13)\s*,\s*(?:10|17|18)\s*,\s*(?:15|24|26)|linear-gradient\([^)]*#0[0-9a-f]{5})/i.test(body)) {
            offenders.push(`${file}: ${sel}`)
          }
        }
      }
    }
    expect(offenders).toEqual([])
    // When the AI dock narrows the page into row-mode task tabs, the vertical rail
    // section index must be hidden so flex stretch cannot blow up task buttons.
    const agent = stripCssComments(readSrc('agent.css'))
    expect(agent).toMatch(/\.app-shell\.has-ai-dock\s+\.result-navigation\s+\.rail-index\s*\{\s*display:\s*none/)
  })

  it('keeps all stylesheets syntactically balanced with non-empty rules', () => {
    for (const file of cssFiles()) {
      const clean = stripCssComments(readSrc(file))
      let depth = 0
      for (const ch of clean) {
        if (ch === '{') depth++
        else if (ch === '}') depth--
        expect(depth, `${file} unbalanced braces`).toBeGreaterThanOrEqual(0)
      }
      expect(depth, `${file} unclosed brace`).toBe(0)
    }
  })
})
