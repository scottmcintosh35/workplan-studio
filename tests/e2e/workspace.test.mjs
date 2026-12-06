// Browser tests for Workplan Studio.
//
// Run against a FRESH disposable install (the first test enrolls the administrator):
//   E2E_BASE_URL=http://127.0.0.1:8080 npm test
// The tests share one database and run in order.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = (process.env.E2E_BASE_URL ?? 'http://127.0.0.1:8080').replace(/\/$/, '');
const admin = { username: 'e2eadmin', password: 'e2e-admin-password-1' };
let browser;

before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

// A browser tab that records page errors, failed scripts and CSP violations so any test can
// assert the page ran cleanly.
async function open() {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  page.problems = [];
  page.on('pageerror', e => page.problems.push('page error: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') page.problems.push('console: ' + m.text()); });
  page.on('dialog', d => d.accept());
  return page;
}

async function signIn(page, user) {
  await page.goto(base + '/login');
  await page.fill('#field-username', user.username);
  await page.fill('#field-password', user.password);
  await page.click('form button:not(.reveal)');
  await page.waitForLoadState('networkidle');
}

async function dismissTour(page) {
  const skip = page.getByRole('button', { name: 'Skip' });
  if (await skip.isVisible()) await skip.click();
}

async function selectProject(page, name) {
  const value = await page.locator('#projects option', { hasText: name }).first().getAttribute('value');
  await page.selectOption('#projects', value);
}

async function createUser(page, { username, password, role, deny = [] }) {
  await page.goto(base + '/admin/users?new=1');
  await page.fill('#field-username', username);
  await page.fill('#field-full', username + ' tester');
  await page.fill('#field-email', username + '@example.test');
  await page.selectOption('#role', role);
  await page.fill('#field-password', password);
  await page.uncheck('input[name=force]');
  for (const permission of deny) await page.selectOption(`select[name="perm.${permission}"]`, 'deny');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.waitForURL(/notice=saved/);
}

// Workspace saves (POST /data.aspx) a page makes, by status, so a test can see a stale save
// being refused (409) and retried.
function recordSaves(page) {
  const statuses = [];
  page.on('response', r => { if (r.request().method() === 'POST' && new URL(r.url()).pathname === '/data.aspx') statuses.push(r.status()); });
  return statuses;
}

async function addProject(page, name) {
  await page.click('[data-tab="project"]');
  await page.click('#newProject');
  const dialog = page.locator('dialog[open]');
  await dialog.locator('[name=name]').fill(name);
  const saved = page.waitForResponse(r => r.url().endsWith('/data.aspx') && r.request().method() === 'POST');
  await dialog.getByRole('button', { name: 'Save' }).click();
  assert.equal((await saved).status(), 200);
  await page.locator('#projects option', { hasText: name }).first().waitFor({ state: 'attached' });
}

// Opens the new-task dialog in a project and saves it; resolves with the final save response.
async function addTask(page, project, name, finalStatus) {
  await selectProject(page, project);
  await page.click('[data-tab="task"]');
  await page.click('#newTask');
  const dialog = page.locator('dialog[open]');
  await dialog.locator('[name=name]').fill(name);
  await dialog.locator('[name=days]').fill('2');
  const done = page.waitForResponse(r => r.url().endsWith('/data.aspx') && r.request().method() === 'POST' && r.status() === finalStatus);
  await dialog.getByRole('button', { name: 'Save' }).click();
  return done;
}

test('first administrator enrolls, signs in and the workspace loads cleanly', async () => {
  const page = await open();
  await page.goto(base + '/setup');
  assert.match(await page.title(), /Create administrator account/, 'needs a fresh disposable database');
  await page.fill('#field-username', admin.username);
  await page.fill('#field-full', 'E2E Admin');
  await page.fill('#field-email', 'e2e-admin@example.test');
  await page.fill('#field-password', admin.password);
  await page.fill('#field-confirm', admin.password);
  await page.click('form button:not(.reveal)');
  await page.waitForURL(/\/login$/);

  await signIn(page, admin);
  assert.equal(new URL(page.url()).pathname, '/');
  await assert.doesNotReject(page.locator('#projects').waitFor());
  await assert.doesNotReject(page.locator('.account-menu summary', { hasText: admin.username }).waitFor());
  assert.deepEqual(page.problems, [], 'the workspace page reported errors');
  await page.context().close();
});

test('scheduler: a new project and task are saved and survive a reload', async () => {
  const page = await open();
  await signIn(page, admin);
  await dismissTour(page);

  await page.click('[data-tab="project"]');
  await page.click('#newProject');
  const projectDialog = page.locator('dialog[open]');
  await projectDialog.locator('[name=name]').fill('E2E Garden');
  const saved = page.waitForResponse(r => r.url().endsWith('/data.aspx') && r.request().method() === 'POST');
  await projectDialog.getByRole('button', { name: 'Save' }).click();
  assert.equal((await saved).status(), 200);

  await selectProject(page, 'E2E Garden');
  await page.click('[data-tab="task"]');
  await page.click('#newTask');
  const taskDialog = page.locator('dialog[open]');
  await taskDialog.locator('[name=name]').fill('Build raised beds');
  await taskDialog.locator('[name=resource]').fill(admin.username);
  await taskDialog.locator('[name=days]').fill('3');
  const taskSaved = page.waitForResponse(r => r.url().endsWith('/data.aspx') && r.request().method() === 'POST');
  await taskDialog.getByRole('button', { name: 'Save' }).click();
  assert.equal((await taskSaved).status(), 200);

  await page.reload();
  await page.waitForLoadState('networkidle');
  await dismissTour(page);
  await selectProject(page, 'E2E Garden');
  // The task appears in the visible sheet; hidden copies (for example print tables) also match plain 'tr'.
  await assert.doesNotReject(page.locator('tr:visible', { hasText: 'Build raised beds' }).first().waitFor());
  assert.deepEqual(page.problems, []);
  await page.context().close();
});

test('planner: a new card is saved and survives a reload', async () => {
  const page = await open();
  await signIn(page, admin);
  await dismissTour(page);
  await page.click('#boardTab');
  await page.locator('.board-bucket, section').getByRole('button', { name: 'Add task' }).first().click();
  await page.locator('input[name=title]').fill('Order compost');
  const saved = page.waitForResponse(r => r.url().includes('/planner.aspx?op=plans') && r.request().method() === 'POST');
  await page.keyboard.press('Enter');
  assert.equal((await saved).status(), 200);

  await page.reload();
  await page.waitForLoadState('networkidle');
  await dismissTour(page);
  if (!(await page.getByText('Order compost').count())) await page.click('#boardTab');
  await assert.doesNotReject(page.getByText('Order compost').first().waitFor());
  assert.deepEqual(page.problems, []);
  await page.context().close();
});

test('permissions: Planner is hidden without access and viewers cannot save', async () => {
  const adminPage = await open();
  await signIn(adminPage, admin);
  await createUser(adminPage, { username: 'e2eviewer', password: 'e2e-viewer-password', role: 'Viewer', deny: ['planner.access'] });
  await adminPage.context().close();

  const page = await open();
  await signIn(page, { username: 'e2eviewer', password: 'e2e-viewer-password' });
  assert.equal(new URL(page.url()).pathname, '/');
  await page.locator('#projects').waitFor();
  assert.equal(await page.locator('#boardTab').isVisible(), false, 'Planner tab should be hidden');
  assert.equal(await page.locator('script[src="planner.js"]').count(), 0, 'planner.js should not be loaded');
  assert.equal((await page.request.get(base + '/planner.js')).status(), 403);
  assert.equal(await page.locator('#userPermissions').isVisible(), false);

  // The server is the real gate: even a hand-made save request is refused.
  const workspace = await (await page.request.get(base + '/data.aspx')).json();
  assert.equal(workspace.edit, false);
  const save = await page.request.post(base + '/data.aspx', {
    headers: { 'X-Meridian': 'save', 'X-Client-Version': 'county-boards-1', 'X-Revision': workspace.revision, 'Content-Type': 'application/json' },
    data: JSON.stringify(workspace.projects),
  });
  assert.equal(save.status(), 403);
  assert.deepEqual(page.problems, []);
  await page.context().close();
});

test('content security policy blocks inline scripts, and pages and Excel export still work', async () => {
  const page = await open();
  await signIn(page, admin);
  await dismissTour(page);
  // The browser enforces script-src 'self': an injected inline script and an inline event handler
  // must not run. These are the usual shapes of an XSS payload.
  const ran = await page.evaluate(async () => {
    window.__inlineRan = false;
    const s = document.createElement('script');
    s.textContent = 'window.__inlineRan = true';
    document.body.append(s);
    const img = document.createElement('img');
    img.setAttribute('onerror', 'window.__inlineRan = true');
    img.src = 'data:,not-an-image';
    document.body.append(img);
    await new Promise(r => setTimeout(r, 300));
    return window.__inlineRan;
  });
  assert.equal(ran, false, 'inline script executed despite the CSP');
  page.problems = page.problems.filter(p => !p.includes('Content Security Policy'));

  // Excel export uses the bundled ExcelJS library, which must work without eval.
  await selectProject(page, 'E2E Garden');
  await page.click('[data-tab="report"]');
  const download = page.waitForEvent('download');
  await page.click('#xlsxSave');
  assert.match((await download).suggestedFilename(), /\.xlsx$/);

  // Other pages carry the same policy and must not trip it, and none of their requests may fail.
  const failed = [];
  page.on('response', r => { if (r.status() >= 400) failed.push(r.status() + ' ' + new URL(r.url()).pathname); });
  for (const path of ['/admin/users', '/admin/audit', '/admin/settings', '/account', '/help.html']) {
    await page.goto(base + path);
    await page.waitForLoadState('load');
    await page.waitForTimeout(300);
  }
  assert.deepEqual(failed, []);
  assert.deepEqual(page.problems, []);
  await page.context().close();
});

test('help ratings are saved per account and only administrators see the totals', async () => {
  const viewer = await open();
  await signIn(viewer, { username: 'e2eviewer', password: 'e2e-viewer-password' });
  await viewer.goto(base + '/help.html#tasks');
  const yes = viewer.locator('.help-vote[data-h-action="yes"]');
  await yes.waitFor();
  const saved = viewer.waitForResponse(r => r.url().includes('/help-feedback.aspx') && r.request().method() === 'POST');
  await yes.click();
  assert.equal((await saved).status(), 200);
  await assert.doesNotReject(viewer.getByText('Your rating was saved.').waitFor());
  await viewer.reload();
  await viewer.waitForFunction(() => document.querySelector('.help-vote[data-h-action="yes"]')?.getAttribute('aria-pressed') === 'true');
  // Not an administrator: no review button, and the totals are refused.
  assert.equal(await viewer.locator('[data-h-action="ratings"]').count(), 0);
  assert.equal((await viewer.request.get(base + '/help-feedback.aspx?op=summary')).status(), 403);
  // Bad input is refused rather than stored.
  const bad = await viewer.request.post(base + '/help-feedback.aspx?op=rating&topic=tasks', { headers: { 'X-Meridian': 'help' }, form: { vote: 'maybe' } });
  assert.equal(bad.status(), 400);
  assert.equal((await viewer.request.get(base + '/help-feedback.aspx?op=rating&topic=' + 'x'.repeat(91))).status(), 400);
  assert.deepEqual(viewer.problems, []);
  await viewer.context().close();

  const page = await open();
  await signIn(page, admin);
  await page.goto(base + '/help.html#tasks');
  await page.locator('[data-h-action="ratings"]').click();
  const row = page.locator('#helpAdmin tbody tr', { hasText: 'Add and edit tasks' });
  await row.waitFor();
  assert.deepEqual(await row.locator('td').allTextContents(), ['Add and edit tasks', '1', '0']);
  assert.deepEqual(page.problems, []);
  await page.context().close();
});

test('concurrent edits: different projects merge, the same project asks to redo', async () => {
  const first = await open();
  await signIn(first, admin);
  await dismissTour(first);
  await addProject(first, 'Merge Alpha');
  await addProject(first, 'Merge Bravo');

  // Both of these load the workspace now, so each holds a copy that the other's save makes stale.
  const second = await open();
  await signIn(second, admin);
  await dismissTour(second);
  const third = await open();
  await signIn(third, admin);
  await dismissTour(third);
  const secondSaves = recordSaves(second), thirdSaves = recordSaves(third);

  await addTask(first, 'Merge Alpha', 'Alpha task from first', 200);
  // A different project: the stale save is refused, merged in the browser and saved again.
  await addTask(second, 'Merge Bravo', 'Bravo task from second', 200);
  assert.deepEqual(secondSaves, [409, 200]);
  assert.equal(await second.locator('dialog[open]').count(), 0, 'no conflict dialog for independent projects');

  // The same project: both stale saves add a task, which cannot be merged, so the user redoes it.
  await addTask(third, 'Merge Alpha', 'Alpha task from third', 409);
  await third.locator('dialog[open]').waitFor();
  assert.deepEqual(thirdSaves, [409]);

  const { projects } = await (await first.request.get(base + '/data.aspx')).json();
  const tasks = name => projects.find(p => p.name === name).tasks.map(t => t.name);
  assert.deepEqual(tasks('Merge Alpha'), ['Alpha task from first']);
  assert.deepEqual(tasks('Merge Bravo'), ['Bravo task from second']);
  for (const page of [first, second, third]) {
    // The refused stale saves above are expected; the browser logs each one to the console.
    assert.deepEqual(page.problems.filter(p => !p.includes('status of 409')), []);
    await page.context().close();
  }
});

test('activity: discussion, attachments, time approval, live refresh and undo', async () => {
  const page = await open();
  await signIn(page, admin);
  await dismissTour(page);
  await selectProject(page, 'E2E Garden');
  await page.selectOption('#workspaceView', 'activity');
  await assert.doesNotReject(page.locator('#changeList tbody tr').first().waitFor());

  // Discussion with an attachment. Uploaded files are always served as downloads.
  await page.fill('#teamText', 'Soil delivered');
  await page.setInputFiles('#teamFile', { name: 'delivery.html', mimeType: 'text/html', buffer: Buffer.from('<script>alert(1)</script>') });
  await page.click('#postTeam');
  const link = page.locator('#teamEntries a', { hasText: 'delivery.html' });
  await link.waitFor();
  assert.match(await page.locator('#teamEntries').textContent(), /Soil delivered/);
  const file = await page.request.get(new URL(await link.getAttribute('href'), base + '/').href);
  assert.equal(file.headers()['content-type'], 'application/octet-stream');
  assert.match(file.headers()['content-disposition'], /^attachment;.*delivery\.html/);
  assert.equal(await file.text(), '<script>alert(1)</script>');

  // Time submitted for review, approved, and written into the project.
  await page.fill('#submissionHours', '2.5');
  await page.fill('#timeNote', 'Raking');
  await page.click('#submitHours');
  await assert.doesNotReject(page.getByText('Time submitted for review.').waitFor());
  await page.locator('#hoursTable button', { hasText: 'Approve' }).first().click();
  await assert.doesNotReject(page.locator('#hoursTable tbody tr', { hasText: 'Approved' }).waitFor());
  let workspace = await (await page.request.get(base + '/data.aspx')).json();
  const garden = workspace.projects.find(p => p.name === 'E2E Garden');
  assert.deepEqual(garden.time.map(t => [t.person, t.hours, t.note, t.approvedBy]), [[admin.username, 2.5, 'Raking', admin.username]]);
  // Reviewing the same entry again, or submitting against an old revision, is refused as a conflict.
  const decideAgain = await page.request.post(base + '/team.aspx?op=decide', { headers: { 'X-Meridian': 'team' }, form: { id: '1', decision: 'approve', rate: '0' } });
  assert.equal(decideAgain.status(), 409);
  const stale = await page.request.post(base + '/team.aspx?op=submit', {
    headers: { 'X-Meridian': 'team', 'X-Revision': '00000000-0000-0000-0000-000000000000' },
    form: { project: String(workspace.projects.indexOf(garden) + 1), task: '0', date: '2026-01-05', hours: '1', note: '' },
  });
  assert.equal(stale.status(), 409);

  // Live refresh: another session's save reaches this page without a reload.
  const other = await open();
  await signIn(other, admin);
  await dismissTour(other);
  await addTask(other, 'E2E Garden', 'Water seedlings', 200);
  await other.context().close();
  await page.selectOption('#workspaceView', 'sheet');
  await assert.doesNotReject(page.waitForFunction(() => document.getElementById('notice').textContent.includes('Updated with a new workspace save'), null, { timeout: 45000 }));
  await assert.doesNotReject(page.locator('tr:visible', { hasText: 'Water seedlings' }).first().waitFor());

  // Undo the latest save (the other session's) for everyone.
  await page.selectOption('#workspaceView', 'activity');
  await page.locator('#changeList tbody tr').first().waitFor();
  const undone = page.waitForResponse(r => r.url().includes('/team.aspx?op=undo'));
  await page.click('#undoSave');
  assert.equal((await undone).status(), 200);
  workspace = await (await page.request.get(base + '/data.aspx')).json();
  assert.equal(workspace.projects.find(p => p.name === 'E2E Garden').tasks.some(t => t.name === 'Water seedlings'), false);

  // The feed reports times in UTC, and watch reports the current revision.
  const feed = await (await page.request.get(base + '/team.aspx?op=feed&project=' + encodeURIComponent(garden.key) + '&task=')).json();
  assert.match(feed.changes[0].ChangedUtc, /Z$/);
  const [state] = await (await page.request.get(base + '/team.aspx?op=watch')).json();
  assert.equal(state.Revision, workspace.revision);
  assert.deepEqual(page.problems, []);
  await page.context().close();

  // A viewer can read the activity but cannot post, submit time, review or undo.
  const viewer = await open();
  await signIn(viewer, { username: 'e2eviewer', password: 'e2e-viewer-password' });
  const seen = await (await viewer.request.get(base + '/team.aspx?op=feed&project=' + encodeURIComponent(garden.key) + '&task=')).json();
  assert.deepEqual([seen.post, seen.undo, seen.admin], [false, false, false]);
  assert.ok(seen.entries.some(e => e.Message === 'Soil delivered'));
  assert.equal((await (await viewer.request.get(base + '/team.aspx?op=hours')).json()).review, false);
  const refused = async (op, form, revision = workspace.revision) =>
    (await viewer.request.post(base + '/team.aspx?op=' + op + '&project=' + encodeURIComponent(garden.key) + '&task=',
      { headers: { 'X-Meridian': 'team', 'X-Revision': revision }, form })).status();
  assert.equal(await refused('post', { message: 'hi' }), 403);
  assert.equal(await refused('submit', { project: '1', task: '0', date: '2026-01-05', hours: '1', note: '' }), 403);
  assert.equal(await refused('decide', { id: '1', decision: 'reject', rate: '0' }), 403);
  assert.equal(await refused('undo', {}), 403);
  await viewer.context().close();
});

test('planner card discussion and staff meeting review', async () => {
  const page = await open();
  await signIn(page, admin);
  await dismissTour(page);

  // Comments, web links and files on a Planner card.
  await page.click('#boardTab');
  await page.locator('[data-card]', { hasText: 'Order compost' }).locator('button').first().click();
  await page.getByText('Comments and attachments').waitFor();
  const tools = page.locator('section').filter({ has: page.locator('[data-kind=comment]') }).last();
  const text = tools.locator('input:not([type=file])');
  const posted = async kind => {
    const done = page.waitForResponse(r => r.url().includes('/planner.aspx?op=thread') && r.request().method() === 'POST');
    await tools.locator(`[data-kind=${kind}]`).click();
    return (await done).status();
  };
  await text.fill('Bags are in the shed');
  assert.equal(await posted('comment'), 200);
  await text.fill('https://example.com/compost');
  assert.equal(await posted('link'), 200);
  // Links are rendered as clickable hrefs, so anything but http(s) is refused.
  await text.fill('javascript:alert(1)');
  assert.equal(await posted('link'), 400);
  assert.match(await tools.locator('p').textContent(), /http:\/\/ or https:\/\//);
  await tools.locator('[type=file]').setInputFiles({ name: 'receipt.html', mimeType: 'text/html', buffer: Buffer.from('<script>alert(2)</script>') });
  assert.equal(await posted('file'), 200);
  const entries = page.locator('[aria-live=polite] article');
  await entries.nth(2).waitFor();
  assert.deepEqual((await entries.allTextContents()).map(t => t.replace(/^.*?(AM|PM)/, '')), ['Bags are in the shed', 'https://example.com/compost', 'receipt.html']);
  const file = await page.request.get(new URL(await page.locator('[aria-live=polite] a', { hasText: 'receipt.html' }).getAttribute('href'), base + '/').href);
  assert.equal(file.headers()['content-type'], 'application/octet-stream');
  assert.match(file.headers()['content-disposition'], /^attachment;.*receipt\.html/);
  assert.equal(await file.text(), '<script>alert(2)</script>');
  assert.equal((await page.request.get(base + '/planner.aspx?op=thread&task=00000000-0000-0000-0000-000000000001')).status(), 404);
  await page.keyboard.press('Escape');

  // Staff meeting for a project group: first review, then the changes since that review.
  await page.goto(base + '/');
  await dismissTour(page);
  // With no group yet, the button is still offered and explains how to create one.
  await page.selectOption('#workspaceView', 'gantt');
  assert.ok(await page.locator('#meetingOpen').isVisible());
  await page.selectOption('#workspaceView', 'sheet');
  await page.click('[data-tab="view"]');
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  // The ribbon command, or the folded group button that runs it on a narrow ribbon.
  await page.locator('#cmd-view button:visible', { hasText: 'Staff meeting' }).click();
  const intro = page.locator('#meetingIntro');
  assert.match(await intro.textContent(), /don’t have a project group yet/);
  await intro.locator('[data-action=create]').click();
  const picker = page.locator('#scheduleProjectPicker');
  for (const box of await picker.locator('[name=project]').all())
    await box.setChecked((await box.locator('..').textContent()) === 'E2E Garden');
  // The group name is required here; without one the picker stays open.
  await picker.locator('[type=submit]').click();
  assert.ok(await picker.isVisible());
  await picker.locator('[name=groupName]').fill('Garden crew');
  await picker.locator('[type=submit]').click();
  const meeting = page.locator('#staffMeeting');
  const ready = () => page.waitForFunction(() => document.querySelector('#staffMeeting [data-action=review]')?.disabled === false);
  await ready();
  assert.equal(await page.inputValue('#workspaceView'), 'gantt');
  assert.equal(await meeting.locator('select option:checked').textContent(), 'Garden crew');
  const openMeeting = async () => {
    await page.click('#meetingOpen');
    await ready();
  };
  assert.match(await meeting.locator('article').textContent(), /This is your first review/);
  await meeting.locator('[data-action=review]').click();
  await assert.doesNotReject(meeting.getByText('Review saved to your account.').waitFor());
  assert.match(await meeting.locator('article').textContent(), /No task changes since your review/);
  await meeting.locator('[data-action=close]').click();

  await addTask(page, 'E2E Garden', 'Spread mulch', 200);
  await page.selectOption('#workspaceView', 'gantt');
  await openMeeting();
  assert.match(await meeting.locator('article').textContent(), /Spread mulch — Added to this group schedule\./);
  // Another account's group, or a stale review, is refused.
  const stale = await page.request.post(base + '/meeting.aspx', { headers: { 'X-Meridian': 'meeting' }, form: { owner: '', name: 'Garden crew', workspace: '00000000-0000-0000-0000-000000000000', snapshot: '[]', expected: '', groupRevision: '0000000000000000' } });
  assert.equal(stale.status(), 409);
  assert.equal((await page.request.get(base + '/meeting.aspx?owner=someone-else&name=Garden%20crew&workspace=00000000-0000-0000-0000-000000000000')).status(), 403);
  // The refused javascript: link above is expected; the browser logs that 400 to the console.
  assert.deepEqual(page.problems.filter(p => !p.includes('status of 400')), []);
  await page.context().close();
});

test('appearance: dark mode is chosen in the account menu, applies everywhere and survives a reload', async () => {
  const page = await open();
  await signIn(page, admin);
  await dismissTour(page);
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  const choose = async value => {
    await page.locator('.account-menu').evaluate(menu => { menu.open = true; });
    await page.selectOption('.account-menu select.theme-choice', value);
  };
  const surface = () => page.evaluate(() => getComputedStyle(document.querySelector('header')).backgroundColor);
  assert.equal(await theme(), 'light', 'light is the default');
  const light = await surface();
  await choose('dark');
  assert.equal(await theme(), 'dark');
  assert.notEqual(await surface(), light);
  // Applied before the page draws, on the workspace, the help page and the account pages.
  await page.reload();
  assert.equal(await theme(), 'dark');
  assert.equal(await page.inputValue('.account-menu select.theme-choice'), 'dark');
  for (const path of ['/help.html', '/account']) {
    await page.goto(base + path);
    assert.equal(await theme(), 'dark', path);
  }
  // Match system follows the browser's color-scheme preference.
  await page.goto(base + '/');
  await choose('system');
  // The browser reports the change asynchronously.
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await choose('light');
  assert.equal(await theme(), 'light');
  // The sign-in page reads the saved choice too (theme-init.js is served before sign-in).
  const anonymous = await browser.newPage();
  assert.equal((await anonymous.request.get(base + '/theme-init.js')).status(), 200);
  await anonymous.close();
  assert.deepEqual(page.problems, []);
  await page.context().close();
});

test('project colors show on Gantt bars, group rows and calendar entries in light and dark', async () => {
  const page = await open();
  await signIn(page, admin);
  await dismissTour(page);
  await selectProject(page, 'E2E Garden');
  await page.click('#pickProjectColor', { force: true });
  const dialog = page.locator('dialog[open]');
  await dialog.locator('input[type=color]').fill('#646f22');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await dialog.waitFor({ state: 'detached' });
  const olive = 'rgb(100, 111, 34)';
  // Views redraw after a switch, so wait for an attached element whose style settles on the expected value.
  const expectStyle = async (selector, prop, expected, what) => {
    const pattern = expected instanceof RegExp ? expected.source : '^' + expected.replace(/[()]/g, '\\$&') + '$';
    const found = await page.waitForFunction(([selector, prop, pattern]) => {
      const e = document.querySelector(selector);
      return e?.isConnected && new RegExp(pattern).test(getComputedStyle(e)[prop]);
    }, [selector, prop, pattern], { timeout: 5000 }).then(() => true, () => false);
    if (!found) {
      const actual = await page.locator(selector).first().evaluate((e, prop) => getComputedStyle(e)[prop], prop).catch(() => 'missing');
      assert.fail(what + ': ' + selector + ' ' + prop + ' is ' + actual);
    }
  };
  // A tint mixed from the project color, never the theme's plain or transparent fill.
  const tint = /^color\(srgb /;
  for (const theme of ['light', 'dark']) {
    await page.evaluate(t => { localStorage.setItem('workplan-theme', t); document.documentElement.dataset.theme = t; }, theme);
    await page.selectOption('#workspaceView', 'gantt');
    await page.selectOption('#scheduleScope', 'all');
    await expectStyle('#multiGantt .multi-bar:not(.milestone)', 'backgroundColor', tint, theme + ' Gantt bar');
    await expectStyle('#multiGantt .project-band td', 'backgroundColor', tint, theme + ' Gantt group row');
    await expectStyle('#multiGantt .project-group .project-heading', 'borderLeftColor', olive, theme + ' Gantt group stripe');
    await page.selectOption('#workspaceView', 'calendar');
    await expectStyle('.calGrid button.project-event', 'borderLeftColor', olive, theme + ' calendar stripe');
    await expectStyle('.calGrid button.project-event', 'backgroundColor', tint, theme + ' calendar entry');
  }
  await page.selectOption('#scheduleScope', 'selected');
  // Planner Schedule: the entry's stripe is its project's color.
  await page.goto(base + '/?planner#planner');
  await page.locator('.board-rail button', { hasText: 'Schedule' }).first().click();
  const entry = page.locator('#countyBoard .calendar-entry').first();
  await entry.waitFor();
  assert.ok(await entry.evaluate(e => {
    const probe = document.createElement('i');
    probe.style.color = getComputedStyle(e).getPropertyValue('--project-color');
    document.body.append(probe);
    const same = getComputedStyle(probe).color === getComputedStyle(e).borderLeftColor;
    probe.remove();
    return same;
  }), 'the Planner calendar entry keeps its project color');
  await page.evaluate(() => localStorage.setItem('workplan-theme', 'light'));
  assert.deepEqual(page.problems, []);
  await page.context().close();
});

test('logout asks for confirmation and ends the session', async () => {
  const page = await open();
  await signIn(page, admin);
  let prompt = '';
  page.removeAllListeners('dialog');
  page.on('dialog', d => { prompt = d.message(); d.accept(); });
  await page.click('.account-menu summary');
  await page.click('.account-menu form button');
  await page.waitForURL(/\/login$/);
  assert.match(prompt, /Leave this workspace\?/);
  // The old session cookie no longer works: data requests are refused and pages redirect to sign-in.
  assert.equal((await page.request.get(base + '/data.aspx')).status(), 401);
  const workspace = await page.request.get(base + '/', { maxRedirects: 0 });
  assert.equal(workspace.status(), 302);
  assert.equal(workspace.headers()['location'], '/login');
  await page.context().close();
});
