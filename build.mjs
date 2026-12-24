// Build DSH's single lazy client module from the local ESM sources. No npm dependencies.
//
// Every module reachable from the entry (src/ui.js) is copied into its own closure
// inside the factory. Local `import { a as b } from './x.js'` statements become
// destructuring from the already-built neighbour closure; local `export` forms
// become the object returned by that closure. The only host module is React, which
// is required once at the top of the factory and handed to the entry as an argument.
//
// Usage: `node build.mjs` (write client.js) or `node build.mjs --check` (verify only).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, posix, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Script } from 'node:vm'

const ROOT = dirname(fileURLToPath(import.meta.url))
const ENTRY = 'ui'
const CSS_NAMES = ['reading', 'a2ui', 'settings', 'editor']
const IDENT = /^[A-Za-z_$][\w$]*$/
const PKG_NAME = /^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/
const VALUE = /^[A-Za-z_$][\w$]*$/

function fail(message) {
  throw new Error(`[build] ${message}`)
}

function readSource(root, relativePath) {
  const file = resolve(root, relativePath)
  if (!existsSync(file)) fail(`missing ${relativePath}`)
  return readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
}

// Resolve an import specifier relative to the importing module id. Only local
// JavaScript files inside src/ are allowed; anything else is an unresolved import.
function resolveSpecifier(specifier, fromId, root) {
  if (typeof specifier !== 'string' || specifier.length === 0) fail(`${fromId}: empty import specifier`)
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
    fail(`${fromId}: import "${specifier}" is not a local module; the client bundle only supports relative ./ imports`)
  }
  if (specifier.includes('\\')) fail(`${fromId}: use forward slashes in import "${specifier}"`)
  const base = posix.normalize(posix.join(posix.dirname(fromId), specifier))
  if (base === '..' || base.startsWith('../') || posix.isAbsolute(base)) fail(`${fromId}: import "${specifier}" leaves src/`)
  const candidates = base.endsWith('.js') ? [base] : [`${base}.js`, base]
  for (const candidate of candidates) {
    if (!candidate.endsWith('.js')) continue
    if (existsSync(resolve(root, 'src', candidate))) return candidate.slice(0, -3)
  }
  return fail(`${fromId}: unresolved import "${specifier}"`)
}

function parseNamed(inner, where) {
  const names = []
  for (const part of inner.split(',').map(s => s.trim()).filter(Boolean)) {
    const m = part.match(/^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/)
    if (!m) fail(`${where}: unsupported import/export specifier "${part}" (expected "name" or "name as alias")`)
    names.push({ imported: m[1], local: m[2] || m[1] })
  }
  if (names.length === 0) fail(`${where}: empty named import/export list`)
  return names
}

function patternNames(pattern) {
  const names = []
  for (const part of pattern.split(',').map(s => s.trim()).filter(Boolean)) {
    const clean = part.replace(/\s*=[\s\S]*$/, '').trim()
    const m = clean.match(/([A-Za-z_$][\w$]*)\s*$/)
    if (m) names.push(m[1])
  }
  return names
}

// Return the top-level identifiers declared at column 0 in the transformed source.
// Used to prove that `export { name }` really references something in scope.
function collectDeclarations(lines) {
  const names = new Set()
  for (const line of lines) {
    let m
    if ((m = line.match(/^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/))) names.add(m[1])
    else if ((m = line.match(/^class\s+([A-Za-z_$][\w$]*)/))) names.add(m[1])
    else if ((m = line.match(/^(?:const|let|var)\s+([A-Za-z_$][\w$]*)/))) names.add(m[1])
    else if ((m = line.match(/^(?:const|let|var)\s*\{([^}]*)\}\s*=/))) { for (const n of patternNames(m[1])) names.add(n) }
    else if ((m = line.match(/^(?:const|let|var)\s*\[([^\]]*)\]\s*=/))) { for (const n of patternNames(m[1])) names.add(n) }
  }
  return names
}

// True when the line is a complete `export const`/`let`/`var` declaration, i.e. it
// has no further top-level comma declarators. Parens, brackets, braces, strings,
// templates and comments are skipped so `export const f = (a, b = 1) => a` is fine.
function singleDeclarator(line, where) {
  let depth = 0
  let quote = ''
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    const next = line[i + 1]
    if (quote) {
      if (ch === '\\') { i++; continue }
      if (ch === quote) quote = ''
      else if (quote === '`' && ch === '$' && next === '{') { depth++; i++ }
      continue
    }
    if (ch === '/' && next === '/') break
    if (ch === '/' && next === '*') { const end = line.indexOf('*/', i + 2); if (end === -1) break; i = end + 1; continue }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue }
    if (ch === '(' || ch === '[' || ch === '{') { depth++; continue }
    if (ch === ')' || ch === ']' || ch === '}') { depth--; if (depth < 0) fail(`${where}: unbalanced brackets in export declaration`); continue }
    if (ch === ',' && depth === 0) {
      fail(`${where}: export one binding per line (found a second top-level declarator)`)
    }
  }
}

// Transform one ES module into closure-ready source plus its import/export metadata.
function transformModule(id, raw, root) {
  const where = `src/${id}.js`
  if (/\bimport\s*\(/.test(raw)) fail(`${where}: dynamic import() is not supported in the client bundle`)
  if (/\brequire\s*\(/.test(raw)) fail(`${where}: local require() is not allowed; React is passed down from the factory`)
  const lines = raw.split('\n')
  const out = []
  const bindings = []
  const dependencies = new Set()
  const importsToCheck = [] // { dep, imported, local }
  const importLocals = new Set()
  const reexports = [] // { exported, dep, sourceName }
  const exportMap = new Map() // exported -> local expression
  const plainExports = [] // { exported, local }

  function addLocalExport(exported, local, lineNo) {
    if (!IDENT.test(exported) && exported !== 'default') fail(`${where}:${lineNo}: invalid export name "${exported}"`)
    if (exportMap.has(exported)) fail(`${where}:${lineNo}: duplicate export "${exported}"`)
    exportMap.set(exported, local)
    plainExports.push({ exported, local })
  }

  function namedBindings(list, dep, lineNo) {
    const pieces = []
    for (const { imported, local } of list) {
      if (importLocals.has(local)) fail(`${where}:${lineNo}: duplicate import binding "${local}"`)
      importLocals.add(local)
      importsToCheck.push({ dep, imported, local })
      pieces.push(imported === local ? imported : `${imported}: ${local}`)
    }
    bindings.push(`const { ${pieces.join(', ')} } = __haow[${JSON.stringify(dep)}];`)
  }

  function handleImport(stmt, lineNo) {
    const at = `${where}:${lineNo}`
    let m = stmt.match(/^import\s*['"]([^'"]+)['"]\s*;?$/)
    if (m) { dependencies.add(resolveSpecifier(m[1], id, root)); return }
    m = stmt.match(/^import\s+([\s\S]+?)\s+from\s+['"]([^'"]+)['"]\s*;?$/)
    if (!m) fail(`${at}: unsupported import statement: ${stmt}`)
    const dep = resolveSpecifier(m[2], id, root)
    dependencies.add(dep)
    let clause = m[1].trim()
    while (clause.length > 0) {
      if (clause.startsWith('{')) {
        const end = clause.indexOf('}')
        if (end === -1) fail(`${at}: unterminated named import list`)
        namedBindings(parseNamed(clause.slice(1, end), at), dep, lineNo)
        clause = clause.slice(end + 1).trim()
        if (clause.startsWith(',')) clause = clause.slice(1).trim()
        if (clause.length > 0) fail(`${at}: unexpected tokens after named imports: ${clause}`)
        return
      }
      if (clause.startsWith('*')) {
        const ns = clause.match(/^\*\s+as\s+([A-Za-z_$][\w$]*)$/)
        if (!ns) fail(`${at}: only "* as name" namespace imports are supported`)
        if (importLocals.has(ns[1])) fail(`${at}: duplicate import binding "${ns[1]}"`)
        importLocals.add(ns[1])
        bindings.push(`const ${ns[1]} = __haow[${JSON.stringify(dep)}];`)
        return
      }
      const def = clause.match(/^([A-Za-z_$][\w$]*)(?:\s*,\s*([\s\S]+))?$/)
      if (!def) fail(`${at}: unsupported import clause "${clause}"`)
      if (importLocals.has(def[1])) fail(`${at}: duplicate import binding "${def[1]}"`)
      importLocals.add(def[1])
      importsToCheck.push({ dep, imported: 'default', local: def[1] })
      bindings.push(`const ${def[1]} = __haow[${JSON.stringify(dep)}]["default"];`)
      clause = (def[2] || '').trim()
      if (clause.startsWith(',')) clause = clause.slice(1).trim()
      if (!clause) return
      if (!clause.startsWith('{') && !clause.startsWith('*')) fail(`${at}: unsupported import clause "${clause}"`)
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const lineNo = i + 1

    if (/^import(?:\s|$)/.test(line)) {
      let stmt = line.trim()
      let j = i
      const complete = text => /^import\s*['"][^'"]+['"]\s*;?$/.test(text) || /\bfrom\s*['"][^'"]+['"]\s*;?$/.test(text)
      while (!complete(stmt)) {
        j++
        if (j >= lines.length) fail(`${where}:${lineNo}: unterminated import statement`)
        stmt += ' ' + lines[j].trim()
      }
      i = j
      handleImport(stmt, lineNo)
      continue
    }

    if (/^export(?:\s|$)/.test(line)) {
      let m
      if (/^export\s+\*/.test(line)) fail(`${where}:${lineNo}: \`export *\` / namespace re-exports are not supported; list the names explicitly`)
      if ((m = line.match(/^export\s+default\s+(async\s+)?function(\s*\*)?\s+([A-Za-z_$][\w$]*)/))) {
        out.push(line.replace(/^export\s+default\s+/, ''))
        addLocalExport('default', m[3], lineNo)
        continue
      }
      if ((m = line.match(/^export\s+default\s+class\s+([A-Za-z_$][\w$]*)/))) {
        out.push(line.replace(/^export\s+default\s+/, ''))
        addLocalExport('default', m[1], lineNo)
        continue
      }
      if ((m = line.match(/^export\s+default\s+([A-Za-z_$][\w$]*)\s*;?$/))) {
        addLocalExport('default', m[1], lineNo)
        continue
      }
      if (/^export\s+default\b/.test(line)) fail(`${where}:${lineNo}: anonymous or expression default exports are not supported; declare a named function/class/const first`)
      if ((m = line.match(/^export\s+(const|let|var)\s+([A-Za-z_$][\w$]*)\b/))) {
        singleDeclarator(line, `${where}:${lineNo}`)
        out.push(line.replace(/^export\s+/, ''))
        addLocalExport(m[2], m[2], lineNo)
        continue
      }
      if (/^export\s+(?:const|let|var)\s+(?![A-Za-z_$][\w$]*\b)/.test(line)) {
        fail(`${where}:${lineNo}: destructured exports are not supported; export simple bindings and list names explicitly`)
      }
      if ((m = line.match(/^export\s+(async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/))) {
        out.push(line.replace(/^export\s+/, ''))
        addLocalExport(m[2], m[2], lineNo)
        continue
      }
      if ((m = line.match(/^export\s+class\s+([A-Za-z_$][\w$]*)/))) {
        out.push(line.replace(/^export\s+/, ''))
        addLocalExport(m[1], m[1], lineNo)
        continue
      }
      if (/^export\s*\{/.test(line)) {
        let stmt = line.trim()
        let j = i
        const complete = text => /^export\s*\{[\s\S]*\}\s*(?:from\s*['"][^'"]+['"])?\s*;?$/.test(text)
        while (!complete(stmt)) {
          j++
          if (j >= lines.length) fail(`${where}:${lineNo}: unterminated export list`)
          stmt += ' ' + lines[j].trim()
        }
        i = j
        const parsed = stmt.match(/^export\s*\{([\s\S]*?)\}\s*(?:from\s*['"]([^'"]+)['"])?\s*;?$/)
        if (!parsed) fail(`${where}:${lineNo}: unsupported export statement: ${stmt}`)
        const list = parseNamed(parsed[1], `${where}:${lineNo}`)
        if (parsed[2]) {
          const dep = resolveSpecifier(parsed[2], id, root)
          dependencies.add(dep)
          for (const { local: sourceName, imported: exported } of list) {
            if (exportMap.has(exported)) fail(`${where}:${lineNo}: duplicate export "${exported}"`)
            exportMap.set(exported, `__haow[${JSON.stringify(dep)}][${JSON.stringify(sourceName)}]`)
            reexports.push({ exported, dep, sourceName })
          }
        } else {
          for (const { imported: local, local: exported } of list) addLocalExport(exported, local, lineNo)
        }
        continue
      }
      fail(`${where}:${lineNo}: unsupported export statement: ${line.trim()}`)
    }

    out.push(line)
  }

  for (const line of out) {
    if (/^\s*(?:import|export)\b/.test(line)) fail(`${where}: unhandled module syntax left after transform: ${line.trim()}`)
  }

  const declared = collectDeclarations(out)
  const locals = new Set([...declared, ...importLocals])
  for (const { exported, local } of plainExports) {
    if (!VALUE.test(local)) fail(`${where}: invalid local export binding "${local}"`)
    if (!locals.has(local)) fail(`${where}: unresolved export "${exported}" -> "${local}" is not declared or imported in this module`)
  }

  const returnEntries = []
  for (const [exported, local] of exportMap) {
    returnEntries.push(`${JSON.stringify(exported)}: ${local}`)
  }

  return {
    id,
    dependencies: [...dependencies],
    bindings,
    code: out.join('\n'),
    importsToCheck,
    reexports,
    exportMap,
    returnEntries,
  }
}

function buildClient({ root = ROOT, entry = ENTRY } = {}) {
  const pkg = JSON.parse(readSource(root, 'package.json'))
  if (!PKG_NAME.test(pkg.name || '')) fail('package.json has an invalid package name')
  if (typeof pkg.version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(pkg.version)) fail('package.json has an invalid version')

  const cache = new Map()
  const visiting = new Set()
  const order = []

  function visit(id, chain) {
    if (cache.has(id)) return cache.get(id)
    if (visiting.has(id)) fail(`circular local import: ${[...chain, id].join(' -> ')}`)
    visiting.add(id)
    const raw = readSource(root, `src/${id}.js`)
    const mod = transformModule(id, raw, root)
    for (const dep of mod.dependencies) visit(dep, [...chain, id])
    visiting.delete(id)
    cache.set(id, mod)
    order.push(mod)
    return mod
  }

  const entryModule = visit(entry, [])

  // Unresolved-reference pass: every local import/re-export must name something
  // the dependency actually exports. Missing names are build errors, not runtime undefined.
  for (const mod of order) {
    for (const { dep, imported, local } of mod.importsToCheck) {
      const target = cache.get(dep)
      if (!target.exportMap.has(imported)) {
        fail(`src/${mod.id}.js: unresolved import "${imported}"${local !== imported ? ` (as ${local})` : ''} from ./${dep}.js`)
      }
    }
    for (const { exported, dep, sourceName } of mod.reexports) {
      const target = cache.get(dep)
      if (!target.exportMap.has(sourceName)) fail(`src/${mod.id}.js: unresolved re-export "${exported}" from ./${dep}.js (no export "${sourceName}")`)
    }
  }

  for (const name of ['register', 'inject']) {
    if (!entryModule.exportMap.has(name)) fail(`src/${entry}.js must export "${name}" for the client loader`)
  }

  const css = {}
  for (const name of CSS_NAMES) {
    css[name] = readSource(root, `src/${name}.css`)
    if (!css[name].trim()) fail(`src/${name}.css is empty`)
  }

  const lines = []
  lines.push('// Generated by node build.mjs from src/. Do not edit directly.')
  lines.push(`// ${pkg.name} v${pkg.version} · local client bundle for DSH 0.3.0 RC1–RC5.`)
  lines.push('window.__ModuleLoader__.load({')
  lines.push(`  id: ${JSON.stringify(pkg.name)},`)
  lines.push('  factory(require) {')
  lines.push("    'use strict'")
  lines.push("    // Host-provided React is kept as the single React instance; no local copy is bundled.")
  lines.push("    const React = require('react')")
  lines.push(`    const css = ${JSON.stringify(css, null, 2)}`)
  lines.push('    // Each local ES module is isolated in its own closure and exposes only its exports.')
  lines.push('    const __haow = Object.create(null)')
  for (const mod of order) {
    lines.push('')
    lines.push(`    // ── src/${mod.id}.js ${'─'.repeat(Math.max(4, 56 - mod.id.length))}`)
    lines.push(`    __haow[${JSON.stringify(mod.id)}] = (() => {`)
    for (const binding of mod.bindings) lines.push(`      ${binding}`)
    lines.push(mod.code)
    lines.push(`      return { ${mod.returnEntries.join(', ')} }`)
    lines.push('    })()')
  }
  lines.push('')
  lines.push(`    const __entry = __haow[${JSON.stringify(entry)}]`)
  lines.push('    return {')
  lines.push('      inject: __entry.inject,')
  lines.push(`      apply(ctx) { return __entry.register(ctx, React, ${JSON.stringify(pkg.name)}, css) },`)
  lines.push('    }')
  lines.push('  },')
  lines.push('})')
  const code = `${lines.join('\n')}\n`

  // Parse-only check: never execute the bundle at build time.
  new Script(code, { filename: 'client.js' })

  return { code, modules: order.map(m => m.id), css: Object.keys(css), pkg }
}

const invokedDirectly = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url
if (invokedDirectly) {
  const { code, modules, css } = buildClient()
  const target = resolve(ROOT, 'client.js')
  if (process.argv.includes('--check')) {
    if (!existsSync(target)) fail('client.js is missing: run node build.mjs')
    const current = readFileSync(target, 'utf8').replace(/\r\n?/g, '\n')
    if (current !== code) fail('client.js is out of date: run node build.mjs (do not edit the generated file)')
    console.log(`client.js is current: ${modules.length} local modules, css keys [${css.join(', ')}]`)
  } else if (process.argv.includes('--stdout')) {
    process.stdout.write(code)
  } else {
    writeFileSync(target, code)
    console.log(`Built client.js: ${modules.length} local modules, css keys [${css.join(', ')}]`)
  }
}

export { buildClient }
