import { expect, test } from '@playwright/test'

test('browser database and multilingual archive survive reload', async ({ page }) => {
  // Exercise storage across a real reload without the dev UI's hot-reload client.
  const archiveOrigin = 'http://127.0.0.1:5191/archive-test'
  await page.route(archiveOrigin, route => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><title>Archive persistence</title>',
  }))
  await page.goto(archiveOrigin)
  const download = page.waitForEvent('download')
  await page.evaluate(async () => {
    const api = await import('/src/system/index.js')
    const row = await api.saveMeeting({
      id: 'first',
      title: 'Design review',
      date: '2026-12-15',
      participants: ['Priya', 'Ron'],
      duration: 210,
      summary: 'The team approved the new timeline. अगली बैठक शुक्रवार को होगी।',
      tasks: [
        {
          id: 1,
          description: 'Review the revised drawings',
          owner: 'Priya',
          deadline: '2026-12-17',
          timestamp: 18,
        },
      ],
      questions: [{ text: 'Who will approve the budget?', timestamp: 44 }],
      decisions: [{ text: 'Proceed with the updated schedule', timestamp: 5 }],
      audio: new Blob(['private']),
    })
    await api.exportMeeting(row)
  })
  const file = await download
  expect(file.suggestedFilename()).toBe('2026-12-15-Design review.pdf')
  expect(await file.failure()).toBeNull()
  if (process.env.SAVE_TEST_PDF) await file.saveAs(process.env.SAVE_TEST_PDF)
  await page.reload()
  const result = await page.evaluate(async () => {
    const api = await import('/src/system/index.js')
    const [meeting] = await api.listMeetings()
    const pdf = await api.archivedPDF(meeting.id)
    await api.deleteMeeting(meeting.id)
    return [
      meeting.title,
      'audio' in meeting,
      await pdf.slice(0, 5).text(),
      (await api.listMeetings()).length,
    ]
  })
  expect(result).toEqual(['Design review', false, '%PDF-', 0])
})

test('a fresh offline reload has the shell and the lazy PDF code, no user content', async ({
  page,
  context,
}) => {
  await page.goto('http://127.0.0.1:4191/')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('#root')).not.toBeEmpty()
  const urls = await page.evaluate(async () => {
    const names = await caches.keys()
    const cache = await caches.open(names.find((name) => name.startsWith('meetmind-shell-')))
    const paths = (await cache.keys()).map((r) => new URL(r.url).pathname)
    for (const path of paths) {
      const response = await fetch(path)
      if (!response.ok) throw new Error('Missing offline asset: ' + path)
    }
    return paths
  })
  expect(urls.some((path) => path.includes('/minutes-'))).toBe(true)
  for (const path of urls) expect(path).toMatch(/^\/(index\.html|favicon\.svg|meetmind-logo\.svg|assets\/[^/?]+)$/)
})
