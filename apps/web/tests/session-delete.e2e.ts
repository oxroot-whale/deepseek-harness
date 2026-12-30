// Permanent Session deletion through the sidebar row menu: the confirmation
// states what disappears, cancel keeps the log, and confirming removes the
// Session, its Workspace accounting, and its sidebar row across reload. Zero
// model calls: the row comes from a seeded fixture and deletion is a Host RPC.
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { Browser, Locator, Page } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session'
import {
  acknowledgeReloadConnectionLoss, launchWebScaffold, seedSession, watchConsole, type WebScaffold,
} from './scaffold.ts'
import { newEnglishPage, saveFailureShot } from './support.ts'
import { brandString } from '@deepseek-ai/dsh-brand'

const SEED = fileURLToPath(new URL('../../../snapshots/web/seeded-history/session.v3.jsonl', import.meta.url))
const SEED_ID = 'session-delete-web-e2e'

describe('web e2e: permanent Session deletion', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  /**
   * Reveal and click a row action, re-hovering if a projection update replaces
   * the row before its hover-only button becomes visible.
   * @param row - the row owning the action.
   * @param name - accessible name of the action button.
   */
  async function clickHoverAction(row: Locator, name: string): Promise<void> {
    const button = row.getByRole('button', { name })
    await expect.poll(async () => {
      await row.hover()
      return await button.isVisible()
    }, { timeout: 10_000 }).toBe(true)
    await button.click()
  }

  beforeAll(async () => {
    scaffold = await launchWebScaffold({})
    // One cold Session accounted by a real Workspace; startup opens a blank
    // Session there, so deleting the seed leaves an ordinary New Session view.
    await seedSession(scaffold, await readFile(SEED, 'utf8'), SEED_ID)
    const workspace = await scaffold.ctx.workspaceRegistry.create(scaffold.workspaceCwd)
    await workspace.attachSession(brandString<SessionId>(SEED_ID))
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await scaffold?.close()
  })

  it('cancels from the confirmation, then permanently deletes the seed and its row across reload', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-session-delete'))
    const { title } = await scaffold.ctx.sessionController.rename({
      sessionId: brandString<SessionId>(SEED_ID), title: `Delete target ${SEED_ID}`,
    })
    const sessionRow = page.getByRole('treeitem').filter({ has: page.getByText(title, { exact: true }) })
    await expect.poll(() => sessionRow.count(), { timeout: 15_000 }).toBe(1)
    await sessionRow.click()
    await expect.poll(() => sessionRow.getAttribute('aria-selected'), { timeout: 10_000 }).toBe('true')

    // The row menu offers permanent deletion. Cancel keeps both the row and
    // the stored log, and no success notice appears.
    await clickHoverAction(sessionRow, `Session actions for ${title}`)
    await page.getByRole('menuitem', { name: 'Delete session', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Delete this session permanently?' })
    await dialog.waitFor({ timeout: 10_000 })
    const copy = await dialog.textContent()
    expect(copy).toContain(`“${title}”`)
    expect(copy).toContain('subagents and side conversations')
    expect(copy).toContain('cannot be undone')
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect.poll(() => dialog.count(), { timeout: 10_000 }).toBe(0)
    await expect.poll(() => sessionRow.count()).toBe(1)
    expect((await scaffold.ctx.sessionPersistence.list()).map(snapshot => snapshot.header.id))
      .toContain(brandString<SessionId>(SEED_ID))

    await clickHoverAction(sessionRow, `Session actions for ${title}`)
    await page.getByRole('menuitem', { name: 'Delete session', exact: true }).click()
    await dialog.waitFor({ timeout: 10_000 })
    await dialog.getByRole('button', { name: 'Delete permanently', exact: true }).click()

    await expect.poll(() => dialog.count(), { timeout: 10_000 }).toBe(0)
    await expect.poll(() => sessionRow.count(), { timeout: 10_000 }).toBe(0)
    await expect.poll(() => page.getByText('Session deleted', { exact: true }).count(), { timeout: 10_000 }).toBe(1)
    expect((await scaffold.ctx.sessionPersistence.list()).map(snapshot => snapshot.header.id))
      .not.toContain(brandString<SessionId>(SEED_ID))
    expect(scaffold.ctx.workspaceRegistry.archivedSessionIds).not.toContain(brandString<SessionId>(SEED_ID))
    expect(scaffold.ctx.workspaceRegistry.pinnedSessionIds).not.toContain(brandString<SessionId>(SEED_ID))
    expect(scaffold.ctx.workspaceRegistry.list().flatMap(item => [...item.sessionIds]))
      .not.toContain(brandString<SessionId>(SEED_ID))
    await expect.poll(async () => {
      const current = await page.evaluate(() => localStorage.getItem('dsh.sessions.current'))
      return current === null ? '' : current
    }, { timeout: 10_000 }).not.toContain(SEED_ID)

    // Durable across a rebuild of the Client projection from the Host.
    const warningStart = tripwire.warnings.length
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    acknowledgeReloadConnectionLoss(tripwire, warningStart)
    await expect.poll(() => page.getByText(title, { exact: true }).count(), { timeout: 15_000 }).toBe(0)
    expect(tripwire.pageErrors).toEqual([])
  }, 120_000)
})
