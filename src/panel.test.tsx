// `orca plugin test .` runs this in Node with the same runtime and checks Orca uses.
import { storage } from 'orca'
import { assert, hostError, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import type { Followup } from './followups'
import { localDateDaysAgo } from './days'

const summary = {
  id: 4077,
  subject: 'Checkout screen',
  project: 'Shop',
  projectId: 1,
  tracker: 'Feature',
  status: 'New',
  statusId: 1,
  priority: 'Normal',
  assignee: 'Pablo',
  updatedOn: '2026-11-01T00:00:00Z'
}
const detail = { ...summary, description: 'Integrate **Stripe**', doneRatio: 0, url: 'https://redmine.test/issues/4077', journals: [] }

// Two workspaces of the Orca project "shop" and one of "web".
const located: Record<string, { workspaceKey: string; orcaProjectId: string; orcaProjectName: string }> = {
  'shop-a': { workspaceKey: 'wt-a', orcaProjectId: 'git:shop', orcaProjectName: 'shop' },
  'shop-b': { workspaceKey: 'wt-b', orcaProjectId: 'git:shop', orcaProjectName: 'shop' },
  'web-x': { workspaceKey: 'wt-x', orcaProjectId: 'git:web', orcaProjectName: 'web' },
  'feature/4077-pay': { workspaceKey: 'wt-pay', orcaProjectId: 'git:shop', orcaProjectName: 'shop' }
}

function connectedHost(
  asked: unknown[] = [],
  extra: Record<string, (input: never) => unknown> = {},
  settings: Record<string, string | number> = {},
  storage: Record<string, unknown> = {}
) {
  return mockHost({
    settings,
    storage: storage as never,
    capabilities: ['workspace:read', 'settings:own', 'secrets:own', 'terminal:send', 'storage:own'],
    requests: {
      'redmine.status': () => ({ configured: true, url: 'https://redmine.test', user: { login: 'pablo', name: 'Pablo' } }),
      'redmine.issues': (input) => {
        asked.push(input)
        return { issues: [summary], total: 1 }
      },
      'redmine.issue': () => detail,
      'redmine.timeEntries': () => [
        { id: 9, hours: 1.5, comments: 'Review', spentOn: '2026-11-02', activity: 'Development', user: 'Pablo' }
      ],
      'redmine.statuses': () => [
        { id: 1, name: 'New', isClosed: false },
        { id: 2, name: 'In progress', isClosed: false }
      ],
      'redmine.projects': () => [
        { id: 1, identifier: 'shop', name: 'Shop' },
        { id: 2, identifier: 'web', name: 'Corporate website' },
        { id: 3, identifier: 'alsa', name: '[ALSA] Agentic Commerce Phase 1' }
      ],
      'redmine.locateWorkspace': ({ displayName }) => ({ located: located[displayName] ?? null }),
      'redmine.orcaProjects': () => [
        { id: 'git:shop', name: 'shop' },
        { id: 'git:web', name: 'web' }
      ],
      'redmine.launchWorkspace': (input) => {
        asked.push({ launch: input })
        return { workspaceKey: 'wt-new', name: '4077-checkout-screen' }
      },
      'redmine.followups.get': () => ({ followups: [] }),
      'redmine.followups.dismiss': () => ({ followups: [] }),
      'redmine.launchHereSupport': () => ({ available: true }),
      'redmine.agentActionsSupport': () => ({ show: false, resume: false }),
      'redmine.taskAgents': () => ({ workspaces: [] }),
      'redmine.openWorkspaceSupport': () => ({ available: true }),
      ...extra
    }
  })
}

const drawn = (view: { tree(): unknown }, text: string) => JSON.stringify(view.tree()).includes(text)
const ws = (displayName: string, terminals: { id: string; title?: string }[] = []) => ({
  context: { branch: displayName.startsWith('feature/') ? displayName : 'main', displayName, terminals }
})

type View = Awaited<ReturnType<typeof mount>>
/** Text on a SearchPicker's button: the chosen option's label, or the "none" label. */
const pickerValue = (view: View, id: string) => view.find({ testId: `${id}-open` })?.text
async function pick(view: View, id: string, value: string) {
  await view.press({ testId: `${id}-open` })
  await view.press({ testId: `${id}-${value}` })
}
/** Opens "Launch agent" and switches it to the focused workspace. */
async function openHere(view: View, button = 'Launch agent') {
  await view.press({ text: button })
  await view.select({ type: 'RadioGroup' }, 'here')
}
const RP = 'redmine-project'
const PICKER_SEARCH = 'Search: Redmine project for shop'
const OP = 'orca-project'

test('not configured shows the connect form', async () => {
  const host = mockHost({ requests: { 'redmine.status': () => ({ configured: false, url: null, user: null }) } })
  const view = await mount(panel, { host, locale: 'en' })
  assert.ok(view.find({ text: 'Connect to Redmine' }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('follows Orca’s language: Spanish UI and translated worker errors', async () => {
  const host = mockHost({
    requests: {
      'redmine.status': () => ({ configured: false, url: 'https://r', user: null, errorCode: 'unauthorized', errorDetail: 'HTTP 401' })
    }
  })
  const view = await mount(panel, { host, locale: 'es-ES' })
  assert.ok(view.find({ text: 'Conectar con Redmine' }))
  assert.ok(view.find({ text: 'API key no válida' }))
  await view.unmount()
})

test('a rejected request shows the translated error code', async () => {
  const host = connectedHost([], {
    'redmine.issues': () => {
      throw hostError('forbidden', 'HTTP 403')
    }
  })
  const view = await mount(panel, { host, locale: 'en' })
  assert.ok(view.find({ text: 'You do not have permission for this action in Redmine' }))
  await view.unmount()
})

test('lists tasks, opens one and sends the prompt to the terminal', async () => {
  const sent: unknown[] = []
  const host = connectedHost([], {
    'redmine.sendToAgent': (input: unknown) => {
      sent.push(input)
      return { accepted: true }
    }
  })
  const view = await mount(panel, { host, locale: 'en' })
  await view.emit('workspace.changed', ws('feature/4077-pay', [{ id: 't1', title: 'claude' }]))
  assert.deepEqual(view.refusals, [])
  assert.ok(view.find({ text: 'Assign #4077 (from branch)' }))

  await view.press({ type: 'ListItem' })
  assert.ok(view.find({ text: 'Checkout screen' }) && view.find({ text: '#4077' }))
  await view.press({ text: 'Send to terminal' })
  await view.press({ text: 'Send prompt' })
  assert.deepEqual(sent, [{ id: 4077, terminalId: 't1', locale: 'en' }])
  assert.ok(view.find({ text: 'Prompt typed into the terminal: review it and press Enter' }))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('recommends redmine-cli only when it is not installed', async () => {
  const hint = 'install redmine-cli'
  for (const [version, shown] of [[null, true], ['redmine version 2.14.0', false]] as const) {
    const view = await mount(panel, { host: connectedHost([], { 'redmine.cli': () => ({ version }) }), locale: 'en' })
    await view.emit('workspace.changed', ws('feature/4077-pay', [{ id: 't1' }]))
    await view.press({ type: 'ListItem' })
    assert.equal(drawn(view, hint), shown)
    assert.deepEqual(view.errors, [])
    await view.unmount()
  }
})

test('the Redmine project is set per Orca project and shared by its workspaces', async () => {
  const asked: unknown[] = []
  const view = await mount(panel, { host: connectedHost(asked), locale: 'en' })
  await view.emit('workspace.changed', ws('shop-a'))
  assert.equal(pickerValue(view, RP), 'No project (all)')

  await pick(view, RP, 'shop')
  assert.deepEqual(asked.at(-1), { mine: true, search: '', projectId: 'shop' })

  // Another workspace of the same Orca project: same Redmine project.
  await view.emit('workspace.changed', ws('shop-b'))
  assert.equal(pickerValue(view, RP), 'Shop')
  assert.deepEqual(asked.at(-1), { mine: true, search: '', projectId: 'shop' })

  // A workspace of another, unconfigured Orca project inherits nothing.
  await view.emit('workspace.changed', ws('web-x'))
  assert.equal(pickerValue(view, RP), 'No project (all)')
  assert.deepEqual(asked.at(-1), { mine: true, search: '' })

  // Remove the "shop" setting.
  await view.emit('workspace.changed', ws('shop-a'))
  await view.press({ label: 'Remove project' })
  assert.equal(pickerValue(view, RP), 'No project (all)')
  assert.deepEqual(view.persisted.storage['links.projectByOrcaProject'], {})
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  await view.unmount()
})

test('each workspace can have one task assigned, or none', async () => {
  const view = await mount(panel, { host: connectedHost(), locale: 'en' })
  await view.emit('workspace.changed', ws('shop-a'))
  assert.ok(view.find({ type: 'ListItem' }))

  await view.press({ type: 'ListItem' })
  await view.press({ text: 'Assign to this workspace' })
  assert.ok(view.find({ text: 'Task of this workspace' }))
  assert.deepEqual(view.persisted.storage['links.issueByWorkspace'], { 'wt-a': { id: 4077, subject: 'Checkout screen' } })

  // The other workspace of the same project has no task: switching to it leaves the detail.
  await view.emit('workspace.changed', ws('shop-b'))
  assert.equal(view.find({ text: 'Task of this workspace' }), null)
  assert.ok(view.find({ type: 'ListItem' }))

  // Back to the first workspace: its task opens by itself.
  await view.emit('workspace.changed', ws('shop-a'))
  assert.ok(view.find({ text: 'Task of this workspace' }))

  // Unassign from the detail.
  await view.press({ label: 'Unassign' })
  assert.deepEqual(view.persisted.storage['links.issueByWorkspace'], {})
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('the project picker searches ignoring accents and case', async () => {
  const view = await mount(panel, { host: connectedHost(), locale: 'en' })
  await view.emit('workspace.changed', ws('shop-a'))
  await view.press({ testId: `${RP}-open` })
  // Open with no search: "none" plus every project.
  assert.ok(view.find({ testId: `${RP}-none` }))
  assert.ok(view.find({ text: '3 results' }))

  await view.type({ label: PICKER_SEARCH }, 'ALSA')
  assert.ok(view.find({ testId: `${RP}-alsa` }))
  assert.equal(view.find({ testId: `${RP}-web` }), null)
  assert.equal(view.find({ testId: `${RP}-none` }), null)

  await view.type({ label: PICKER_SEARCH }, 'corporáte', { replace: true })
  assert.ok(view.find({ text: '1 results' }))
  // Enter picks the first match and closes the picker.
  await view.submit({ label: PICKER_SEARCH })
  assert.equal(pickerValue(view, RP), 'Corporate website')
  assert.equal(view.find({ label: PICKER_SEARCH }), null)

  // Cancel closes without changing anything.
  await view.press({ testId: `${RP}-open` })
  await view.type({ label: PICKER_SEARCH }, 'zzz')
  assert.ok(view.find({ text: 'No matches' }))
  await view.press({ text: 'Cancel' })
  assert.equal(pickerValue(view, RP), 'Corporate website')
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  await view.unmount()
})

test('without an identified Orca project there is nothing to configure or assign', async () => {
  const view = await mount(panel, { host: connectedHost(), locale: 'en' })
  await view.emit('workspace.changed', ws('unknown'))
  assert.ok(drawn(view, 'Could not identify the Orca project'))
  assert.equal(view.find({ testId: `${RP}-open` }), null)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('launches the agent in a new workspace and assigns it the task', async () => {
  const asked: unknown[] = []
  const view = await mount(panel, { host: connectedHost(asked), locale: 'en' })
  await view.emit('workspace.changed', ws('web-x'))
  await view.press({ type: 'ListItem' })
  await view.press({ text: 'Launch agent' })
  // With no project mapping, it suggests the focused workspace's Orca project.
  assert.equal(pickerValue(view, OP), 'web')
  assert.ok(view.find({ text: 'Workspace and branch: 4077-checkout-screen (with Orca’s branch prefix)' }))

  await pick(view, OP, 'git:shop')
  await view.toggle({ label: 'Advanced' })
  await view.type({ label: 'Base branch' }, 'develop')
  await view.press({ text: 'Create workspace and launch agent' })
  assert.deepEqual(asked.at(-1), {
    launch: {
      issueId: 4077,
      orcaProjectId: 'git:shop',
      agent: 'claude',
      instructions: 'Work on Redmine task #4077 "Checkout screen": https://redmine.test/issues/4077',
      activate: true,
      locale: 'en',
      comments: 'recent',
      baseBranch: 'develop'
    }
  })
  assert.deepEqual(view.persisted.storage['links.issueByWorkspace'], { 'wt-new': { id: 4077, subject: 'Checkout screen' } })
  assert.ok(view.find({ text: 'Workspace “4077-checkout-screen” created. Claude Code launched. Task assigned.' }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('suggests the Orca project mapped to the task’s Redmine project', async () => {
  const view = await mount(panel, { host: connectedHost(), locale: 'en' })
  await view.emit('workspace.changed', ws('shop-a'))
  await pick(view, RP, 'shop')
  await view.emit('workspace.changed', ws('web-x'))
  await view.press({ type: 'ListItem' })
  await view.press({ text: 'Launch agent' })
  assert.equal(pickerValue(view, OP), 'shop')
  await view.unmount()
})

test('launches the agent in the focused workspace and assigns it the task when it has none', async () => {
  const asked: unknown[] = []
  const view = await mount(panel, {
    host: connectedHost(asked, {
      'redmine.launchHere': (input) => {
        asked.push({ here: input })
        return { terminalId: 't9', workspaceKey: 'wt-a' }
      }
    }),
    locale: 'en'
  })
  await view.emit('workspace.changed', ws('shop-a', [{ id: 't1', title: 'claude' }]))
  await view.press({ type: 'ListItem' })
  await openHere(view)
  await view.press({ text: 'Launch agent here' })
  assert.deepEqual(asked.at(-1), {
    here: {
      issueId: 4077,
      agent: 'claude',
      instructions: 'Work on Redmine task #4077 "Checkout screen": https://redmine.test/issues/4077',
      locale: 'en',
      comments: 'recent'
    }
  })
  assert.deepEqual(view.persisted.storage['links.issueByWorkspace'], { 'wt-a': { id: 4077, subject: 'Checkout screen' } })
  assert.ok(view.find({ text: 'Claude Code started in this workspace. Task assigned.' }))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('launching here keeps a task the workspace already has', async () => {
  const view = await mount(panel, {
    host: connectedHost(
      [],
      { 'redmine.launchHere': () => ({ terminalId: 't9', workspaceKey: 'wt-a' }) },
      {},
      { 'links.issueByWorkspace': { 'wt-a': { id: 4081, subject: 'Mobile pass' } } }
    ),
    locale: 'en'
  })
  await view.emit('workspace.changed', ws('shop-a', [{ id: 't1' }]))
  await view.settled()
  // The workspace's task opens; go back to the list and open another one.
  assert.ok(view.find({ text: '← Back' }))
  await view.press({ text: '← Back' })
  await view.press({ type: 'ListItem' })
  await openHere(view)
  await view.press({ text: 'Launch agent here' })
  assert.deepEqual(view.persisted.storage['links.issueByWorkspace'], { 'wt-a': { id: 4081, subject: 'Mobile pass' } })
  assert.ok(view.find({ text: 'Claude Code started in this workspace.' }))
  assert.ok(!drawn(view, 'Task assigned.'))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('launch here is disabled without a focused workspace and when this Orca cannot start agents', async () => {
  // The open form and its "where" are kept, as the `launchHere` check scenario relies on.
  let view = await mount(panel, {
    host: connectedHost(),
    locale: 'en',
    persisted: { plugin: { 'redmine.agentSheet': 'launch', 'redmine.launchWhere': 'here' } }
  })
  await view.press({ type: 'ListItem' })
  assert.equal(view.find({ text: 'Launch agent here' })?.disabled, true)
  assert.ok(drawn(view, 'Open a workspace to launch the agent in it.'))
  assert.deepEqual(view.errors, [])
  await view.unmount()

  view = await mount(panel, {
    host: connectedHost([], { 'redmine.launchHereSupport': () => ({ available: false }) }),
    locale: 'en'
  })
  await view.emit('workspace.changed', ws('shop-a', [{ id: 't1' }]))
  await view.press({ type: 'ListItem' })
  await openHere(view)
  assert.equal(view.find({ text: 'Launch agent here' })?.disabled, true)
  assert.ok(drawn(view, 'This Orca version cannot launch agents in a workspace: update Orca.'))
  await view.unmount()
})

test('a failed launch here shows the translated error and assigns nothing', async () => {
  const view = await mount(panel, {
    host: connectedHost([], {
      'redmine.launchHere': () => {
        throw hostError('capability_denied', 'agent.launch needs the agent:launch capability')
      }
    }),
    locale: 'es-ES'
  })
  await view.emit('workspace.changed', ws('shop-a', [{ id: 't1' }]))
  await view.press({ type: 'ListItem' })
  await openHere(view, 'Lanzar agente')
  await view.press({ text: 'Lanzar agente aquí' })
  assert.ok(view.find({ text: 'Orca no dejó al plugin lanzar agentes: aprueba sus permisos' }))
  assert.deepEqual(view.persisted.storage['links.issueByWorkspace'], {})
  await view.unmount()
})

test('instructions and comments start from the plugin settings and can be changed per launch', async () => {
  const asked: unknown[] = []
  const host = connectedHost(asked, {}, { launchInstructions: 'Fix #{id} in {project}', contextComments: 'all' })
  const view = await mount(panel, { host, locale: 'en' })
  await view.emit('workspace.changed', ws('shop-a'))
  await view.press({ type: 'ListItem' })
  await view.press({ text: 'Launch agent' })
  assert.equal(view.valueOf({ label: 'Instructions for the agent' }), 'Fix #4077 in Shop')
  await view.toggle({ label: 'Advanced' })
  assert.equal(view.valueOf({ type: 'Select', label: 'Comments in the context' }), 'all')

  await view.select({ type: 'Select', label: 'Comments in the context' }, 'none')
  await view.press({ text: 'Create workspace and launch agent' })
  const launch = (asked.at(-1) as { launch: { instructions: string; comments: string } }).launch
  assert.equal(launch.instructions, 'Fix #4077 in Shop')
  assert.equal(launch.comments, 'none')
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('with the URL already in Settings, the connect form only asks for the API key', async () => {
  const configured: unknown[] = []
  const host = mockHost({
    requests: {
      'redmine.status': () => ({ configured: false, url: 'https://redmine.test', user: null }),
      'redmine.configure': (input: unknown) => {
        configured.push(input)
        return { configured: false, url: 'https://redmine.test', user: null }
      }
    }
  })
  const view = await mount(panel, { host, locale: 'en' })
  assert.ok(view.find({ text: 'Redmine: https://redmine.test' }))
  assert.equal(view.find({ label: 'Redmine URL' }), null)
  await view.type({ label: 'API key' }, 'KEY')
  await view.press({ text: 'Connect' })
  assert.deepEqual(configured, [{ url: 'https://redmine.test', apiKey: 'KEY' }])

  await view.press({ text: 'Change URL' })
  assert.equal(view.valueOf({ label: 'Redmine URL' }), 'https://redmine.test')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('switching workspaces fast shows the latest workspace’s task', async () => {
  const view = await mount(panel, {
    host: connectedHost([], {
      // Task 1 answers after task 2, as a slow request would.
      'redmine.issue': (({ id }: { id: number }) =>
        new Promise((resolve) =>
          setTimeout(() => resolve({ ...detail, id, subject: `Task ${id}` }), id === 1 ? 40 : 0)
        )) as never
    }),
    locale: 'en',
    persisted: {
      plugin: {
        'redmine.issueByWorkspace': { 'wt-a': { id: 1, subject: 'Task 1' }, 'wt-b': { id: 2, subject: 'Task 2' } }
      }
    }
  })
  await Promise.all([view.emit('workspace.changed', ws('shop-a')), view.emit('workspace.changed', ws('shop-b'))])
  await view.settled()
  assert.ok(drawn(view, 'Task 2'))
  assert.equal(drawn(view, 'Task 1'), false)
  await view.unmount()
})

test('the list can be filtered by status, and the choice is kept', async () => {
  const asked: unknown[] = []
  const view = await mount(panel, { host: connectedHost(asked), locale: 'en' })
  await view.emit('workspace.changed', ws('shop-a'))
  assert.equal(pickerValue(view, 'status-filter'), 'Open')
  assert.deepEqual(asked.at(-1), { mine: true, search: '' })

  await pick(view, 'status-filter', '2')
  assert.equal(pickerValue(view, 'status-filter'), 'In progress')
  assert.deepEqual(asked.at(-1), { mine: true, status: '2', search: '' })
  assert.equal(view.persisted.plugin['redmine.statusFilter'], '2')

  await pick(view, 'status-filter', 'closed')
  assert.deepEqual(asked.at(-1), { mine: true, status: 'closed', search: '' })

  await view.press({ label: 'Show open tasks' })
  assert.deepEqual(asked.at(-1), { mine: true, search: '' })
  await view.unmount()
})

test('the detail has tabs: description first, then comments with the reply box', async () => {
  const asked: unknown[] = []
  const withComments = {
    ...detail,
    journals: [{ id: 1, author: 'Luis', createdOn: '2026-11-01T10:00:00Z', notes: 'Design ready' }]
  }
  const view = await mount(panel, {
    host: connectedHost(asked, {
      'redmine.issue': (() => withComments) as never,
      'redmine.comment': ((input: unknown) => {
        asked.push({ comment: input })
        return withComments
      }) as never
    }),
    locale: 'en'
  })
  await view.press({ type: 'ListItem' })
  assert.equal(view.valueOf({ type: 'Tabs' }), 'description')
  assert.ok(drawn(view, 'Integrate **Stripe**'))

  await view.select({ type: 'Tabs' }, 'activity')
  assert.ok(drawn(view, 'Design ready'))
  await view.type({ label: 'Comment' }, 'Merged in !42')
  await view.press({ text: 'Add comment' })
  assert.deepEqual(asked.at(-1), { comment: { id: 4077, notes: 'Merged in !42' } })
  assert.ok(view.find({ text: 'Comment added' }))
  await view.unmount()
})

test('the Time tab lists my entries with their total and logs new time', async () => {
  const asked: unknown[] = []
  const view = await mount(panel, {
    host: connectedHost(asked, {
      'redmine.logTime': ((input: unknown) => {
        asked.push({ logTime: input })
        return { timeEntryId: 10 }
      }) as never
    }),
    locale: 'en'
  })
  await view.press({ type: 'ListItem' })
  await view.select({ type: 'Tabs' }, 'time')
  assert.ok(drawn(view, 'Review'))
  assert.ok(drawn(view, '1.5 h'))
  await view.type({ label: 'Hours' }, '2,5')
  await view.type({ label: 'Comment' }, 'Checkout API')
  await view.press({ text: 'Log' })
  assert.deepEqual(asked.at(-1), { logTime: { id: 4077, hours: 2.5, comments: 'Checkout API', spentOn: localDateDaysAgo(0) } })
  assert.ok(view.find({ text: '2.5 h logged on #4077' }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('time can go to an earlier day, picked from the last week or typed, never a future one', async () => {
  const asked: unknown[] = []
  const view = await mount(panel, {
    host: connectedHost(asked, {
      'redmine.logTime': ((input: unknown) => {
        asked.push({ logTime: input })
        return { timeEntryId: 11 }
      }) as never
    }),
    locale: 'en'
  })
  await view.press({ type: 'ListItem' })
  await view.select({ type: 'Tabs' }, 'time')
  await view.type({ label: 'Hours' }, '1')
  await view.select({ label: 'Day' }, localDateDaysAgo(1))
  await view.press({ text: 'Log' })
  assert.deepEqual(asked.at(-1), { logTime: { id: 4077, hours: 1, comments: '', spentOn: localDateDaysAgo(1) } })

  // Another day: typed, and the button waits for a real day that is not in the future.
  await view.type({ label: 'Hours' }, '3')
  await view.select({ label: 'Day' }, 'other')
  await view.type({ label: 'Date (YYYY-MM-DD)' }, localDateDaysAgo(-1))
  assert.equal(view.find({ text: 'Log' })?.disabled, true)
  await view.type({ label: 'Date (YYYY-MM-DD)' }, localDateDaysAgo(30), { replace: true })
  await view.press({ text: 'Log' })
  assert.deepEqual(asked.at(-1), { logTime: { id: 4077, hours: 3, comments: '', spentOn: localDateDaysAgo(30) } })
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('the list shows my open, overdue and urgent counts, and the worker keeps them current', async () => {
  const view = await mount(panel, {
    host: connectedHost([], { 'redmine.counts': () => ({ total: 7, overdue: 0, urgent: 2 }) }),
    locale: 'en'
  })
  assert.ok(view.find({ text: 'open' }) && drawn(view, '"7"'))
  assert.ok(view.find({ text: 'urgent' }))
  view.post('redmine.countsChanged', { total: 8, overdue: 1, urgent: 2 })
  await view.settled()
  assert.ok(drawn(view, '"8"'))
  // Mine or everyone's: the list asks again.
  await view.select({ type: 'RadioGroup' }, 'all')
  assert.equal(view.persisted.plugin['redmine.onlyMine'], false)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('disconnecting asks first and only the confirm button deletes the connection', async () => {
  let disconnects = 0
  const view = await mount(panel, {
    host: connectedHost([], {
      'redmine.disconnect': () => {
        disconnects++
        return { configured: false, url: 'https://redmine.test', user: null }
      }
    }),
    locale: 'en'
  })
  assert.ok(!drawn(view, 'Disconnect from Redmine?'))

  // The header button only opens the confirmation.
  await view.press({ label: 'Redmine connection' })
  assert.equal(disconnects, 0)
  assert.ok(drawn(view, 'Disconnect from Redmine?'))
  assert.ok(drawn(view, 'https://redmine.test as Pablo'))

  // Cancel closes it without disconnecting; pressing the header again toggles it.
  await view.press({ testId: 'disconnect-cancel' })
  assert.ok(!drawn(view, 'Disconnect from Redmine?'))
  await view.press({ label: 'Redmine connection' })
  await view.press({ label: 'Redmine connection' })
  assert.ok(!drawn(view, 'Disconnect from Redmine?'))
  assert.equal(disconnects, 0)

  await view.press({ label: 'Redmine connection' })
  await view.press({ testId: 'disconnect-confirm' })
  assert.equal(disconnects, 1)
  assert.ok(view.find({ text: 'Connect to Redmine' }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('a workspace found without its Orca project still links tasks and says why the project is unknown', async () => {
  const host = connectedHost([], {
    'redmine.locateWorkspace': () => ({
      located: { workspaceKey: 'wt-pay', orcaProjectId: null, orcaProjectName: null },
      errorCode: 'orca_cli',
      errorDetail: 'spawn orca ENOENT'
    })
  })
  const view = await mount(panel, { host, locale: 'en' })
  await view.emit('workspace.changed', ws('feature/4077-pay'))
  assert.ok(drawn(view, 'Could not identify the Orca project: Could not run the Orca CLI (spawn orca ENOENT)'))
  assert.ok(!drawn(view, 'Redmine project for'))
  await view.press({ text: 'Assign #4077 (from branch)' })
  assert.deepEqual(view.persisted.storage['links.issueByWorkspace'], { 'wt-pay': { id: 4077, subject: 'Checkout screen' } })
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('0.1.x links move once into the storage shared with the worker', async () => {
  const legacy = {
    plugin: {
      'redmine.issueByWorkspace': { 'wt-a': { id: 4077, subject: 'Checkout screen' }, 'wt-b': { id: 9, subject: 'Old' } },
      'redmine.projectByOrcaProject': { 'git:shop': 'shop' }
    }
  }
  // Storage already has a link for wt-b (made by the worker): it wins.
  const host = connectedHost([], {}, {}, { 'links.issueByWorkspace': { 'wt-b': { id: 10, subject: 'New' } } })
  let view = await mount(panel, { host, locale: 'en', persisted: legacy })
  assert.deepEqual(view.persisted.storage['links.issueByWorkspace'], {
    'wt-a': { id: 4077, subject: 'Checkout screen' },
    'wt-b': { id: 10, subject: 'New' }
  })
  assert.deepEqual(view.persisted.storage['links.projectByOrcaProject'], { 'git:shop': 'shop' })
  assert.equal(view.persisted.storage['links.migrated'], true)
  // The old copy stays for a downgrade.
  assert.deepEqual(view.persisted.plugin['redmine.projectByOrcaProject'], { 'git:shop': 'shop' })

  // Once migrated, an unlink is not undone by the old copy.
  await view.emit('workspace.changed', ws('shop-a'))
  await view.press({ label: 'Unassign' })
  assert.equal((view.persisted.storage['links.issueByWorkspace'] as Record<string, unknown>)['wt-a'], undefined)
  await view.unmount()
  view = await mount(panel, { host, locale: 'en', persisted: legacy })
  assert.equal((view.persisted.storage['links.issueByWorkspace'] as Record<string, unknown>)['wt-a'], undefined)
  await view.unmount()
})

test('a link the worker makes for the focused workspace opens its task', async () => {
  const host = connectedHost()
  const view = await mount(panel, { host, locale: 'en' })
  await view.emit('workspace.changed', ws('shop-a'))
  assert.ok(!drawn(view, 'Integrate'))
  // As the worker does when it links a new workspace: a write to the shared storage.
  await storage.set('links.issueByWorkspace', { 'wt-a': { id: 4077, subject: 'Checkout screen' } })
  await view.settled()
  assert.ok(drawn(view, 'Integrate'))
  await view.unmount()
})

// --- Follow-ups ---

const followupAt = Date.parse('2026-11-03T08:00:00Z')
const agentDone: Followup = {
  id: 'agentDone:4077:1',
  kind: 'agentDone',
  issueId: 4077,
  workspaceName: '4077-checkout',
  at: followupAt,
  hours: 1.25
}
const workspaceRemoved: Followup = {
  id: 'workspaceRemoved:4077:2',
  kind: 'workspaceRemoved',
  issueId: 4077,
  workspaceName: '4077-checkout',
  at: followupAt + 1000
}

/** A follow-up's title: on its card when there are several, as the folded strip's title when alone. */
/** Unfolds the follow-ups strip, as a person does before acting on one. */
async function openFollowups(view: { toggle(q: { type: string; text: RegExp }): Promise<void> }): Promise<void> {
  await view.toggle({ type: 'Collapsible', text: /Nothing is written to Redmine/ })
}

function followupShown(view: { find(q: { text?: string; label?: string }): unknown }, title: string): unknown {
  return view.find({ text: title }) ?? view.find({ label: title })
}

/** Redmine write calls a test records, so it can prove nothing happens without a click. */
function recordingWrites(writes: unknown[]) {
  return {
    'redmine.comment': ((input: unknown) => {
      writes.push({ comment: input })
      return detail
    }) as never,
    'redmine.setStatus': ((input: unknown) => {
      writes.push({ status: input })
      return detail
    }) as never,
    'redmine.logTime': ((input: unknown) => {
      writes.push({ time: input })
      return { timeEntryId: 10 }
    }) as never
  }
}

/** A host holding follow-ups, whose dismiss actually removes one and records the call. */
function followupHost(list: Followup[], writes: unknown[], dismissed: string[] = [], extra: Record<string, (input: never) => unknown> = {}) {
  let current = list
  return connectedHost([], {
    ...recordingWrites(writes),
    'redmine.followups.get': (() => ({ followups: current })) as never,
    'redmine.followups.dismiss': (({ id }: { id: string }) => {
      dismissed.push(id)
      current = current.filter((f) => f.id !== id)
      return { followups: current }
    }) as never,
    ...extra
  })
}

test('a pending agent follow-up shows what happened and opens its task without writing anything', async () => {
  const writes: unknown[] = []
  const view = await mount(panel, { host: followupHost([agentDone], writes), locale: 'en' })
  await openFollowups(view)
  assert.ok(followupShown(view, 'Agent finished on #4077'))
  assert.ok(view.find({ text: 'Workspace “4077-checkout”' }))
  assert.ok(view.find({ text: 'Your agent worked about 1.25 h' }))
  assert.deepEqual(writes, [])

  await view.press({ label: 'Open task' })
  assert.ok(view.find({ text: 'Checkout screen' }))
  assert.deepEqual(writes, [], 'opening the task is not a write')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('commenting from a follow-up writes the comment and dismisses it', async () => {
  const writes: unknown[] = []
  const dismissed: string[] = []
  const view = await mount(panel, {
    host: followupHost([agentDone], writes, dismissed, { 'redmine.issues': (() => ({ issues: [summary], total: 1 })) as never }),
    locale: 'en'
  })
  await openFollowups(view)
  assert.deepEqual(writes, [])

  await view.press({ type: 'IconButton', label: 'Comment' })
  await view.type({ type: 'Textarea', label: 'Comment' }, 'Merged in !42')
  await view.press({ text: 'Add comment' })
  assert.deepEqual(writes, [{ comment: { id: 4077, notes: 'Merged in !42' } }])
  assert.deepEqual(dismissed, [agentDone.id])
  assert.equal(followupShown(view, 'Agent finished on #4077'), null)
  assert.ok(view.find({ text: 'Comment added' }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('logging time from a follow-up is pre-filled with the agent working time and dismisses it', async () => {
  const writes: unknown[] = []
  const dismissed: string[] = []
  const view = await mount(panel, { host: followupHost([agentDone], writes, dismissed), locale: 'en' })
  await openFollowups(view)

  await view.press({ type: 'IconButton', label: 'Log time' })
  assert.equal(view.valueOf({ label: 'Hours' }), '1.25')
  await view.press({ text: 'Save time' })
  assert.deepEqual(writes, [{ time: { id: 4077, hours: 1.25, comments: '', spentOn: localDateDaysAgo(0) } }])
  assert.deepEqual(dismissed, [agentDone.id])
  assert.equal(followupShown(view, 'Agent finished on #4077'), null)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('close task on a removed workspace offers only closed statuses, then dismisses', async () => {
  const writes: unknown[] = []
  const dismissed: string[] = []
  const view = await mount(panel, {
    host: followupHost([workspaceRemoved], writes, dismissed, {
      'redmine.statuses': (() => [
        { id: 1, name: 'New', isClosed: false },
        { id: 2, name: 'In progress', isClosed: false },
        { id: 5, name: 'Closed', isClosed: true }
      ]) as never
    }),
    locale: 'en'
  })
  await openFollowups(view)
  assert.ok(followupShown(view, 'Workspace removed: close #4077?'))

  await view.press({ text: 'Close task' })
  assert.equal(view.valueOf({ type: 'Select', label: 'Status' }), '5')
  assert.ok(drawn(view, '"label":"Closed"'))
  assert.equal(drawn(view, 'In progress'), false)

  await view.press({ text: 'Close it' })
  assert.deepEqual(writes, [{ status: { id: 4077, statusId: 5 } }])
  assert.deepEqual(dismissed, [workspaceRemoved.id])
  assert.equal(followupShown(view, 'Workspace removed: close #4077?'), null)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('a follow-up can be dismissed without acting on Redmine', async () => {
  const writes: unknown[] = []
  const dismissed: string[] = []
  const view = await mount(panel, { host: followupHost([agentDone, workspaceRemoved], writes, dismissed), locale: 'en' })
  await openFollowups(view)
  assert.ok(followupShown(view, 'Agent finished on #4077'))
  assert.ok(followupShown(view, 'Workspace removed: close #4077?'))

  // Press the first card's Dismiss: it goes away, the other one stays.
  const dismissButtons = view.findAll({ label: 'Dismiss' })
  assert.equal(dismissButtons.length, 2)
  await view.press({ label: 'Dismiss' })
  assert.deepEqual(writes, [])
  assert.equal(followupShown(view, 'Agent finished on #4077'), null)
  assert.ok(followupShown(view, 'Workspace removed: close #4077?'))
  assert.equal(dismissed.length, 1)
  await view.unmount()
})

test('the panel shows a follow-up the worker records while it is open, without closing it', async () => {
  const view = await mount(panel, { host: connectedHost(), locale: 'en' })
  assert.equal(followupShown(view, 'Agent finished on #4077'), null)
  view.post('redmine.followupsChanged', { followups: [agentDone] })
  await view.settled()
  assert.ok(followupShown(view, 'Agent finished on #4077'))
  await view.unmount()
})

test('a task whose linked workspace has an agent at work shows it, and changes are picked up', async () => {
  let states: Record<string, unknown> = { '4077': { state: 'working', agent: 'claude', since: Date.now() - 60_000 } }
  const view = await mount(panel, {
    host: connectedHost([], { 'redmine.agentStates': (() => states) as never }),
    locale: 'en'
  })
  assert.ok(view.find({ label: 'Agent working' }), 'the spinner names the state')
  assert.ok(view.find({ text: /^claude/ }))
  states = { '4077': { state: 'permission', agent: 'opencode', since: null } }
  await view.emit('agent.status.changed', {
    workspaceId: 'identity:wt-1',
    paneKey: 'p1',
    state: 'blocked',
    receivedAt: Date.now()
  })
  await new Promise((resolve) => setTimeout(resolve, 1600))
  await view.settled()
  assert.ok(view.find({ text: 'opencode · Needs input' }))
  assert.equal(view.find({ label: 'Agent working' }), null)
  assert.equal(view.find({ text: /^claude/ }), null)
  // An Orca that does not name the agent: a generic name.
  states = { '4077': { state: 'done', agent: null, since: null } }
  await view.emit('agent.status.changed', { workspaceId: 'identity:wt-1', paneKey: 'p1', state: 'done', receivedAt: Date.now() })
  await new Promise((resolve) => setTimeout(resolve, 1600))
  await view.settled()
  assert.ok(view.find({ text: 'Agent · Done' }))
  // Idle (done and seen): the agent stays in the row.
  states = { '4077': { state: 'idle', agent: 'claude', since: Date.now() - 60_000 } }
  await view.emit('agent.status.changed', { workspaceId: 'identity:wt-1', paneKey: 'p1', state: 'done', receivedAt: Date.now() })
  await new Promise((resolve) => setTimeout(resolve, 1600))
  await view.settled()
  assert.ok(view.find({ text: /^claude/ }))
  assert.ok(view.find({ text: /^claude · Idle · / }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('renames the focused workspace after the task, only from its button and only when linked', async () => {
  const asked: unknown[] = []
  const view = await mount(panel, {
    host: connectedHost([], {
      'redmine.renameWorkspaceSupport': () => ({ available: true }),
      'redmine.renameWorkspace': ((input: unknown) => {
        asked.push({ rename: input })
        return { name: '4077 Checkout screen' }
      }) as never
    }),
    locale: 'en'
  })
  await view.emit('workspace.changed', ws('shop-a'))
  await view.press({ type: 'ListItem' })
  // The focused workspace is not linked to this task yet: no action.
  assert.equal(view.find({ label: 'Rename workspace' }), null)
  // Nothing was renamed without a click.
  assert.deepEqual(asked, [])

  await view.press({ text: 'Assign to this workspace' })
  await view.press({ label: 'Rename workspace' })
  assert.deepEqual(asked, [
    { rename: { workspaceKey: 'wt-a', issue: { id: 4077, subject: 'Checkout screen', tracker: 'Feature', project: 'Shop' } } }
  ])
  assert.ok(view.find({ text: 'Workspace renamed to “4077 Checkout screen”' }))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('does not offer to rename a workspace when this Orca cannot', async () => {
  const view = await mount(panel, {
    host: connectedHost([], { 'redmine.renameWorkspaceSupport': () => ({ available: false }) }),
    locale: 'en',
    persisted: { plugin: { 'redmine.issueByWorkspace': { 'wt-a': { id: 4077, subject: 'Checkout screen' } } } }
  })
  await view.emit('workspace.changed', ws('shop-a'))
  await view.settled()
  assert.ok(view.find({ text: 'Task of this workspace' }))
  assert.equal(view.find({ label: 'Rename workspace' }), null)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

// --- Agents of a task's linked workspaces, and resuming one ---

const taskAgentsAnswer = (state: 'working' | 'done') => ({
  workspaces: [
    {
      key: 'wt-a',
      name: '4077-checkout',
      agents: [{ terminalId: 't1', title: 'Claude Code', agent: 'claude', state, stateStartedAt: Date.now() - 60_000 }]
    }
  ]
})

test('the detail lists the agents of the task’s linked workspaces and shows one', async () => {
  const shown: unknown[] = []
  const host = connectedHost([], {
    'redmine.agentActionsSupport': () => ({ show: true, resume: false }),
    'redmine.taskAgents': () => ({
      workspaces: [
        {
          key: 'wt-a',
          name: '4077-checkout',
          agents: [
            { terminalId: 't1', title: 'Claude Code', agent: 'claude', state: 'working', stateStartedAt: Date.now() - 300_000 },
            { terminalId: 't2', title: 'Codex', agent: 'codex', state: 'blocked', stateStartedAt: Date.now() },
            { terminalId: 't3', title: 'Codex', agent: 'codex', state: 'waiting', stateStartedAt: Date.now() }
          ]
        },
        {
          key: 'wt-b',
          name: '4077-api',
          agents: [{ terminalId: null, title: null, agent: 'gemini', state: 'done', stateStartedAt: Date.now() }]
        }
      ]
    }),
    'redmine.showAgent': (input: unknown) => {
      shown.push(input)
      return { focused: true }
    }
  })
  const view = await mount(panel, { host, locale: 'en' })
  await view.emit('workspace.changed', ws('shop-a'))
  await view.press({ type: 'ListItem' })
  await view.settled()

  assert.ok(drawn(view, 'AGENTS'))
  assert.ok(drawn(view, '4077-checkout'), 'workspace name missing')
  assert.ok(drawn(view, 'Claude Code'), 'agent title missing')
  assert.ok(drawn(view, 'Needs input'), 'agent state missing')
  const waiting = view.find({ text: 'codex · Waiting for you' })
  assert.ok(waiting, 'waiting agent state missing')
  assert.equal(waiting.props.tone, 'warning', 'waiting should use the warning tone')
  assert.ok(drawn(view, '4077-api') && drawn(view, 'Done'))
  // Only the three agents with a terminal offer "Show".
  assert.equal(view.findAll({ label: 'Show' }).length, 3)

  await view.press({ label: 'Show' })
  assert.deepEqual(shown, [{ terminalId: 't1' }])
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('the agents section follows status changes of the open task’s workspaces', async () => {
  let state: 'working' | 'done' = 'working'
  const host = connectedHost(
    [],
    {
      'redmine.taskAgents': () => taskAgentsAnswer(state)
    },
    {},
    { 'links.issueByWorkspace': { 'wt-a': { id: 4077, subject: 'Checkout screen' } } }
  )
  const view = await mount(panel, { host, locale: 'en' })
  await view.emit('workspace.changed', ws('shop-a'))
  await view.settled()
  assert.ok(drawn(view, 'Working'))

  state = 'done'
  await view.emit('agent.status.changed', {
    workspaceId: 'identity:wt-a',
    workspaceListId: 'identity:wt-a',
    paneKey: 'p1',
    state: 'done',
    receivedAt: Date.now()
  })
  await new Promise((resolve) => setTimeout(resolve, 1600))
  await view.settled()
  assert.ok(drawn(view, 'Done'))
  assert.equal(drawn(view, 'Working'), false)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('an agent follow-up with its session resumes it, and says when it is already running', async () => {
  const resumable: Followup = { ...agentDone, workspaceId: 'identity:wt-a', agent: 'claude', sessionId: 'sess-1' }
  const resumed: unknown[] = []
  const shown: unknown[] = []
  const view = await mount(panel, {
    host: followupHost([resumable], [], [], {
      'redmine.agentActionsSupport': () => ({ show: true, resume: true }),
      'redmine.resumeAgent': (input: unknown) => {
        resumed.push(input)
        return { terminalId: 't7', started: true }
      },
      'redmine.showAgent': (input: unknown) => {
        shown.push(input)
        return { focused: true }
      }
    }),
    locale: 'en'
  })
  await openFollowups(view)
  await view.press({ text: 'Resume agent' })
  assert.deepEqual(resumed, [{ followupId: resumable.id }])
  assert.ok(view.find({ text: 'Agent resumed' }))
  assert.ok(followupShown(view, 'Agent finished on #4077'), 'the follow-up stays')
  assert.deepEqual(shown, [], 'a started session needs no focus')
  assert.deepEqual(view.errors, [])
  await view.unmount()

  // Already running: the panel says so and shows that terminal.
  const second = await mount(panel, {
    host: followupHost([resumable], [], [], {
      'redmine.agentActionsSupport': () => ({ show: true, resume: true }),
      'redmine.resumeAgent': () => ({ terminalId: 't7', started: false }),
      'redmine.showAgent': (input: unknown) => {
        shown.push(input)
        return { focused: true }
      }
    }),
    locale: 'en'
  })
  await openFollowups(second)
  await second.press({ text: 'Resume agent' })
  assert.ok(second.find({ text: 'That agent is already running: showing its terminal' }))
  assert.deepEqual(shown, [{ terminalId: 't7' }])
  assert.ok(followupShown(second, 'Agent finished on #4077'))
  assert.deepEqual(second.errors, [])
  await second.unmount()
})

test('a follow-up without its session or without Orca support offers no Resume agent', async () => {
  // 0.2.x follow-ups have none of the three fields.
  let view = await mount(panel, { host: followupHost([agentDone], [], []), locale: 'en' })
  await openFollowups(view)
  assert.equal(view.find({ text: 'Resume agent' }), null)
  await view.unmount()

  // A follow-up that knows its session, in an Orca that cannot resume agents.
  const resumable: Followup = { ...agentDone, workspaceId: 'identity:wt-a', agent: 'claude', sessionId: 'sess-1' }
  view = await mount(panel, {
    host: followupHost([resumable], [], [], { 'redmine.agentActionsSupport': () => ({ show: false, resume: false }) }),
    locale: 'en'
  })
  assert.equal(view.find({ text: 'Resume agent' }), null)
  await view.unmount()
})

// --- Go to workspace ---

test('go to workspace shows the task’s other workspace from the task detail', async () => {
  const asked: { issueId: number }[] = []
  const host = connectedHost([], {
    'redmine.openWorkspaceSupport': (() => ({ available: true })) as never,
    'redmine.openWorkspace': ((input: { issueId: number }) => {
      asked.push(input)
      return { opened: true }
    }) as never
  })
  const view = await mount(panel, {
    host,
    locale: 'en',
    persisted: { plugin: { 'redmine.issueByWorkspace': { 'wt-b': { id: 4077, subject: 'Checkout screen' } } } }
  })
  await view.emit('workspace.changed', ws('shop-a'))
  await view.press({ type: 'ListItem' })
  assert.ok(view.find({ text: 'Go to workspace' }))
  await view.press({ text: 'Go to workspace' })
  assert.deepEqual(asked, [{ issueId: 4077 }])
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('go to workspace stays hidden for the focused workspace and when this Orca cannot open workspaces', async () => {
  // The task is the focused workspace's: nothing to jump to.
  let view = await mount(panel, {
    host: connectedHost([], { 'redmine.openWorkspaceSupport': (() => ({ available: true })) as never }),
    locale: 'en',
    persisted: { plugin: { 'redmine.issueByWorkspace': { 'wt-a': { id: 4077, subject: 'Checkout screen' } } } }
  })
  await view.emit('workspace.changed', ws('shop-a'))
  assert.ok(view.find({ text: 'Task of this workspace' }))
  assert.equal(view.find({ text: 'Go to workspace' }), null)
  await view.unmount()

  // Linked elsewhere, but the worker says `workspace.open` is not available here.
  view = await mount(panel, {
    host: connectedHost([], { 'redmine.openWorkspaceSupport': (() => ({ available: false })) as never }),
    locale: 'en',
    persisted: { plugin: { 'redmine.issueByWorkspace': { 'wt-b': { id: 4077, subject: 'Checkout screen' } } } }
  })
  await view.emit('workspace.changed', ws('shop-a'))
  await view.press({ type: 'ListItem' })
  assert.equal(view.find({ text: 'Go to workspace' }), null)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('an agent without a terminal offers its own workspace, unless it is focused or cannot be opened', async () => {
  const chat = { terminalId: null, title: 'Chat', agent: 'claude', state: 'working', stateStartedAt: Date.now() }
  const open = async (available: boolean, asked: unknown[]) => {
    const view = await mount(panel, {
      host: connectedHost([], {
        'redmine.openWorkspaceSupport': (() => ({ available })) as never,
        'redmine.taskAgents': (() => ({
          workspaces: [
            { key: 'wt-a', name: '4077-checkout', agents: [chat] },
            { key: 'wt-b', name: '4077-api', agents: [chat] }
          ]
        })) as never,
        'redmine.openWorkspace': ((input: unknown) => {
          asked.push(input)
          return { opened: true }
        }) as never
      }),
      locale: 'en'
    })
    await view.emit('workspace.changed', ws('shop-a'))
    await view.press({ type: 'ListItem' })
    await view.settled()
    assert.ok(drawn(view, '4077-api'))
    return view
  }

  const asked: unknown[] = []
  let view = await open(true, asked)
  // wt-a is the focused workspace: only wt-b's agent offers the jump.
  assert.equal(view.findAll({ label: 'Go to workspace' }).length, 1)
  await view.press({ label: 'Go to workspace' })
  assert.deepEqual(asked, [{ issueId: 4077, workspaceKey: 'wt-b' }])
  assert.deepEqual(view.errors, [])
  await view.unmount()

  view = await open(false, [])
  assert.equal(view.findAll({ label: 'Go to workspace' }).length, 0)
  await view.unmount()
})

test('go to workspace shows the workspace of an agent follow-up', async () => {
  const asked: { issueId: number }[] = []
  const view = await mount(panel, {
    host: followupHost([agentDone], [], [], {
      'redmine.openWorkspaceSupport': (() => ({ available: true })) as never,
      'redmine.openWorkspace': ((input: { issueId: number }) => {
        asked.push(input)
        return { opened: true }
      }) as never
    }),
    locale: 'en',
    persisted: { plugin: { 'redmine.issueByWorkspace': { 'wt-b': { id: 4077, subject: 'Checkout screen' } } } }
  })
  await openFollowups(view)
  assert.ok(followupShown(view, 'Agent finished on #4077'))
  assert.equal(view.find({ type: 'Button', text: 'Change status' })?.props.tone, 'success')
  await view.press({ label: 'Go to workspace' })
  assert.deepEqual(asked, [{ issueId: 4077 }])
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('the list shows a status only when the rows differ, and folds its filters to a summary', async () => {
  let rows = [summary, { ...summary, id: 4078, subject: 'Refunds' }]
  const view = await mount(panel, {
    host: connectedHost([], { 'redmine.issues': (() => ({ issues: rows, total: rows.length })) as never }),
    locale: 'en'
  })
  assert.equal(view.findAll({ type: 'Badge', text: summary.status }).length, 0, 'the same status is not repeated')
  rows = [summary, { ...summary, id: 4078, subject: 'Refunds', status: 'In progress' }]
  await view.press({ label: 'Reload' })
  assert.equal(view.findAll({ type: 'Badge', text: 'In progress' }).length, 1)

  const filters = view.find({ type: 'Collapsible', label: 'Filters' })
  assert.ok(filters)
  assert.equal(filters.props.open, true, 'open until folded')
  assert.equal(filters.props.description, undefined, 'no summary while the filters show')
  await view.toggle({ type: 'Collapsible', label: 'Filters' })
  assert.equal(view.persisted.plugin['redmine.filtersOpen'], false, 'folding is remembered')
  assert.equal(view.find({ type: 'Collapsible', label: 'Filters' })?.props.description, 'Mine · Open')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('follow-ups start folded to one line and open while one of their actions is', async () => {
  const view = await mount(panel, { host: followupHost([agentDone], []), locale: 'en' })
  const strip = () => view.find({ type: 'Collapsible', label: 'Agent finished on #4077' })
  assert.equal(strip()?.props.open, false)
  await openFollowups(view)
  assert.equal(strip()?.props.open, true)
  await view.press({ type: 'IconButton', label: 'Comment' })
  // Folding it closes the action too.
  await view.toggle({ type: 'Collapsible', label: 'Agent finished on #4077' })
  assert.equal(strip()?.props.open, false)
  assert.equal(view.find({ type: 'Textarea', label: 'Comment' }), null)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})
