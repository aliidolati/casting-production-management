// A course seal and the two footer signatures belong to the selected report.
async function rtProfileStamp(id) {
    const box = document.getElementById("rt-personal-stamp");
    if (!box) return;
    try {
        const {code} = await RadiographyStampAPI.code(id);
        if (!box.isConnected) return;
        box.innerHTML = `<form class="rt-code-form">
            <strong>مهر تأیید کورس</strong><span class="rt-ink" dir="ltr"></span>
            ${isManager() ? `<input aria-label="دو حرف انگلیسی" dir="ltr" maxlength="2" pattern="[a-zA-Z]{2}" placeholder="AD">
            <button type="submit" class="btn btn-secondary">ذخیره مهر</button>
            <small>دو حرف انگلیسی وارد کنید. برای حذف مهر، کادر را خالی بگذارید.</small>` : ""}</form>`;
        const preview = box.querySelector(".rt-ink");
        const input = box.querySelector("input");
        preview.textContent = code || "—";
        if (!input) return;
        input.value = code;
        input.oninput = () => preview.textContent = input.value.toUpperCase() || "—";
        box.querySelector("form").onsubmit = async event => {
            event.preventDefault();
            try {
                const saved = await RadiographyStampAPI.setCode(id, input.value);
                input.value = saved.code;
                preview.textContent = saved.code || "—";
                showToast("مهر تأیید کورس ذخیره شد");
            } catch (e) { showToast(e.message, "error"); }
        };
    } catch (e) { box.textContent = e.message; }
}

function rtResponsible() {
    const wf = RadiographyReportState.workflow;
    return wf?.open && wf.interpreter?.id === AuthState.user.id && hasPermission("INTERPRET_RADIOGRAPHY");
}

function rtFooterStamps(report, formal = {}) {
    const stamps = rwStampsMap([report?.interpreterStamp, report?.qualityStamp].filter(Boolean));
    return {interpreter: stamps.interpreter || formal.interpreter, manager: stamps.manager || formal.manager};
}

function rtFooterButtons(canFill) {
    if (RadiographyReportState.piece.archivedAt || (!currentReport() && !canFill)) return "";
    const report = currentReport();
    function button(type, title, stamp, canSign) {
        if (stamp && stamp.userId !== AuthState.user.id) return "";
        if (!stamp && !canSign) return "";
        return `<button type="button" class="btn btn-secondary btn-sm" data-rt-sign="${type}"
                data-remove="${!!stamp}">${stamp ? "حذف مهر من" : "تأیید گزارش"} (${title})</button>`;
    }
    return button("INTERPRETER","مفسر",report?.interpreterStamp,rtResponsible())
        + button("MANAGER","کنترل کیفیت",report?.qualityStamp,hasPermission("REVIEW_RADIOGRAPHY_REPORT"));
}

function rtCourseActions(line, canFill) {
    if (RadiographyReportState.piece.archivedAt) return [];
    const c = line.courseReview;
    const pending = c?.state === "PENDING";
    const choices = [];
    if (canFill) choices.push(["DEFECT","افزودن عیب"]);
    if (c?.state === "APPROVED") {
        if (c.userId === AuthState.user.id) {
            choices.push(["REMOVE","حذف مهر من"]);
            if (rtResponsible()) choices.push(["ASSIGN","ارسال برای تأیید کورس"]);
        }
        return choices;
    }
    if (rtResponsible() && (line.id || canFill) && !(pending && c.userId === AuthState.user.id)) {
        choices.push(["ASSIGN", pending ? "تغییر تأییدکننده" : "ارسال برای تأیید کورس"]);
        if (pending) choices.push(["WITHDRAW","لغو ارجاع"]);
        else choices.push(["APPROVE","تأیید کورس با مهر من"]);
    }
    if (pending && c.userId === AuthState.user.id) {
        choices.push(["APPROVE","تأیید کورس با مهر من"], ["RETURN","برگشت برای اصلاح"]);
    }
    return choices;
}

function rtCourseMarkup(line, live, canFill) {
    const c = line.courseReview;
    const seal = c?.state === "APPROVED" ? `<span dir="ltr" title="${escapeHtml(c.name)}" class="rt-ink">${escapeHtml(c.code)}</span>` : "";
    if (!live) return seal;
    const status = c?.state === "RETURNED" ? "برگشت برای اصلاح" : c?.state === "PENDING" ? "در انتظار تأیید" : "";
    const menu = c || rtCourseActions(line, canFill).length
        ? `<button type="button" class="rt-more no-print ${status ? "rt-" + c.state : ""}" aria-label="عملیات کورس ${escapeHtml(line.courseCode)}" title="${status || "عملیات کورس"}" aria-haspopup="dialog">⋮</button>` : "";
    return seal + menu;
}

function rtStampDialog(title, body) {
    const dialog = document.createElement("dialog");
    dialog.className = "rt-actions-dialog";
    dialog.dir = "rtl";
    dialog.setAttribute("aria-label", title);
    dialog.innerHTML = `<h3>${escapeHtml(title)}</h3>${body}
        <p role="alert" class="rt-action-error"></p>
        <button type="button" class="btn btn-secondary" data-dismiss>بستن</button>`;
    document.body.append(dialog);
    dialog.querySelector("[data-dismiss]").onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    dialog.onkeydown = e => e.stopPropagation();
    dialog.showModal();
    return dialog;
}

function rtRunAction(dialog, work) {
    const buttons = [...dialog.querySelectorAll("button")];
    buttons.forEach(b => b.disabled = true);
    dialog.oncancel = e => e.preventDefault();
    work().then(async () => {
        dialog.close();
        await reloadRadiographyReportModal();
        if (document.getElementById("task-workflow-region") && typeof refreshTaskDetail === "function")
            await refreshTaskDetail();
    }).catch(e => {
        if (dialog.open) dialog.querySelector("[role=alert]").textContent = e.message;
        else showToast(e.message, "error");
    }).finally(() => {
        buttons.forEach(b => b.disabled = false);
        dialog.oncancel = null;
    });
}

// Removing a seal uses the revision the signer saw. Never save an unrelated edit as a side effect.
function rtCheckSavedBeforeRemoval() {
    if (!canFillRadiographyReport()) return;
    const inputs = document.querySelectorAll("#rt-pages input");
    if ([...inputs].some(input => input.type === "radio"
            ? input.checked !== input.defaultChecked : input.value !== input.defaultValue)) {
        throw new Error("قبل از حذف مهر، تغییرات گزارش را ذخیره کنید یا به حالت قبل برگردانید.");
    }
}

function rtCourseMenu(line) {
    const c = line.courseReview;
    const state = {PENDING:"در انتظار تأیید", APPROVED:"تأیید شده", RETURNED:"برگشت برای اصلاح"};
    const items = rtCourseActions(line, canFillRadiographyReport());
    const dialog = rtStampDialog("کورس " + line.courseCode,
        (c ? `<p>${state[c.state]} · ${escapeHtml(c.name)} · ${escapeHtml(taskFormatDateTime(c.changedAt))}</p>
            ${c.reason ? `<p>${escapeHtml(c.reason)}</p>` : ""}` : "") +
        `<div class="rt-action-items">${items.map(([action,label]) =>
            `<button type="button" data-action="${action}" class="btn btn-secondary ${action === "DEFECT" ? "btn-rt-add-defect" : ""}">${label}</button>`).join("")}</div>`);
    const box = dialog.querySelector(".rt-action-items");
    box.onclick = async event => {
        const action = event.target.dataset.action;
        if (!action) return;
        if (action === "DEFECT") {
            dialog.close();
            showReportLineDefectForm(line.templateLineId, line.courseCode);
            return;
        }
        const label = event.target.textContent;
        const piece = RadiographyReportState.piece;
        const editable = action !== "REMOVE" && canFillRadiographyReport();
        box.innerHTML = "<p>در حال دریافت اطلاعات…</p>";
        try {
            let field = "";
            if (action === "REMOVE") {
                field = `<p>مهر شما از این کورس حذف شود؟${c.taskId ? " وظیفه تأیید دوباره برای شما باز می‌شود." : ""}</p>`;
            }
            if (action === "ASSIGN") {
                const users = await RadiographyStampAPI.candidates(piece.id);
                if (!users.length) throw new Error("کاربر دیگری با مهر فعال وجود ندارد");
                field = `<label>تأییدکننده<select name="userId" required><option value="">انتخاب کنید</option>
                    ${users.map(u => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.name)} (${escapeHtml(u.code)})</option>`).join("")}</select></label>`;
            } else if (action === "RETURN") {
                field = '<label>دلیل برگشت<textarea name="reason" maxlength="500" required></textarea></label>';
            }
            box.innerHTML = `<form>${field}${editable ? "<small>تغییرات فرم ابتدا ذخیره می‌شوند.</small>" : ""}
                <button type="submit" class="btn btn-primary">${escapeHtml(label)}</button></form>`;
            box.querySelector("form").onsubmit = e => {
                e.preventDefault();
                const data = Object.fromEntries(new FormData(e.target));
                rtRunAction(dialog, async () => {
                    if (action === "REMOVE") rtCheckSavedBeforeRemoval();
                    let target = line;
                    if (editable) {
                        const report = await saveReportQuietly();
                        target = report.lines.find(l => l.templateLineId === line.templateLineId);
                        if (line.id && c?.state === "PENDING" && target.reviewRevision !== line.reviewRevision)
                            throw new Error("کورس تغییر کرده است. گزارش را دوباره باز کنید");
                    }
                    await RadiographyStampAPI.decide(piece.id, target.id, {action, revision:target.reviewRevision, ...data});
                    showToast(action === "REMOVE" ? "مهر کورس حذف شد" : "عملیات کورس ثبت شد");
                });
            };
        } catch (e) { box.textContent = e.message; }
    };
}

function rtBindStamps(pages) {
    pages.addEventListener("click", e => {
        const row = e.target.closest(".rt-more")?.closest("tr");
        if (row) rtCourseMenu(currentReportLines().find(l => l.templateLineId === row.dataset.templateLineId));
    });
    document.querySelectorAll("[data-rt-sign]").forEach(button => button.onclick = () => {
        const remove = button.dataset.remove === "true";
        const editable = !remove && canFillRadiographyReport();
        const dialog = rtStampDialog(button.textContent,
            `<p>${editable ? "تغییرات فرم ذخیره می‌شود. " : ""}${remove ? "مهر و امضای شما از این کادر در گزارش جاری حذف شود؟" : "امضای پروفایل شما در کادر انتخاب‌شده این گزارش ثبت شود؟"}</p>
            <button class="btn btn-primary" type="button" data-confirm>${remove ? "حذف مهر من" : "ثبت مهر و امضای من"}</button>`);
        dialog.querySelector("[data-confirm]").onclick = () => rtRunAction(dialog, async () => {
            if (remove) rtCheckSavedBeforeRemoval();
            const report = editable ? await saveReportQuietly() : currentReport();
            const operation = remove ? RadiographyStampAPI.remove : RadiographyStampAPI.sign;
            await operation(report.pieceId, report.id, button.dataset.rtSign);
            showToast(remove ? "مهر گزارش حذف شد" : "تأیید گزارش ثبت شد");
        });
    });
}
