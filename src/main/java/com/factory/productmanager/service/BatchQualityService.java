package com.factory.productmanager.service;

import com.factory.productmanager.model.entity.TensileTestStatus;
import com.factory.productmanager.model.entity.FurnaceSize;
import com.factory.productmanager.model.entity.HeatBatchKind;
import com.factory.productmanager.model.entity.TensileLimits;
import com.factory.productmanager.model.entity.TensileNextStage;
import jakarta.persistence.EntityManager;
import java.math.BigDecimal;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.time.*;
import java.util.*;

@Service
@RequiredArgsConstructor
public class BatchQualityService {
    private final EntityManager em;
    public record Batch(UUID id, String code, LocalDate date, Integer furnaceNumber, String furnaceSize,
                        Double temperature, Double hours, String primaryBatch, String recycledBatch,
                        String stage, HeatBatchKind kind) {}
    public record Chemistry(LocalDate date, Double al, Double si, Double mg, Double cu, Double fe, Double mn, Double zn, Double ti) {}
    public record Row(UUID pieceId, UUID testId, String project, String part, Integer definitionRow,
                      Integer number, Integer testIndex, LocalDateTime recordedAt, String status,
                      Double uts, Double ys, Double el, Double hb, Double q,
                      Batch melt, Batch heat, String meltLink, String heatLink, Chemistry chemistry, Map<HeatBatchKind, Link> heatByKind,
                      TensileNextStage nextStage, Map<String, Boolean> belowMinimum, List<Batch> history) {}
    record Target(UUID piece, UUID test, int index, LocalDateTime at) {}
    public record Route(Link melt, Link heat, Map<HeatBatchKind, Link> heatByKind, List<Batch> history) {}
    public record Result(List<Row> rows, boolean chemistryAllowed) {}
    public record Link(Batch batch, String state) {}
    private record Candidate(Batch batch, LocalDateTime recorded) {}

    @Transactional(readOnly=true)
    public Result report(MechanicalSimilarityService.Basis basis, String project, String part,
                         LocalDate from, LocalDate to, boolean archived, boolean chemistryAllowed) {
        if(from!=null && to!=null && from.isAfter(to))
            throw new IllegalArgumentException("تاریخ شروع نباید بعد از تاریخ پایان باشد");
        String where=" WHERE 1=1"
                +(archived?"":" AND p.archivedAt IS NULL")
                +(project==null||project.isBlank()?"":" AND lower(d.project.code)=:project")
                +(part==null||part.isBlank()?"":" AND lower(d.pieceName)=:part")
                +(from==null?"":" AND t.createdAt>=:from")
                +(to==null?"":" AND t.createdAt<:to")
                +(basis==MechanicalSimilarityService.Basis.LAST_APPROVED?" AND t.status=:approved":"")
                +" AND NOT EXISTS (SELECT x.id FROM TensileTest x WHERE x.piece=p AND x.testIndex "
                +(basis==MechanicalSimilarityService.Basis.FIRST?"<":">")+" t.testIndex"
                +(basis==MechanicalSimilarityService.Basis.LAST_APPROVED?" AND x.status=:approved":"")+")";
        String root=" FROM TensileTest t JOIN t.piece p JOIN p.pieceDefinition d";
        var query=em.createQuery("""
                SELECT p.id,t.id,d.project.code,d.pieceName,d.rowNum,p.pieceNumber,t.testIndex,t.createdAt,t.status,
                       disp.nextStage,t.limitsCaptured,t.limitSnapshot,p.limitOverrides,d.minUts,d.minYs,d.minEl,d.minHb
                """+root+" LEFT JOIN t.disposition disp"+where+" ORDER BY p.id",Object[].class);
        if(project!=null&&!project.isBlank())query.setParameter("project",project.strip().toLowerCase(Locale.ROOT));
        if(part!=null&&!part.isBlank())query.setParameter("part",part.strip().toLowerCase(Locale.ROOT));
        if(from!=null)query.setParameter("from",from.atStartOfDay());
        if(to!=null)query.setParameter("to",to.plusDays(1).atStartOfDay());
        if(basis==MechanicalSimilarityService.Basis.LAST_APPROVED)query.setParameter("approved",TensileTestStatus.APPROVED);
        var tests=query.setMaxResults(10001).getResultList();
        if(tests.size()>10000)throw new IllegalArgumentException("تعداد قطعات بیش از ۱۰٬۰۰۰ است؛ فیلتر پروژه یا تاریخ را محدود کنید");
        List<Row> result=new ArrayList<>();
        for(int i=0;i<tests.size();i+=256){
            var chunk=tests.subList(i,Math.min(i+256,tests.size()));
            var ids=chunk.stream().map(a->(UUID)a[0]).toList();
            var testIds=chunk.stream().map(a->(UUID)a[1]).toList();
            var samples=group(em.createQuery("""
                    SELECT s.tensileTest.id,s.uts,s.ys,s.el,s.hb
                    FROM TensileTestSample s WHERE s.tensileTest.id IN :ids
                    """,Object[].class).setParameter("ids",testIds).getResultList());
            var routes=routes(chunk.stream().map(t -> new Target((UUID)t[0], (UUID)t[1],
                    (Integer)t[6], (LocalDateTime)t[7])).toList());
            var chem=chemistryAllowed?group(em.createQuery("""
                    SELECT s.piece.id,s.testDate,s.createdAt,s.al,s.si,s.mg,s.cu,s.fe,s.mn,s.zn,s.ti
                    FROM SpectrometryTest s WHERE s.piece.id IN :ids
                    """,Object[].class).setParameter("ids",ids).getResultList()):Map.<UUID,List<Object[]>>of();
            for(var t:chunk){
                UUID id=(UUID)t[0],testId=(UUID)t[1];
                LocalDateTime at=(LocalDateTime)t[7];
                var route=routes.get(testId);
                var melt=route.melt();
                var heat=route.heat();
                var s=samples.getOrDefault(testId,List.of());
                result.add(new Row(id,testId,(String)t[2],(String)t[3],(Integer)t[4],(Integer)t[5],(Integer)t[6],at,t[8].toString(),
                        mean(s,1),mean(s,2),mean(s,3),mean(s,4),quality(s),melt.batch(),heat.batch(),melt.state(),heat.state(),
                        "AMBIGUOUS".equals(melt.state())?null:chemistry(chem.getOrDefault(id,List.of()),at,melt.batch()==null?null:melt.batch().date()),
                        route.heatByKind(),(TensileNextStage)t[9],belowMinimum(t,s),route.history()));
            }
        }
        return new Result(List.copyOf(result),chemistryAllowed);
    }
    // Each Q sample must use its own test boundary, including intermediate retests.
    Map<UUID,Route> routes(List<Target> targets) {
        var result=new HashMap<UUID,Route>();
        for(int start=0;start<targets.size();start+=256) {
            var chunk=targets.subList(start,Math.min(start+256,targets.size()));
            var ids=chunk.stream().map(Target::piece).distinct().toList();
            var melts=group(em.createQuery("""
                    SELECT m.piece.id,m.passport.id,m.passport.number,m.passport.meltDate,m.passport.approvedAt,
                           m.passport.furnaceNumber,m.passport.primaryBatch,m.passport.recycledBatch
                    FROM MeltPassportPiece m WHERE m.piece.id IN :ids
                    AND m.passport.status=com.factory.productmanager.model.entity.MeltPassportStatus.APPROVED
                    """,Object[].class).setParameter("ids",ids).getResultList());
            var heats=group(em.createQuery("""
                    SELECT h.piece.id,h.batch.id,h.batch.batchCode,h.batch.treatmentDate,h.createdAt,
                           h.batch.furnaceSize,h.batch.temperatureC,h.batch.durationHours,h.treatmentStage,h.batch.batchKind,t.testIndex
                    FROM PieceHeatTreatment h LEFT JOIN h.tensileDisposition d LEFT JOIN d.tensileTest t WHERE h.piece.id IN :ids
                    """,Object[].class).setParameter("ids",ids).getResultList());
            for(var target:chunk) {
                var id=target.piece();
                var at=target.at();
                var melt=choose(melts.getOrDefault(id,List.of()).stream().map(a->new Candidate(
                        new Batch((UUID)a[1],(String)a[2],(LocalDate)a[3],(Integer)a[5],null,null,null,(String)a[6],(String)a[7],null,null),
                        (LocalDateTime)a[4])).toList(),at,null);
                var candidates=heats.getOrDefault(id,List.of()).stream()
                        .filter(a -> a[10]==null || (Integer)a[10]<target.index())
                        .map(a -> new Candidate(new Batch((UUID)a[1],(String)a[2],(LocalDate)a[3],null,
                                a[5]==null?null:((FurnaceSize)a[5]).getLabel(),number(a[6]),number(a[7]),null,null,
                                HeatStagePolicy.display((HeatBatchKind)a[9],(String)a[8]),(HeatBatchKind)a[9]),(LocalDateTime)a[4])).toList();
                var heat=heatLink(candidates,at,melt);
                var byKind=new EnumMap<HeatBatchKind,Link>(HeatBatchKind.class);
                for(var kind:HeatBatchKind.values()) {
                    byKind.put(kind,heatLink(candidates.stream().filter(c->c.batch().kind()==kind).toList(),at,melt));
                }
                var history=candidates.stream().map(Candidate::batch)
                        .filter(b -> b.date()!=null && !b.date().isAfter(at.toLocalDate()))
                        .filter(b -> melt.batch()==null || !b.date().isBefore(melt.batch().date()))
                        .sorted(Comparator.comparing(Batch::date).thenComparing(Batch::code)).toList();
                result.put(target.test(),new Route(melt,heat,byKind,history));
            }
        }
        return result;
    }

    // Only count an observed failure or a complete set of passing samples in the denominator.
    private static Map<String,Boolean> belowMinimum(Object[] t,List<Object[]> samples) {
        var flags=new LinkedHashMap<String,Boolean>();
        boolean captured=Boolean.TRUE.equals(t[10]);
        var limits=(TensileLimits)t[captured?11:12];
        if(limits==null) limits=new TensileLimits();
        var values=new BigDecimal[]{limits.getMinUts(),limits.getMinYs(),limits.getMinEl(),limits.getMinHb()};
        var names=List.of("UTS","YS","EL","HB");
        for(int i=0;i<values.length;i++){
            var limit=values[i];
            var base=(BigDecimal)t[13+i];
            if(!captured && base!=null && (limit==null || base.compareTo(limit)>0))limit=base;
            if(limit==null || samples.isEmpty())continue;
            boolean missing=false, failed=false;
            for(var sample:samples){
                var value=(BigDecimal)sample[i+1];
                if(value==null)missing=true;
                else if(value.compareTo(limit)<0)failed=true;
            }
            if(failed || !missing)flags.put(names.get(i),failed);
        }
        return flags;
    }
    private static Map<UUID,List<Object[]>> group(List<Object[]> values){
        Map<UUID,List<Object[]>> out=new HashMap<>();
        for(var a:values)out.computeIfAbsent((UUID)a[0],k->new ArrayList<>()).add(a);
        return out;
    }
    private static Link heatLink(List<Candidate> candidates,LocalDateTime at,Link melt) {
        if("AMBIGUOUS".equals(melt.state())) return new Link(null,"AMBIGUOUS");
        return choose(candidates,at,melt.batch()==null?null:melt.batch().date(),false);
    }

    // No arbitrary tie-breaking between different batches on the same process date.
    private static Link choose(List<Candidate> candidates,LocalDateTime at,LocalDate earliest){
        return choose(candidates,at,earliest,true);
    }
    private static Link choose(List<Candidate> candidates,LocalDateTime at,LocalDate earliest,boolean requireApproval){
        var prior=candidates.stream().filter(c->c.batch().date()!=null
                &&!c.batch().date().isAfter(at.toLocalDate())
                &&(earliest==null||!c.batch().date().isBefore(earliest))).toList();
        if(prior.isEmpty())return new Link(null,"MISSING");
        var date=prior.stream().map(c->c.batch().date()).max(LocalDate::compareTo).orElseThrow();
        var latest=prior.stream().filter(c->c.batch().date().equals(date)).toList();
        if(latest.size()!=1||requireApproval && (latest.get(0).recorded()==null||latest.get(0).recorded().isAfter(at)))
            return new Link(null,"AMBIGUOUS");
        return new Link(latest.get(0).batch(),"LINKED");
    }
    private static Chemistry chemistry(List<Object[]> values,LocalDateTime at,LocalDate earliest){
        var prior=values.stream().filter(a->a[1]!=null&&a[2]!=null&&!((LocalDate)a[1]).isAfter(at.toLocalDate())
                &&!((LocalDateTime)a[2]).isAfter(at)&&(earliest==null||!((LocalDate)a[1]).isBefore(earliest))).toList();
        if(prior.isEmpty())return null;
        var date=prior.stream().map(a->(LocalDate)a[1]).max(LocalDate::compareTo).orElseThrow();
        var latest=prior.stream().filter(a->date.equals(a[1])).toList();
        if(latest.size()!=1)return null;
        var a=latest.get(0);
        return new Chemistry(date,number(a[3]),number(a[4]),number(a[5]),number(a[6]),number(a[7]),number(a[8]),number(a[9]),number(a[10]));
    }
    private static Double number(Object value){return value==null?null:((Number)value).doubleValue();}
    private static boolean valid(Double value,int index){return value!=null&&Double.isFinite(value)&&(index==3?value>=0:value>0);}
    private static Double mean(List<Object[]> rows,int index){
        return rows.stream().map(a->number(a[index])).filter(v->valid(v,index)).mapToDouble(Double::doubleValue).average().stream().boxed().findFirst().orElse(null);
    }
    private static Double quality(List<Object[]> rows){
        return rows.stream().map(a->{
            Double ys=number(a[2]),el=number(a[3]);
            if(!valid(ys,2)||!valid(el,3)||36-.064*ys<=0)return null;
            return el/(36-.064*ys);
        }).filter(Objects::nonNull).mapToDouble(Double::doubleValue).average().stream().boxed().findFirst().orElse(null);
    }
}
