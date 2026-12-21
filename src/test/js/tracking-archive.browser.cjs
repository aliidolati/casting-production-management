const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

// Real DOM/styles and API wrappers, synthetic HTTP responses; no application/database startup.
(async () => {
    const root = path.resolve(__dirname, '../../main/resources/static');
    const output = path.resolve(__dirname, '../../../target/tracking-archive-browser');
    fs.mkdirSync(output, { recursive: true });
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '')
        .replace(/<link\b[^>]*>/g, '');
    const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BIN });
    const requests = [];
    const mutations = [];
    const highlights = new Map();
    const highlightWrites = [];
    let rejectHighlight = false;
    let processDate = '2026-03-21';
    let activeStage = 'CASTING';
    let includeSecondActivePiece = false;
    const errors = [];
    try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
        page.on('pageerror', error => errors.push(error.message));
        await page.route('https://tracking.test/**', async route => {
            const url = new URL(route.request().url());
            if (!url.pathname.startsWith('/api/')) return route.fulfill({ contentType: 'text/html', body: html });
            if (route.request().method() !== 'GET') {
                const body = route.request().postDataJSON();
                if (url.pathname === '/api/pieces/tracking/highlights' && route.request().method() === 'PUT') {
                    highlightWrites.push(body);
                    if (rejectHighlight) return route.fulfill({ status: 400, json: { message: 'خطای آزمایشی' } });
                    for (const piece of body.pieces) {
                        if (body.highlighted) highlights.set(piece.id, piece.currentStage);
                        else highlights.delete(piece.id);
                    }
                    return route.fulfill({ status: 204 });
                }
                mutations.push({ path: url.pathname, body });
                if (url.pathname.endsWith('/process-date')) processDate = body.processDate;
                return route.fulfill({ json: body });
            }
            requests.push(url);
            const archived = url.searchParams.get('includeArchived') === 'true';
            const items = [{ id: 'active', pieceNumber: 9, pieceName: 'قطعه آزمایشی', projectCode: 'SYNTHETIC', currentStage: activeStage, processDate }];
            if (includeSecondActivePiece) items.push({ id: 'second', pieceNumber: 10, pieceName: 'قطعه دوم', projectCode: 'SYNTHETIC', currentStage: 'CASTING' });
            if (archived) items.push({ id: 'archived', pieceNumber: 19, pieceName: 'قطعه بایگانی', projectCode: 'SYNTHETIC', currentStage: 'SCRAPPED', archivedAt: '2026-01-01T00:00:00' });
            const subStage = url.searchParams.get('radiographySubStage');
            if (url.searchParams.get('stage') === 'RADIOGRAPHY') {
                items.length = 0;
                items.push({
                    id: 'radiography', pieceNumber: 20, pieceName: 'قطعه آزمایشی', projectCode: 'SYNTHETIC',
                    currentStage: 'RADIOGRAPHY', radiographySubStage: subStage || 'SHOT',
                });
            }
            const hours = { SHOT: 2.5, INTERPRETATION: 0 }[subStage];
            const body = url.pathname.endsWith('/summary')
                ? { totalCount: items.length, inProgressCount: 1, stageCounts: { CASTING: 1, SCRAPPED: archived ? 1 : 0 } }
                : { items, totalElements: items.length, page: 0, size: 50, totalPages: 1, radiographyBacklogHours: hours };
            if (body.items) body.highlightedPieceIds = items
                .filter(p => highlights.get(p.id) === p.currentStage).map(p => p.id);
            await route.fulfill({ json: body });
        });
        await page.goto('https://tracking.test/');
        for (const css of ['tokens.css', 'style.css']) await page.addStyleTag({ path: path.join(root, 'css', css) });
        for (const js of ['jalali.js', 'persian-datepicker.js', 'api.js', 'app.js', 'auth.js', 'radiography.js', 'heat-treatment.js', 'rough-machining.js', 'tracking.js']) {
            await page.addScriptTag({ path: path.join(root, 'js', js) });
        }
        await page.evaluate(async () => {
            AuthState.user = { role: 'MANAGER', permissions: [] };
            document.getElementById('login-screen').style.display = 'none';
            document.getElementById('app-shell').classList.remove('hidden');
            document.getElementById('app-shell').style.display = 'block';
            document.querySelectorAll('.content-section').forEach(el => el.classList.remove('active'));
            document.getElementById('tracking-section').classList.add('active');
            setupTrackingArchiveListener(); setupBulkActionsListeners(); setupSearchListeners();
            setupAdvancedFilterListeners();
            await loadTracking();
        });
        const checkbox = page.getByRole('checkbox', { name: 'جست و جوی پیشرفته', exact: true });
        await checkbox.waitFor({ state: 'visible' });
        assert.equal(await checkbox.isChecked(), false);
        assert.equal(await page.locator('#tracking-table-body tr[data-piece-id]').count(), 1);
        await page.locator('#select-all-checkbox').check();
        await checkbox.focus();
        await page.keyboard.press('Space');
        await page.locator('tr.archived-piece-row').waitFor();
        assert.equal(await page.locator('#tracking-table-body tr[data-piece-id]').count(), 2);
        assert.equal(await page.locator('.archived-piece-row input[type=checkbox]').isDisabled(), true);
        assert.equal(await page.locator('.archived-piece-row .process-date-input').count(), 0);
        assert.equal(await page.evaluate(() => TrackingState.selectedPieceIds.size), 0);
        assert.match(await page.locator('#tracking-metrics').innerText(), /با احتساب بایگانی/);
        await page.locator('#select-all-checkbox').check();
        assert.deepEqual(await page.evaluate(() => [...TrackingState.selectedPieceIds]), ['active']);
        for (const width of [1440, 390]) {
            await page.setViewportSize({ width, height: 1000 });
            await checkbox.scrollIntoViewIfNeeded();
            const bounds = await checkbox.boundingBox();
            assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width);
            assert.equal(await page.locator('.tracking-list-header').evaluate(el => el.scrollWidth <= el.clientWidth), true);
            await page.screenshot({ path: path.join(output, `tracking-${width}.png`), fullPage: true });
        }
        await checkbox.uncheck();
        await page.waitForFunction(() => document.querySelector('#tracking-table-body tr[data-piece-id=active]')
            && !document.querySelector('.archived-piece-row'));
        assert.equal(await page.locator('#tracking-table-body tr[data-piece-id]').count(), 1);
        assert.match(await page.locator('#tracking-metrics').innerText(), /بدون بایگانی/);
        for (const suffix of ['/tracking', '/tracking/summary']) {
            const matching = requests.filter(url => url.pathname.endsWith(suffix));
            assert.deepEqual(matching.map(url => url.searchParams.get('includeArchived')), ['false', 'true', 'false']);
        }
        const filters = page.locator('#tracking-section .advanced-filters');
        const backlog = filters.locator('#filter-radiography-substage + #tracking-radiography-backlog');
        const subStage = page.locator('#filter-radiography-substage');
        await page.locator('.stage-card[data-filter=RADIOGRAPHY]').click();
        assert.equal(await backlog.isVisible(), false);
        await subStage.selectOption('SHOT');
        await backlog.waitFor();
        assert.equal(await backlog.innerText(), 'انباشتگی شوت · ۲٫۵ ساعت');
        for (const width of [1440, 390]) {
            await page.setViewportSize({ width, height: 1000 });
            const bounds = await backlog.boundingBox();
            assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width);
            assert.equal(await filters.evaluate(el => el.scrollWidth <= el.clientWidth), true);
            await filters.screenshot({ path: path.join(output, `tracking-rt-filters-${width}.png`) });
        }
        await subStage.selectOption('INTERPRETATION');
        await page.getByText('انباشتگی تفسیر · ۰ ساعت', { exact: true }).waitFor();
        await subStage.selectOption('VT');
        await page.locator('tr[data-piece-id=radiography]').waitFor();
        assert.equal(await backlog.isVisible(), false);
        await subStage.selectOption('SHOT');
        await page.getByText('انباشتگی شوت · ۲٫۵ ساعت', { exact: true }).waitFor();
        await page.locator('.stage-card[data-filter=all]').click();
        const row = page.locator('tr[data-piece-id=active]');
        const input = row.locator('.process-date-input');
        const trigger = row.getByRole('button', { name: 'باز کردن تقویم' });
        const popup = page.locator('.jalali-datepicker-popup.open');
        assert.equal(await page.locator('#tracking-search-input').count(), 0);
        assert.equal(await page.locator('#tracking-filter-piece-number').isVisible(), true);
        await input.click();
        assert.equal(await popup.count(), 0);
        assert.equal(await input.inputValue(), '1405/01/01');
        await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
        await input.press('Control+a');
        await input.press('Control+c');
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '1405/01/01');
        await page.evaluate(() => navigator.clipboard.writeText('۱۴۰۵/۰۱/۰۲'));
        await input.press('Control+v');
        await page.waitForFunction(() => document.querySelector('.process-date-input').value === '۱۴۰۵/۰۱/۰۲');
        const savingRow = page.waitForResponse('**/pieces/active/process-date');
        await input.press('Enter');
        await savingRow;
        assert.equal(await input.inputValue(), '1405/01/02');
        assert.deepEqual(mutations[0], { path: '/api/pieces/active/process-date', body: { processDate: '2026-03-22' } });

        await input.fill('1404/12/30');
        await input.press('Tab');
        assert.equal(await input.getAttribute('aria-invalid'), 'true');
        assert.equal(mutations.length, 1);
        await trigger.click();
        await popup.waitFor();
        const fieldBounds = await input.boundingBox();
        const triggerBounds = await trigger.boundingBox();
        assert.ok(triggerBounds.x >= fieldBounds.x && triggerBounds.x - fieldBounds.x < 8);
        const clearingRow = page.waitForResponse('**/pieces/active/process-date');
        await popup.locator('[data-action=clear]').click();
        await clearingRow;
        assert.deepEqual(mutations[1].body, { processDate: null });
        await input.fill('1405/01/03');
        await input.press('Tab');
        await page.waitForFunction(() => !document.querySelector('.process-date-input').disabled);
        assert.deepEqual(mutations[2].body, { processDate: '2026-03-23' });

        await page.evaluate(() => {
            openPieceProfile = () => {};
            openStageProcessDateEditor({ id: 'active' }, {
                dataset: { stage: 'RADIOGRAPHY', kind: 'RADIOGRAPHY', sub: 'SHOT', processDate: '2026-03-21' },
            });
        });
        const historyInput = page.locator('#stage-process-date');
        await historyInput.fill('١٤٠٥/٠١/٠٤');
        await page.locator('#btn-save-stage-date').click();
        await historyInput.waitFor({ state: 'detached' });
        assert.deepEqual(mutations[3], {
            path: '/api/pieces/active/sub-stage-process-dates',
            body: { kind: 'RADIOGRAPHY', subStage: 'SHOT', processDate: '2026-03-24' },
        });

        await page.evaluate(() => advancePieceFromProfile(
            { id: 'active', forwardMove: { processDateRequired: true } },
            document.getElementById('modal-close')
        ));
        const advance = page.locator('#btn-confirm-advance-date');
        await page.locator('#advance-process-date').fill('۱۴۰۵/۰۷/۳۱');
        await advance.click();
        assert.equal(await page.locator('#advance-process-date-error').isVisible(), true);
        await page.locator('#advance-process-date').fill('۱۴۰۵/۰۱/۰۵');
        const advancing = page.waitForResponse('**/pieces/active/advance');
        await advance.click();
        await advancing;
        assert.deepEqual(mutations[4], { path: '/api/pieces/active/advance', body: { processDate: '2026-03-25' } });

        includeSecondActivePiece = true;
        await page.evaluate(async () => {
            AuthState.user = { role: 'OPERATOR', permissions: [] };
            window.profileOpens = 0;
            openPieceProfile = () => { window.profileOpens++; };
            await loadTracking();
        });
        const requestCount = requests.length;
        const secondRow = page.locator('tr[data-piece-id=second]');
        const bookmark = row.getByRole('button', { name: 'هایلایت قطعه 9' });
        const secondBookmark = secondRow.getByRole('button', { name: 'هایلایت قطعه 10' });
        const applyHighlights = page.getByRole('button', { name: 'هایلایت قطعات', exact: true });
        const removeHighlights = page.getByRole('button', { name: 'برداشتن هایلایت', exact: true });
        const highlightedOnly = page.getByRole('checkbox', { name: 'فقط هایلایت‌شده‌ها' });

        const waitForSave = () => page.waitForFunction(() => !TrackingState.highlightWrite);
        rejectHighlight = true;
        await bookmark.click();
        await waitForSave();
        assert.equal(await bookmark.getAttribute('aria-pressed'), 'false');
        assert.equal(await page.locator('#toast').innerText(), 'خطای آزمایشی');
        rejectHighlight = false;
        await bookmark.press('Space');
        await waitForSave();
        assert.deepEqual(highlightWrites.at(-1), { highlighted: true, pieces: [{ id: 'active', currentStage: 'CASTING' }] });
        assert.equal(await bookmark.getAttribute('aria-pressed'), 'true');
        assert.equal(await bookmark.evaluate(el => el === document.activeElement), true);
        assert.equal(await row.evaluate(el => el.classList.contains('tracking-highlighted-row')), true);
        assert.equal(await page.evaluate(() => window.profileOpens), 0);
        await page.locator('#select-all-checkbox').check();
        assert.equal(await applyHighlights.isEnabled(), true);
        assert.equal(await removeHighlights.isEnabled(), true);
        assert.equal(await page.locator('#bulk-stage-group').isVisible(), false);
        await removeHighlights.click();
        await waitForSave();
        assert.equal(await bookmark.getAttribute('aria-pressed'), 'false');
        assert.equal(await secondBookmark.getAttribute('aria-pressed'), 'false');
        await applyHighlights.click();
        await waitForSave();
        assert.deepEqual(highlightWrites.at(-1), { highlighted: true, pieces: [
            { id: 'active', currentStage: 'CASTING' }, { id: 'second', currentStage: 'CASTING' },
        ] });
        assert.equal(await bookmark.getAttribute('aria-pressed'), 'true');
        assert.equal(await secondBookmark.getAttribute('aria-pressed'), 'true');

        await highlightedOnly.check();
        await secondBookmark.click();
        await waitForSave();
        assert.equal(await secondRow.isVisible(), false);
        assert.equal(await row.isVisible(), true);
        assert.deepEqual(await page.evaluate(() => [...TrackingState.selectedPieceIds]), ['active']);
        await removeHighlights.click();
        await waitForSave();
        assert.equal(await row.isVisible(), false);
        await page.getByText('در این صفحه قطعهٔ هایلایت‌شده‌ای وجود ندارد').waitFor();
        assert.equal(await page.locator('#select-all-checkbox').isDisabled(), true);
        await highlightedOnly.uncheck();
        assert.equal(await secondRow.isVisible(), true);
        assert.equal(requests.length, requestCount);
        assert.equal(mutations.length, 5);

        await bookmark.click();
        await waitForSave();
        // Refresh immediately, before the outstanding server write returns.
        await page.evaluate(async () => {
            document.querySelector('tr[data-piece-id=second] .tracking-highlight-button').click();
            await loadTracking();
        });
        assert.equal(await secondBookmark.getAttribute('aria-pressed'), 'true');
        activeStage = 'RADIOGRAPHY';
        await page.evaluate(() => loadTracking());
        assert.equal(await bookmark.getAttribute('aria-pressed'), 'false');
        assert.equal(await secondBookmark.getAttribute('aria-pressed'), 'true');
        await highlightedOnly.check();
        await page.evaluate(async () => {
            showSection('projects-section');
            showSection('tracking-section');
            await loadTracking();
        });
        assert.equal(await highlightedOnly.isChecked(), false);
        assert.equal(await secondBookmark.getAttribute('aria-pressed'), 'true');
        highlights.clear(); // Removed on another device
        await page.evaluate(() => loadTracking());
        assert.equal(await secondBookmark.getAttribute('aria-pressed'), 'false');

        // Exercise the new workspace against synthetic data, without starting Spring or a database.
        await page.setViewportSize({width: 1440, height: 1000});
        await page.evaluate(() => { AuthState.user = { role: 'MANAGER', permissions: [] }; });
        for (const css of ['dashboard-experience.css', 'foundry-workspace.css']) {
            await page.addStyleTag({ path: path.join(root, 'css', css) });
        }
        for (const js of ['theme-definitions', 'theme-manager', 'production-flow', 'piece-workspace',
            'workspace-layout', 'tensile', 'notes', 'welding-station', 'heat-treatment-log', 'welding-map',
            'scrap', 'melt-passport']) {
            await page.addScriptTag({ path: path.join(root, 'js', js + '.js') });
        }
        await page.locator('#workspace-toggle').click();
        assert.equal(await page.locator('#workspace-toggle').getAttribute('aria-expanded'), 'false');
        await page.evaluate(() => {
            showSection('dashboard-section');
            document.getElementById('dashboard-tab-overview').hidden = true;
            const alerts = document.getElementById('dashboard-tab-alerts');
            alerts.hidden = false;
            alerts.classList.add('active');
        });
        assert.equal(await page.locator('#dashboard-alerts-grid .alert-widget:visible').count(), 6);
        assert.equal(await page.locator('#dashboard-alerts-grid .alert-widget-header svg:visible').count(), 6);
        await page.evaluate(() => {
            TensileTestAPI.getByPiece = async () => [{testIndex: 1, status: 'PENDING_REVIEW', samples: [{sampleIndex: 1, uts: 355}]}];
            PieceLimitsAPI.read = async () => ({ version: 1, base: { uts: 300 }, overrides: {uts: 350}, effective: { uts: 350 } });
            SpectrometryAPI.history = async () => ({items: [
                {pieceId: 'other', testDate: '2026-03-20', al: '98.92'},
                {pieceId: 'sample', testDate: '2026-03-21', al: '98.01'}
            ], totalPages: 1});
            loadPieceMeltPassports = () => {};
            renderPieceProfileModal({ id: 'sample', pieceName: 'نمونه', pieceNumber: 8, projectCode: 'TEST',
                currentStage: 'RADIOGRAPHY', radiographySubStage: 'SHOT' }, [], [], [
                {content: 'نمونه یادداشت', createdAt: '2026-03-21T11:00:00'}
            ]);
        });
        const rail = page.locator('.piece-columns .flow-rail');
        assert.equal(await rail.locator('.flow-step[data-sub]:not([data-sub=""]):visible').count(), 10);
        assert.equal(await rail.locator('.flow-group .piece-flow-icon:visible').count(), 3);
        assert.equal(await page.locator('.piece-shortcuts button:visible').count(), 6);
        assert.equal(await page.locator('#piece-chemistry tbody tr').count(), 1);
        assert.match(await page.locator('#piece-chemistry tbody').innerText(), /98[.]01/);
        assert.ok(await page.locator('#notes-list .note-content').isVisible());
        assert.ok(await page.locator('.piece-welding h3').isVisible());
        assert.ok(await page.locator('.piece-minima .is-specific').isVisible());
        const themes = await page.evaluate(() => ThemeManager.list().map(t => t.id));
        assert.ok(themes.length > 0);
        for (const theme of themes) {
            await page.evaluate(id => ThemeManager.apply(id, {persist: false}), theme);
            assert.ok(await rail.locator('[aria-current=step]').isVisible(), theme);
            assert.equal(await rail.evaluate(el => getComputedStyle(el).flexDirection), 'column', theme);
        }
        await page.locator('[data-limits]').click();
        assert.match(await page.locator('[data-impact]').innerText(), /در محدوده/);
        await page.locator('#limit-uts').fill('۳۶۰');
        assert.equal(await page.locator('[data-output=uts]').innerText(), '۳۶۰');
        assert.match(await page.locator('[data-impact]').innerText(), /زیر حد مجاز UTS/);
        await page.locator('#piece-limit-form [data-cancel]').click();
        await page.setViewportSize({width: 390, height: 844});
        assert.ok(await page.locator('.piece-workspace').evaluate(el => el.scrollWidth <= el.clientWidth + 2));
        assert.equal(await page.locator('.flow-step[data-sub="VT"]:visible').count(), 1);
        assert.equal(mutations.length, 5);
        assert.deepEqual(errors, []);
        console.log('Tracking browser smoke passed, including server-backed highlights, archive filtering, radiography backlog and editable process dates.');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
