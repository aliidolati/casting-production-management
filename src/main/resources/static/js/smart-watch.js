const WATCH_ICONS = {
    eye: '<path d="M2 12s3.7-6.5 10-6.5S22 12 22 12s-3.7 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.7"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
    check: '<circle cx="12" cy="12" r="8.5"/><path d="m8 12 2.5 2.5L16 9"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>',
    box: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9Zm0 9 8-4.5M12 12v9m0-9L4 7.5"/>',
    plus: '<path d="M12 4v16M4 12h16"/>',
    sliders: '<path d="M4 6h4m4 0h8M4 12h10m4 0h2M4 18h3m4 0h9M8 4v4m6 2v4m-7 2v4"/>',
    branch: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="6" r="2"/><path d="M6 7v10M18 8c0 6-12 2-12 9"/>',
    history: '<path d="M3 11a9 9 0 1 1 2.4 7M3 5v6h6m3-4v5l3 2"/>',
    edit: '<path d="m14 5 5 5M4 20l5-1 11-11a1.6 1.6 0 0 0 0-2l-2-2a1.6 1.6 0 0 0-2 0L5 15Z"/>',
    pause: '<path d="M9 5v14m6-14v14"/>',
    play: '<path d="m8 5 11 7-11 7Z"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13M10 10v6m4-6v6"/>',
};
const WATCH_OPERATORS = { GT: "بزرگ‌تر از", LT: "کوچک‌تر از", EQ: "مساوی", GTE: "بزرگ‌تر یا مساوی",
    LTE: "کوچک‌تر یا مساوی", NE: "نامساوی", BETWEEN: "بین دو مقدار" };
const WATCH_STATUS = { ACTIVE: "فعال", PAUSED: "متوقف‌شده", COMPLETED: "خاتمه‌یافته", EXPIRED: "منقضی‌شده" };
const WATCH_REPEAT = { ONCE: "فقط یک بار", REARM: "با تحقق مجدد شرط", EACH_EVENT: "با هر رخداد سازگار" };
const WATCH_SCOPE = { INDEPENDENT: "هر قطعه به‌صورت مستقل", ANY: "حداقل یکی از قطعات",
    ALL: "همه قطعات", AT_LEAST: "تعداد مشخصی از قطعات" };
const WATCH_PRIORITY = { LOW: "کم", NORMAL: "عادی", HIGH: "بالا" };
const SmartWatchUI = { catalog: [], account: null, request: 0, filter: {}, page: 0 };

function watchIcon(name) {
    return `<svg class="smart-watch-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${WATCH_ICONS[name]}</svg>`;
}

function watchButton(label, glyph, action, extra = "") {
    return `<button type="button" class="btn btn-secondary btn-sm smart-watch-button ${extra}" data-watch-action="${action}"
        title="${escapeHtml(label)}">${watchIcon(glyph)}<span>${escapeHtml(label)}</span></button>`;
}

function watchEye(count = 0, inline = false) {
    const title = count ? `مدیریت پایش هوشمند، ${formatFaNumber(count)} پایش فعال` : "ایجاد پایش هوشمند";
    return `<button type="button" class="smart-watch-eye ${count ? "is-watched" : ""} ${inline ? "is-inline" : ""}"
        aria-label="${escapeHtml(title)}" title="${escapeHtml(title)}">${watchIcon("eye")}${count && !inline
        ? `<span aria-hidden="true">${formatFaNumber(count)}</span>` : ""}</button>`;
}

function watchSkeleton() {
    return '<div class="smart-watch-skeleton" role="status" aria-label="در حال بارگذاری"><i></i><i></i><i></i></div>';
}

function watchOption(value, label, selected) {
    return `<option value="${escapeHtml(String(value))}" ${String(value) === String(selected) ? "selected" : ""}>${escapeHtml(String(label))}</option>`;
}

function watchOptions(entries, selected) {
    return Object.entries(entries).map(([v, label]) => watchOption(v, label, selected)).join("");
}

function watchField(label, content) {
    return `<label class="smart-watch-field"><span>${label}</span>${content}</label>`;
}

function watchLocationLabel(value) {
    if (!value) return "";
    const [stage, sub] = value.split(".");
    const labels = { RADIOGRAPHY: RADIOGRAPHY_SUBSTAGE_LABELS, HEAT_TREATMENT: HEAT_TREATMENT_SUBSTAGE_LABELS,
        ROUGH_MACHINING: ROUGH_MACHINING_SUBSTAGE_LABELS };
    if (sub && labels[stage]?.[sub]) return `${stageLabel(stage)} · ${labels[stage][sub]}`;
    return STAGE_DEFINITIONS.some((item) => item.key === value) ? stageLabel(value) : value;
}

function watchConditionLabel(text) {
    return text.replace(/\b[A-Z][A-Z_0-9]*(?:\.[A-Z][A-Z_0-9]*)?\b/g, watchLocationLabel);
}

function watchDate(value) {
    if (!value) return "—";
    const parsed = new Date(value);
    if (!Number.isFinite(parsed.valueOf())) return "—";
    return new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
        year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).format(parsed);
}

async function watchCatalog() {
    const account = AuthState.user?.id;
    const catalog = await SmartWatchAPI.catalog();
    if (account !== AuthState.user?.id) throw new Error("حساب کاربری تغییر کرد");
    SmartWatchUI.catalog = catalog;
}

function watchUnit(field, rule) {
    if (field.type === "TENSILE_VALUE" || field.type === "TENSILE_DELTA") {
        if (rule.option === "YS" || rule.option === "UTS") return "MPa";
        if (rule.option === "EL") return field.type === "TENSILE_DELTA" ? "واحد درصد" : "٪";
    }
    return field.unit;
}

function watchRuleText(rule) {
    if (rule.logic) {
        const separator = rule.logic === "AND" ? " و " : " یا ";
        return "(" + rule.children.map(watchRuleText).join(separator) + ")";
    }
    const field = SmartWatchUI.catalog.find((item) => item.type === rule.type);
    if (!field) return "شرط نامعتبر";
    const option = field.options.find((item) => item.value === rule.option);
    const value = rule.operator ? ` ${WATCH_OPERATORS[rule.operator]} ${rule.value || "…"}` : "";
    const upper = rule.operator === "BETWEEN" ? ` و ${rule.upper || "…"}` : "";
    return field.label + (option ? " " + watchLocationLabel(option.label) : "") + value + upper
        + (rule.operator && watchUnit(field, rule) ? " " + watchUnit(field, rule) : "");
}

function watchBadge(status) {
    return `<span class="smart-watch-status" data-status="${status}">${WATCH_STATUS[status]}</span>`;
}

function watchTargetName(target) {
    return `${formatFaNumber(target.number ?? target.pieceNumber)} · ${target.name ?? target.pieceName} · ${target.project ?? target.projectCode}`;
}

function watchModal(nested, title, content, wide = false) {
    const open = nested ? openNestedModal : openModal;
    open(title, content, { size: wide ? "lg" : undefined });
    const root = document.getElementById(nested ? "nested-modal-body" : "modal-body");
    if (nested) document.getElementById("nested-modal-box").classList.toggle("smart-watch-wide", wide);
    return root;
}

function closeWatchModal(nested) {
    if (nested) closeNestedModal();
    else closeModal();
}

async function loadSmartWatchDashboard() {
    const panel = document.getElementById("dashboard-tab-smart-watch");
    if (!panel) return;
    if (SmartWatchUI.account !== AuthState.user?.id) {
        SmartWatchUI.account = AuthState.user?.id;
        SmartWatchUI.filter = {};
        SmartWatchUI.page = 0;
    }
    const request = ++SmartWatchUI.request;
    panel.innerHTML = watchSkeleton();
    try {
        const [stats, page] = await Promise.all([SmartWatchAPI.stats(),
            SmartWatchAPI.list({ ...SmartWatchUI.filter, page: SmartWatchUI.page }), watchCatalog()]);
        if (request !== SmartWatchUI.request || SmartWatchUI.account !== AuthState.user?.id) return;
        if (!page.items.length && SmartWatchUI.page > 0) {
            SmartWatchUI.page = Math.max(0, page.totalPages - 1);
            return loadSmartWatchDashboard();
        }
        renderWatchDashboard(panel, stats, page);
    } catch (error) {
        if (request === SmartWatchUI.request) {
            panel.innerHTML = `<p class="form-error" role="alert">${escapeHtml(error.message)}</p>
                ${watchButton("تلاش مجدد", "history", "retry")}`;
            panel.querySelector("button").onclick = loadSmartWatchDashboard;
        }
    }
}

function renderWatchDashboard(panel, stats, page) {
    const cards = [["active", "پایش فعال", "eye"], ["matched", "پایش محقق‌شده", "check"], ["pieces", "قطعه تحت نظر", "box"],
        ["unread", "اعلان خوانده‌نشده", "bell"], ["expired", "پایش منقضی‌شده", "clock"]];
    const filters = SmartWatchUI.filter;
    const columns = ["عنوان پایش", "نام و شماره قطعه", "کد پروژه", "خلاصه شروط", "وضعیت", "آخرین بررسی",
        "آخرین تحقق", "دفعات تحقق", "انقضا", "عملیات"];
    panel.innerHTML = `<section class="smart-watch-dashboard" aria-labelledby="smart-watch-heading">
        <div class="section-header"><h2 id="smart-watch-heading">${watchIcon("eye")} پایش هوشمند</h2>
            ${watchButton("پایش جدید", "plus", "new", "smart-watch-primary")}</div>
        <div class="smart-watch-stats">${cards.map(([key, title, icon]) => `<div class="smart-watch-stat">
            <span class="smart-watch-tile">${watchIcon(icon)}</span><div><strong>${formatFaNumber(stats[key])}</strong>
            <small>${title}</small></div></div>`).join("")}</div>
        <div class="smart-watch-content">
            <form class="smart-watch-filters" aria-label="فیلترهای پایش">
                ${watchField("کد پروژه", `<input name="project" value="${escapeHtml(filters.project || "")}">`)}
                ${watchField("نام یا شماره قطعه", `<input name="query" value="${escapeHtml(filters.query || "")}">`)}
                ${watchField("نوع شرط", `<select name="type">${watchOption("", "همه شروط", filters.type)}
                    ${SmartWatchUI.catalog.map((item) => watchOption(item.type, item.label, filters.type)).join("")}</select>`)}
                ${watchField("وضعیت", `<select name="status">${watchOption("", "همه وضعیت‌ها", filters.status)}
                    ${watchOptions(WATCH_STATUS, filters.status)}</select>`)}
                <button class="btn btn-secondary btn-sm" type="submit">اعمال فیلتر</button>
                <button class="btn btn-secondary btn-sm" type="reset">پاک کردن</button>
            </form>
            ${page.items.length ? `<div class="table-wrap" tabindex="0" aria-label="جدول پایش‌های من">
                <table class="data-table smart-watch-table"><thead><tr>${columns.map((column) => `<th scope="col">${column}</th>`).join("")}</tr></thead>
                <tbody>${page.items.map(watchDashboardRow).join("")}</tbody></table>
            </div>` : `<div class="smart-watch-empty">${watchIcon("eye")}<strong>پایشی برای نمایش وجود ندارد</strong>
                <p>از پروفایل یا ردیابی قطعات پایش بسازید، یا فیلترها را تغییر دهید.</p></div>`}
            ${page.totalPages > 1 ? `<div class="pagination-bar">
                <button class="btn btn-secondary btn-sm" data-watch-action="prev" ${page.page === 0 ? "disabled" : ""}>قبلی</button>
                <span>${formatFaNumber(page.page + 1)} از ${formatFaNumber(page.totalPages)}</span>
                <button class="btn btn-secondary btn-sm" data-watch-action="next" ${page.page + 1 >= page.totalPages ? "disabled" : ""}>بعدی</button>
            </div>` : ""}
        </div></section>`;
    panel.querySelector("form").onsubmit = (event) => {
        event.preventDefault();
        SmartWatchUI.filter = Object.fromEntries(new FormData(event.currentTarget));
        SmartWatchUI.page = 0;
        loadSmartWatchDashboard();
    };
    panel.querySelector("form").onreset = () => {
        SmartWatchUI.filter = {};
        SmartWatchUI.page = 0;
        loadSmartWatchDashboard();
    };
    panel.onclick = (event) => {
        const control = event.target.closest("[data-watch-action]");
        if (!control) return;
        const { watchAction, watchId } = control.dataset;
        if (watchAction === "new") return openSmartWatchEditor([]);
        if (watchAction === "details") return openWatchDetails(page.items.find((row) => row.id === watchId));
        SmartWatchUI.page += watchAction === "next" ? 1 : -1;
        loadSmartWatchDashboard();
    };
}

function watchDashboardRow(watch) {
    const first = watch.targets[0];
    const project = [...new Set(watch.targets.map((target) => target.project))];
    const name = watch.targets.length === 1 ? `${formatFaNumber(first.number)} · ${first.name}`
        : `${formatFaNumber(watch.targets.length)} قطعه`;
    const rule = watchRuleText(watch.settings.rule);
    return `<tr><td><strong>${escapeHtml(watch.settings.title)}</strong></td><td>${escapeHtml(name)}</td>
        <td><bdi>${escapeHtml(project.join("، "))}</bdi></td><td class="smart-watch-rule-cell" title="${escapeHtml(rule)}">${escapeHtml(rule)}</td>
        <td>${watchBadge(watch.status)}</td><td>${watchDate(watch.lastChecked)}</td><td>${watchDate(watch.lastMatch)}</td>
        <td>${formatFaNumber(watch.matches)}</td><td>${watchDate(watch.settings.expiresAt)}</td>
        <td><button class="btn btn-secondary btn-sm" data-watch-action="details" data-watch-id="${watch.id}">جزئیات</button></td></tr>`;
}

async function openPieceWatches(piece, nested) {
    const root = watchModal(nested, "پایش هوشمند قطعه", watchSkeleton());
    const account = AuthState.user?.id;
    const loading = root.firstElementChild;
    try {
        const [page] = await Promise.all([SmartWatchAPI.list({ piece: piece.id, size: 100 }), watchCatalog()]);
        if (!loading.isConnected || account !== AuthState.user?.id) return;
        root.innerHTML = `<div class="smart-watch-target-head"><strong>${escapeHtml(watchTargetName(piece))}</strong>
            <div class="smart-watch-actions">${watchButton("همه پایش‌ها", "eye", "manage")}
                ${watchButton("پایش جدید", "plus", "new", "smart-watch-primary")}</div></div>
            ${page.items.length ? `<ul class="smart-watch-existing">${page.items.map(watch =>
                `<li><button class="btn btn-secondary btn-sm" data-watch-id="${watch.id}">
                   ${escapeHtml(watch.settings.title)}</button>${watchBadge(watch.status)}</li>`).join("")}</ul>`
                : '<p class="smart-watch-empty">برای این قطعه پایشی ثبت نشده است.</p>'}`;
        root.querySelector("[data-watch-action=new]").onclick = () => openSmartWatchEditor([piece], null, nested);
        root.querySelector("[data-watch-action=manage]").onclick = () => {
            closeModal();
            const dashboard = document.getElementById("dashboard-section");
            SmartWatchUI.restrictedDashboard = !hasPermission("VIEW_DASHBOARD");
            dashboard.classList.toggle("smart-watch-only", SmartWatchUI.restrictedDashboard);
            setActiveNavButton("dashboard");
            showSection("dashboard-section");
            switchDashboardTab("smart-watch");
        };

        root.querySelectorAll("[data-watch-id]").forEach((control) => {
            control.onclick = () => openWatchDetails(page.items.find((row) => row.id === control.dataset.watchId), nested);
        });
    } catch (error) {
        if (loading.isConnected) root.innerHTML = `<p class="form-error" role="alert">${escapeHtml(error.message)}</p>`;
    }
}

function watchDetailsMarkup(watch) {
    const operations = [["ویرایش", "edit", "edit"], ["کپی", "copy", "copy"], ["حذف", "trash", "delete"]];
    if (watch.status === "ACTIVE") operations.unshift(["توقف", "pause", "pause"]);
    if (watch.status === "PAUSED") operations.unshift(["فعال‌سازی مجدد", "play", "resume"]);
    const title = watch.settings.scope === "INDEPENDENT" ? "پیشرفت اهداف مستقل" : "پیشرفت گروه";
    return `<div class="smart-watch-detail">
        <div class="smart-watch-target-head"><h3>${escapeHtml(watch.settings.title)}</h3>${watchBadge(watch.status)}</div>
        <div class="smart-watch-summary">${escapeHtml(watchRuleText(watch.settings.rule))}</div>
        <dl class="smart-watch-definition"><div><dt>تکرار</dt><dd>${WATCH_REPEAT[watch.settings.repeat]}</dd></div>
        <div><dt>اولویت</dt><dd>${WATCH_PRIORITY[watch.settings.priority]}</dd></div>
        <div><dt>ایجاد</dt><dd>${watchDate(watch.createdAt)}</dd></div>
        <div><dt>انقضا</dt><dd>${watchDate(watch.settings.expiresAt)}</dd></div></dl>
        ${watch.settings.notes ? `<p class="smart-watch-user-note">${escapeHtml(watch.settings.notes)}</p>` : ""}
        <label class="smart-watch-progress"><span>${title} · ${formatFaNumber(watch.progress)} از ${formatFaNumber(watch.targets.length)} قطعه</span>
            <progress value="${watch.progress}" max="${watch.targets.length || 1}"></progress>
            <small>${WATCH_SCOPE[watch.settings.scope]}${watch.settings.scope === "AT_LEAST"
                ? ` · آستانه ${formatFaNumber(watch.required)} قطعه` : ""}</small></label>
        <details><summary>قطعات تحت نظر</summary><ul>${watch.targets.map((target) =>
            `<li><button type="button" class="btn-link" data-watch-open-piece="${target.id}">${escapeHtml(watchTargetName(target))}</button></li>`).join("")}</ul></details>
        <div class="smart-watch-actions">${operations.map(([label, icon, key]) => watchButton(label, icon, key)).join("")}</div>
        <div data-watch-confirm></div><p class="form-error" role="alert" data-watch-action-error></p>
        <h3 class="smart-watch-inline">${watchIcon("history")} تاریخچه تحقق و اعلان‌ها</h3>
        <div data-watch-history>${watchSkeleton()}</div></div>`;
}

async function openWatchDetails(watch, nested = false) {
    if (!watch) return;
    const root = watchModal(nested, "جزئیات پایش هوشمند", watchDetailsMarkup(watch), true);
    const content = root.firstElementChild;
    const history = content.querySelector("[data-watch-history]");
    content.querySelectorAll("[data-watch-open-piece]").forEach((button) => {
        button.onclick = () => {
            if (nested) closeNestedModal();
            openPieceProfile(button.dataset.watchOpenPiece);
        };
    });
    const perform = async (control, action) => {
        control.disabled = true;
        try {
            const updated = await SmartWatchAPI.action(watch.id, action);
            refreshSmartWatchViews();
            if (!content.isConnected) return;
            if (action === "delete") closeWatchModal(nested);
            else openWatchDetails(updated, nested);
        } catch (error) {
            if (content.isConnected) content.querySelector("[data-watch-action-error]").textContent = error.message;
        } finally {
            control.disabled = false;
        }
    };
    content.querySelectorAll("[data-watch-action]").forEach((control) => {
        control.onclick = () => {
            const action = control.dataset.watchAction;
            if (action === "edit") return openSmartWatchEditor(watch.targets, watch, nested);
            if (action !== "delete") return perform(control, action);
            const confirmation = content.querySelector("[data-watch-confirm]");
            confirmation.innerHTML = `<div class="smart-watch-summary">این پایش حذف شود؟
                <button type="button" class="btn btn-danger btn-sm">حذف پایش</button>
                <button type="button" class="btn btn-secondary btn-sm">انصراف</button></div>`;
            const [yes, no] = confirmation.querySelectorAll("button");
            yes.onclick = () => perform(yes, "delete");
            no.onclick = () => { confirmation.innerHTML = ""; control.focus(); };
            no.focus();
        };
    });
    const loadHistory = async (offset) => {
        try {
            const rows = await SmartWatchAPI.history(watch.id, offset);
            if (!history.isConnected) return;
            if (!offset) history.innerHTML = '<ol class="smart-watch-timeline"></ol>';
            history.querySelector("[data-watch-more]")?.remove();
            const list = history.querySelector("ol");
            for (const row of rows) {
                const target = watch.targets.find((member) => member.id === row.pieceId);
                list.insertAdjacentHTML("beforeend", `<li><strong>${escapeHtml(watchConditionLabel(row.condition))}</strong>
                    <small>${watchDate(row.at)} · ${escapeHtml(row.actor || "سامانه")}
                        ${target ? " · قطعه " + formatFaNumber(target.number) : ""}</small>
                    ${row.before ? `<div>قبلی: ${escapeHtml(watchLocationLabel(row.before))}</div>` : ""}
                    ${row.after ? `<div>جدید: ${escapeHtml(watchLocationLabel(row.after))}</div>` : ""}
                    <small>${row.notified ? "اعلان ارسال شد" : "اعلان در فاصله زمانی مجاز نبود"}</small></li>`);
            }
            if (!rows.length && !offset) history.innerHTML = '<p class="smart-watch-empty">تحققی ثبت نشده است.</p>';
            if (rows.length === 25) {
                history.insertAdjacentHTML("beforeend", '<button class="btn btn-secondary btn-sm" data-watch-more>موارد بیشتر</button>');
                history.querySelector("[data-watch-more]").onclick = () => loadHistory(offset + 25);
            }
        } catch (error) {
            if (history.isConnected) history.innerHTML = `<p class="form-error" role="alert">${escapeHtml(error.message)}</p>`;
        }
    };
    await loadHistory(0);
}

function watchDefaultRule(field = SmartWatchUI.catalog[0]) {
    const numeric = field.operators.length > 0;
    return { type: field.type, option: field.options[0]?.value || null, operator: numeric ? field.operators[0] : null,
        value: numeric ? "" : null, upper: null };
}

async function openSmartWatchEditor(pieces, watch = null, nested = false) {
    const root = watchModal(nested, "پایش هوشمند", watchSkeleton(), true);
    const loading = root.firstElementChild;
    try {
        await watchCatalog();
        if (!loading.isConnected) return;
        const settings = watch?.settings;
        const state = {
            nested, id: watch?.id, step: 1, pieces: new Map(pieces.map((piece) => [piece.id, piece])),
            rule: settings ? structuredClone(settings.rule) : { logic: "AND", children: [watchDefaultRule()] },
            title: settings?.title || "", notes: settings?.notes || "", repeat: settings?.repeat || "ONCE",
            scope: settings?.scope || "INDEPENDENT", minimum: settings?.minimum || 2, priority: settings?.priority || "NORMAL",
            validity: settings?.expiresAt ? "custom" : "unlimited", custom: settings?.expiresAt ? watchLocalInput(settings.expiresAt) : "",
            cooldown: settings?.cooldownMinutes || 0, initially: settings?.notifyInitially ? "yes" : "no",
        };
        if (!state.rule.logic) state.rule = { logic: "AND", children: [state.rule] };
        renderWatchEditor(state);
    } catch (error) {
        if (loading.isConnected) root.innerHTML = `<p class="form-error" role="alert">${escapeHtml(error.message)}</p>`;
    }
}

function watchLocalInput(date) {
    const local = new Date(date);
    return new Date(local.valueOf() - local.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function watchChoices(name, choices, selected) {
    return `<div class="smart-watch-choices">${Object.entries(choices).map(([value, label]) =>
        `<label><input type="radio" name="${name}" value="${value}" ${value === selected ? "checked" : ""}>${label}</label>`).join("")}</div>`;
}

function watchEditorSettings(state) {
    const selected = [...state.pieces.values()];
    return `<div class="smart-watch-form-grid">
        ${watchField("عنوان پایش", `<input name="title" maxlength="120" required value="${escapeHtml(state.title)}">`)}
        ${watchField("اولویت اعلان", `<select name="priority">${watchOptions(WATCH_PRIORITY, state.priority)}</select>`)}
        ${watchField("مدت اعتبار", `<select name="validity">${watchOptions({ unlimited: "بدون محدودیت زمانی", 8: "۸ ساعت",
            24: "۲۴ ساعت", 72: "۳ روز", 168: "یک هفته", custom: "تاریخ و زمان دلخواه" }, state.validity)}</select>`)}
        <div data-watch-custom class="smart-watch-form-grid" ${state.validity === "custom" ? "" : "hidden"}>
            ${watchField("تاریخ جلالی انقضا", '<input name="customDate" autocomplete="off" placeholder="انتخاب تاریخ">')}
            ${watchField("ساعت انقضا", `<input name="customTime" type="time" value="${escapeHtml(state.custom.slice(11, 16))}">`)}
        </div></div>
        <fieldset class="smart-watch-fieldset"><legend>قطعات تحت نظر</legend>
        <div class="smart-watch-chips">${selected.map((p) => `<button type="button" class="btn btn-secondary btn-sm"
            data-watch-remove-piece="${p.id}" title="حذف از انتخاب">${escapeHtml(watchTargetName(p))}<span aria-hidden="true">×</span></button>`).join("")}</div>
        <div class="smart-watch-search">${watchField("جستجوی قطعه", '<input name="search" placeholder="شماره یا نام قطعه">')}
            <button type="button" class="btn btn-secondary btn-sm" data-watch-search>جستجو</button></div>
        <div data-watch-result aria-live="polite"></div></fieldset>
        <fieldset class="smart-watch-fieldset" ${selected.length < 2 ? "hidden" : ""}><legend>نحوه تحقق پایش دسته‌ای</legend>
            ${watchChoices("scope", WATCH_SCOPE, state.scope)}
            <div data-watch-minimum ${state.scope === "AT_LEAST" ? "" : "hidden"}>
            ${watchField("حداقل تعداد قطعات", `<input name="minimum" type="number" min="1" max="${selected.length}" value="${state.minimum}">`)}</div>
        </fieldset>
        <fieldset class="smart-watch-fieldset"><legend>تکرار اعلان</legend>${watchChoices("repeat", WATCH_REPEAT, state.repeat)}
            <div data-watch-cooldown ${state.repeat === "ONCE" ? "hidden" : ""}>
            ${watchField("حداقل فاصله بین اعلان‌ها (دقیقه)", `<input name="cooldown" type="number" min="0" max="525600" value="${state.cooldown}">`)}</div>
        </fieldset>
        <fieldset class="smart-watch-fieldset"><legend>اگر شرط از قبل برقرار است</legend>
            ${watchChoices("initially", { no: "با تحقق مجدد در آینده", yes: "اعلان فوری" }, state.initially)}</fieldset>
        ${watchField("توضیحات (اختیاری)", `<textarea name="notes" rows="2" maxlength="2000">${escapeHtml(state.notes)}</textarea>`)}`;
}

function syncWatchSettings(form, state) {
    for (const key of ["title", "notes", "repeat", "scope", "priority", "validity", "initially", "minimum", "cooldown"]) {
        const value = form.elements[key]?.value;
        if (value !== undefined && value !== "") state[key] = value;
        else if (["title", "notes", "minimum", "cooldown"].includes(key)) state[key] = value ?? "";
    }
    if (state.validity === "custom") {
        const date = state.expiryPicker.getSelected();
        const time = form.elements.customTime.value;
        if (date && time) {
            const [year, month, day] = jalaliToGregorian(date.jy, date.jm, date.jd);
            state.custom = [String(year), String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-") + "T" + time;
        } else state.custom = "";
    }
    form.querySelector("[data-watch-custom]").hidden = state.validity !== "custom";
    form.querySelector("[data-watch-minimum]").hidden = state.scope !== "AT_LEAST";
    form.querySelector("[data-watch-cooldown]").hidden = state.repeat === "ONCE";
}

function renderWatchEditor(state) {
    const root = watchModal(state.nested, state.step === 1 ? (state.id ? "ویرایش پایش هوشمند" : "ایجاد پایش هوشمند")
        : "تعریف شروط پایش", `<form class="smart-watch-editor" novalidate>
        ${state.step === 1 ? watchEditorSettings(state) : `<section data-watch-builder></section>
        <div class="smart-watch-summary" aria-live="polite"><strong>خلاصه شرط</strong><p data-watch-summary></p></div>
        <div class="smart-watch-preview"><strong class="smart-watch-inline">${watchIcon("bell")} پیش‌نمایش اعلان <small>نمونه</small></strong>
            <p data-watch-preview></p></div>`}
        <p class="form-error" role="alert" data-watch-form-error></p>
        <footer class="smart-watch-footer"><span>${state.step === 1 ? "۱ از ۲ · مشخصات پایش" : "۲ از ۲ · تعریف شروط"}</span>
            <div><button type="button" class="btn btn-secondary btn-sm" data-watch-back>${state.step === 1 ? "انصراف" : "بازگشت"}</button>
            <button type="submit" class="btn btn-primary btn-sm">${state.step === 1 ? "ادامه به تعریف شروط" : "ثبت پایش"}</button></div>
        </footer></form>`, true);
    const form = root.querySelector("form");
    const error = form.querySelector("[data-watch-form-error]");
    form.querySelector("[data-watch-back]").onclick = () => {
        if (state.step === 1) closeWatchModal(state.nested);
        else { state.step = 1; renderWatchEditor(state); }
    };
    if (state.step === 1) {
        state.expiryPicker = attachPersianDatePicker(form.elements.customDate, { editable: true });
        state.expiryPicker.setIsoDate(state.custom);
        form.addEventListener("input", () => syncWatchSettings(form, state));
        form.addEventListener("change", () => syncWatchSettings(form, state));
        form.querySelectorAll("[data-watch-remove-piece]").forEach((button) => {
            button.onclick = () => { syncWatchSettings(form, state); state.pieces.delete(button.dataset.watchRemovePiece); renderWatchEditor(state); };
        });
        form.querySelector("[data-watch-search]").onclick = () => searchWatchPieces(form, state);
        form.elements.search.onkeydown = (event) => {
            if (event.key === "Enter") { event.preventDefault(); searchWatchPieces(form, state); }
        };
    } else renderWatchBuilder(form, state);

    form.onsubmit = async (event) => {
        event.preventDefault();
        if (state.step === 1) {
            syncWatchSettings(form, state);
            const message = validateWatchSettings(state);
            if (message) { error.textContent = message; return; }
            state.step = 2;
            renderWatchEditor(state);
            return;
        }
        if (!validateWatchRule(state.rule)) {
            error.textContent = "مقدار شروط مشخص‌شده را بررسی کنید.";
            form.querySelector('[aria-invalid=true]')?.focus();
            return;
        }
        const submit = form.querySelector("[type=submit]");
        submit.disabled = true;
        error.textContent = "";
        try {
            const settings = watchPayload(state);
            const result = state.id ? await SmartWatchAPI.update(state.id, settings) : await SmartWatchAPI.create(settings);
            if (!form.isConnected) return;
            refreshSmartWatchViews();
            showToast("پایش ذخیره شد", "success");
            openWatchDetails(result, state.nested);
        } catch (exception) {
            if (form.isConnected) error.textContent = exception.message;
        } finally {
            submit.disabled = false;
        }
    };
}

async function searchWatchPieces(form, state) {
    const query = form.elements.search.value.trim();
    const results = form.querySelector("[data-watch-result]");
    if (!query) { results.textContent = "نام یا شماره قطعه را وارد کنید."; return; }
    results.innerHTML = watchSkeleton();
    const loading = results.firstElementChild;
    try {
        const pieces = await PieceAPI.search(query);
        if (!loading.isConnected) return;
        results.innerHTML = pieces.length ? `<ul class="smart-watch-existing">${pieces.slice(0, 20).map((piece) =>
            `<li><button type="button" class="btn btn-secondary btn-sm" data-pick="${piece.id}" ${state.pieces.has(piece.id) ? "disabled" : ""}>
              ${escapeHtml(watchTargetName(piece))}</button></li>`).join("")}</ul>` : "قطعه‌ای یافت نشد.";
        results.querySelectorAll("[data-pick]").forEach((control) => {
            control.onclick = () => {
                syncWatchSettings(form, state);
                const piece = pieces.find((item) => item.id === control.dataset.pick);
                state.pieces.set(piece.id, piece);
                renderWatchEditor(state);
            };
        });
    } catch (error) {
        if (loading.isConnected) results.textContent = error.message;
    }
}

function validateWatchSettings(state) {
    if (!state.title.trim()) return "عنوان پایش را وارد کنید.";
    if (!state.pieces.size) return "حداقل یک قطعه را انتخاب کنید.";
    if (state.pieces.size > 250) return "حداکثر ۲۵۰ قطعه در هر پایش قابل انتخاب است.";
    if (state.pieces.size > 1 && state.scope === "AT_LEAST"
        && (!Number.isInteger(Number(state.minimum)) || Number(state.minimum) < 1 || Number(state.minimum) > state.pieces.size)) {
        return "آستانه باید بین یک و تعداد قطعات انتخاب‌شده باشد.";
    }
    if (state.validity === "custom" && !(new Date(state.custom).valueOf() > Date.now())) return "زمان انقضا باید در آینده باشد.";
    if (state.repeat !== "ONCE" && (!Number.isInteger(Number(state.cooldown)) || Number(state.cooldown) < 0
        || Number(state.cooldown) > 525600)) return "فاصله اعلان باید بین صفر و ۵۲۵۶۰۰ دقیقه باشد.";
    return "";
}

function watchPayload(state) {
    const expiresAt = state.validity === "unlimited" ? null : state.validity === "custom"
        ? new Date(state.custom).toISOString() : new Date(Date.now() + Number(state.validity) * 3600000).toISOString();
    const scope = state.pieces.size < 2 ? "INDEPENDENT" : state.scope;
    return { title: state.title.trim(), notes: state.notes.trim() || null, pieces: [...state.pieces.keys()], rule: state.rule,
        repeat: state.repeat, scope, minimum: scope === "AT_LEAST" ? Number(state.minimum) : null,
        priority: state.priority, expiresAt, cooldownMinutes: state.repeat === "ONCE" ? 0 : Number(state.cooldown),
        notifyInitially: state.initially === "yes" };
}

function watchRuleNodes(rule) {
    return rule.logic ? 1 + rule.children.reduce((sum, node) => sum + watchRuleNodes(node), 0) : 1;
}

function watchRuleNumber(value) {
    return String(value || "").trim().replace(/[۰-۹]/g, (digit) => "۰۱۲۳۴۵۶۷۸۹".indexOf(digit))
        .replace(/[٠-٩]/g, (digit) => "٠١٢٣٤٥٦٧٨٩".indexOf(digit)).replace("٫", ".");
}

function watchRuleError(rule) {
    if (!rule.operator) return "";
    const decimal = /^-?\d{1,12}(\.\d{1,12})?$/;
    if (!decimal.test(rule.value || "")) return "مقدار عددی معتبر وارد کنید.";
    if (rule.operator === "BETWEEN" && (!decimal.test(rule.upper || "") || Number(rule.upper) < Number(rule.value))) {
        return "کران بالا باید معتبر و بزرگ‌تر یا مساوی کران پایین باشد.";
    }
    if (rule.type.endsWith("_HOURS") && ["QUIET_HOURS", "STAGE_HOURS"].includes(rule.type)
        && (Number(rule.value) <= 0 || Number(rule.value) > 87600)) return "مدت باید مثبت و حداکثر ۸۷۶۰۰ ساعت باشد.";
    return "";
}

function validateWatchRule(rule) {
    return rule.logic ? rule.children.length > 0 && rule.children.every(validateWatchRule) : !watchRuleError(rule);
}

function watchRuleMarkup(rule, path = "", depth = 0, removable = false) {
    if (rule.logic) {
        return `<div class="smart-watch-rule-group" data-rule-path="${path}">
            <div class="smart-watch-target-head">
                <strong class="smart-watch-inline">${watchIcon(depth ? "branch" : "sliders")}${depth ? "گروه شروط" : "شرایط تحقق پایش"}</strong>
                <div class="smart-watch-actions">
                <div class="smart-watch-segment" role="group" aria-label="ترکیب شروط">
                    <button type="button" data-logic="AND" aria-pressed="${rule.logic === "AND"}">همه شروط · AND</button>
                    <button type="button" data-logic="OR" aria-pressed="${rule.logic === "OR"}">حداقل یکی · OR</button></div>
                ${removable ? '<button class="smart-watch-icon-action" type="button" data-rule-delete aria-label="حذف گروه" title="حذف گروه">' + watchIcon("trash") + '</button>' : ""}
                </div></div>
            ${rule.children.map((child, index) => watchRuleMarkup(child, path ? `${path}.${index}` : String(index), depth + 1,
                rule.children.length > 1)).join("")}
            <div class="smart-watch-actions">${watchButton("افزودن شرط", "plus", "add-rule")}
                ${depth < 3 ? watchButton("افزودن گروه", "branch", "add-group") : ""}</div></div>`;
    }
    const field = SmartWatchUI.catalog.find((option) => option.type === rule.type);
    const categories = [...new Set(SmartWatchUI.catalog.map((item) => item.category))];
    const fields = SmartWatchUI.catalog.filter((item) => item.category === field.category);
    const option = (element) => watchOption(element.value, watchLocationLabel(element.label), rule.option);
    const unit = watchUnit(field, rule);
    const value = (key, label) => watchField(label, `<input type="text" inputmode="decimal" dir="ltr" data-rule-field="${key}"
        value="${escapeHtml(rule[key] || "")}" autocomplete="off" ${unit ? `placeholder="${escapeHtml(unit)}"` : ""}>`);
    return `<div class="smart-watch-rule" data-rule-path="${path}">
        <div class="smart-watch-rule-heading"><small>${field.kind.includes("EVENT") ? "رخداد" : "وضعیت"}</small>
        ${removable ? '<button class="smart-watch-icon-action" type="button" data-rule-delete aria-label="حذف شرط" title="حذف شرط">' + watchIcon("trash") + '</button>' : ""}</div>
        <div class="smart-watch-rule-fields">
        ${watchField("دسته‌بندی", `<select data-rule-field="category">${categories.map((category) =>
            watchOption(category, category, field.category)).join("")}</select>`)}
        ${watchField("پارامتر", `<select data-rule-field="type">${fields.map((item) => watchOption(item.type, item.label, rule.type)).join("")}</select>`)}
        ${field.options.length ? watchField(field.operators.length ? "انتخاب" : "مقدار",
            `<select data-rule-field="option">${field.options.map(option).join("")}</select>`) : ""}
        ${field.operators.length ? watchField("عملگر", `<select data-rule-field="operator">${field.operators.map((op) =>
            watchOption(op, WATCH_OPERATORS[op], rule.operator)).join("")}</select>`) : ""}
        ${field.operators.length ? value("value", rule.operator === "BETWEEN" ? "کران پایین" : "مقدار") : ""}
        ${rule.operator === "BETWEEN" ? value("upper", "کران بالا") : ""}</div>
        <small class="form-error" data-watch-rule-error></small></div>`;
}

function renderWatchBuilder(form, state, restorePath = null, restoreField = null) {
    const builder = form.querySelector("[data-watch-builder]");
    builder.innerHTML = watchRuleMarkup(state.rule);
    const nodeAt = (path) => path === "" ? state.rule : path.split(".").reduce((rule, index) => rule.children[Number(index)], state.rule);
    const summaries = () => {
        form.querySelector("[data-watch-summary]").textContent = watchRuleText(state.rule);
        const first = state.pieces.values().next().value;
        form.querySelector("[data-watch-preview]").textContent = `${state.title} · ${watchTargetName(first)} · ${watchRuleText(state.rule)}`;
        builder.querySelectorAll(".smart-watch-rule[data-rule-path]").forEach((row) => {
            const rule = nodeAt(row.dataset.rulePath);
            const message = watchRuleError(rule);
            row.querySelector("[data-watch-rule-error]").textContent = message;
            row.querySelectorAll("input").forEach((input) => {
                input.setAttribute("aria-invalid", message ? "true" : "false");
                const error = row.querySelector("[data-watch-rule-error]");
                error.id = "smart-watch-rule-error-" + row.dataset.rulePath.replaceAll(".", "-");
                input.setAttribute("aria-describedby", error.id);
            });
        });
    };
    builder.onclick = (event) => {
        const button = event.target.closest("button");
        if (!button) return;
        const path = button.closest("[data-rule-path]").dataset.rulePath;
        const rule = nodeAt(path);
        if (button.dataset.logic) {
            rule.logic = button.dataset.logic;
            builder.querySelectorAll(`[data-rule-path="${path}"] > div:first-child [data-logic]`)
                .forEach((control) => control.setAttribute("aria-pressed", control === button ? "true" : "false"));
            summaries();
            return;
        }
        if (button.hasAttribute("data-rule-delete")) {
            const indices = path.split(".");
            const index = Number(indices.pop());
            nodeAt(indices.join(".")).children.splice(index, 1);
            renderWatchBuilder(form, state, indices.join("."), "add-rule");
            return;
        }
        const action = button.dataset.watchAction;
        if (!["add-rule", "add-group"].includes(action)) return;
        if (watchRuleNodes(state.rule) + (action === "add-group" ? 2 : 1) > 40) {
            form.querySelector("[data-watch-form-error]").textContent = "تعداد شروط و گروه‌ها به سقف مجاز رسیده است.";
            return;
        }
        const index = rule.children.length;
        rule.children.push(action === "add-group" ? { logic: "OR", children: [watchDefaultRule()] } : watchDefaultRule());
        const childPath = [path, index].filter(String).join(".");
        renderWatchBuilder(form, state, action === "add-group" ? childPath + ".0" : childPath, "category");
    };
    builder.onchange = (event) => {
        const field = event.target.dataset.ruleField;
        if (!field || event.target.tagName !== "SELECT") return;
        const path = event.target.closest("[data-rule-path]").dataset.rulePath;
        const rule = nodeAt(path);
        if (field === "type" || field === "category") {
            const options = SmartWatchUI.catalog;
            Object.assign(rule, watchDefaultRule(options.find((item) => (field === "type" ? item.type : item.category) === event.target.value)));
        } else {
            rule[field] = event.target.value;
            if (field === "operator") rule.upper = rule.operator === "BETWEEN" ? "" : null;
        }
        renderWatchBuilder(form, state, path, field);
    };
    builder.oninput = (event) => {
        if (event.target.tagName !== "INPUT") return;
        const rule = nodeAt(event.target.closest("[data-rule-path]").dataset.rulePath);
        rule[event.target.dataset.ruleField] = watchRuleNumber(event.target.value);
        summaries();
    };
    summaries();
    if (restorePath != null) {
        const row = builder.querySelector(`[data-rule-path="${restorePath}"]`);
        row?.querySelector(`[data-rule-field="${restoreField}"], [data-watch-action="${restoreField}"]`)?.focus();
    }
}

function attachWatchPieceHeader(piece) {
    const slot = document.getElementById("smart-watch-profile-action");
    if (!slot) return;
    slot.hidden = false;
    slot.dataset.piece = piece.id;
    slot.innerHTML = watchEye();
    slot.onclick = () => openPieceWatches(piece, true);
    hydrateWatchEyes([piece], () => slot.dataset.piece === piece.id && !slot.hidden, slot);
}

async function hydrateWatchEyes(pieces, stillVisible, profile = null) {
    if (!pieces.length) return;
    const account = AuthState.user?.id;
    try {
        const result = await SmartWatchAPI.counts(pieces.map((piece) => piece.id));
        if (account !== AuthState.user?.id || !stillVisible()) return;
        for (const piece of pieces) {
            const slot = profile || document.querySelector(`[data-watch-row="${piece.id}"]`);
            if (slot) slot.innerHTML = watchEye(result[piece.id], !profile);
        }
    } catch {
        // Row actions and the piece profile remain usable if a badge request fails.
    }
}

function refreshSmartWatchViews() {
    if (DashboardState.activeTab === "smart-watch") loadSmartWatchDashboard();
    const profile = document.getElementById("smart-watch-profile-action");
    if (profile?.dataset.piece && !profile.hidden) {
        hydrateWatchEyes([{ id: profile.dataset.piece }], () => !profile.hidden, profile);
    }
    if (document.getElementById("tracking-section")?.classList.contains("active")) {
        loadTracking({ includeSummary: false, clearSelection: false });
    }
}
