import { readFileSync } from 'node:fs'
import ts from 'typescript'

const files = [
  ['Chess Philosophy', 'frontend/home/frontend/data/daily-quotes/chessPhilosophy.ts', 'chessPhilosophyQuotes'],
  ['Chess Strategy & Calculations', 'frontend/home/frontend/data/daily-quotes/chessStrategyCalculations.ts', 'chessStrategyCalculationsQuotes'],
  ['Chess Psychology & Mindset', 'frontend/home/frontend/data/daily-quotes/chessPsychologyMindset.ts', 'chessPsychologyMindsetQuotes'],
  ['Chess Learning & Mastery', 'frontend/home/frontend/data/daily-quotes/chessLearningMastery.ts', 'chessLearningMasteryQuotes'],
  ['Chess Competition & Sportsmanship', 'frontend/home/frontend/data/daily-quotes/chessCompetitionSportsmanship.ts', 'chessCompetitionSportsmanshipQuotes'],
  ['Chess Theory & Principles', 'frontend/home/frontend/data/daily-quotes/chessTheoryPrinciples.ts', 'chessTheoryPrinciplesQuotes'],
  ['Chess History & Legacy', 'frontend/home/frontend/data/daily-quotes/chessHistoryLegacy.ts', 'chessHistoryLegacyQuotes'],
]

function propertyValue(object, name) {
  const property = object.properties.find((entry) =>
    ts.isPropertyAssignment(entry) &&
    (ts.isIdentifier(entry.name) || ts.isStringLiteral(entry.name)) &&
    entry.name.text === name
  )
  if (!property || !ts.isPropertyAssignment(property)) return undefined
  const initializer = property.initializer
  if (ts.isStringLiteral(initializer) || ts.isNoSubstitutionTemplateLiteral(initializer)) return initializer.text
  if (ts.isNumericLiteral(initializer)) return Number(initializer.text)
  return undefined
}

let failed = false
let total = 0
for (const [category, path, exportName] of files) {
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true)
  let entries
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.name.text === exportName && declaration.initializer && ts.isArrayLiteralExpression(declaration.initializer)) {
        entries = declaration.initializer.elements
      }
    }
  }

  if (!entries) {
    console.error(`✗ ${category}: exported quote array not found`)
    failed = true
    continue
  }

  const seenIds = new Set()
  const seenQuotes = new Set()
  let collisions = 0
  for (const [index, entry] of entries.entries()) {
    if (!ts.isObjectLiteralExpression(entry)) {
      console.error(`✗ ${category}[${index}]: quote must be an object`)
      failed = true
      continue
    }

    const id = propertyValue(entry, 'id')
    const quote = propertyValue(entry, 'quote')
    const author = propertyValue(entry, 'author')
    const entryCategory = propertyValue(entry, 'category')
    const source = propertyValue(entry, 'source')
    const sourceUrl = propertyValue(entry, 'sourceUrl')
    const status = propertyValue(entry, 'verificationStatus')

    if (!Number.isInteger(id) || !quote?.trim() || !author?.trim() ||
        entryCategory !== category || !source?.trim() || !sourceUrl?.trim() ||
        status !== 'verified') {
      console.error(`✗ ${category}[${index}]: missing/invalid required field or category mismatch`)
      failed = true
    }

    try {
      const url = new URL(sourceUrl)
      if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) throw new Error('invalid')
    } catch {
      console.error(`✗ ${category}[${index}]: sourceUrl must be a valid HTTPS URL`)
      failed = true
    }

    if (seenIds.has(id)) {
      collisions += 1
      console.warn(`! ${category}: legacy ID collision ${id}; preserved without rewriting`)
    }
    seenIds.add(id)

    const normalized = quote?.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
    if (normalized && seenQuotes.has(normalized)) {
      console.warn(`! ${category}: repeated legacy quote text at entry ${index + 1}; preserved`)
    }
    if (normalized) seenQuotes.add(normalized)
  }

  total += entries.length
  console.log(`✓ ${category}: ${entries.length} entries; ${collisions} ID collision(s) flagged`)
}

console.log(`Daily Chess Quote audit: ${total} records across ${files.length} categories; 1,500 records/category target (10,500 total).`)
if (failed) process.exitCode = 1
else console.log('Daily Chess Quote structural and source-field validation passed.')
