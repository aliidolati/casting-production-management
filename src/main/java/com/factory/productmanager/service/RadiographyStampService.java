package com.factory.productmanager.service;

import com.factory.productmanager.exception.ForbiddenOperationException;
import com.factory.productmanager.exception.ResourceNotFoundException;
import com.factory.productmanager.model.dto.RadiographyStampDtos.*;
import com.factory.productmanager.model.entity.*;
import com.factory.productmanager.repository.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

import static com.factory.productmanager.service.WorkflowTaskOperations.name;

@Service
@Transactional
@RequiredArgsConstructor
public class RadiographyStampService {
    private final UserRepository users;
    private final RadiographyWorkflowRepository workflows;
    private final RadiographyReportRepository reports;
    private final RadiographyReportLineRepository lines;
    private final TaskRepository tasks;
    private final WorkflowTaskOperations operations;
    private final TaskNotificationService notifications;
    private final SignatureStorageService signatures;
    private final ObjectMapper json;
    private final Clock clock;
    private final RadiographyWorkflowEventRecorder events;

    private static void require(boolean allowed) {
        if (!allowed) throw new ForbiddenOperationException("اجازه انجام این عملیات را ندارید");
    }

    private User actor(String username) {
        return users.findByUsername(username).filter(u -> !u.isDisabled())
                .orElseThrow(() -> new ForbiddenOperationException("حساب فعال نیست"));
    }

    private User user(UUID id) {
        return users.findById(id).orElseThrow(() -> new ResourceNotFoundException("کاربر پیدا نشد"));
    }

    private static boolean permitted(User u, Permission p) {
        return u.getRole() == Role.MANAGER || u.getPermissions().contains(p);
    }

    public Code getCode(UUID id, String username) {
        User u = actor(username);
        require(u.getRole() == Role.MANAGER || u.getId().equals(id));
        String code = user(id).getCourseStamp();
        return new Code(code == null ? "" : code);
    }

    public Code setCode(UUID id, Code request, String username) {
        require(actor(username).getRole() == Role.MANAGER);
        String raw = request.code().trim();
        if (!raw.isEmpty() && !raw.matches("[a-zA-Z]{2}"))
            throw new IllegalArgumentException("مهر باید دو حرف انگلیسی باشد");
        String code = raw.toUpperCase(Locale.ROOT);
        if (!code.isEmpty() && users.existsByCourseStampAndIdNot(code, id))
            throw new IllegalStateException("این مهر برای شخص دیگری ثبت شده است");
        user(id).setCourseStamp(code.isEmpty() ? null : code);
        return new Code(code);
    }

    private boolean responsible(RadiographyWorkflow wf, User u) {
        return wf != null && wf.getInterpreter().getId().equals(u.getId())
                && permitted(u, Permission.INTERPRET_RADIOGRAPHY);
    }

    public List<Candidate> candidates(UUID pieceId, String username) {
        User u = actor(username);
        require(responsible(workflows.findByOpenKey(pieceId.toString()).orElse(null), u));
        return users.findByDisabledFalseAndCourseStampIsNotNullOrderByUsernameAsc().stream()
                .filter(person -> !person.getId().equals(u.getId()))
                .map(person -> new Candidate(person.getId(), name(person), person.getCourseStamp())).toList();
    }

    Footer footer(String stored) {
        return stored == null ? null : json.readValue(stored, Footer.class);
    }

    Course review(RadiographyReportLine line) {
        return line.getCourseReview() == null ? null : json.readValue(line.getCourseReview(), Course.class);
    }

    private static void checkPiece(Piece piece, UUID pieceId) {
        if (!piece.getId().equals(pieceId)) throw new ResourceNotFoundException("قطعه پیدا نشد");
        if (piece.getArchivedAt() != null) throw new IllegalStateException("قطعه بایگانی شده است");
    }

    private RadiographyReport lockedReport(UUID pieceId, UUID reportId) {
        RadiographyReport report = reports.lockForStamp(reportId)
                .orElseThrow(() -> new ResourceNotFoundException("گزارش پیدا نشد"));
        checkPiece(report.getPiece(), pieceId);
        return report;
    }

    public void removeStamp(UUID pieceId, UUID reportId, RadiographyApprovalType type, String username) {
        workflows.findByOpenKeyForUpdate(pieceId.toString());
        User u = actor(username);
        RadiographyReport report = lockedReport(pieceId, reportId);
        boolean interpreter = type == RadiographyApprovalType.INTERPRETER;
        Footer previous = footer(interpreter ? report.getInterpreterStamp() : report.getQualityStamp());
        require(previous != null && previous.userId().equals(u.getId()));
        if (interpreter) report.setInterpreterStamp(null);
        else report.setQualityStamp(null);
    }

    public void stamp(UUID pieceId, UUID reportId, RadiographyApprovalType type, String username) {
        RadiographyWorkflow wf = workflows.findByOpenKeyForUpdate(pieceId.toString()).orElse(null);
        User u = actor(username);
        boolean interpreter = type == RadiographyApprovalType.INTERPRETER;
        require(interpreter ? responsible(wf, u) : permitted(u, Permission.REVIEW_RADIOGRAPHY_REPORT));
        RadiographyReport report = lockedReport(pieceId, reportId);
        Footer existing = footer(interpreter ? report.getInterpreterStamp() : report.getQualityStamp());
        if (existing != null && !existing.userId().equals(u.getId()))
            throw new ForbiddenOperationException("فقط صاحب مهر می‌تواند آن را تغییر دهد");
        var layout = signatures.layout(u.getSignaturePath());
        String image = signatures.loadAsDataUrl(u.getSignaturePath(), u.getSignatureContentType());
        if (image == null) throw new IllegalStateException("ابتدا مهر خود را در پروفایل ثبت کنید");
        // Keep the actual signature as it was at signing time, including in printed draft copies.
        String stamp = json.writeValueAsString(new Footer(type, u.getId(), name(u), LocalDateTime.now(clock), image, layout));
        if (interpreter) report.setInterpreterStamp(stamp);
        else report.setQualityStamp(stamp);
    }

    public void decide(UUID pieceId, UUID lineId, Decision decision, String username) {
        RadiographyWorkflow wf = workflows.findByOpenKeyForUpdate(pieceId.toString()).orElse(null);
        RadiographyReportLine line = lines.findById(lineId)
                .orElseThrow(() -> new ResourceNotFoundException("کورس پیدا نشد"));
        checkPiece(line.getReport().getPiece(), pieceId);
        User u = actor(username);
        Course old = review(line);
        boolean pending = old != null && old.state() == State.PENDING;
        boolean owner = responsible(wf, u);
        boolean recipient = pending && u.getId().equals(old.userId());
        boolean approved = old != null && old.state() == State.APPROVED;
        boolean mine = approved && u.getId().equals(old.userId());
        require(decision.action() == Action.REMOVE ? mine : (owner || recipient) && (!approved || mine));
        if (decision.revision() != line.getReviewRevision())
            throw new IllegalStateException("کورس تغییر کرده است. گزارش را دوباره باز کنید");
        OperationClock op = new OperationClock(clock);
        switch (decision.action()) {
            case REMOVE -> {
                if (old.taskId() == null) {
                    line.setCourseReview(null);
                } else {
                    Task task = tasks.findById(old.taskId()).orElseThrow();
                    operations.reopen(task, u, "حذف مهر تأیید کورس", op);
                    line.setCourseReview(json.writeValueAsString(new Course(State.PENDING, u.getId(), name(u),
                            null, task.getId(), old.interpreterId(), op.base(), null)));
                }
                logSeal(line, old, u, "حذف توسط صاحب مهر");
            }
            case ASSIGN -> {
                require(owner);
                if (decision.userId() == null || decision.userId().equals(u.getId()))
                    throw new IllegalArgumentException("شخص دیگری را انتخاب کنید");
                User next = user(decision.userId());
                if (next.isDisabled() || next.getCourseStamp() == null)
                    throw new IllegalStateException("تأییدکننده فعال و دارای مهر انتخاب کنید");
                if (approved) logSeal(line, old, u, "ارجاع به " + name(next));
                if (pending) cancel(line, u, "تغییر تأییدکننده");
                assign(line, u, next, op);
            }
            case WITHDRAW -> {
                require(owner && pending);
                cancel(line, u, "لغو ارجاع");
            }
            case RETURN, APPROVE -> {
                if (approved) throw new IllegalStateException("این کورس قبلاً مهر شده است");
                boolean back = decision.action() == Action.RETURN;
                require(recipient || (!pending && owner && !back));
                String reason = back && decision.reason() != null ? decision.reason().trim() : "";
                if (back && reason.isBlank()) throw new IllegalArgumentException("دلیل برگشت را بنویسید");
                if (!back && u.getCourseStamp() == null)
                    throw new IllegalStateException("مدیر باید مهر تأیید کورس شما را تعریف کند");
                User interpreter = pending ? (wf == null ? user(old.interpreterId()) : wf.getInterpreter()) : u;
                if (pending) {
                    Task task = tasks.findById(old.taskId()).orElseThrow();
                    operations.complete(task, u, back ? reason : "تأیید کورس", op);
                    notifications.sendWorkflow(interpreter, u, task, NotificationType.TASK_UPDATED,
                            (back ? "برگشت کورس " : "تأیید کورس ") + line.getTemplateLine().getCourseCode()
                                    + (back ? " — " + reason : ""));
                }
                line.setCourseReview(json.writeValueAsString(new Course(back ? State.RETURNED : State.APPROVED,
                        u.getId(), name(u), back ? null : u.getCourseStamp(), pending ? old.taskId() : null,
                        interpreter.getId(), op.base(), back ? reason : null)));
                if (!back) logSeal(line, review(line), u, null);
            }
        }
    }

    // Delegated reviews can finish after the formal workflow closes.
    private void logSeal(RadiographyReportLine line, Course seal, User actor, String removalReason) {
        RadiographyReport report = line.getReport();
        RadiographyWorkflow workflow = workflows.findFirstByPieceIdOrderByCreatedAtDesc(report.getPiece().getId())
                .orElseThrow(() -> new IllegalStateException("گردش‌کار کورس پیدا نشد"));
        boolean removed = removalReason != null;
        String detail = report.getTemplate().getName()
                + (report.getReportNumber() == null ? "" : "، گزارش " + report.getReportNumber())
                + "، کورس " + line.getTemplateLine().getCourseCode()
                + "، مهر " + seal.code() + " (" + seal.name() + ")"
                + (removed ? "، " + removalReason : "");
        events.record(workflow, removed ? RadiographyWorkflowAction.RADIOGRAPHY_COURSE_STAMP_REMOVED
                        : RadiographyWorkflowAction.RADIOGRAPHY_COURSE_STAMPED,
                actor, removed ? seal.code() : null, removed ? null : seal.code(), detail, LocalDateTime.now(clock));
    }

    void reportDeleted(RadiographyReportLine line, User actor) {
        Course c = review(line);
        if (c != null && c.state() == State.APPROVED) logSeal(line, c, actor, "حذف گزارش");
        else cancel(line, actor, "حذف گزارش");
    }

    private void assign(RadiographyReportLine line, User interpreter, User target, OperationClock op) {
        Piece piece = line.getReport().getPiece();
        String title = "تأیید کورس " + line.getTemplateLine().getCourseCode() + " — قطعه " + piece.getPieceNumber();
        Task task = operations.create(TaskType.RADIOGRAPHY_COURSE_APPROVAL, title,
                line.getReport().getTemplate().getName(), interpreter, target, piece, line.getId(), op);
        line.setCourseReview(json.writeValueAsString(new Course(State.PENDING, target.getId(), name(target),
                null, task.getId(), interpreter.getId(), op.base(), null)));
        notifications.sendWorkflow(target, interpreter, task, NotificationType.RADIOGRAPHY_ASSIGNED, title);
    }

    void cancel(RadiographyReportLine line, User actor, String reason) {
        Course c = review(line);
        if (c == null || c.state() != State.PENDING) return;
        tasks.findById(c.taskId()).ifPresent(task -> operations.cancel(task, actor, reason, new OperationClock(clock)));
        line.setCourseReview(null);
    }

    void defectEdited(RadiographyReportLine line, Object before, Object after) {
        if (line != null && line.getCourseReview() != null
                && !json.writeValueAsString(before).equals(json.writeValueAsString(after))) defectChanged(line);
    }

    void assertEditable(RadiographyReport report, User actor) {
        for (RadiographyReportLine line : report.getLines()) {
            Course c = review(line);
            if (c != null && c.state() == State.PENDING && actor.getId().equals(c.userId()))
                throw new ForbiddenOperationException("برای این گزارش فقط تأیید یا برگشت کورس مجاز است");
        }
    }

    void defectChanged(RadiographyReportLine line) {
        if (line == null) return;
        var auth = org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.isAuthenticated() && !"anonymousUser".equals(auth.getName()))
            assertEditable(line.getReport(), actor(auth.getName()));
        changed(line);
    }

    void changed(RadiographyReportLine line) {
        if (line == null) return;
        Course c = review(line);
        if (c == null) return;
        // A defect edit also changes what the recipient is reviewing, even when IQI/result stay the same.
        if (c.state() == State.PENDING) {
            line.setCourseReview(json.writeValueAsString(new Course(c.state(), c.userId(), c.name(), null,
                    c.taskId(), c.interpreterId(), LocalDateTime.now(clock), null)));
        } else if (c.state() == State.APPROVED && !c.userId().equals(c.interpreterId())) {
            User interpreter = workflows.findByOpenKey(line.getReport().getPiece().getId().toString())
                    .map(RadiographyWorkflow::getInterpreter).orElseGet(() -> user(c.interpreterId()));
            var auth = org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
            User editor = auth == null ? null : users.findByUsername(auth.getName()).orElse(null);
            logSeal(line, c, editor, "تغییر اطلاعات کورس و ارجاع مجدد");
            assign(line, interpreter, user(c.userId()), new OperationClock(clock));
        }
    }
}
