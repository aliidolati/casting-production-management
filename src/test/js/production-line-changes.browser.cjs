const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '../../main/resources/static');
const origin = 'http://production-changes.test';
const first = { id: 'project-one', code: '501', name: 'پروژه نمونه اول', pieceCount: 2, createdAt: '2026-11-20' };
const second = { id: 'project-two', code: '502', name: 'پروژه نمونه دوم', pieceCount: 1, createdAt: '2026-11-20' };
const piece = { id: 'piece-one', pieceNumber: 24, definitionRow: 1, pieceName: 'پوسته نمونه' };
const user = { id: 'responsible-one', name: 'مسئول نمونه', username: 'test-user' };
const original = {
    ...piece, id: 'change-one', pieceId: piece.id, version: 0, description: 'اصلاح راهگاه <متن>',
    startDate: '2026-11-22', endDate: null, responsibleId: user.id, responsibleName: user.name,
};

(async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
    try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 750 } });
        const errors = [];
        const requests = [];
        let changes = [original], review;
        const observation = n => ({
            number: n, id: 'p-' + n, date: '2026-11-' + n, stage: 'READY', batches: ['HT-1'], melt: 'M-2',
            inspections: n === 26 ? [] : [{ reportId: 'r', lineId: 'line', course: 'A', reshoots: 0,
                defects: n < 24 ? ['G.P.R'] : [] }],
            welds: 0, repeats: 0, aging: 0, daysToReady: 11,
            test: { status: 'APPROVED', uts: 600 + n, el: 11, ys: 430, hb: null }
        });
        page.on('pageerror', error => errors.push(error.message));

        await page.route(`${origin}/**`, async route => {
            const request = route.request();
            const { pathname } = new URL(request.url());
            if (!pathname.startsWith('/api/')) {
                return route.fulfill({ path: path.join(root, pathname === '/' ? 'index.html' : pathname) });
            }
            if (pathname === '/api/projects') return route.fulfill({ json: [first, second] });
            const base = '/api/projects/project-one/production-line-changes';
            if (pathname === '/api/change-effectiveness') {
                return route.fulfill({ json: { items: [{ projectId: first.id, projectCode: first.code, change: changes[0] }] } });
            }
            if (pathname.endsWith('/effectiveness')) {
                if (request.method() === 'PUT') {
                    review = { ...request.postDataJSON(), author: 'مدیر', date: '2026-11-29' };
                    return route.fulfill({ json: review });
                }
                return route.fulfill({ json: { change: changes[0], snapshot: 's', projectCode: first.code,
                    standard: !new URL(request.url()).searchParams.has('count'), missingDates: 0, excluded: 0,
                    overlaps: [{ start: original.startDate, description: '<نمونه>' }],
                    before: [20,21,22,23].map(observation), after: [24,25,26].map(observation), review } });
            }
            if (pathname === base + '/options') {
                return route.fulfill({ json: { pieces: [piece], responsibles: [user] } });
            }
            if (request.method() === 'PUT' && pathname.startsWith(base + '/')) {
                const update = request.postDataJSON();
                requests.push(update);
                changes = changes.map(row => row.id === pathname.split('/').at(-1) ? { ...row, ...update.change, version: 1 } : row);
                return route.fulfill({ json: changes.find(row => row.id === pathname.split('/').at(-1)) });
            }
            if (request.method() === 'POST' && pathname === base) {
                const input = request.postDataJSON();
                requests.push(input);
                const saved = { ...original, ...input, id: 'change-two' };
                changes = [saved, ...changes];
                return route.fulfill({ status: 201, json: saved });
            }
            if (pathname.endsWith('/production-line-changes')) {
                const items = pathname === base ? changes : [];
                return route.fulfill({ json: { items, page: 0, size: 25, totalPages: items.length ? 1 : 0 } });
            }
            return route.fulfill({ json: [] });
        });

        await page.goto(origin);
        const enterProjects = role => page.evaluate(async currentRole => {
            AuthState.user = { username: 'test-user', role: currentRole, permissions: [] };
            showApp();
            setActiveNavButton('projects');
            showSection('projects-section');
            await loadProjects();
        }, role);
        await enterProjects('OPERATOR');

        const firstTrigger = page.getByRole('button', { name: 'تغییرات خط تولید پروژه 501' });
        const secondTrigger = page.getByRole('button', { name: 'تغییرات خط تولید پروژه 502' });
        const panel = page.locator('#production-line-panel');
        await firstTrigger.locator('svg').click();
        await panel.getByText(original.description, { exact: true }).waitFor();
        assert.equal(await firstTrigger.getAttribute('aria-expanded'), 'true');
        assert.equal(await panel.getByRole('button', { name: 'ثبت تغییر' }).count(), 0);
        assert.equal(await panel.getByRole('button', { name: 'ویرایش تغییر قطعه ۲۴' }).count(), 0);

        assert.equal(await panel.locator('[data-analyze]').count(), 0);
        await secondTrigger.click();
        await panel.getByText('هنوز تغییری برای این پروژه ثبت نشده است.').waitFor();
        assert.equal(await firstTrigger.getAttribute('aria-expanded'), 'false');
        await panel.getByRole('button', { name: 'بستن تغییرات خط تولید' }).click();
        assert.equal(await secondTrigger.evaluate(button => button === document.activeElement), true);

        await enterProjects('MANAGER');
        await firstTrigger.click();
        await panel.getByText(original.description, { exact: true }).waitFor();
        await panel.getByRole('button', { name: 'ویرایش تغییر قطعه ۲۴' }).click();
        const dialog = page.locator('#modal-box');
        await dialog.getByLabel('تاریخ پایان').fill('۱۴۰۵/۰۸/۲۹');
        await dialog.getByRole('button', { name: 'ذخیره', exact: true }).click();
        await dialog.getByText('تاریخ پایان نمی‌تواند قبل از تاریخ شروع باشد.').waitFor();
        assert.equal(requests.length, 0);
        await dialog.getByLabel('تاریخ پایان').fill('۱۴۰۵/۰۹/۰۳');
        assert.equal(await dialog.getByLabel('تاریخ شروع').inputValue(), '1405/09/01');
        await dialog.getByRole('button', { name: 'ذخیره', exact: true }).click();
        await panel.getByText('۱۴۰۵/۰۹/۰۳', { exact: true }).waitFor();
        assert.equal(requests[0].version, 0);
        assert.equal(requests[0].change.endDate, '2026-11-24');

        await panel.getByRole('button', { name: 'ثبت تغییر' }).click();
        await dialog.getByLabel('شماره قطعه').selectOption(piece.id);
        await dialog.getByLabel('تغییر اعمال شده').fill('تغییر زمان خنک‌کاری');
        await dialog.getByLabel('تاریخ شروع').fill('۱۴۰۵/۰۹/۰۴');
        await dialog.getByLabel('مسئول').selectOption(user.id);
        await dialog.getByRole('button', { name: 'ذخیره', exact: true }).click();
        await panel.getByText('تغییر زمان خنک‌کاری', { exact: true }).waitFor();
        assert.deepEqual(requests[1], {
            pieceId: piece.id, description: 'تغییر زمان خنک‌کاری',
            startDate: '2026-11-25', endDate: null, responsibleId: user.id,
        });

        await panel.locator('.production-line-edit').first().click();
        await dialog.locator('[name=evaluate]').check();
        await dialog.locator('[name=kind]').selectOption('HEAT');
        assert.equal(await dialog.locator('[name=basis]').inputValue(), 'SECOND');
        await dialog.locator('[name=kind]').selectOption('FEEDER');
        await dialog.locator('[name=goal]').fill('کاهش عیوب گازی');
        await dialog.locator('[name=sample]').fill('2');
        await dialog.locator('[name=defect]').fill('G.P.R');
        await dialog.getByRole('button', { name: 'ذخیره', exact: true }).click();
        await panel.locator('[data-analyze]').first().waitFor();
        assert.equal(requests[2].change.plan.metric, 'RT');
        await panel.locator('[data-analyze]').first().click();
        const report = page.locator('#ef-report');
        await report.getByText('هدف عددی محقق شده').waitFor();
        assert.match(await report.locator('.ef-caution').innerText(), /<نمونه>/);
        const stats = await page.evaluate(data => ChangeEffectiveness.summarize(data),
            { change: changes[0], before:[observation(21)], after:[observation(24),observation(26)] });
        assert.equal(stats[0].b.n, 1);
        assert.equal(stats[0].relative, -100);
        assert.equal(stats.find(m => m.key === 'hb').a.value, null);
        assert.equal(stats.find(m => m.key === 'utsSd').a.value, null);
        await report.locator('[data-metric="0"][data-side="a"]').click();
        assert.equal(await page.locator('#nested-modal-body .ef-item').count(), 4);
        await page.locator('#nested-modal-close').click();
        await report.locator('[name=mode]').selectOption('count');
        await report.locator('[data-filter] button').first().click();
        await report.getByText('مقایسه آزمایشی').waitFor();
        assert.equal(await report.locator('[data-review]').count(), 0);
        await report.locator('[data-back]').click();
        await page.locator('.ef-record').click();
        await report.locator('[name=decision]').selectOption('CONTINUE');
        await report.locator('[name=note]').fill('نمونه بیشتر لازم است');
        await report.locator('[data-review] button').click();
        await report.getByText('نمونه بیشتر لازم است', {exact:true}).waitFor();
        assert.equal(review.snapshot, 's');
        await page.setViewportSize({ width: 390, height: 844 });
        assert.equal(await report.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
        await page.locator('#modal-close').click();
        const inPanel = await panel.locator('.production-line-history-scroll')
            .evaluate(node => node.scrollWidth > node.clientWidth && node.getBoundingClientRect().left >= 0);
        assert.equal(inPanel, true);
        assert.deepEqual(errors, []);
        console.log('Project change history: scoped panel, viewer access, Jalali create/edit and mobile scrolling passed.');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
