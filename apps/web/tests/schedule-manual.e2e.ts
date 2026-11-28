/** Schedule creation, prompt prefill, and editing through the shipped Web composition. */
import { chromium } from 'playwright'
import { expect, it } from 'vitest'
import type { ScheduleTiming } from '@alakai-harness/alakai-schedule/client'
import { captureP11 } from './p11-evidence.ts'
import { launchWebScaffold, watchConsole } from './scaffold.ts'
import { writeComposerDraft } from './support.ts'

it.each([
  { locale: 'en', panel: 'Automation tasks', create: 'New', menu: 'Choose a creation method', chat: 'Create in a session',
    prompt: 'Please create an automation task based on the requirements.' },
  { locale: 'ru', panel: 'Задачи автоматизации', create: 'Новый', menu: 'Выбрать способ создания', chat: 'Создать в беседе',
    prompt: 'Создай автоматизированную задачу на основе требований.' },
])('prefills an unsent Schedule creation draft in $locale through both conversation entries', async (copy) => {
  const scaffold = await launchWebScaffold({ firstUse: true })
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  try {
    browser = await chromium.launch()
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, locale: copy.locale })
    await page.addInitScript((locale) => { localStorage.setItem('alakai.locale', locale) }, copy.locale)
    const tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    const input = page.locator('[data-composer-input][contenteditable="true"]').first()
    for (const { entry, draft } of [
      { entry: 'primary', draft: '' },
      { entry: 'primary', draft: 'Existing unsent draft' },
      { entry: 'menu', draft: '' },
      { entry: 'menu', draft: 'Existing unsent draft' },
    ]) {
      await writeComposerDraft(page, input, draft)
      await page.getByRole('button', { name: copy.panel, exact: true }).click()
      const manager = page.getByTestId('task-manager-page')
      if (entry === 'primary') await manager.getByRole('button', { name: copy.create, exact: true }).click()
      else {
        await manager.getByRole('button', { name: copy.menu, exact: true }).click()
        await page.getByRole('menuitem', { name: copy.chat, exact: true }).click()
      }
      await manager.waitFor({ state: 'detached' })
      await input.getByText(copy.prompt, { exact: true }).waitFor()
      expect(await input.evaluate(element => [...element.children].map(paragraph => paragraph.textContent).join('\n')))
        .toBe(draft === '' ? copy.prompt : `${draft}\n${copy.prompt}`)
      const events = scaffold.ctx.agents.list().flatMap(agent => agent.session.snapshotEvents())
      expect(events.filter(event => event.type === 'user/message' || event.type === 'turn/start')).toEqual([])
      expect(await scaffold.ctx.schedule.catalog()).toEqual([])
    }
    expect(tripwire.pageErrors).toEqual([])
  } finally {
    try { await browser?.close() } finally { await scaffold.close() }
  }
})

it('opens stored timing fields immediately without selecting another repeat option', async () => {
  const scaffold = await launchWebScaffold({ firstUse: true })
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  try {
    const clock = new Date(Date.now() + 4 * 60 * 60_000).toISOString().slice(11, 16)
    const choices = [
      { timing: { kind: 'after', after_seconds: 3600 }, repeat: 'Однажды', field: 'Дата' },
      { timing: { kind: 'at', at: '2099-01-05T09:00:00.000Z' }, repeat: 'Однажды', field: 'Дата' },
      { timing: { kind: 'every', every_seconds: 300 }, repeat: 'Каждые N минут', field: 'Интервал' },
      { timing: { kind: 'daily', daily: { time: `${clock}:00`, time_zone: 'UTC' } }, repeat: 'Каждый день', field: 'Время' },
      { timing: { kind: 'weekly', weekly: { time: `${clock}:45`, time_zone: 'UTC', weekdays: [1, 5] } },
        repeat: 'Еженедельно', field: 'Будний день' },
    ] satisfies { timing: ScheduleTiming; repeat: string; field: string }[]
    const tasks = []
    for (const [index, choice] of choices.entries()) {
      const task = await scaffold.ctx.schedule.create({ title: `Stored task ${index}`, prompt: 'Review the project', timing: choice.timing })
      await scaffold.ctx.schedule.edit({ id: task.id, action: 'update', patch: { active: false } })
      tasks.push({ ...choice, task })
    }
    browser = await chromium.launch()
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, locale: 'ru-RU', timezoneId: 'Asia/Shanghai' })
    await page.addInitScript(() => { localStorage.setItem('alakai.locale', 'ru') })
    const tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.getByRole('button', { name: 'Задачи автоматизации', exact: true }).click()
    const manager = page.getByTestId('task-manager-page')
    await manager.getByRole('button', { name: 'Все', exact: true }).click()
    for (const { task, repeat, field, timing } of tasks) {
      await manager.getByRole('button', { name: task.title, exact: true }).click()
      const detail = manager.getByRole('complementary', { name: 'Подробности задачи', exact: true })
      expect(await detail.getByRole('button', { name: `Повторить ${repeat}`, exact: true }).isVisible()).toBe(true)
      const role = field === 'Будний день' ? 'group' : field === 'Интервал' ? 'spinbutton' : 'button'
      expect(await detail.getByRole(role, { name: field, exact: true }).isVisible()).toBe(true)
      expect(await detail.getByRole('button', { name: 'Сохранить изменения', exact: true }).isDisabled()).toBe(true)
      expect(await scaffold.ctx.schedule.view({ id: task.id })).toMatchObject({ kind: task.kind, scheduledAt: task.scheduledAt })
      if (field === 'Дата') {
        const date = detail.getByRole('button', { name: 'Дата', exact: true })
        await date.press('Enter')
        const calendar = page.getByRole('dialog', { name: 'Дата', exact: true })
        await calendar.waitFor()
        if (timing.kind === 'at') {
          await captureP11(page, 'schedule-date-ru-1440-light.png')
          const input = calendar.locator('input[type=date]')
          await input.fill('2099-01-06')
          await input.press('Enter')
          await expect.poll(() => detail.getByRole('button', { name: 'Сохранить изменения', exact: true }).isEnabled()).toBe(true)
          expect(await scaffold.ctx.schedule.view({ id: task.id })).toMatchObject({ scheduledAt: task.scheduledAt })
        } else {
          await page.keyboard.press('Escape')
        }
        await calendar.waitFor({ state: 'hidden' })
        expect(await date.evaluate(element => element === document.activeElement)).toBe(true)
      }
    }
    expect(tripwire.pageErrors).toEqual([])
  } finally {
    try { await browser?.close() } finally { await scaffold.close() }
  }
})

it.each(['2026-03-07T16:00:00.000Z', '2026-03-08T16:00:00.000Z'])(
  'saves a stored weekly task on %s without a false timing error', async (now) => {
    const scaffold = await launchWebScaffold({ firstUse: true })
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
    try {
      const task = await scaffold.ctx.schedule.create({ title: 'Weekly review', prompt: 'Review the project',
        timing: { kind: 'weekly', weekly: { time: '02:30:00', time_zone: 'America/New_York', weekdays: [5] } } })
      await scaffold.ctx.schedule.edit({ id: task.id, action: 'update', patch: { active: false } })
      browser = await chromium.launch()
      const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, locale: 'ru-RU', timezoneId: 'America/New_York' })
      await page.addInitScript((now) => {
        localStorage.setItem('alakai.locale', 'ru')
        Date.now = () => Date.parse(now)
      }, now)
      const tripwire = watchConsole(page)
      await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
      await page.getByRole('button', { name: 'Задачи автоматизации', exact: true }).click()
      const manager = page.getByTestId('task-manager-page')
      await manager.getByRole('button', { name: 'Все', exact: true }).click()
      await manager.getByRole('button', { name: task.title, exact: true }).click()
      const detail = manager.getByRole('complementary', { name: 'Подробности задачи', exact: true })
      await detail.getByRole('group', { name: 'Будний день', exact: true }).getByRole('button').nth(0).click()
      expect(await detail.getByRole('status').count()).toBe(0)
      const save = detail.getByRole('button', { name: 'Сохранить изменения', exact: true })
      expect(await save.isEnabled()).toBe(true)
      await save.click()
      await expect.poll(async () => {
        const record = await scaffold.ctx.schedule.view({ id: task.id })
        return 'code' in record ? undefined : record.kind
      }).toBe('rrule')
      const updated = await scaffold.ctx.schedule.view({ id: task.id })
      expect(updated).toMatchObject({ kind: 'rrule', status: 'paused', target: task.target })
      if ('code' in updated || updated.kind !== 'rrule') throw new Error('expected an edited weekly rule')
      expect(updated.rrule).toContain('BYDAY=MO,FR')

      await page.reload({ waitUntil: 'load' })
      await page.getByRole('button', { name: 'Задачи автоматизации', exact: true }).click()
      await manager.getByRole('button', { name: 'Все', exact: true }).click()
      await manager.getByRole('button', { name: task.title, exact: true }).click()
      await detail.getByRole('button', { name: 'Повторить Еженедельно', exact: true }).waitFor()
      expect(await detail.getByRole('group', { name: 'Будний день', exact: true }).getByRole('button')
        .evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-pressed'))))
        .toEqual(['true', 'false', 'false', 'false', 'true', 'false', 'false'])
      expect(await detail.getByRole('status').count()).toBe(0)
      expect(await save.isDisabled()).toBe(true)
      expect(tripwire.pageErrors).toEqual([])
    } finally {
      try { await browser?.close() } finally { await scaffold.close() }
    }
  },
)

it('creates from a paused empty state, selects the task, and saves an inline edit without starting an Agent', async () => {
  const scaffold = await launchWebScaffold({ firstUse: true })
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  try {
    const workspaceFixture = await scaffold.ctx.workspaceRegistry.create(scaffold.workspaceCwd, 'Manual schedule fixture')
    browser = await chromium.launch()
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, locale: 'ru-RU', timezoneId: 'Asia/Shanghai' })
    await page.addInitScript(() => { localStorage.setItem('alakai.locale', 'ru') })
    const tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.getByRole('button', { name: 'Задачи автоматизации', exact: true }).click()
    const manager = page.getByTestId('task-manager-page')
    const createStyles = await manager.getByRole('group', { name: 'Создать', exact: true }).getByRole('button').evaluateAll(buttons => buttons.map((button) => {
      const style = getComputedStyle(button)
      return { height: style.height, topLeft: style.borderTopLeftRadius, bottomLeft: style.borderBottomLeftRadius,
        topRight: style.borderTopRightRadius, bottomRight: style.borderBottomRightRadius }
    }))
    expect(createStyles).toEqual([
      { height: '32px', topLeft: '12px', bottomLeft: '12px', topRight: '0px', bottomRight: '0px' },
      { height: '32px', topLeft: '0px', bottomLeft: '0px', topRight: '12px', bottomRight: '12px' },
    ])
    await manager.getByRole('button', { name: 'Приостановлена', exact: true }).click()
    await manager.getByRole('heading', { name: 'Нет приостановленных задач автоматизации', exact: true }).waitFor()
    await manager.getByRole('button', { name: 'Выбрать способ создания', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Создать вручную', exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await manager.getByRole('button', { name: 'Новая задача автоматизации', exact: true }).click()
    const dialog = manager.getByRole('complementary', { name: 'Создать вручную', exact: true })
    await dialog.getByRole('textbox', { name: 'Название задачи автоматизации', exact: true }).fill('AI 新闻简报')
    expect(await dialog.getByRole('status').count()).toBe(0)
    expect(await dialog.getByRole('textbox', { name: 'Название задачи автоматизации', exact: true }).getAttribute('aria-required')).toBe('true')
    await dialog.getByRole('textbox', { name: 'Инструкция по задаче автоматизации', exact: true }).fill('整理过去 24 小时的 AI 新闻，附原文链接。')
    await dialog.getByRole('button', { name: /^Повторить / }).click()
    await page.getByRole('menuitem', { name: 'С понедельника по пятницу', exact: true }).click()
    await dialog.getByRole('button', { name: 'Время', exact: true }).click()
    await page.getByRole('listbox', { name: 'Час', exact: true }).getByRole('option', { name: '09', exact: true }).click()
    await page.getByRole('listbox', { name: 'минута', exact: true }).getByRole('option', { name: '00', exact: true }).click()
    await page.getByRole('listbox', { name: 'Секунда', exact: true }).getByRole('option', { name: '00', exact: true }).click()
    await page.keyboard.press('Escape')
    await dialog.getByRole('button', { name: /^Запускать в / }).click()
    await page.getByRole('menuitem', { name: /^Создать беседу и использовать её повторно/ }).waitFor()
    expect(await page.getByRole('menuitem').count()).toBe(2)
    const workspace = dialog.getByRole('button', { name: /^Связанное рабочее пространство / })
    await page.keyboard.press('Escape')
    await workspace.click()
    await page.getByRole('menuitem').getByTitle(workspaceFixture.path, { exact: true }).click()
    await expect.poll(() => workspace.textContent()).toContain('Manual schedule fixture')
    expect(await dialog.count()).toBe(1)
    await dialog.getByRole('button', { name: 'Создать', exact: true }).click()
    const detail = manager.getByRole('complementary', { name: 'Подробности задачи', exact: true })
    await detail.getByRole('heading', { name: 'AI 新闻简报', exact: true }).waitFor()
    expect(await manager.getByRole('button', { name: 'Все', exact: true }).getAttribute('aria-pressed')).toBe('true')
    expect(await manager.getByRole('list', { name: 'Каталог задач', exact: true }).getByRole('button', { name: 'AI 新闻简报', exact: true }).count()).toBe(1)
    await detail.getByText('Ожидает создания', { exact: true }).waitFor()
    const task = (await scaffold.ctx.schedule.catalog()).find(task => task.title === 'AI 新闻简报')
    if (task === undefined || task.target.kind !== 'new_once') throw new Error('manual task was not created with the reusable target')
    expect(task.target.create.cwd).toBe(workspaceFixture.path)
    expect(await detail.getByRole('button', { name: 'Сохранить изменения', exact: true }).isDisabled()).toBe(true)
    await detail.getByRole('textbox', { name: 'Инструкция по задаче автоматизации', exact: true }).fill('整理过去 24 小时的 AI 新闻，附原文链接，按重要性排序。')
    expect(await detail.getByRole('button', { name: 'Приостановить', exact: true }).isDisabled()).toBe(true)
    await manager.getByRole('button', { name: 'Закрыть детали', exact: true }).click()
    await manager.getByRole('list', { name: 'Каталог задач', exact: true }).getByRole('button', { name: task.title, exact: true }).click()
    expect(await detail.getByRole('textbox', { name: 'Инструкция по задаче автоматизации', exact: true }).inputValue())
      .toBe('整理过去 24 小时的 AI 新闻，附原文链接，按重要性排序。')
    await detail.getByRole('button', { name: 'Сохранить изменения', exact: true }).click()
    await expect.poll(() => detail.getByRole('button', { name: 'Сохранить изменения', exact: true }).isDisabled()).toBe(true)
    expect(await detail.getByRole('textbox', { name: 'Инструкция по задаче автоматизации', exact: true }).inputValue())
      .toBe('整理过去 24 小时的 AI 新闻，附原文链接，按重要性排序。')
    const saved = await scaffold.ctx.schedule.view({ id: task.id })
    if ('code' in saved) throw new Error('edited task was not retained')
    expect(saved.prompt).toBe('整理过去 24 小时的 AI 新闻，附原文链接，按重要性排序。')
    await captureP11(page, 'schedule-edit-ru-1440-light.png')
    await detail.getByRole('textbox', { name: 'Название задачи автоматизации', exact: true }).fill('本地简报草稿')
    const remote = await scaffold.ctx.schedule.edit({ id: task.id, action: 'update',
      expectedUpdatedAt: saved.updatedAt ?? null, patch: { prompt: '来自其他窗口的新指令' } })
    expect(remote).toMatchObject({ prompt: '来自其他窗口的新指令' })
    const recovery = detail.getByRole('button', { name: 'Проверить со своими правками', exact: true })
    await recovery.waitFor()
    const notice = detail.getByRole('alert').locator('..')
    const palettes = []
    for (const dark of [false, true]) {
      await page.evaluate(dark => document.body.toggleAttribute('data-ds-dark-theme', dark), dark)
      const [box, field, message, action] = await Promise.all([
        notice.boundingBox(), detail.getByRole('textbox', { name: 'Название задачи автоматизации', exact: true }).locator('..').boundingBox(),
        detail.getByRole('alert').boundingBox(), recovery.boundingBox(),
      ])
      expect(box).not.toBeNull()
      expect(field).not.toBeNull()
      expect(message).not.toBeNull()
      expect(action).not.toBeNull()
      expect(Math.abs(box!.x - field!.x)).toBeLessThanOrEqual(1)
      expect(Math.abs(box!.x + box!.width - field!.x - field!.width)).toBeLessThanOrEqual(1)
      expect(action!.y).toBeLessThan(message!.y + message!.height)
      expect(action!.y + action!.height).toBeGreaterThan(message!.y)
      expect(box!.y + box!.height).toBeLessThan(field!.y)
      palettes.push(await notice.evaluate((element) => {
        const style = getComputedStyle(element)
        return { color: style.color, background: style.backgroundColor }
      }))
    }
    expect(palettes[0]).not.toEqual(palettes[1])
    await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme') })
    expect(await detail.getByRole('button', { name: 'Сохранить изменения', exact: true }).isDisabled()).toBe(true)
    expect(await detail.getByRole('textbox', { name: 'Инструкция по задаче автоматизации', exact: true }).inputValue()).toBe(saved.prompt)
    await detail.getByRole('button', { name: 'Проверить со своими правками', exact: true }).click()
    expect(await detail.getByRole('textbox', { name: 'Название задачи автоматизации', exact: true }).inputValue()).toBe('本地简报草稿')
    expect(await detail.getByRole('textbox', { name: 'Инструкция по задаче автоматизации', exact: true }).inputValue()).toBe('来自其他窗口的新指令')
    expect(await scaffold.ctx.schedule.view({ id: task.id })).toMatchObject({ title: task.title })
    await detail.getByRole('button', { name: 'Сохранить изменения', exact: true }).click()
    await detail.getByRole('heading', { name: '本地简报草稿', exact: true }).waitFor()
    expect(await scaffold.ctx.schedule.view({ id: task.id })).toMatchObject({ title: '本地简报草稿', prompt: '来自其他窗口的新指令' })
    expect(await detail.evaluate(element => element === document.activeElement)).toBe(true)
    await manager.getByRole('button', { name: 'Выбрать способ создания', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Создать вручную', exact: true }).click()
    await dialog.getByRole('textbox', { name: 'Название задачи автоматизации', exact: true }).fill('检查最新进展')
    await dialog.getByRole('textbox', { name: 'Инструкция по задаче автоматизации', exact: true }).fill('汇总最近的更新')
    await dialog.getByRole('button', { name: /^Повторить / }).click()
    await page.getByRole('menuitem', { name: 'Каждые N минут', exact: true }).click()
    await dialog.getByRole('spinbutton', { name: 'Интервал', exact: true }).fill('5')
    await dialog.getByRole('button', { name: /^Запускать в / }).click()
    await page.getByRole('menuitem', { name: /^Новой беседе при каждом запуске/ }).click()
    const intervalHint = /^Минимальный интервал запусков: 1 (?:minute|минута)$/
    await dialog.getByText(intervalHint).waitFor()
    const beforeCreate = Date.now()
    await dialog.getByRole('button', { name: 'Создать', exact: true }).click()
    await detail.getByRole('heading', { name: '检查最新进展', exact: true }).waitFor()
    const intervalTask = (await scaffold.ctx.schedule.catalog()).find(item => item.title === '检查最新进展')
    if (intervalTask === undefined) throw new Error('interval task was not created')
    expect(intervalTask.target.kind).toBe('new')
    expect(Date.parse(intervalTask.scheduledAt) - beforeCreate).toBeGreaterThan(240_000)
    expect(Date.parse(intervalTask.scheduledAt) - beforeCreate).toBeLessThanOrEqual(300_000)
    await detail.getByRole('button', { name: 'Приостановить', exact: true }).click()
    await detail.getByRole('button', { name: 'Возобновить', exact: true }).waitFor()
    expect(await detail.getByText('Ожидает создания', { exact: true }).count()).toBe(0)
    expect(await detail.getByText('Беседа последнего запуска', { exact: true }).count()).toBe(0)
    await detail.getByText(intervalHint).waitFor()
    expect(tripwire.pageErrors).toEqual([])
    expect(scaffold.ctx.agents.get(task.target.sessionId)).toBeUndefined()
  } finally {
    try { await browser?.close() } finally { await scaffold.close() }
  }
})

it('creates and edits Custom Cron through the built UI while retaining its explicit zone and record kind', async () => {
  const scaffold = await launchWebScaffold({ firstUse: true })
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  try {
    browser = await chromium.launch()
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, locale: 'ru-RU', timezoneId: 'Asia/Shanghai' })
    await page.addInitScript(() => { localStorage.setItem('alakai.locale', 'ru') })
    const tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.getByRole('button', { name: 'Задачи автоматизации', exact: true }).click()
    const manager = page.getByTestId('task-manager-page')
    await manager.getByRole('button', { name: 'Выбрать способ создания', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Создать вручную', exact: true }).click()
    const dialog = manager.getByRole('complementary', { name: 'Создать вручную', exact: true })
    await dialog.getByRole('textbox', { name: 'Название задачи автоматизации', exact: true }).fill('Cron deployment check')
    await dialog.getByRole('textbox', { name: 'Инструкция по задаче автоматизации', exact: true }).fill('Check the deployment status.')
    await dialog.getByRole('button', { name: /^Повторить / }).click()
    await page.getByRole('menuitem', { name: 'Произвольно', exact: true }).click()
    await dialog.getByRole('textbox', { name: 'Настроить', exact: true }).fill('0 9 * * 1-5')
    await dialog.getByRole('button', { name: /^Часовой пояс .*Asia\/Shanghai/ }).waitFor()
    await dialog.getByRole('button', { name: 'Создать', exact: true }).click()
    const detail = manager.getByRole('complementary', { name: 'Подробности задачи', exact: true })
    await detail.getByRole('heading', { name: 'Cron deployment check', exact: true }).waitFor()
    const created = (await scaffold.ctx.schedule.catalog()).find(task => task.title === 'Cron deployment check')
    if (created === undefined) throw new Error('Custom Cron creation did not store a task')
    expect(created).toMatchObject({ kind: 'cron', expression: '0 9 * * 1-5', timeZone: 'Asia/Shanghai' })
    expect(created).not.toHaveProperty('rrule')

    await detail.getByRole('textbox', { name: 'Настроить', exact: true }).fill(' ')
    expect(await detail.getByRole('button', { name: 'Сохранить изменения', exact: true }).isDisabled()).toBe(true)
    await detail.getByRole('status').getByText('Измените пользовательское правило, выберите другой вариант повтора или попросите агента исправить правило.', { exact: true }).waitFor()
    expect(await scaffold.ctx.schedule.view({ id: created.id })).toEqual(created)
    await detail.getByRole('textbox', { name: 'Настроить', exact: true }).fill('0 10 * * 1-5')
    await detail.getByRole('button', { name: /^Часовой пояс .*Asia\/Shanghai/ }).waitFor()
    await detail.getByRole('button', { name: 'Сохранить изменения', exact: true }).click()
    await expect.poll(() => detail.getByRole('button', { name: 'Сохранить изменения', exact: true }).isDisabled()).toBe(true)
    const edited = await scaffold.ctx.schedule.view({ id: created.id })
    expect(edited).toMatchObject({ id: created.id, kind: 'cron', expression: '0 10 * * 1-5', timeZone: 'Asia/Shanghai' })
    expect(edited).not.toHaveProperty('rrule')
    expect(tripwire.pageErrors).toEqual([])
  } finally {
    try { await browser?.close() } finally { await scaffold.close() }
  }
})
