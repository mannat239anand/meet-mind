import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { build, preview } from 'vite'

// Use the real App, service worker, storage and PDF code. Replace only teammate
// imports in a temporary build so test hooks cannot ship in the release.
let outDir
let server
test.beforeAll(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'meetmind-preview-'))
  const config = {
    logLevel: 'error',
    build: { outDir },
    resolve: {
      alias: [
        {
          find: /^\.\/(ui\/Workspace\.jsx|audio\/index\.js|intelligence\/index\.js)$/,
          replacement: resolve('tests/browser/fixture.js'),
        },
      ],
    },
  }
  await build(config)
  execFileSync(process.execPath, ['scripts/build-offline.js', outDir])
  server = await preview({ ...config, preview: { host: '127.0.0.1', port: 0 } })
})
test.afterAll(async () => {
  await server?.close()
  if (outDir) await rm(outDir, { recursive: true, force: true })
})

test('one hour of synthetic notes survives offline review, PDF export, reload and deletion', async ({
  page,
  context,
}) => {
  test.setTimeout(60000)
  const url = server.resolvedUrls.local[0]
  const requests = []
  context.on('request', (r) => requests.push([r.url(), r.method(), r.postData()]))
  const sockets = []
  page.on('websocket', (socket) => sockets.push(socket.url()))
  await page.goto(url)
  await page.waitForFunction(
    () => window.testApp?.shellCached && navigator.serviceWorker.controller !== null,
  )
  const shell = () =>
    page.evaluate(async () => {
      const keys = await caches.keys()
      const cache = await caches.open(keys.find((k) => k.startsWith('meetmind-shell-')))
      return (await cache.keys()).map((r) => r.url).sort()
    })
  const initial = await shell()
  await context.setOffline(true)
  await page.reload()
  await page.waitForFunction(
    () => window.testApp?.shellCached && !window.testApp.online && !window.testApp.busy,
  )
  const download = page.waitForEvent('download')
  const result = await page.evaluate(async () => {
    const app = window.testApp
    const blob = new Blob(['private-audio-marker'], { type: 'audio/webm' })
    const meeting = await app.process(blob, {
      title: 'Design review',
      date: '2026-12-16',
      participants: ['Sam', 'Asha'],
    })
    app.editTask(0, { owner: 'Asha', review: 'confirmed' })
    await app.save()
    const pages = async (pdf) =>
      (new TextDecoder('latin1').decode(await pdf.arrayBuffer()).match(/\/Type\s*\/Page\b/g) || [])
        .length
    const minutes = await pages(await app.archivedPDF(meeting.id))
    const full = await pages(await app.exportPDF({ includeTranscript: true }))
    app.clear()
    return { minutes, full, words: meeting.transcript.split(/\s+/).length }
  })
  const file = await download
  if (process.env.SAVE_LONG_PDF) await file.saveAs(process.env.SAVE_LONG_PDF)
  expect(result.minutes).toBeGreaterThan(1)
  expect(result.full).toBeGreaterThan(result.minutes)
  expect(result.words).toBeGreaterThan(7000)
  console.log('Offline PDF check', result)
  await page.reload()
  await page.waitForFunction(() => window.testApp?.history.length === 1)
  const saved = await page.evaluate(async () => {
    const app = window.testApp
    const m = await app.open(app.history[0].id)
    const pdf = await app.archivedPDF(m.id)
    return {
      audio: window.testApp.audio !== null || 'audio' in m || m.segments.some((s) => 'audio' in s),
      segments: m.segments.length,
      last: m.transcript.includes('Segment 360.'),
      decisions: m.decisions.length,
      tasks: m.tasks.length,
      owner: m.tasks[0].owner,
      review: m.tasks[0].review,
      signature: await pdf.slice(0, 5).text(),
    }
  })
  expect(saved).toEqual({
    audio: false,
    segments: 360,
    last: true,
    decisions: 15,
    tasks: 45,
    owner: 'Asha',
    review: 'confirmed',
    signature: '%PDF-',
  })
  const deleted = await page.evaluate(async () => {
    const app = window.testApp
    const id = app.history[0].id
    await app.remove(id)
    await app.refresh()
    const missing = await app.archivedPDF(id).then(
      () => false,
      () => true,
    )
    return [window.testApp.history.length, missing]
  })
  expect(deleted).toEqual([0, true])
  expect(await shell()).toEqual(initial)
  const allowed = new Set([url, url + 'sw.js', ...initial])
  expect(
    requests.filter(
      ([target, method, body]) => method !== 'GET' || body !== null || !allowed.has(target),
    ),
  ).toEqual([])
  expect(sockets).toEqual([])
})
