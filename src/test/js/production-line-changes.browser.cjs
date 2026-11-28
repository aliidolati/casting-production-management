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
        let changes = [original];
        page.on('pageerror', error => errors.push(error.message));

        await page.route(`${origin}/**`, async route => {
            const request = route.request();
            const { pathname } = new URL(request.url());
            if (!pathname.startsWith('/api/')) {
                return route.fulfill({ path: path.join(root, pathname === '/' ? 'index.html' : pathname) });
            }
            if (pathname === '/api/projects') return route.fulfill({ json: [first, second] });
            const base = '/api/projects/project-one/production-line-changes';
            if (pathname === base + '/options') {
                return route.fulfill({ json: { pieces: [piece], responsibles: [user] } });
            }
            if (request.method() === 'PUT' && pathname === base + '/' + original.id) {
                const update = request.postDataJSON();
                requests.push(update);
                changes = changes.map(row => row.id === original.id ? { ...row, ...update.change, version: 1 } : row);
                return route.fulfill({ json: changes.find(row => row.id === original.id) });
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

        await page.setViewportSize({ width: 390, height: 844 });
        const inPanel = await panel.locator('.production-line-history-scroll')
            .evaluate(node => node.scrollWidth > node.clientWidth && node.getBoundingClientRect().left >= 0);
        assert.equal(inPanel, true);
        assert.deepEqual(errors, []);
        console.log('Project change history: scoped panel, viewer access, Jalali create/edit and mobile scrolling passed.');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
