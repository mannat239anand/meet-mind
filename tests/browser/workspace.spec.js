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
