/** Piece profile. Each async callback owns one mounted panel, never the next open piece. */
const PieceWorkspace = (() => {
    const keys = ["uts", "ys", "el", "hb"];
    const elements = ["Al", "Si", "Mg", "Cu", "Fe", "Mn", "Zn", "Ti"];
    const minKey = key => "min" + key[0].toUpperCase() + key.slice(1);
    const canEdit = piece => !piece.archivedAt && hasPermission("MANAGE_PIECE_TENSILE_LIMITS");
    const canViewChemistry = () => hasPermission("VIEW_SPECTROMETRY");
    const number = value => escapeHtml(formatTensileNumber(value));
    const flask = '<i class="fi fi-rr-flask" aria-hidden="true"></i>';

    function limitsMarkup(piece, tests) {
        const pending = tests.filter(t => t.status === "PENDING_REVIEW");
        return `<section class="piece-panel" aria-label="حداقل خواص مکانیکی">
            <div class="piece-heading"><h3><span class="piece-flow-icon" aria-hidden="true">${STAGE_ICON_TENSILE}</span>حداقل خواص مکانیکی</h3>
            <span class="piece-basis" data-basis></span>
            ${canEdit(piece) ? '<button type="button" class="btn btn-secondary btn-sm" data-limits>حداقل اختصاصی</button>' : ""}</div>
            <div class="piece-minima">${keys.map(k => `<div><bdi>${k.toUpperCase()}</bdi>
                <strong data-min="${k}">${number(piece[minKey(k)])}</strong></div>`).join("")}</div>
            ${pending.length ? `<div class="piece-pending">${pending.map(t =>
                `<button type="button" class="btn btn-secondary btn-sm" data-open-tests>تست ${number(t.testIndex)} · در انتظار تعیین‌تکلیف
                ${t.belowThreshold ? ' · زیر حد مجاز ' + escapeHtml((t.thresholdFailures || []).join("، ")) : ""}</button>`).join("")}</div>` : ""}
        </section>`;
    }

    function chemistryMarkup() {
        return canViewChemistry() ? `<section class="piece-panel" id="piece-chemistry" tabindex="-1">
            <div class="piece-heading"><h3>${flask} آزمون‌های کوانتومتری</h3><span>درصد وزنی</span></div>
            <div data-chemistry aria-live="polite">در حال دریافت آزمون‌ها…</div></section>` : "";
    }

    async function chemistryRows(piece, history, mounted) {
        const rows = [];
        for (let page = 0; mounted(); page++) {
            const result = await history({pieceNumber: piece.pieceNumber, projectCode: piece.projectCode,
                page, size: 100, ascending: false});
            // Piece numbers are unique only within a definition. Search results can span multiple rows.
            rows.push(...result.items.filter(row => row.pieceId === piece.id));
            if (!result.items.length || page + 1 >= (result.totalPages || 1)) break;
        }
        return rows;
    }

    async function loadChemistry(root, piece) {
        try {
            const rows = await chemistryRows(piece, SpectrometryAPI.history, () => root.isConnected);
            if (!root.isConnected) return;
            root.innerHTML = rows.length ? `<div class="piece-table-scroll" tabindex="0">
                <table class="data-table"><caption>${number(rows.length)} آزمون، جدیدترین در بالا</caption>
                <thead><tr><th scope="col">تاریخ آزمون</th>${elements.map(e => `<th scope="col">${e}</th>`).join("")}</tr></thead>
                <tbody>${rows.map(row => `<tr><td dir="ltr">${escapeHtml(isoToJalaliString(row.testDate))}</td>
                ${elements.map(e => `<td dir="ltr">${escapeHtml(row[e.toLowerCase()] ?? "—")}</td>`).join("")}</tr>`).join("")}
                </tbody></table></div>` : '<p class="history-empty">آزمونی برای این قطعه ثبت نشده است.</p>';
        } catch (error) {
            if (!root.isConnected) return;
            root.innerHTML = `<p role="alert">${escapeHtml(error.message)}</p><button class="btn btn-secondary btn-sm" type="button">تلاش مجدد</button>`;
            root.querySelector("button").onclick = () => {
                root.textContent = "در حال دریافت آزمون‌ها…";
                loadChemistry(root, piece);
            };
        }
    }

    function parseLimit(value) {
        const raw = value.trim().replace(/[۰-۹٠-٩]/g, ch => String(ch.charCodeAt(0) & 15)).replace("٫", ".");
        if (!raw) return null;
        if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(raw)) throw new Error("عدد مثبت یا صفر با حداکثر دو رقم اعشار وارد کنید.");
        return Number(raw);
    }

    function buildChange(view, inputs, reset, reason) {
        const body = {version: view.version, base: view.base, reset, reason: reason.trim()};
        if (!body.reason) throw new Error("دلیل تغییر را بنویسید.");
        for (const k of keys) {
            const value = reset ? null : parseLimit(inputs[k]);
            if (value != null && view.base[k] != null && value <= view.base[k] && value !== view.overrides?.[k]) {
                throw new Error(`حداقل ${k.toUpperCase()} باید از حد ردیف بالاتر باشد.`);
            }
            body[k] = value;
        }
        if (!reset && keys.every(k => body[k] == null)) throw new Error("برای حذف همهٔ مقادیر، بازگشت به ردیف را انتخاب کنید.");
        return body;
    }

    async function history(form, piece, page = 0) {
        const panel = form.querySelector("[data-history]");
        panel.textContent = "در حال دریافت سابقه…";
        try {
            const data = await RecordEditAPI.history("piece-limits", piece.id, page);
            if (!panel.isConnected) return;
            panel.innerHTML = data.items.map(item => {
                const before = JSON.parse(item.beforeState);
                const after = JSON.parse(item.afterState);
                const values = keys.map(k => `<bdi dir="ltr">${k.toUpperCase()} ${number(before.effective[k])} → ${number(after.limits.effective[k])}</bdi>`).join(" · ");
                return `<div class="note-row"><strong>${escapeHtml(item.actorUsername)} · ${escapeHtml(formatDateTime(item.occurredAt))}</strong>
                    <p>${escapeHtml(after.reason)}</p><p>${values}</p></div>`;
            }).join("") || "هنوز تغییری ثبت نشده است.";
            if (data.totalPages > 1) {
                for (const [label, next] of [["قبلی", page - 1], ["بعدی", page + 1]]) {
                    const control = document.createElement("button");
                    control.type = "button";
                    control.className = "btn btn-secondary btn-sm";
                    control.textContent = label;
                    control.disabled = next < 0 || next >= data.totalPages;
                    control.onclick = () => history(form, piece, next);
                    panel.append(control);
                }
            }
        } catch (error) { panel.textContent = error.message; }
    }

    function compareSamples(tests, limits) {
        const active = keys.filter(k => limits[k] != null);
        return tests.filter(t => t.status === "PENDING_REVIEW" && !t.disposition).flatMap(test =>
            (test.samples || []).map(sample => {
                const missing = active.filter(k => sample[k] == null);
                const failed = active.filter(k => sample[k] != null && sample[k] < limits[k]);
                return { test: test.testIndex, sample: sample.sampleLabel || sample.sampleIndex, failed, missing };
            })
        );
    }

    function previewMarkup(tests, limits) {
        const rows = compareSamples(tests, limits);
        if (!rows.length) return "نمونهٔ باز برای مقایسه وجود ندارد.";
        if (keys.every(k => limits[k] == null)) return "حداقلی برای مقایسه تعریف نشده است.";
        return rows.map(({test, sample, failed, missing}) => {
            const labels = [];
            if (failed.length) labels.push("زیر حد مجاز " + failed.join("، ").toUpperCase());
            if (missing.length) labels.push("فاقد مقدار " + missing.join("، ").toUpperCase());
            return `<div>تست ${number(test)} · نمونه ${escapeHtml(sample)} ·
                <strong class="${failed.length ? "limit-failure" : ""}">${labels.join(" / ") || "در محدودهٔ مجاز"}</strong></div>`;
        }).join("");
    }

    function editor(piece, view, tests) {
        openNestedModal(`حداقل اختصاصی قطعه ${piece.pieceNumber}`, `<form id="piece-limit-form">
            <p class="form-hint">خانهٔ خالی از ردیف پیروی می‌کند. تغییر حداقل، تست‌های باز را دوباره مقایسه می‌کند و قطعه را جابه‌جا نمی‌کند.</p>
            <div class="piece-table-scroll"><table class="data-table"><thead><tr>
            <th>خاصیت</th><th>ردیف</th><th>اختصاصی</th><th>مؤثر</th></tr></thead>
            <tbody>${keys.map(k => `<tr><th><label for="limit-${k}">${k.toUpperCase()}</label></th>
            <td>${number(view.base[k])}</td><td><input dir="ltr" inputmode="decimal" id="limit-${k}" name="${k}"
            value="${escapeHtml(view.overrides?.[k] ?? "")}" placeholder="مطابق ردیف"></td>
            <td><output for="limit-${k}" data-output="${k}"></output></td></tr>`).join("")}</tbody></table></div>
            ${view.overrides ? '<label class="inline-check"><input name="useRow" type="checkbox">بازگشت همهٔ خواص به حداقل ردیف</label>' : ""}
            <section class="piece-impact"><h4>پیش‌نمایش اثر تغییر بر نمونه‌های باز این قطعه</h4>
                <div data-impact aria-live="polite"></div></section>
            <div class="form-group"><label for="limit-reason">دلیل تغییر</label>
                <textarea name="reason" id="limit-reason" maxlength="500" required rows="2"></textarea></div>
            <div role="alert" data-error></div><div class="form-actions">
            <button type="submit" class="btn btn-primary">ذخیره برای این قطعه</button>
            <button type="button" class="btn btn-secondary" data-cancel>انصراف</button></div>
            <details><summary>سابقهٔ تغییرات</summary><div data-history></div></details></form>`);
        const form = document.getElementById("piece-limit-form");
        const fields = form.elements;
        const reset = () => Boolean(fields.useRow?.checked);
        const preview = () => {
            const limits = {};
            let valid = true;
            for (const k of keys) {
                const out = form.querySelector(`[data-output="${k}"]`);
                fields[k].disabled = reset();
                try {
                    const value = reset() ? null : parseLimit(fields[k].value);
                    limits[k] = value == null ? view.base[k] : Math.max(view.base[k] ?? 0, value);
                    out.textContent = formatTensileNumber(limits[k]);
                } catch { valid = false; out.textContent = "نامعتبر"; }
            }
            form.querySelector("[data-impact]").innerHTML = valid ? previewMarkup(tests, limits) : "مقدار نامعتبر را اصلاح کنید.";
        };
        form.oninput = preview;
        preview();
        form.querySelector("details").ontoggle = event => { if (event.target.open) history(form, piece); };
        form.querySelector("[data-cancel]").onclick = closeNestedModal;
        form.onsubmit = async event => {
            event.preventDefault();
            const btn = form.querySelector('[type="submit"]');
            if (btn.disabled) return;
            btn.disabled = true;
            const root = document.querySelector(".piece-workspace");
            try {
                const values = Object.fromEntries(keys.map(k => [k, fields[k].value]));
                await PieceLimitsAPI.update(piece.id, buildChange(view, values, reset(), fields.reason.value));
                if (!root?.isConnected || !form.isConnected) return;
                closeNestedModal();
                showToast("حداقل‌های اختصاصی قطعه ذخیره شدند");
                await openPieceProfile(piece.id);
            } catch (error) {
                form.querySelector("[data-error]").textContent = error.message;
            } finally { btn.disabled = false; }
        };
    }

    function attach(piece) {
        const root = document.querySelector(".piece-workspace");
        const chemistry = root.querySelector("[data-chemistry]");
        if (chemistry) {
            loadChemistry(chemistry, piece);
            root.querySelector("[data-chem-link]").onclick = () => chemistry.parentElement.focus();
        }
        root.querySelectorAll("[data-open-tests]").forEach(b => b.onclick = () => openTensileModal(piece));
        const edit = root.querySelector("[data-limits]");
        const source = root.querySelector("[data-basis]");
        if (edit) edit.onclick = async () => {
            edit.disabled = true;
            try {
                const [view, tests] = await Promise.all([
                    PieceLimitsAPI.read(piece.id), TensileTestAPI.getByPiece(piece.id)
                ]);
                if (edit.isConnected && !document.getElementById("nested-modal-overlay").classList.contains("active")) editor(piece, view, tests);
            } catch (error) { if (edit.isConnected) showToast(error.message, "error"); }
            finally { edit.disabled = false; }
        };
        PieceLimitsAPI.read(piece.id).then(view => {
            if (!root.isConnected || !view?.effective) return;
            source.textContent = view.overrides ? "دارای حداقل اختصاصی" : "مطابق ردیف قطعه";
            for (const k of keys) {
                const field = root.querySelector(`[data-min="${k}"]`);
                piece[minKey(k)] = view.effective[k];
                field.textContent = formatTensileNumber(view.effective[k]);
                const value = view.overrides?.[k];
                const higher = value != null && (view.base[k] == null || value > view.base[k]);
                field.parentElement.classList.toggle("is-specific", higher);
                if (value != null) {
                    const info = document.createElement("small");
                    info.textContent = higher ? "ردیف " + formatTensileNumber(view.base[k]) : "حد ردیف اعمال شده";
                    field.parentElement.append(info);
                }
            }
        }).catch(() => { source.textContent = "منبع حداقل‌ها دریافت نشد"; });
    }

    return {attach, compareSamples, limitsMarkup, chemistryMarkup, chemistryRows, parseLimit, buildChange, canViewChemistry};
})();
