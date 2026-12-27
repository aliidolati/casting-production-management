/**
 * radiography-workflow.js
 * گردش‌کار تفسیر رادیوگرافی: تخصیص مفسر، نمودار مراحل، پنل وظیفه/قطعه، پنجره‌ی تأیید مفسر،
 * بازبینی و تأیید/رد مدیر، نمایش و چاپ گزارش مهرشده و مهر پروفایل.
 *
 * همه‌ی قوانین (مجوز، وضعیت، مهر، تغییر مرحله‌ی قطعه) در سرور اعمال می‌شود؛ این فایل فقط
 * نمایش می‌دهد و درخواست می‌فرستد. هیچ شناسه‌ای از کلاینت برای تغییر مرحله ارسال نمی‌شود.
 */

const RW_STATUS_LABELS = {
    INTERPRETER_ASSIGNED: "مفسر تخصیص داده شد",
    REPORT_IN_PROGRESS: "گزارش در حال تکمیل",
    MANAGER_REVIEW: "در انتظار تأیید مدیر",
    REINTERPRETATION_REQUIRED: "نیازمند تفسیر مجدد",
    MANAGER_APPROVED: "تأیید نهایی شد",
    CANCELLED: "لغو شد",
};

const RW_VERSION_LABELS = {
    ORIGINAL: "گزارش اصلی",
    INTERPRETER_APPROVED: "تأییدشده توسط مفسر",
    MANAGER_FINAL: "نسخه‌ی نهایی (تأیید مدیر)",
};

const RW_EVENT_LABELS = {
    RADIOGRAPHY_INTERPRETER_ASSIGNED: "تخصیص مفسر",
    RADIOGRAPHY_COURSE_STAMPED: "ثبت مهر تأیید کورس",
    RADIOGRAPHY_COURSE_STAMP_REMOVED: "حذف مهر تأیید کورس",
    RADIOGRAPHY_REPORT_STARTED: "شروع تکمیل گزارش",
    RADIOGRAPHY_REPORT_ISSUED: "صدور گزارش",
    RADIOGRAPHY_INTERPRETER_APPROVED: "تأیید مفسر",
    RADIOGRAPHY_MANAGER_REVIEW_STARTED: "شروع بررسی مدیر",
    RADIOGRAPHY_MANAGER_APPROVED: "تأیید نهایی مدیر",
    RADIOGRAPHY_MANAGER_REJECTED: "رد گزارش توسط مدیر",
    RADIOGRAPHY_REINTERPRETATION_REQUESTED: "درخواست تفسیر مجدد",
    RADIOGRAPHY_INTERPRETER_REASSIGNED: "تغییر مفسر",
    RADIOGRAPHY_WORKFLOW_CANCELLED: "لغو گردش‌کار",
    PART_STAGE_CHANGED: "تغییر مرحله‌ی قطعه",
};

function rwStatusBadge(status) {
    return `<span class="rw-status rw-status-${String(status).toLowerCase()}">${escapeHtml(RW_STATUS_LABELS[status] || status)}</span>`;
}

function rwNeedsSignature() {
    return hasPermission("INTERPRET_RADIOGRAPHY") || hasPermission("REVIEW_RADIOGRAPHY_REPORT");
}

/* ===========================
   نمودار مراحل
   =========================== */

function rwStepperHtml(steps) {
    if (!steps || !steps.length) return "";
    const marks = { DONE: "✓", CURRENT: "●", PENDING: "○" };
    const stateText = { DONE: "انجام شد", CURRENT: "مرحله‌ی فعلی", PENDING: "در انتظار" };
    return `<ol class="rw-stepper" aria-label="مراحل گردش‌کار رادیوگرافی">
        ${steps
            .map(
                (s) => `<li class="rw-step is-${String(s.state).toLowerCase()}"${s.state === "CURRENT" ? ' aria-current="step"' : ""}>
                    <span class="rw-step-mark" aria-hidden="true">${marks[s.state] || "○"}</span>
                    <span class="rw-step-label">${escapeHtml(s.label)}</span>
                    <span class="rw-step-state">${stateText[s.state] || ""}</span>
                </li>`
            )
            .join("")}
    </ol>`;
}

/* ===========================
   پنل گردش‌کار (صفحه‌ی قطعه و جزئیات وظیفه)
   =========================== */

function rwApprovalLine(label, a) {
    if (!a) return "";
    return `<div class="rw-approval-line"><span class="rw-check" aria-hidden="true">✓</span>
        <span>${escapeHtml(label)}: <strong>${escapeHtml(a.approverName)}</strong></span>
        <span class="task-muted">${escapeHtml(taskFormatDateTime(a.approvedAt))}</span></div>`;
}

function rwPanelHtml(wf, { canAssign = false } = {}) {
    const perms = wf ? wf.permissions : null;
    const buttons = [];
    if (wf) {
        if (perms.canEditReport) buttons.push(["open-report", "باز کردن گزارش رادیوگرافی", "btn-secondary"]);
        if (perms.canIssue) buttons.push(["issue", "صدور و تأیید گزارش", "btn-primary"]);
        if (perms.canReview) buttons.push(["review", "بررسی گزارش و تصمیم‌گیری", "btn-primary"]);
        if (wf.status === "MANAGER_APPROVED") buttons.push(["final", "مشاهده‌ی گزارش نهایی", "btn-primary"]);
        else if (wf.versions && wf.versions.length > 1) buttons.push(["versions", "نسخه‌های گزارش", "btn-secondary"]);
        if (perms.canReassign) buttons.push(["reassign", "تغییر مفسر", "btn-secondary"]);
        if (perms.canCancel) buttons.push(["cancel", "لغو گردش‌کار", "btn-danger"]);
    }
    if (canAssign) buttons.push(["assign", wf ? "تخصیص مفسر جدید" : "تخصیص مفسر", "btn-primary"]);

    const rejection =
        wf && wf.status === "REINTERPRETATION_REQUIRED" && wf.rejectionReason
            ? `<div class="rw-reject-box" role="status"><strong>دلیل رد توسط مدیر${wf.rejectedBy ? ` (${escapeHtml(wf.rejectedBy)})` : ""}:</strong>
                 <p>${escapeHtml(wf.rejectionReason)}</p></div>`
            : "";
    const signatureWarn =
        wf && wf.open && (perms.canIssue || perms.canReview) && !perms.viewerHasSignature
            ? `<div class="rw-warn" role="alert">مهر شما در پروفایل ثبت نشده است؛ بدون مهر تأیید ممکن نیست.
                 <a href="#/profile/${AuthState.user.id}" data-rw-act="to-profile">ثبت مهر در پروفایل</a></div>`
            : "";

    const events =
        wf && wf.events && wf.events.length
            ? `<details class="rw-history"><summary>تاریخچه‌ی گردش‌کار (${taskNumber(wf.events.length)})</summary>
                <ul>${wf.events
                    .map(
                        (e) => `<li><strong>${escapeHtml(RW_EVENT_LABELS[e.action] || e.action)}</strong>
                            <span class="task-muted">${escapeHtml(e.actorName || "")} — ${escapeHtml(taskFormatDateTime(e.createdAt))}</span>
                            ${e.reason ? `<div class="rw-history-reason">${escapeHtml(e.reason)}</div>` : ""}</li>`
                    )
                    .join("")}</ul></details>`
            : "";

    return `
        <div class="rw-panel">
            ${
                wf
                    ? `<div class="rw-panel-head">
                         ${rwStatusBadge(wf.status)}
                         <span class="task-muted">دور ${taskNumber(wf.round)}</span>
                       </div>
                       <dl class="rw-meta">
                         <div><dt>مفسر</dt><dd>${taskPersonHtml(wf.interpreter)}</dd></div>
                         <div><dt>تخصیص‌دهنده</dt><dd>${taskPersonHtml(wf.assignedBy)}</dd></div>
                         <div><dt>زمان تخصیص</dt><dd>${escapeHtml(taskFormatDateTime(wf.assignedAt))}</dd></div>
                       </dl>
                       ${rwStepperHtml(wf.steps)}
                       ${rwApprovalLine("تأیید مفسر", wf.interpreterApproval)}
                       ${rwApprovalLine("تأیید مدیر", wf.managerApproval)}`
                    : `<p class="task-muted">این قطعه در مرحله‌ی تفسیر رادیوگرافی است و هنوز مفسری برای آن تخصیص داده نشده است.</p>`
            }
            ${rejection}
            ${signatureWarn}
            ${
                buttons.length
                    ? `<div class="rw-actions" role="group" aria-label="عملیات گردش‌کار رادیوگرافی">
                         ${buttons.map(([act, label, cls]) => `<button type="button" class="btn ${cls}" data-rw-act="${act}">${escapeHtml(label)}</button>`).join("")}
                       </div>`
                    : ""
            }
            ${events}
        </div>`;
}

/**
 * ctx: { pieceId, onChange: async () => void }  — onChange بعد از هر تغییر موفق برای بازآفرینی صفحه
 */
function rwBindPanel(root, wf, ctx) {
    root.querySelectorAll("[data-rw-act]").forEach((el) => {
        if (el.dataset.rwAct === "to-profile") {
            el.addEventListener("click", () => closeModal());
            return;
        }
        el.addEventListener("click", () =>
            withButtonLoader(el, async () => {
                try {
                    await rwHandleAction(el.dataset.rwAct, wf, ctx);
                } catch (error) {
                    showToast(error.message, "error");
                }
            })
        );
    });
}

async function rwHandleAction(act, wf, ctx) {
    switch (act) {
        case "assign":
            await openAssignInterpreterModal({ pieceId: ctx.pieceId, workflow: null }, ctx.onChange);
            break;
        case "reassign":
            await openAssignInterpreterModal({ pieceId: wf.pieceId, workflow: wf }, ctx.onChange);
            break;
        case "cancel":
            await rwCancelWorkflow(wf, ctx);
            break;
        case "open-report": {
            const piece = await PieceAPI.getById(wf.pieceId);
            await openRadiographyReportModal(piece);
            break;
        }
        case "issue":
            await rwIssueAndApprove(wf, ctx);
            break;
        case "review":
            await openWorkflowReview(wf.id, ctx);
            break;
        case "final": {
            const finalVersion = (wf.versions || []).find((v) => v.kind === "MANAGER_FINAL");
            await openWorkflowDocument(wf.id, finalVersion ? finalVersion.id : null, ctx);
            break;
        }
        case "versions":
            await openWorkflowDocument(wf.id, null, ctx);
            break;
        default:
            break;
    }
}

async function loadPieceRadiographyWorkflow(piece) {
    const region = document.getElementById("profile-radiography-workflow");
    if (!region || !piece || piece.archivedAt) return;
    let state;
    try {
        state = await RadiographyWorkflowAPI.pieceState(piece.id);
    } catch (error) {
        return; // نمایش این بخش اختیاری است؛ خطا نباید پروفایل قطعه را مختل کند
    }
    if (typeof syncRadiographyEditControls === "function") {
        syncRadiographyEditControls(!state.workflow || !state.workflow.open || state.workflow.permissions.canEditReport);
    }
    const live = document.getElementById("profile-radiography-workflow");
    if (!live || (!state.workflow && !state.canAssign)) {
        if (live) live.innerHTML = "";
        return;
    }
    live.innerHTML = `<section class="rw-card" aria-labelledby="rw-title">
        <h3 class="rw-title" id="rw-title">گردش‌کار تفسیر رادیوگرافی</h3>
        ${rwPanelHtml(state.workflow, { canAssign: state.canAssign })}
    </section>`;
    rwBindPanel(live, state.workflow, {
        pieceId: piece.id,
        onChange: async () => {
            const fresh = await PieceAPI.getById(piece.id).catch(() => piece);
            piece.currentStage = fresh.currentStage;
            piece.radiographySubStage = fresh.radiographySubStage;
            if (typeof loadTracking === "function") loadTracking();
            await openPieceProfile(piece.id);
        },
    });
}

async function loadTaskWorkflowPanel(task) {
    const region = document.getElementById("task-workflow-region");
    if (!region || !task.workflowId) return;
    if (task.taskType === "RADIOGRAPHY_COURSE_APPROVAL") {
        if (!task.part) return;
        region.innerHTML = '<button class="btn btn-primary" type="button">مشاهده و بررسی کورس</button>';
        region.firstElementChild.onclick = async () => {
            try {
                await openRadiographyReportModal(await PieceAPI.getById(task.part.id), task.workflowId);
            } catch (e) { showToast(e.message, "error"); }
        };
        return;
    }
    let wf;
    try {
        wf = await RadiographyWorkflowAPI.get(task.workflowId);
    } catch (error) {
        region.innerHTML = "";
        return;
    }
    const live = document.getElementById("task-workflow-region");
    if (!live) return;
    live.innerHTML = `<section class="task-card rw-card" aria-labelledby="rw-title">
        <h3 class="task-card-title" id="rw-title">گردش‌کار رادیوگرافی</h3>
        ${rwPanelHtml(wf)}
    </section>`;
    rwBindPanel(live, wf, {
        pieceId: wf.pieceId,
        onChange: async () => {
            await refreshTaskDetail();
        },
    });
}

/* ===========================
   تخصیص / تغییر مفسر / لغو
   =========================== */

async function openAssignInterpreterModal({ pieceId, workflow }, onDone) {
    const interpreters = await RadiographyWorkflowAPI.interpreters();
    const title = workflow ? "تغییر مفسر" : "تخصیص مفسر رادیوگرافی";
    if (!interpreters.length) {
        openNestedModal(
            title,
            `<p class="task-muted">هیچ کاربر فعالی با مجوز «تفسیر رادیوگرافی» وجود ندارد. ابتدا از بخش مدیریت کاربران این مجوز را به مفسر بدهید.</p>
             <div class="form-actions"><button type="button" class="btn btn-secondary" id="rw-assign-close">بستن</button></div>`
        );
        document.getElementById("rw-assign-close")?.addEventListener("click", closeNestedModal);
        return;
    }
    openNestedModal(
        title,
        `<form id="rw-assign-form" class="rw-assign-form">
            <p class="task-muted">وظیفه‌ی «تفسیر رادیوگرافی» با اولویت زیاد برای مفسر انتخابی ساخته می‌شود.</p>
            <div class="form-group">
                <label for="rw-interpreter-select">مفسر</label>
                <select id="rw-interpreter-select" required>
                    <option value="">— انتخاب کنید —</option>
                    ${interpreters
                        .filter((u) => !workflow || !workflow.interpreter || u.id !== workflow.interpreter.id)
                        .map(
                            (u) =>
                                `<option value="${u.id}">${escapeHtml(u.fullName || u.username)}${u.department ? ` — ${escapeHtml(u.department)}` : ""}</option>`
                        )
                        .join("")}
                </select>
            </div>
            <div class="form-error" id="rw-assign-error" role="alert"></div>
            <div class="form-actions">
                <button type="button" class="btn btn-secondary" id="rw-assign-cancel">انصراف</button>
                <button type="submit" class="btn btn-primary" id="rw-assign-submit">${workflow ? "تغییر مفسر" : "تخصیص و ساخت وظیفه"}</button>
            </div>
        </form>`
    );
    document.getElementById("rw-assign-cancel").addEventListener("click", closeNestedModal);
    document.getElementById("rw-assign-form").addEventListener("submit", async (event) => {
        event.preventDefault();
        const errorBox = document.getElementById("rw-assign-error");
        const interpreterId = document.getElementById("rw-interpreter-select").value;
        errorBox.textContent = "";
        if (!interpreterId) {
            errorBox.textContent = "مفسر را انتخاب کنید";
            return;
        }
        const submit = document.getElementById("rw-assign-submit");
        await withButtonLoader(submit, async () => {
            try {
                if (workflow) await RadiographyWorkflowAPI.reassign(workflow.id, interpreterId);
                else await RadiographyWorkflowAPI.assign(pieceId, interpreterId);
                closeNestedModal();
                showToast(workflow ? "مفسر تغییر کرد" : "مفسر تخصیص داده شد و وظیفه ساخته شد");
                if (onDone) await onDone();
            } catch (error) {
                errorBox.textContent = error.message;
            }
        });
    });
}

async function rwCancelWorkflow(wf, ctx) {
    const result = await taskConfirm({
        title: "لغو گردش‌کار رادیوگرافی",
        message: "با لغو گردش‌کار، وظیفه‌های باز آن بسته می‌شوند و قطعه در مرحله‌ی تفسیر می‌ماند. ادامه می‌دهید؟",
        confirmText: "لغو گردش‌کار",
        danger: true,
        reasonLabel: "دلیل لغو (اختیاری)",
    });
    if (!result.confirmed) return;
    await RadiographyWorkflowAPI.cancel(wf.id, result.reason);
    showToast("گردش‌کار لغو شد");
    if (ctx.onChange) await ctx.onChange();
}

/* ===========================
   صدور و تأیید مفسر
   =========================== */

async function rwIssueAndApprove(wf, ctx) {
    if (!wf.permissions.viewerHasSignature) {
        const go = await taskConfirm({
            title: "مهر ثبت نشده است",
            message: "برای صدور و تأیید گزارش باید مهر شما در پروفایل ثبت شده باشد.",
            confirmText: "رفتن به پروفایل",
        });
        if (go.confirmed) {
            closeModal();
            taskNavigate(`#/profile/${AuthState.user.id}`);
        }
        return;
    }
    const result = await taskConfirm({
        title: "صدور و تأیید گزارش رادیوگرافی",
        message:
            "آیا از صحت اطلاعات گزارش رادیوگرافی اطمینان دارید؟\n" +
            "پس از تأیید، گزارش با نام و مهر شما برای تأیید مدیر ارسال می‌شود و دیگر قابل ویرایش نخواهد بود.",
        confirmText: "تأیید و صدور",
    });
    if (!result.confirmed) return;
    await RadiographyWorkflowAPI.interpreterApprove(wf.id);
    showToast("گزارش صادر شد و برای تأیید مدیر ارسال گردید");
    if (ctx.onChange) await ctx.onChange();
}

/* ===========================
   بازبینی مدیر
   =========================== */

async function openWorkflowReview(workflowId, ctx) {
    const wf = await RadiographyWorkflowAPI.get(workflowId);
    const candidates = (wf.versions || []).filter((v) => v.kind === "INTERPRETER_APPROVED");
    const version = candidates.length
        ? candidates.reduce((a, b) => (b.versionNo > a.versionNo ? b : a))
        : (wf.versions || [])[wf.versions.length - 1];
    if (!version) {
        showToast("نسخه‌ای از گزارش برای بررسی وجود ندارد", "error");
        return;
    }
    await openWorkflowDocument(workflowId, version.id, { ...ctx, review: true }, wf);
}

async function rwManagerApprove(wf, ctx) {
    if (!wf.permissions.canApprove) throw new Error("تأیید نهایی گزارش خودتان مجاز نیست؛ مدیر مستثناست");
    if (!wf.permissions.viewerHasSignature) {
        const go = await taskConfirm({
            title: "مهر ثبت نشده است",
            message: "برای تأیید نهایی باید مهر شما در پروفایل ثبت شده باشد.",
            confirmText: "رفتن به پروفایل",
        });
        if (go.confirmed) {
            closeModal();
            taskNavigate(`#/profile/${AuthState.user.id}`);
        }
        return;
    }
    const result = await taskConfirm({
        title: "تأیید نهایی گزارش رادیوگرافی",
        message:
            "آیا گزارش رادیوگرافی را تأیید می‌کنید؟\n" +
            "با تأیید نهایی، گزارش با نام و مهر شما نهایی می‌شود و قطعه به مرحله‌ی بعد (VT) منتقل خواهد شد.",
        confirmText: "تأیید و نهایی‌سازی",
    });
    if (!result.confirmed) return;
    await RadiographyWorkflowAPI.managerApprove(wf.id);
    closeModal();
    showToast("گزارش تأیید نهایی شد و قطعه به مرحله‌ی بعد منتقل شد");
    if (ctx && ctx.onChange) await ctx.onChange();
}

async function rwManagerReject(wf, ctx) {
    let reason = "";
    // دلیل رد اجباری است؛ تا زمانی که خالی باشد پنجره دوباره باز می‌شود (یا کاربر انصراف دهد)
    for (;;) {
        const result = await taskConfirm({
            title: "رد گزارش رادیوگرافی",
            message: "گزارش برای تفسیر مجدد به مفسر بازگردانده می‌شود و قطعه در مرحله‌ی تفسیر می‌ماند.",
            confirmText: "رد گزارش",
            danger: true,
            reasonLabel: "دلیل رد (الزامی)",
        });
        if (!result.confirmed) return;
        if (result.reason) {
            reason = result.reason;
            break;
        }
        showToast("نوشتن دلیل رد الزامی است", "error");
    }
    await RadiographyWorkflowAPI.managerReject(wf.id, reason);
    closeModal();
    showToast("گزارش رد شد و برای تفسیر مجدد به مفسر بازگشت");
    if (ctx && ctx.onChange) await ctx.onChange();
}

/* ===========================
   سند مهرشده (نمایش و چاپ)
   =========================== */

function rwSafeImageSrc(dataUrl) {
    return typeof dataUrl === "string" && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(dataUrl) ? dataUrl : "";
}

const RW_LAYOUT = {
    scale: ["اندازه", 50, 200, 150, "٪"],
    opacity: ["شفافیت مهر (۱۰۰٪ پررنگ)", 10, 100, 100, "٪"],
    rotation: ["چرخش", -15, 15, 0, "°"],
    x: ["موقعیت افقی", -100, 100, 0, "٪"],
    y: ["موقعیت عمودی", -100, 100, 0, "٪"],
};

function rwStampLayout(values) {
    const layout = Object.fromEntries(Object.entries(RW_LAYOUT).map(([key, [, min, max, fallback]]) => {
        const value = values?.[key];
        return [key, Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback];
    }));
    for (const key of ["interpreterPosition", "qualityPosition"]) {
        const pos = values?.[key];
        if (pos && [pos.x, pos.y].every(v => Number.isInteger(v) && v >= 0 && v <= 10000)) {
            layout[key] = {x: pos.x, y: pos.y};
        }
    }
    return layout;
}

function rwStampHtml(a) {
    const src = rwSafeImageSrc(a.signatureDataUrl);
    const layout = escapeHtml(JSON.stringify(rwStampLayout(a.layout)));
    return `<div class="rw-sign-stamp">
        <div class="rw-stamp-info">
            <div class="rw-stamp-name">${escapeHtml(a.approverName || "")}</div>
            <div class="rw-stamp-when">${escapeHtml(taskFormatDate(a.approvedAt))}</div>
        </div>
        <div class="rw-stamp-sign" dir="ltr">${src ? `<img draggable="false" src="${src}" data-layout="${layout}"
            data-position="${a.type === "MANAGER" ? "qualityPosition" : "interpreterPosition"}"
            alt="مهر ${escapeHtml(a.approverName || "")}" />` : ""}</div>
    </div>`;
}

// Keep the physical image size independent of the drag surface. Old approvals
// have no footer coordinates and retain their original cell-relative layout.
function rwPositionStamp(img, layout = JSON.parse(img.dataset.layout)) {
    if (!img.naturalWidth) return;
    const {scale, opacity, rotation, x, y} = layout;
    const angle = Math.abs(rotation) * Math.PI / 180;
    const w = img.naturalWidth, h = img.naturalHeight;
    const rotatedW = w * Math.cos(angle) + h * Math.sin(angle);
    const rotatedH = h * Math.cos(angle) + w * Math.sin(angle);
    const ratio = Math.min(35 / rotatedW, 12 / rotatedH) * scale / 200;
    const pos = layout[img.dataset.position];
    img.parentElement.classList.toggle("rw-on-footer", !!pos);
    const centre = (value, half) => `clamp(${half}mm, ${value / 100}%, calc(100% - ${half}mm))`;
    Object.assign(img.style, {
        width: w * ratio + "mm", height: h * ratio + "mm",
        left: pos ? centre(pos.x, rotatedW * ratio / 2) : (50 + x * (1 - rotatedW * ratio / 35) / 2) + "%",
        top: pos ? centre(pos.y, rotatedH * ratio / 2) : (50 + y * (1 - rotatedH * ratio / 12) / 2) + "%",
        transform: `translate(-50%, -50%) rotate(${rotation}deg)`, opacity: opacity / 100
    });
}

function rwMountStampImages(root) {
    root.querySelectorAll(".rw-stamp-sign img").forEach(img => {
        if (img.complete) rwPositionStamp(img);
        else img.addEventListener("load", () => rwPositionStamp(img), { once: true });
    });
}

/** مهر مفسر → کادر «مفسر»؛ مهر مدیر → کادر «کنترل کیفیت» */
function rwStampsMap(approvals) {
    const approved = (approvals || []).filter((a) => a.decision === "APPROVED" || !a.decision);
    const last = (type) => approved.filter((a) => a.type === type).pop();
    const interpreter = last("INTERPRETER");
    const manager = last("MANAGER");
    return {
        interpreter: interpreter ? rwStampHtml(interpreter) : "",
        manager: manager ? rwStampHtml(manager) : "",
    };
}

function rwBuildDocumentPages(container, doc) {
    container.innerHTML = "";
    const footerStamps = rwStampsMap(doc.approvals);
    const reports = Array.isArray(doc.reports) ? doc.reports : [];
    if (!reports.length) {
        container.innerHTML = `<p class="task-muted">این نسخه گزارشی ندارد.</p>`;
        return;
    }
    reports.forEach((report) => {
        const block = document.createElement("div");
        block.className = "rw-doc-report";
        block.innerHTML = `<h4 class="rw-doc-report-title no-print">${escapeHtml(report.templateName || "گزارش رادیوگرافی")}</h4>
            <div class="rt-pages"></div>`;
        container.appendChild(block);
        const meta = {
            editable: false,
            // Older snapshots only have projectCode. Fall back to the document's current piece details.
            rowNum: report.rowNum ?? doc.rowNum,
            projectCode: report.projectCode || doc.projectCode || "",
            pieceNumber: report.pieceNumber ?? doc.pieceNumber,
            date: report.reportDate ? isoToJalaliString(report.reportDate) : "",
            reportNumber: report.reportNumber || "",
            requestNumber: report.requestNumber || "",
        };
        buildSheetPages(block.querySelector(".rt-pages"), {
            lines: report.lines || [],
            renderHeader: (pageIndex) => renderSheetHeader(meta, pageIndex),
            renderRow: (line, index) => renderRadiographyReportLineRow(line, index, false),
            footerStamps: rtFooterStamps(report, footerStamps),
        });
    });
}

/**
 * ctx: { review?: boolean, onChange?: fn }. اگر wf داده نشود دوباره از سرور گرفته می‌شود.
 */
async function openWorkflowDocument(workflowId, versionId, ctx = {}, wfPreloaded = null) {
    const wf = wfPreloaded || (await RadiographyWorkflowAPI.get(workflowId));
    const versions = wf.versions || [];
    const targetId = versionId || (versions.length ? versions[versions.length - 1].id : null);
    if (!targetId) {
        showToast("نسخه‌ای از گزارش وجود ندارد", "error");
        return;
    }
    const doc = await RadiographyWorkflowAPI.document(workflowId, targetId);
    const reviewing = Boolean(ctx.review) && wf.permissions.canReview;

    const versionOptions = versions
        .map(
            (v) =>
                `<option value="${v.id}" ${v.id === targetId ? "selected" : ""}>نسخه ${taskNumber(v.versionNo)} — ${escapeHtml(RW_VERSION_LABELS[v.kind] || v.kind)}</option>`
        )
        .join("");

    openModal(
        `گزارش رادیوگرافی — ${doc.partLabel || ""}`,
        `<div class="rw-doc">
            <div class="rw-doc-bar">
                ${rwStatusBadge(wf.status)}
                ${
                    versions.length > 1
                        ? `<label class="rw-doc-version">نسخه
                             <select id="rw-doc-version">${versionOptions}</select></label>`
                        : ""
                }
                <span class="task-muted rw-doc-hash" title="اثر انگشت محتوای این نسخه (SHA-256)">
                    <bdi dir="ltr">${escapeHtml((doc.contentHash || "").slice(0, 16))}</bdi>
                </span>
            </div>
            ${
                reviewing
                    ? `<div class="rw-review-note">${rwApprovalLine("تأیید مفسر", wf.interpreterApproval) || "<span>تأیید مفسر ثبت نشده است.</span>"}</div>`
                    : ""
            }
            <div id="rw-doc-pages" class="rw-doc-pages"></div>
            <div class="form-actions rw-doc-actions">
                <button type="button" class="btn btn-secondary" id="rw-doc-close">بستن</button>
                <button type="button" class="btn btn-secondary" id="rw-doc-print">پرینت</button>
                ${
                    reviewing
                        ? `<button type="button" class="btn btn-danger" id="rw-doc-reject">رد گزارش</button>
                           ${wf.permissions.canApprove ? '<button type="button" class="btn btn-primary" id="rw-doc-approve">تأیید نهایی</button>' : '<p class="form-hint">تأیید نهایی گزارش خودتان باید توسط شخص دیگری انجام شود؛ مدیر مستثناست.</p>'}`
                        : ""
                }
            </div>
        </div>`,
        { size: "sheet" }
    );

    rwBuildDocumentPages(document.getElementById("rw-doc-pages"), doc);

    document.getElementById("rw-doc-close").addEventListener("click", closeModal);
    document.getElementById("rw-doc-print").addEventListener("click", () => printRadiographyPages(document.getElementById("rw-doc-pages")));
    document.getElementById("rw-doc-version")?.addEventListener("change", (event) => {
        openWorkflowDocument(workflowId, event.target.value, ctx, wf).catch((e) => showToast(e.message, "error"));
    });
    const guard = (fn) => (event) =>
        withButtonLoader(event.currentTarget, async () => {
            try {
                await fn();
            } catch (error) {
                showToast(error.message, "error");
            }
        });
    document.getElementById("rw-doc-approve")?.addEventListener("click", guard(() => rwManagerApprove(wf, ctx)));
    document.getElementById("rw-doc-reject")?.addEventListener("click", guard(() => rwManagerReject(wf, ctx)));
}

async function renderProfileSignatureCard(profile) {
    const region = document.getElementById("profile-signature-region");
    if (!region || !rwNeedsSignature()) return;
    region.textContent = "در حال دریافت مهر…";
    try {
        const status = await SignatureAPI.get();
        if (region.isConnected) rwStampEditor(region, profile, status);
    } catch (error) {
        region.textContent = error.message;
    }
}

function rwStampEditor(region, profile, saved, file = null, src = rwSafeImageSrc(saved.dataUrl), draft = saved.layout, selectedRole = null) {
    const initial = rwStampLayout(saved.layout);
    let layout = rwStampLayout(draft);
    const roles = [];
    if (hasPermission("INTERPRET_RADIOGRAPHY")) roles.push({type: "INTERPRETER", title: "مفسر"});
    if (hasPermission("REVIEW_RADIOGRAPHY_REPORT")) roles.push({type: "MANAGER", title: "کنترل کیفیت"});
    const active = roles.find(r => r.type === selectedRole) || roles[0];
    const stamp = rwStampHtml({signatureDataUrl: src, layout, type: active.type,
        approverName: profile.fullName?.trim() || profile.username, approvedAt: new Date().toISOString()});
    const footer = renderRadiographyStaticFooter(active.type === "MANAGER" ? {manager: stamp} : {interpreter: stamp});
    const range = key => {
        const [label, min, max] = RW_LAYOUT[key];
        const axis = key === "x" || key === "y";
        return `<label class="rw-range">${label}<output dir="ltr"></output>
            <input type="range" dir="ltr" name="${key}" min="${axis ? 0 : min}" max="${axis ? 10000 : max}"></label>`;
    };

    region.innerHTML = `<section class="task-card rw-signature-card" aria-labelledby="profile-signature-title">
        <h3 class="task-card-title" id="profile-signature-title">مهر تأیید گزارش رادیوگرافی</h3>
        <p class="task-muted">برای پس‌زمینهٔ شفاف از PNG استفاده کنید. حداکثر حجم تصویر ۵۱۲ کیلوبایت است.</p>
        <fieldset class="rw-editor">
            <div class="rw-preview">
                <div class="rw-preview-heading"><strong>پیش‌نمایش فوتر گزارش</strong>
                    ${roles.length > 1 ? `<select aria-label="جای مهر برای نقش">
                        ${roles.map(r => `<option value="${r.type}" ${r === active ? "selected" : ""}>${r.title}</option>`).join("")}</select>` : ""}
                    <button type="button" class="btn btn-secondary btn-sm" data-zoom aria-pressed="false">بزرگ‌نمایی</button>
                </div>
                <div class="rw-paper"><div class="rw-canvas"><div class="rw-sample">${footer}</div></div></div>
                <p class="task-muted">${src ? "مهر را بکشید یا روی نقطهٔ دلخواه در فوتر بزنید. نام و تاریخ در کادر خود می‌مانند." : "برای دیدن مهر در فوتر، تصویر آن را انتخاب کنید."}</p>
                ${roles.length > 1 ? '<p class="task-muted">جای مهر برای هر نقش جدا ذخیره می‌شود. اندازه، شفافیت و چرخش مشترک‌اند.</p>' : ""}
                <div class="rw-signature-actions">
                    <input type="file" id="rw-signature-file" accept="image/png,image/jpeg" hidden>
                    <button type="button" class="btn btn-secondary" id="rw-signature-pick">${src ? "جایگزینی مهر" : "انتخاب تصویر مهر"}</button>
                    ${saved.present ? '<button type="button" class="btn btn-danger" id="rw-signature-remove">حذف مهر</button>' : ""}
                    <button type="button" class="btn btn-secondary btn-sm" data-home>بازگشت به کادر ${active.title}</button>
                </div>
            </div>
            <div class="rw-controls">
                ${range("scale")}${range("opacity")}
                <details><summary>تنظیمات پیشرفته</summary>
                    ${range("rotation")}${range("x")}${range("y")}
                    <button type="button" class="btn btn-secondary btn-sm" data-reset>بازنشانی تنظیمات</button>
                </details>
            </div>
            <div class="rw-editor-footer">
                <span class="task-muted" role="status"></span>
                <button type="button" class="btn btn-secondary" data-cancel>انصراف</button>
                <button type="button" class="btn btn-primary" data-save>ذخیره مهر</button>
            </div>
        </fieldset>
    </section>`;

    const find = selector => region.querySelector(selector);
    const editor = find(".rw-editor");
    const save = find("[data-save]");
    const cancel = find("[data-cancel]");
    const img = find(".rw-stamp-sign img");
    const sliders = [...region.querySelectorAll("input[type=range]")];
    const role = find("select");
    const area = find(".rt-sheet-footer");
    const paper = find(".rw-paper"), canvas = find(".rw-canvas"), sample = find(".rw-sample");
    const zoom = find("[data-zoom]");
    const fit = () => {
        if (!paper.clientWidth || !sample.offsetWidth) return;
        const factor = zoom.getAttribute("aria-pressed") === "true" ? 1.65 :
            Math.min(1.5, (paper.clientWidth - 16) / sample.offsetWidth);
        sample.style.transform = `scale(${factor})`;
        canvas.style.width = Math.ceil(sample.offsetWidth * factor) + "px";
        canvas.style.height = Math.ceil(sample.offsetHeight * factor) + "px";
    };
    const observer = new ResizeObserver(() => { fit(); if (area.isConnected) update(); });
    observer.observe(paper);
    observer.observe(sample);
    const redraw = (status, ...args) => {
        observer.disconnect();
        rwStampEditor(region, profile, status, ...args);
    };
    if (role) role.onchange = () => redraw(saved, file, src, layout, role.value);
    zoom.onclick = () => {
        const enlarged = zoom.getAttribute("aria-pressed") !== "true";
        zoom.setAttribute("aria-pressed", String(enlarged));
        zoom.textContent = enlarged ? "نمای کامل" : "بزرگ‌نمایی";
        paper.classList.toggle("rw-zoomed", enlarged);
        fit();
        if (enlarged && img) img.scrollIntoView({block: "nearest", inline: "center"});
    };
    const key = img?.dataset.position;
    const coords = (rect, x, y) => ({
        x: Math.round(10000 * Math.max(0, Math.min(1, (x - rect.left) / rect.width))),
        y: Math.round(10000 * Math.max(0, Math.min(1, (y - rect.top) / rect.height)))
    });
    const currentPosition = () => {
        if (layout[key]) return layout[key];
        const rect = area.getBoundingClientRect();
        const mark = img?.getBoundingClientRect();
        if (!rect.width || !mark?.width) return {x: 0, y: 0};
        return coords(rect, mark.left + mark.width / 2, mark.top + mark.height / 2);
    };
    const update = () => {
        if (img) rwPositionStamp(img, layout);
        const position = currentPosition();
        for (const slider of sliders) {
            const axis = slider.name === "x" || slider.name === "y";
            const value = axis ? position[slider.name] : layout[slider.name];
            slider.value = value;
            slider.previousElementSibling.value = taskNumber(axis ? value / 100 : value) + RW_LAYOUT[slider.name][4];
        }
        const dirty = file || JSON.stringify(layout) !== JSON.stringify(initial);
        save.disabled = !img || !dirty;
        cancel.hidden = !dirty;
        find("[data-home]").disabled = !img || !layout[key];
        const note = find("[role=status]");
        const message = dirty ? "تغییرات ذخیره نشده‌اند." : "تغییر مهر روی تأییدهای قبلی اثری ندارد.";
        if (note.textContent !== message) note.textContent = message;
    };
    for (const slider of sliders) {
        slider.disabled = !img;
        slider.oninput = () => {
            if (slider.name === "x" || slider.name === "y") {
                layout[key] = {...currentPosition(), [slider.name]: Number(slider.value)};
            } else layout[slider.name] = Number(slider.value);
            update();
        };
    }
    find("[data-home]").onclick = () => { delete layout[key]; update(); };
    find("[data-reset]").disabled = !img;
    find("[data-reset]").onclick = () => { layout = rwStampLayout(); update(); };
    cancel.onclick = () => redraw(saved, null, rwSafeImageSrc(saved.dataUrl), saved.layout, active.type);
    if (img) {
        img.onload = update;
        area.onpointerdown = event => {
            if (editor.disabled || !event.isPrimary || event.button !== 0 || !img.naturalWidth) return;
            const rect = area.getBoundingClientRect();
            const mark = img.getBoundingClientRect();
            const onStamp = event.clientX >= mark.left && event.clientX <= mark.right &&
                event.clientY >= mark.top && event.clientY <= mark.bottom;
            // In the enlarged view a swipe on the paper pans it. A tap still
            // places the stamp, and a drag starting on the image moves it.
            if (!onStamp && paper.classList.contains("rw-zoomed")) {
                const start = paper.scrollLeft;
                let panned = false;
                area.setPointerCapture(event.pointerId);
                area.onpointermove = pointer => {
                    if (pointer.pointerId !== event.pointerId) return;
                    const shift = pointer.clientX - event.clientX;
                    if (Math.abs(shift) > 4) panned = true;
                    if (panned) paper.scrollLeft = start - shift;
                };
                area.onpointerup = pointer => {
                    if (pointer.pointerId !== event.pointerId || panned) return;
                    layout[key] = coords(rect, pointer.clientX, pointer.clientY);
                    update();
                };
                area.onlostpointercapture = () => { area.onpointermove = area.onpointerup = null; };
                return;
            }
            const dx = onStamp ? mark.left + mark.width / 2 - event.clientX : 0;
            const dy = onStamp ? mark.top + mark.height / 2 - event.clientY : 0;
            area.setPointerCapture(event.pointerId);
            const move = pointer => {
                if (pointer.pointerId !== event.pointerId) return;
                layout[key] = coords(rect, pointer.clientX + dx, pointer.clientY + dy);
                update();
            };
            if (!onStamp) move(event);
            area.onpointermove = move;
            area.onlostpointercapture = () => { area.onpointermove = area.onpointerup = null; };
        };
    }
    fit();
    update();

    async function perform(action) {
        editor.disabled = true;
        try {
            await action();
        } catch (error) {
            showToast(error.message, "error");
        } finally {
            editor.disabled = false;
        }
    }

    const input = find("#rw-signature-file");
    find("#rw-signature-pick").onclick = () => input.click();
    input.onchange = () => perform(async () => {
        const next = input.files[0];
        input.value = "";
        if (!next) return;
        if (next.size > 512 * 1024) throw new Error("حجم مهر نباید بیشتر از ۵۱۲ کیلوبایت باشد");
        const data = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(rwSafeImageSrc(reader.result));
            reader.onerror = () => reject(new Error("خواندن تصویر ممکن نیست"));
            reader.readAsDataURL(next);
        });
        if (!data) throw new Error("تصویر PNG یا JPEG انتخاب کنید");
        const image = new Image();
        image.src = data;
        await image.decode().catch(() => { throw new Error("تصویر معتبر نیست"); });
        redraw(saved, next, data, layout, active.type);
    });
    save.onclick = () => perform(async () => {
        const result = await SignatureAPI.upload(file, layout);
        redraw(result, null, rwSafeImageSrc(result.dataUrl), result.layout, active.type);
        showToast("مهر و تنظیمات آن ذخیره شد");
    });
    const remove = find("#rw-signature-remove");
    if (remove) remove.onclick = () => perform(async () => {
        const result = await taskConfirm({
            title: "حذف مهر",
            message: "مهر ذخیره‌شده حذف شود؟ تا ثبت مهر جدید نمی‌توانید گزارش را تأیید کنید. تأییدهای قبلی تغییری نمی‌کنند.",
            confirmText: "حذف مهر", danger: true
        });
        if (!result.confirmed) return;
        await SignatureAPI.remove();
        redraw({present: false});
        showToast("مهر حذف شد");
    });
}
