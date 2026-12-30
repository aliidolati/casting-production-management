/** Production change history inside the project list. */
const ProjectProductionChanges = (() => {
    const permission = "MANAGE_PRODUCTION_LINE_CHANGES";
    const title = "تغییرات خط تولید";
    const icon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
        stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
        <path d="M3 5h12M3 10h9M3 15h5M11 21l1-4 7-7 3 3-7 7-4 1Zm6-9 3 3"/>
    </svg>`;
    const editIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
        stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
        <path d="m4 20 4-1 12-12-3-3L5 16l-1 4Zm11-14 3 3"/>
    </svg>`;
    const faDigits = value => value.replace(/[0-9]/g, digit => "۰۱۲۳۴۵۶۷۸۹"[digit]);
    let expansion;

    function trigger(project) {
        return `<button type="button" class="btn-project-production-changes production-change-icon"
            aria-label="${title} پروژه ${escapeHtml(project.code)}" aria-expanded="false" title="${title}">${icon}</button>`;
    }

    function collapse(returnFocus = false) {
        if (!expansion) return;
        const { button, row } = expansion;
        expansion = null;
        button.setAttribute("aria-expanded", "false");
        button.removeAttribute("aria-controls");
        button.closest("tr")?.classList.remove("project-with-open-changes");
        row.remove();
        if (returnFocus && button.isConnected) button.focus();
    }

    function toggle(button) {
        if (expansion?.button === button) {
            collapse(true);
            return;
        }
        collapse();

        const projectRow = button.closest("tr");
        const projectId = projectRow.dataset.projectId;
        const row = document.createElement("tr");
        row.className = "production-line-expansion";
        row.innerHTML = `<td colspan="5">
            <section class="production-line-panel" id="production-line-panel" aria-labelledby="production-line-heading">
                <div class="production-line-panel-header">
                    <div class="production-line-title">
                        <span class="production-line-symbol">${icon}</span>
                        <h3 id="production-line-heading">${title}</h3>
                    </div>
                    <div class="production-line-actions">
                        ${hasPermission(permission) ? '<button type="button" class="btn btn-primary" data-action="create">+ ثبت تغییر</button>' : ""}
                        <button type="button" class="production-change-icon" data-action="close" aria-label="بستن تغییرات خط تولید">
                            <span aria-hidden="true">×</span>
                        </button>
                    </div>
                </div>
                <div class="production-line-history-scroll" role="region" aria-label="جدول تغییرات خط تولید" tabindex="0">
                    <table class="production-line-history">
                        <thead><tr>
                            <th scope="col">شماره قطعه</th>
                            <th scope="col">تغییر اعمال شده</th>
                            <th scope="col">تاریخ شروع</th>
                            <th scope="col">تاریخ پایان</th>
                            <th scope="col">مسئول</th>
                        </tr></thead>
                        <tbody></tbody>
                    </table>
                </div>
                <div class="production-line-pages" hidden>
                    <button type="button" class="btn btn-secondary" data-action="previous">قبلی</button>
                    <span data-page-label aria-live="polite"></span>
                    <button type="button" class="btn btn-secondary" data-action="next">بعدی</button>
                </div>
            </section>
        </td>`;
        projectRow.after(row);
        projectRow.classList.add("project-with-open-changes");
        button.setAttribute("aria-expanded", "true");
        button.setAttribute("aria-controls", "production-line-panel");

        const state = { button, row, projectId, body: row.querySelector("tbody"), page: 0 };
        expansion = state;
        row.querySelector('[data-action="close"]').addEventListener("click", () => collapse(true));
        row.querySelector('[data-action="create"]')?.addEventListener("click", () => openChangeForm(state));
        row.querySelector('[data-action="previous"]').addEventListener("click", () => loadHistory(state, state.page - 1));
        row.querySelector('[data-action="next"]').addEventListener("click", () => loadHistory(state, state.page + 1));
        loadHistory(state);
    }

    function showMessage(state, message, retry) {
        state.row.querySelector(".production-line-pages").hidden = true;
        state.body.innerHTML = `<tr><td colspan="5" class="production-line-message">
            <span role="status">${escapeHtml(message)}</span>
            ${retry ? '<button type="button" class="btn btn-secondary">تلاش دوباره</button>' : ""}
        </td></tr>`;
        state.body.querySelector("button")?.addEventListener("click", retry);
    }

    async function loadHistory(state, page = 0) {
        const request = Symbol();
        state.historyRequest = request;
        showMessage(state, "در حال بارگذاری تغییرات خط تولید…");
        try {
            const history = await ProductionLineChangeAPI.list(state.projectId, page);
            if (expansion !== state || state.historyRequest !== request) return;
            if (history.items.length === 0) {
                showMessage(state, "هنوز تغییری برای این پروژه ثبت نشده است.");
                return;
            }

            const editable = hasPermission(permission);
            state.body.innerHTML = history.items.map(change => `
                <tr>
                    <td title="${escapeHtml(change.pieceName)} — ردیف ${formatFaNumber(change.definitionRow)}">
                        <bdi class="production-line-piece-number">${formatFaNumber(change.pieceNumber)}</bdi>
                    </td>
                    <td class="production-line-description"><span>${escapeHtml(change.description)}</span>${hasPermission("VIEW_DASHBOARD")
                        ? '<button type="button" class="ef-link" data-analyze>تحلیل اثربخشی</button>' : ""}</td>
                    <td class="production-line-date"><bdi>${faDigits(isoToJalaliString(change.startDate))}</bdi></td>
                    <td class="production-line-date"><bdi>${change.endDate
                        ? faDigits(isoToJalaliString(change.endDate)) : '<span aria-label="بدون تاریخ پایان">—</span>'}</bdi></td>
                    <td>
                        <div class="production-line-responsible">
                            <span>${escapeHtml(change.responsibleName)}</span>
                            ${editable ? `<button type="button" class="production-change-icon production-line-edit"
                                aria-label="ویرایش تغییر قطعه ${formatFaNumber(change.pieceNumber)}"
                                title="ویرایش تغییر">${editIcon}</button>` : ""}
                        </div>
                    </td>
                </tr>`).join("");
            state.body.querySelectorAll(".production-line-edit").forEach((button, index) => {
                button.addEventListener("click", () => openChangeForm(state, history.items[index]));
            });

            state.body.querySelectorAll("[data-analyze]").forEach((button, index) => {
                button.onclick = () => ChangeEffectiveness.open(state.projectId, history.items[index].id, () => {
                    if (expansion === state) loadHistory(state, state.page);
                });
            });
            state.page = history.page;
            const pager = state.row.querySelector(".production-line-pages");
            pager.hidden = history.totalPages <= 1;
            pager.querySelector('[data-action="previous"]').disabled = state.page === 0;
            pager.querySelector('[data-action="next"]').disabled = state.page + 1 >= history.totalPages;
            pager.querySelector("[data-page-label]").textContent =
                `صفحه ${formatFaNumber(state.page + 1)} از ${formatFaNumber(history.totalPages)}`;
        } catch (error) {
            if (expansion === state && state.historyRequest === request) {
                showMessage(state, error.message, () => loadHistory(state, page));
            }
        }
    }

    async function openChangeForm(state, change) {
        openModal(change ? "ویرایش تغییر خط تولید" : "ثبت تغییر خط تولید", `
            <form id="production-line-form">
                <fieldset class="production-line-fields" disabled>
                    <div class="form-group">
                        <label for="production-change-piece">شماره قطعه</label>
                        <select id="production-change-piece" name="piece" required>
                            <option value="">انتخاب قطعه</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label for="production-change-description">تغییر اعمال شده</label>
                        <textarea id="production-change-description" name="description" rows="3" maxlength="2000" required></textarea>
                    </div>
                    <div class="production-line-form-dates">
                        <div class="form-group">
                            <label for="production-change-start">تاریخ شروع</label>
                            <input id="production-change-start" name="startDate" type="text" dir="ltr" required>
                        </div>
                        <div class="form-group">
                            <label for="production-change-end">تاریخ پایان <span class="production-line-optional">(اختیاری)</span></label>
                            <input id="production-change-end" name="endDate" type="text" dir="ltr">
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="production-change-responsible">مسئول</label>
                        <select id="production-change-responsible" name="responsible" required>
                            <option value="">انتخاب مسئول</option>
                        </select>
                    </div>
                    ${ChangeEffectiveness.planForm(change?.plan)}
                </fieldset>
                <div class="form-error" role="status">در حال بارگذاری قطعات و کاربران…</div>
                <div class="form-actions">
                    <button type="button" class="btn btn-secondary" data-action="cancel">انصراف</button>
                    <button type="submit" class="btn btn-primary" disabled>ذخیره</button>
                </div>
            </form>`);
        const form = document.getElementById("production-line-form");
        ChangeEffectiveness.bindPlan(form);
        const fields = form.querySelector("fieldset");
        const message = form.querySelector(".form-error");
        const submit = form.querySelector('button[type="submit"]');
        const { piece, description, startDate, endDate, responsible } = form.elements;
        form.querySelector('[data-action="cancel"]').addEventListener("click", closeModal);

        try {
            const options = await ProductionLineChangeAPI.options(state.projectId);
            if (!form.isConnected) return;
            if (!options.pieces.length) {
                message.textContent = "هنوز قطعه‌ای برای این پروژه ثبت نشده است.";
                return;
            }

            for (const option of options.pieces) {
                const label = `${formatFaNumber(option.pieceNumber)} — ${option.pieceName} (ردیف ${formatFaNumber(option.definitionRow)})`;
                piece.add(new Option(label + (option.archived ? " · بایگانی‌شده" : ""), option.id));
            }
            for (const user of options.responsibles) {
                const label = user.name === user.username ? user.name : `${user.name} (${user.username})`;
                responsible.add(new Option(label, user.id));
            }
            if (change && !options.responsibles.some(user => user.id === change.responsibleId)) {
                responsible.add(new Option(change.responsibleName, change.responsibleId));
            }

            piece.value = change?.pieceId || "";
            description.value = change?.description || "";
            responsible.value = change?.responsibleId || "";
            attachPersianDatePicker(startDate, { editable: true }).setIsoDate(change?.startDate);
            attachPersianDatePicker(endDate, { editable: true }).setIsoDate(change?.endDate);
            fields.disabled = false;
            submit.disabled = false;
            message.textContent = "";
        } catch (error) {
            message.textContent = error.message;
            return;
        }

        form.addEventListener("submit", async event => {
            event.preventDefault();
            if (submit.disabled) return;
            message.textContent = "";

            const start = readDate(startDate);
            const end = endDate.value.trim() ? readDate(endDate) : null;
            if (!start || (endDate.value.trim() && !end)) {
                message.textContent = "تاریخ را با قالب سال/ماه/روز وارد کنید.";
                (start ? endDate : startDate).focus();
                return;
            }
            if (end && end < start) {
                message.textContent = "تاریخ پایان نمی‌تواند قبل از تاریخ شروع باشد.";
                endDate.focus();
                return;
            }
            if (!description.value.trim()) {
                message.textContent = "تغییر اعمال شده را وارد کنید.";
                description.focus();
                return;
            }

            const input = {
                pieceId: piece.value,
                description: description.value.trim(),
                startDate: start,
                endDate: end,
                responsibleId: responsible.value,
            };
            const plan = ChangeEffectiveness.readPlan(form);
            if (plan) input.plan = plan;
            fields.disabled = true;
            submit.disabled = true;
            try {
                if (change) {
                    await ProductionLineChangeAPI.update(state.projectId, change.id, { version: change.version, change: input });
                } else {
                    await ProductionLineChangeAPI.create(state.projectId, input);
                }
                if (form.isConnected) closeModal();
                if (expansion === state) {
                    loadHistory(state);
                }
                showToast("تغییر خط تولید ذخیره شد");
            } catch (error) {
                message.textContent = Object.values(error.errors || {})[0] || error.message;
                if (error.status === 409 && expansion === state) {
                    loadHistory(state);
                }
            } finally {
                fields.disabled = false;
                submit.disabled = false;
            }
        });
    }

    function readDate(input) {
        const jalali = parseJalaliDateInput(input.value);
        if (!jalali) {
            input.setAttribute("aria-invalid", "true");
            return null;
        }
        input.removeAttribute("aria-invalid");
        return jalaliToIsoDateString(jalali.jy, jalali.jm, jalali.jd);
    }

    return { trigger, toggle, collapse };
})();
