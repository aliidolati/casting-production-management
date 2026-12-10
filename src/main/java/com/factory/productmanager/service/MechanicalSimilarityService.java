package com.factory.productmanager.service;

import com.factory.productmanager.model.entity.TensileTestStatus;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

@Service
@RequiredArgsConstructor
public class MechanicalSimilarityService {
    private final EntityManager em;
    public enum Basis { FIRST, LAST, LAST_APPROVED }
    public record Batch(String code, LocalDate date, String stage) {}
    public record Row(UUID pieceId, UUID testId, String project, String part, Integer number, Integer definitionRow,
                      Integer testIndex, LocalDateTime recordedAt, String status, long samples,
                      double uts, double ys, double el, Double hb, List<Batch> melt, List<Batch> heat) {}
    public record Result(long eligibleTests, long excludedTests, List<Row> rows) {}

    @Transactional(readOnly = true)
    public Result load(Basis basis, String project, String part, LocalDate from, LocalDate to,
                       boolean archived, boolean hb) {
        if (from != null && to != null && from.isAfter(to))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid date range");
        String where = " WHERE 1=1" +
                (archived ? "" : " AND p.archivedAt IS NULL") +
                (project == null || project.isBlank() ? "" : " AND lower(d.project.code)=:project") +
                (part == null || part.isBlank() ? "" : " AND lower(d.pieceName)=:part") +
                (from == null ? "" : " AND t.createdAt >= :from") +
                (to == null ? "" : " AND t.createdAt < :to") +
                (basis == Basis.LAST_APPROVED ? " AND t.status=:approved" : "") +
                " AND NOT EXISTS (SELECT x.id FROM TensileTest x WHERE x.piece=p AND x.testIndex "
                + (basis == Basis.FIRST ? "<" : ">") + " t.testIndex"
                + (basis == Basis.LAST_APPROVED ? " AND x.status=:approved" : "") + ")";
        String root = " FROM TensileTest t JOIN t.piece p JOIN p.pieceDefinition d";
        var countQuery = em.createQuery("SELECT count(t.id)" + root + where, Long.class);
        bind(countQuery, basis, project, part, from, to);
        long total = countQuery.getSingleResult();
        if (total > 10000) throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Too many observations; narrow project or date filters (maximum 10000)");
        // Use the same complete samples for every selected metric. Never fill missing measurements with zero.
        String valid = "s.uts IS NOT NULL AND s.ys IS NOT NULL AND s.el IS NOT NULL"
                + " AND s.uts > 0 AND s.ys > 0 AND s.el >= 0"
                + (hb ? " AND s.hb IS NOT NULL AND s.hb > 0" : "");
        var query = em.createQuery("""
                SELECT p.id,t.id,d.project.code,d.pieceName,p.pieceNumber,t.testIndex,
                       t.createdAt,t.status,count(s.id),avg(s.uts),avg(s.ys),avg(s.el),avg(s.hb),d.rowNum
                """ + root + " JOIN t.samples s" + where + " AND " + valid +
                " GROUP BY p.id,t.id,d.project.code,d.pieceName,p.pieceNumber,t.testIndex,t.createdAt,t.status,d.rowNum"
                + " ORDER BY p.id", Object[].class);
        bind(query, basis, project, part, from, to);
        var raw = query.getResultList();
        List<Row> rows = new ArrayList<>();
        for (int start=0; start<raw.size(); start+=256) {
            var chunk = raw.subList(start, Math.min(start+256,raw.size()));
            var ids = chunk.stream().map(a -> (UUID)a[0]).toList();
            var melts = batches("""
                    SELECT m.piece.id,m.passport.number,m.passport.meltDate,m.passport.approvedAt
                    FROM MeltPassportPiece m WHERE m.piece.id IN :ids
                    AND m.passport.status=com.factory.productmanager.model.entity.MeltPassportStatus.APPROVED
                    """,ids);
            var heats = batches("""
                    SELECT h.piece.id,h.batch.batchCode,h.batch.treatmentDate,h.createdAt,h.treatmentStage
                    FROM PieceHeatTreatment h WHERE h.piece.id IN :ids
                    """,ids);
            for (var a : chunk) {
                UUID id=(UUID)a[0]; LocalDateTime at=(LocalDateTime)a[6];
                rows.add(new Row(id,(UUID)a[1],(String)a[2],(String)a[3],(Integer)a[4],(Integer)a[13],(Integer)a[5],
                        at,a[7].toString(),((Number)a[8]).longValue(),((Number)a[9]).doubleValue(),
                        ((Number)a[10]).doubleValue(),((Number)a[11]).doubleValue(),
                        a[12]==null?null:((Number)a[12]).doubleValue(),
                        prior(melts.get(id),at),prior(heats.get(id),at)));
            }
        }
        return new Result(total,total-rows.size(),List.copyOf(rows));
    }
    private Map<UUID,List<Object[]>> batches(String hql,List<UUID> ids) {
        Map<UUID,List<Object[]>> result=new HashMap<>();
        for(var a:em.createQuery(hql,Object[].class).setParameter("ids",ids).getResultList())
            result.computeIfAbsent((UUID)a[0],k->new ArrayList<>()).add(a);
        return result;
    }
    // Same-day records are only included if recorded/approved no later than the test.
    // These are historical associations, not proof of the physical sequence or causality.
    private static List<Batch> prior(List<Object[]> values,LocalDateTime test) {
        if(values==null || test==null) return List.of();
        return values.stream().filter(a -> a[2]!=null && a[3]!=null
                    && !((LocalDate)a[2]).isAfter(test.toLocalDate())
                    && !((LocalDateTime)a[3]).isAfter(test))
                .map(a -> new Batch((String)a[1],(LocalDate)a[2],a.length>4?(String)a[4]:null))
                .distinct().sorted(Comparator.comparing(Batch::date).thenComparing(Batch::code)).toList();
    }
    private static void bind(jakarta.persistence.Query q,Basis basis,String project,String part,
                             LocalDate from,LocalDate to) {
        if(project!=null&&!project.isBlank()) q.setParameter("project",project.strip().toLowerCase(Locale.ROOT));
        if(part!=null&&!part.isBlank()) q.setParameter("part",part.strip().toLowerCase(Locale.ROOT));
        if(from!=null) q.setParameter("from",from.atStartOfDay());
        if(to!=null) q.setParameter("to",to.plusDays(1).atStartOfDay());
        if(basis==Basis.LAST_APPROVED) q.setParameter("approved",TensileTestStatus.APPROVED);
    }
}
