import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { build, preview } from 'vite'

let outDir
let server
test.beforeAll(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'meetmind-workspace-'))
  const config = {
    logLevel: 'error',
    build: { outDir },
    resolve: { alias: [{
      find: /^\.\/audio\/index\.js$/,
      replacement: resolve('tests/browser/audio-fixture.js'),
    }] },
  }
  await build(config)
  execFileSync(process.execPath, ['scripts/build-offline.js', outDir])
  server = await preview({ ...config, preview: { host: '127.0.0.1', port: 0 } })
})
test.afterAll(async () => {
  await server?.close()
  if (outDir) await rm(outDir, { recursive: true, force: true })
})

test('real workspace and analysis preserve reviewed tasks and handle unsaved navigation offline', async ({ page, context }) => {
  test.setTimeout(60000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const click = name => page.getByRole('button', { name, exact: true }).click()
  const nav = name => page.locator('nav').getByRole('button', { name }).click()
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await nav('New Meeting')
  await click('Prepare offline transcription')
  await expect(page.getByText('Model and runtime ready for offline use.', { exact: true })).toBeVisible()
  await context.setOffline(true)
  await page.reload()
  await nav('New Meeting')
  await expect(page.getByText('Model and runtime ready for offline use.', { exact: true })).toBeVisible()
  await page.getByPlaceholder('Weekly product sync').fill('Integration review')
  await page.locator('input[type=date]').first().fill('2026-12-16')
  await page.getByPlaceholder('Separate names with commas or new lines').fill('Zoya, Omar')
  const chunks = [
    { text: 'We decided to use green.', timestamp: [0, 4], speaker: 'Zoya' },
    { text: 'Omar will deliver the poster by Friday.', timestamp: [4, 8], speaker: 'Omar' },
    { text: "I'll proofread the notes.", timestamp: [8, 12], speaker: 'Zoya' },
    { text: 'Who will approve the invoice?', timestamp: [20, 24], speaker: 'Omar' },
  ]
  await page.locator('input[type=file]').setInputFiles({
    name: 'fictional.wav', mimeType: 'audio/wav', buffer: Buffer.from(JSON.stringify(chunks)),
  })
  await page.getByLabel('Analysis method').selectOption('local')
  await click('Process meeting')
  await expect(page.locator('#mm-results-heading')).toHaveText('Integration review')
  await expect(page.getByText('Live captions', { exact: true })).toHaveCount(0)
  const owners = page.getByPlaceholder('Unassigned')
  await expect(owners.first()).toHaveValue('Omar')
  await expect(owners.last()).toHaveValue('Zoya')
  await page.getByPlaceholder('Task description').first().fill('Deliver final poster')
  await page.getByPlaceholder('Task description').first().blur()
  await page.getByRole('button', { name: 'Confirm', exact: true }).first().click()
  await page.getByRole('button', { name: 'Reject', exact: true }).last().click()
  await expect(page.locator('.mm-score-value')).toHaveText('100%')
  await nav('History')
  const dialog = page.getByRole('dialog', { name: 'Unsaved meeting changes' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.locator('#mm-results-heading')).toBeVisible()
  await nav('History')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'History', exact: true })).toBeVisible()
  const downloaded = page.waitForEvent('download')
  await click('Download PDF')
  expect((await downloaded).suggestedFilename()).toContain('Integration review')
  // The same active meeting must open even though its ID did not change.
  await click('Open')
  await expect(page.locator('#mm-results-heading')).toBeVisible()
  await owners.first().fill('Zoya')
  await owners.first().blur()
  await click('Close')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await nav('New Meeting')
  await expect(page.getByPlaceholder('Weekly product sync')).toHaveValue('')
  expect(await page.locator('input[type=file]').inputValue()).toBe('')
  await expect(page.getByRole('button', { name: 'Process meeting', exact: true })).toBeDisabled()
  await nav('History')
  await click('Open')
  await expect(owners.first()).toHaveValue('Omar')
  await click('Close')
  await page.reload()
  await nav('Dashboard')
  await expect(page.getByText('Deliver final poster', { exact: true }).first()).toBeVisible()
  await nav('History')
  await click('Open')
  await expect(owners.first()).toHaveValue('Omar')
  expect(errors).toEqual([])
})

test('Ollama mode displays structured results, evidence and persistent provider labels', async ({ page }) => {
  let requests = 0
  await page.route('**/api/analysis', async route => {
    const payload = route.request().postDataJSON()
    expect(Object.keys(payload).sort()).toEqual(['date', 'participants', 'reviewProtocol', 'segments', 'title'])
    expect(JSON.stringify(payload)).not.toContain('audio/wav')
    requests++
    await route.fulfill({ json: { analysis: {
      summary: 'Zoya will proofread the notes.',
      tasks: [{ id: 'task-1', description: 'Proofread the notes', owner: 'Zoya', deadline: null, deadlineNote: 'Check the supporting transcript and enter the date manually.', status: 'pending', segmentId: 1, timestamp: 0, evidenceQuote: "I'll proofread the notes." }],
      decisions: [], questions: [], accountabilityScore: 50, analysisMode: 'ollama', analysisModel: 'test:4b',
    } } })
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('nav').getByRole('button', { name: 'New Meeting' }).click()
  await expect(page.getByLabel('Analysis method')).toHaveValue('ollama')
  await page.getByPlaceholder('Weekly product sync').fill('LLM workflow')
  await page.getByPlaceholder('Separate names with commas or new lines').fill('Zoya')
  await page.locator('input[type=file]').setInputFiles({
    name: 'fictional.wav', mimeType: 'audio/wav',
    buffer: Buffer.from(JSON.stringify([{ text: "I'll proofread the notes.", timestamp: [0, 4], speaker: 'Zoya' }])),
  })
  await page.getByRole('button', { name: 'Process meeting', exact: true }).click()
  await expect(page.locator('#mm-results-heading')).toHaveText('LLM workflow')
  await expect(page.getByPlaceholder('Unassigned')).toHaveValue('Zoya')
  await expect(page.getByText('Analysis method — Ollama · test:4b')).toBeVisible()
  await expect(page.getByText('Deadline needs review.', { exact: false })).toBeVisible()
  await page.locator('.mm-task-card input[type=date]').fill('2026-12-23')
  await expect(page.getByText('Deadline needs review.', { exact: false })).toHaveCount(0)
  await page.getByText('Supporting transcript', { exact: true }).click()
  await expect(page.locator('blockquote')).toHaveText("I'll proofread the notes.")
  page.on('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Reanalyse with Ollama' }).click()
  await expect.poll(() => requests).toBe(2)
  await expect(page.getByText('Deadline needs review.', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText('Meeting saved', { exact: true }).first().waitFor()
  await page.reload()
  await page.locator('nav').getByRole('button', { name: 'History' }).click()
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(page.getByText('Analysis method — Ollama · test:4b')).toBeVisible()
  await expect(page.getByPlaceholder('Unassigned')).toHaveValue('Zoya')
  await expect(page.getByText('Deadline needs review.', { exact: false })).toBeVisible()
})

async function prepareFailureCase(page, title) {
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('nav').getByRole('button', { name: 'New Meeting' }).click()
  await page.getByPlaceholder('Weekly product sync').fill(title)
  await page.getByPlaceholder('Separate names with commas or new lines').fill('Zoya')
  await page.locator('input[type=file]').setInputFiles({
    name: 'fictional.wav', mimeType: 'audio/wav',
    buffer: Buffer.from(JSON.stringify([{ text: 'Zoya will draft the notes.', timestamp: [0, 4] }])),
  })
}
test('analysis failures retain the transcript and retry works after the input file is removed', async ({ page }) => {
  let calls = 0
  await page.route('**/api/analysis', async route => {
    calls++
    if (calls === 1) return route.fulfill({ status: 503, json: { error: 'Ollama unavailable' } })
    await route.fulfill({ json: { analysis: {
      summary: 'Zoya will draft the notes.', tasks: [], decisions: [], questions: [],
      analysisMode: 'ollama', analysisModel: 'test:4b', analysisState: 'complete',
    } } })
  })
  await prepareFailureCase(page, 'Recovery workflow')
  await page.getByRole('button', { name: 'Process meeting', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Transcript retained' })).toBeVisible()
  await page.getByText('View retained transcript', { exact: true }).click()
  await expect(page.getByText('Zoya will draft the notes.', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await page.getByRole('button', { name: 'Retry analysis', exact: true }).click()
  await expect(page.locator('#mm-results-heading')).toHaveText('Recovery workflow')
  expect(await page.evaluate(() => window.__testTranscriptions)).toBe(1)
  await expect(page.getByRole('heading', { name: 'Transcript retained' })).toHaveCount(0)
})
test('a retained transcript can be saved and reopened when analysis remains unavailable', async ({ page }) => {
  await page.route('**/api/analysis', route => route.fulfill({ status: 503, json: { error: 'Ollama unavailable' } }))
  await prepareFailureCase(page, 'Transcript recovery')
  await page.getByRole('button', { name: 'Process meeting', exact: true }).click()
  await page.getByRole('button', { name: 'Open transcript to save', exact: true }).click()
  await expect(page.locator('#mm-results-heading')).toHaveText('Transcript recovery')
  await expect(page.getByText('Analysis has not completed.', { exact: false })).toBeVisible()
  await expect(page.getByText('No unanswered questions found.', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText('Meeting saved', { exact: true }).first().waitFor()
  await page.reload()
  await page.locator('nav').getByRole('button', { name: 'History' }).click()
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(page.getByText('Analysis has not completed.', { exact: false })).toBeVisible()
})
test('unverified task suggestions require confirmation before dashboard inclusion', async ({ page }) => {
  await page.route('**/api/analysis', route => route.fulfill({ json: { analysis: {
    summary: 'A suggestion needs review.',
    tasks: [{ id: 'candidate', description: 'Draft the notes', owner: null, deadline: null, review: 'unreviewed', status: 'pending', segmentId: null, timestamp: null, evidenceStatus: 'unverified', sourceNote: 'Verify this suggestion before confirming it.' }],
    decisions: [], questions: [], accountabilityScore: null, analysisMode: 'ollama', analysisModel: 'test:4b',
    analysisState: 'partial', analysisWarnings: ['Source evidence needs review.'],
    analysisSuggestions: [{ kind: 'decision', text: 'An unsupported decision', reason: 'Its quote could not be verified.' }],
  } } }))
  await prepareFailureCase(page, 'Candidate review')
  await page.getByRole('button', { name: 'Process meeting', exact: true }).click()
  await expect(page.locator('#mm-results-heading')).toHaveText('Candidate review')
  await expect(page.getByText('Verify this suggestion before confirming it.', { exact: true })).toBeVisible()
  const reviewFilters = page.getByRole('group', { name: 'Filter tasks by review' })
  await reviewFilters.getByRole('button', { name: 'Active (0)', exact: true }).click()
  await expect(page.getByText('No active tasks.', { exact: false })).toBeVisible()
  await reviewFilters.getByRole('button', { name: 'Needs verification (1)', exact: true }).click()
  await expect(page.getByPlaceholder('Task description')).toHaveValue('Draft the notes')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText('Meeting saved', { exact: true }).first().waitFor()
  await page.locator('nav').getByRole('button', { name: 'Dashboard' }).click()
  await expect(page.getByText('Draft the notes', { exact: true })).toHaveCount(0)
  await page.locator('nav').getByRole('button', { name: /^Results/ }).click()
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(page.getByText('No tasks need source verification.', { exact: true })).toBeVisible()
  await reviewFilters.getByRole('button', { name: 'Active (1)', exact: true }).click()
  await expect(page.getByPlaceholder('Task description')).toHaveValue('Draft the notes')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText('Meeting saved', { exact: true }).first().waitFor()
  await page.locator('nav').getByRole('button', { name: 'Dashboard' }).click()
  await expect(page.getByText('Draft the notes', { exact: true })).toBeVisible()
})

function hostedResult() {
  return { analysis: {
    summary: 'Zoya will draft the notes.', tasks: [{ id: 'hosted-task', description: 'Draft the notes', owner: 'Zoya', deadline: null, status: 'pending', segmentId: 1, timestamp: 0, evidenceQuote: 'Zoya will draft the notes.' }],
    decisions: [], questions: [], analysisState: 'complete', analysisMode: 'hosted', analysisProvider: 'groq', analysisModel: 'openai/gpt-oss-120b',
  } }
}
test('hosted analysis requires consent and preserves provider results without visitor credentials', async ({ page }) => {
  let calls = 0
  await page.route('**/api/hosted/status', route => route.fulfill({ json: { ready: true } }))
  await page.route('**/api/hosted-analysis', async route => {
    const body = route.request().postDataJSON()
    expect(Object.keys(body).sort()).toEqual(['cloudConsent', 'date', 'participants', 'reviewProtocol', 'segments', 'title'])
    expect(body.cloudConsent).toBe(true)
    expect(body.segments[0].text).toBe('Zoya will draft the notes.')
    expect(JSON.stringify(body)).not.toMatch(/api.key|audio\/wav/i)
    calls++
    await route.fulfill({ json: hostedResult() })
  })
  await prepareFailureCase(page, 'Hosted workflow')
  await page.getByLabel('Analysis method').selectOption('hosted')
  await expect(page.getByRole('button', { name: 'Process meeting', exact: true })).toBeDisabled()
  expect(calls).toBe(0)
  await page.getByRole('button', { name: 'Check hosted analysis', exact: true }).click()
  await expect(page.getByText('Hosted analysis is configured. Shared free limits apply.', { exact: true })).toBeVisible()
  await page.getByRole('checkbox', { name: /I agree to send meeting details/ }).check()
  await page.getByRole('button', { name: 'Process meeting', exact: true }).click()
  await expect(page.locator('#mm-results-heading')).toHaveText('Hosted workflow')
  await expect(page.getByText('Analysis method — Hosted Groq · openai/gpt-oss-120b')).toBeVisible()
  await expect(page.getByPlaceholder('Unassigned')).toHaveValue('Zoya')
  page.once('dialog', dialog => dialog.dismiss())
  await page.getByRole('button', { name: 'Reanalyse with hosted LLM', exact: true }).click()
  expect(calls).toBe(1)
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Reanalyse with hosted LLM', exact: true }).click()
  await expect.poll(() => calls).toBe(2)
  expect(await page.evaluate(() => window.__testTranscriptions)).toBe(1)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText('Meeting saved', { exact: true }).first().waitFor()
  await page.reload()
  await page.locator('nav').getByRole('button', { name: 'History' }).click()
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(page.getByText('Analysis method — Hosted Groq · openai/gpt-oss-120b')).toBeVisible()
  await expect(page.getByPlaceholder('Unassigned')).toHaveValue('Zoya')
})
test('hosted quota failures retain text and retry requires fresh consent', async ({ page }) => {
  let calls = 0
  await page.route('**/api/hosted-analysis', route => {
    calls++
    return route.fulfill(calls === 1 ? { status: 429, json: { error: 'The shared Free quota has been reached.' } } : { json: hostedResult() })
  })
  await prepareFailureCase(page, 'Hosted quota recovery')
  await page.getByLabel('Analysis method').selectOption('hosted')
  await page.getByRole('checkbox', { name: /I agree to send meeting details/ }).check()
  await page.getByRole('button', { name: 'Process meeting', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Transcript retained' })).toBeVisible()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  page.once('dialog', dialog => dialog.dismiss())
  await page.getByRole('button', { name: 'Retry analysis', exact: true }).click()
  expect(calls).toBe(1)
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Retry analysis', exact: true }).click()
  await expect(page.locator('#mm-results-heading')).toHaveText('Hosted quota recovery')
  expect(calls).toBe(2)
  expect(await page.evaluate(() => window.__testTranscriptions)).toBe(1)
})

test('manual review edits meeting content and saved history', async ({ page }) => {
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('nav').getByRole('button', { name: 'New Meeting' }).click()
  await page.getByPlaceholder('Weekly product sync').fill('Review before edits')
  await page.locator('input[type=file]').setInputFiles({
    name: 'fictional.wav', mimeType: 'audio/wav',
    buffer: Buffer.from(JSON.stringify([{ text: 'Asha will draft notes.', timestamp: [0, 4] }])),
  })
  await page.getByLabel('Analysis method').selectOption('local')
  await page.getByRole('button', { name: 'Process meeting', exact: true }).click()
  await page.getByRole('button', { name: 'Edit all details' }).click()
  const editor = page.getByRole('dialog', { name: 'Edit meeting details' })
  await editor.getByLabel('Title').fill('Corrected review')
  await editor.getByLabel('Meeting summary').fill('Asha owns the revised notes.')
  await editor.getByRole('button', { name: 'Add decision' }).click()
  await editor.getByLabel('Decision').fill('Use the revised notes.')
  await editor.getByRole('button', { name: 'Apply edits' }).click()
  await expect(page.locator('#mm-results-heading')).toHaveText('Corrected review')
  await expect(page.getByText('Asha owns the revised notes.')).toBeVisible()
  await expect(page.getByText('Use the revised notes.')).toBeVisible()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText('Meeting saved', { exact: true }).first().waitFor()
  await page.reload()
  await page.locator('nav').getByRole('button', { name: 'History' }).click()
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(page.locator('#mm-results-heading')).toHaveText('Corrected review')
  await expect(page.getByText('Use the revised notes.')).toBeVisible()
})
