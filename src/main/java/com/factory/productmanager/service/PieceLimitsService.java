package com.factory.productmanager.service;

import com.factory.productmanager.exception.ResourceNotFoundException;
import com.factory.productmanager.model.dto.PieceLimitsDto.*;
import com.factory.productmanager.model.entity.*;
import com.factory.productmanager.repository.*;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional
public class PieceLimitsService {
    private final PieceRepository pieces;
    private final UserRepository users;
    private final RecordEditEventRepository audit;
    private final EntityManager em;
    private final ObjectMapper json;

    private static Values values(TensileLimits t) {
        return t == null ? null : new Values(t.getMinUts(), t.getMinYs(), t.getMinEl(), t.getMinHb());
    }

    private static View view(Piece p) {
        return new View(p.getVersion(), values(TensileLimits.base(p.getPieceDefinition())),
                values(p.getLimitOverrides()), values(TensileLimits.effective(p)));
    }

    @Transactional(readOnly = true)
    public View read(UUID id) {
        return view(pieces.findById(id).orElseThrow(() -> new ResourceNotFoundException("قطعه پیدا نشد")));
    }

    private static boolean same(BigDecimal a, BigDecimal b) {
        return a == null ? b == null : b != null && a.compareTo(b) == 0;
    }

    static boolean sameBase(Values a, Values b) {
        return same(a.uts(), b.uts()) && same(a.ys(), b.ys())
                && same(a.el(), b.el()) && same(a.hb(), b.hb());
    }

    private static BigDecimal override(String key, BigDecimal value, BigDecimal base, BigDecimal previous) {
        if (value != null && base != null && value.compareTo(base) <= 0 && !same(value, previous)) {
            throw new IllegalArgumentException("حداقل اختصاصی " + key + " باید بالاتر از حداقل ردیف باشد");
        }
        return value;
    }

    public View change(UUID id, Change change, String username) {
        Piece p = pieces.lockById(id).orElseThrow(() -> new ResourceNotFoundException("قطعه پیدا نشد"));
        if (p.getArchivedAt() != null) throw new IllegalStateException("قطعه بایگانی شده است");
        User actor = users.findByUsername(username).filter(u -> !u.isDisabled())
                .orElseThrow(() -> new AccessDeniedException("حساب فعال لازم است"));
        if (actor.getRole() != Role.MANAGER && !actor.getPermissions().contains(Permission.MANAGE_PIECE_TENSILE_LIMITS))
            throw new AccessDeniedException("مجوز تغییر حداقل اختصاصی را ندارید");
        View before = view(p);
        Values base = before.base();
        if (before.version() != change.version() || !sameBase(base, change.base())) {
            throw new IllegalStateException("قطعه یا حداقل‌های ردیف تغییر کرده‌اند. فرم را دوباره باز کنید");
        }
        boolean empty = change.uts() == null && change.ys() == null && change.el() == null && change.hb() == null;
        if (empty != Boolean.TRUE.equals(change.reset())) throw new IllegalArgumentException("یک مقدار وارد کنید یا بازگشت به ردیف را انتخاب کنید");
        Values old = before.overrides() == null ? new Values(null, null, null, null) : before.overrides();
        TensileLimits next = empty ? null : new TensileLimits(
                override("UTS", change.uts(), base.uts(), old.uts()),
                override("YS", change.ys(), base.ys(), old.ys()),
                override("EL", change.el(), base.el(), old.el()),
                override("HB", change.hb(), base.hb(), old.hb()));
        if (empty ? before.overrides() == null : sameBase(old, values(next))) return before;
        List<TensileTest> tests = lockTests(id);
        preserveLegacyDecisions(tests, TensileLimits.base(p.getPieceDefinition()));
        p.setLimitOverrides(next);
        refreshPending(tests);
        em.flush();
        View after = view(p);
        audit.save(new RecordEditEvent("piece-limits", id, actor, json.writeValueAsString(before),
                json.writeValueAsString(Map.of("limits", after, "reason", change.reason().strip()))));
        return after;
    }

    private List<TensileTest> lockTests(UUID id) {
        return em.createQuery("select t from TensileTest t where t.piece.id = :id order by t.testIndex", TensileTest.class)
                .setParameter("id", id).setLockMode(LockModeType.PESSIMISTIC_WRITE).getResultList();
    }

    private static boolean pending(TensileTest t) {
        return t.getStatus() == TensileTestStatus.PENDING_REVIEW && t.getDisposition() == null;
    }

    private static void preserveLegacyDecisions(List<TensileTest> tests, TensileLimits oldBase) {
        for (TensileTest t : tests) {
            if (!pending(t) && !Boolean.TRUE.equals(t.getLimitsCaptured())) {
                t.setLimitSnapshot(TensileLimits.effective(t.getPiece(), oldBase));
                t.setLimitsCaptured(true);
            }
        }
    }

    private static void refreshPending(List<TensileTest> tests) {
        // Changing a specification is not a test submission or a production transition.
        for (TensileTest test : tests) if (pending(test)) TensileTestService.refreshLimits(test);
    }

    public void definitionChanged(PieceDefinition definition, TensileLimits oldBase) {
        if (sameBase(values(oldBase), values(TensileLimits.base(definition)))) return;
        List<Piece> affected = em.createQuery(
                "select p from Piece p where p.pieceDefinition = :d order by p.id", Piece.class)
                .setParameter("d", definition).setLockMode(LockModeType.PESSIMISTIC_WRITE).getResultList();
        if (affected.isEmpty()) return;
        List<TensileTest> tests = em.createQuery(
                "select t from TensileTest t where t.piece.pieceDefinition = :d order by t.id", TensileTest.class)
                .setParameter("d", definition).setLockMode(LockModeType.PESSIMISTIC_WRITE).getResultList();
        preserveLegacyDecisions(tests, oldBase);
        refreshPending(tests);
    }
}
