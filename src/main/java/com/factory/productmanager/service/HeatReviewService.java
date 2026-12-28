package com.factory.productmanager.service;

import com.factory.productmanager.exception.DuplicateResourceException;
import com.factory.productmanager.exception.ResourceNotFoundException;
import com.factory.productmanager.model.dto.HeatReview.*;
import com.factory.productmanager.model.entity.*;
import com.factory.productmanager.repository.HeatBatchEventRepository;
import com.factory.productmanager.repository.PieceHeatTreatmentRepository;
import com.factory.productmanager.repository.UserRepository;
import com.factory.productmanager.service.HeatStagePolicy.Evidence;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

import java.time.LocalDate;
import java.util.*;

@Service
@RequiredArgsConstructor
public class HeatReviewService {
    private final EntityManager em;
    private final UserRepository users;
    private final HeatBatchEventRepository events;
    private final PieceHeatTreatmentRepository operations;
    private final ObjectMapper mapper;

    private User manager(String username) {
        return users.findByUsername(username).filter(u -> !u.isDisabled() && u.getRole()==Role.MANAGER)
                .orElseThrow(() -> new AccessDeniedException("فقط مدیر می‌تواند مرحله کوره را تعیین کند"));
    }

    private Map<UUID,List<Evidence>> evidence(UUID only) {
        String hql="""
                select h.batch.id,h.id,h.piece.id,h.treatmentStage,d.id,d.nextStage,t.testIndex,
                       t.piece.id,d.dispositionDate,h.batch.treatmentDate,t.createdAt,
                       h.piece.pieceDefinition.project.code,h.piece.pieceDefinition.rowNum,h.piece.pieceNumber
                from PieceHeatTreatment h left join h.tensileDisposition d left join d.tensileTest t
                """ + (only==null ? "" : " where h.batch.id=:id") + " order by h.batch.id,h.id";
        var query=em.createQuery(hql,Object[].class);
        if(only!=null) query.setParameter("id",only);
        Map<UUID,List<Evidence>> result=new HashMap<>();
        for(Object[] r:query.getResultList()) {
            LocalDate day=(LocalDate)r[9];
            boolean valid=r[2].equals(r[7]) && r[8]!=null && !((LocalDate)r[8]).isAfter(day)
                    && r[10]!=null && !((java.time.LocalDateTime)r[10]).toLocalDate().isAfter(day);
            result.computeIfAbsent((UUID)r[0], k->new ArrayList<>()).add(
                    new Evidence((UUID)r[1],(UUID)r[2],(String)r[3],(UUID)r[4],(TensileNextStage)r[5],(Integer)r[6],valid,
                            r[11]+"-"+r[12]+"-"+r[13]));
        }
        return result;
    }

    private Summary summary(HeatTreatmentBatch b,List<Evidence> members) {
        var decision=HeatStagePolicy.classify(members);
        String snapshot=UUID.nameUUIDFromBytes(mapper.writeValueAsBytes(List.of(b.getId(),b.getVersion(),members))).toString();
        return new Summary(b.getId(),b.getBatchCode(),b.getTreatmentDate(),members.size(),
                b.getBatchKind()==null?decision.status().name():"CONFIRMED",decision.suggestion(),b.getBatchKind(),snapshot);
    }

    @Transactional(readOnly=true)
    public List<Summary> preview(String username) {
        manager(username);
        var all=evidence(null);
        return em.createQuery("from HeatTreatmentBatch b order by b.treatmentDate desc,b.batchCode",HeatTreatmentBatch.class)
                .getResultList().stream().map(b->summary(b,all.getOrDefault(b.getId(),List.of()))).toList();
    }

    private String state(HeatBatchKind kind) {
        return mapper.writeValueAsString(Map.of("batchKind",kind==null?"PENDING":kind.name()));
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public int apply(Request request,String username) {
        var actor=manager(username);
        if(!request.automatic() && request.choices().size()!=1)
            throw new IllegalArgumentException("بررسی دستی برای یک محموله انجام می‌شود");
        var ids=new HashSet<UUID>();
        for(var choice:request.choices().stream().sorted(Comparator.comparing(Choice::id)).toList()) {
            if(!ids.add(choice.id())) throw new IllegalArgumentException("محموله تکراری است");
            var b=em.find(HeatTreatmentBatch.class,choice.id(),LockModeType.PESSIMISTIC_WRITE);
            if(b==null) throw new ResourceNotFoundException("محموله پیدا نشد");
            operations.lockMembers(choice.id());
            var members=evidence(choice.id()).getOrDefault(choice.id(),List.of());
            var row=summary(b,members);
            if(!row.snapshot().equals(choice.snapshot()))
                throw new DuplicateResourceException("سوابق محموله تغییر کرده است. پیش‌نمایش را تازه کنید");
            if(request.automatic() && (!"CERTAIN".equals(row.status()) || choice.kind()!=row.suggestion()))
                throw new IllegalArgumentException("فقط موارد قطعی با همان پیشنهاد قابل تأیید گروهی هستند");
            if(choice.kind()==b.getBatchKind()) throw new IllegalArgumentException("نوع محموله تغییری نکرده است");
            events.save(new HeatBatchEvent(b.getId(),actor,request.reason().trim(),state(b.getBatchKind()),
                    state(choice.kind()),mapper.writeValueAsString(members)));
            b.setBatchKind(choice.kind());
            // Locks are transactional. Limit managed entities during large archive reviews.
            if(ids.size()%75==0) {
                em.flush();
                em.clear();
            }
        }
        return ids.size();
    }
}
