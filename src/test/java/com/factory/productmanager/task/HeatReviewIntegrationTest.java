package com.factory.productmanager.task;

import com.factory.productmanager.model.entity.*;
import com.factory.productmanager.service.HeatReviewService;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import java.time.LocalDate;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class HeatReviewIntegrationTest extends TaskTestBase {
    static final String PATH="/api/heat-treatment-batches/review";
    @Autowired EntityManager em;
    @Autowired HeatReviewService reviews;

    PieceHeatTreatment add(HeatTreatmentBatch batch,String label) {
        var h=new PieceHeatTreatment();
        h.setPiece(newPiece("REV-"+UUID.randomUUID(),"قطعه آزمایشی",1));
        h.setTreatmentStage(label);h.setBatch(batch);em.persist(h);em.flush();
        return h;
    }
    HeatTreatmentBatch legacy() {
        var b=new HeatTreatmentBatch();
        b.setTreatmentDate(LocalDate.of(2026,1,1));b.setBatchCode("H-"+UUID.randomUUID());em.persist(b);
        return b;
    }
    Map<String,Object> request(HeatTreatmentBatch b,String kind,boolean auto) {
        var summary=reviews.preview(admin.getUsername()).stream().filter(r->r.id().equals(b.getId())).findFirst().orElseThrow();
        return Map.of("automatic",auto,"reason","تست","choices",List.of(Map.of("id",b.getId(),"kind",kind,"snapshot",summary.snapshot())));
    }
    @Test void onlyManagerCanApproveAndCorrectAndRawLabelsAreRetained() throws Exception {
        var b=legacy();var h=add(b,"اول");add(b,"مرحله‌ی اول");
        call(get(PATH),worker).andExpect(status().isForbidden());
        call(get(PATH),admin).andExpect(status().isOk()).andExpect(jsonPath("$[0].status").value("CERTAIN"));
        var body=request(b,"FIRST",true);
        call(post(PATH),worker,body).andExpect(status().isForbidden());
        call(post(PATH),admin,body).andExpect(status().isOk());
        em.flush();
        call(get("/api/heat-treatment-batches/archive").param("kind","FIRST").param("code",b.getBatchCode()),admin)
            .andExpect(jsonPath("$.items[0].batchKind").value("FIRST"));
        call(post(PATH),admin,request(b,"SECOND",false)).andExpect(status().isOk());
        em.flush();
        call(get("/api/heat-treatment-batches/"+b.getId()+"/history"),admin).andExpect(jsonPath("$.totalElements").value(2));
        assertEquals("اول",h.getTreatmentStage());
        assertEquals(HeatBatchKind.SECOND,b.getBatchKind());
    }
    @Test void conflictingBatchesCannotBeBulkApproved() throws Exception {
        var b=legacy();add(b,"اول");add(b,"دوم");
        call(post(PATH),admin,request(b,"FIRST",true)).andExpect(status().isBadRequest());
        assertNull(b.getBatchKind());
    }
    @Test void membershipChangeInvalidatesPreviewEvenIfSuggestionIsUnchanged() throws Exception {
        var b=legacy();add(b,"اول");
        var body=request(b,"FIRST",true);
        add(b,"اول");
        call(post(PATH),admin,body).andExpect(status().isConflict());
        assertNull(b.getBatchKind());
    }
    @Test void sameCodeRejectsMixedStagesAndAgingNeedsPrescription() throws Exception {
        var b=legacy();b.setBatchKind(HeatBatchKind.FIRST);add(b,"اول");
        var p=newPiece("MIX-"+UUID.randomUUID(),"قطعه",1);
        String url="/api/pieces/"+p.getId()+"/heat-treatments";
        call(post(url),admin,Map.of("batchCode",b.getBatchCode(),"treatmentDate","2026-01-01","treatmentStage","دوم"))
            .andExpect(status().isBadRequest());
        call(post(url),admin,Map.of("batchCode","AGING","treatmentDate","2026-01-01","treatmentStage","سوم"))
            .andExpect(status().isBadRequest());
    }
    @Test void bothReportsKeepIndependentOperationsAndExcludeSameDayPrescriptionFromOriginatingTest() throws Exception {
        var d=new AgingAnalysisFixtureData(em,"HEAT-REPORT","قطعه");
        var p=d.piece(false);var day=LocalDate.of(2026,9,26);
        var first=d.test(p,1,day.atTime(8,0),200,true,null);
        var a=d.operation(p,day.minusDays(2),"اول","2",null,FurnaceSize.ONE_METER,"FIRST");
        var b=d.operation(p,day.minusDays(1),"دوم","3",null,FurnaceSize.ONE_METER,"SECOND");
        var c=d.operation(p,day,"سوم","4",first,FurnaceSize.ONE_METER,"AGING");
        d.test(p,2,day.plusDays(2).atTime(12,0),250,false,null);
        d.finish();
        for(var e:Map.of(a,HeatBatchKind.FIRST,b,HeatBatchKind.SECOND,c,HeatBatchKind.AGING).entrySet())
            em.find(PieceHeatTreatment.class,e.getKey()).getBatch().setBatchKind(e.getValue());
        em.flush();
        call(get("/api/batch-quality").param("project","HEAT-REPORT"),admin)
            .andExpect(jsonPath("$.rows[0].heatByKind.FIRST.batch.stage").value("مرحله اول"))
            .andExpect(jsonPath("$.rows[0].heatByKind.SECOND.batch.stage").value("مرحله دوم"))
            .andExpect(jsonPath("$.rows[0].heatByKind.AGING.state").value("MISSING"));
        call(get("/api/mechanical-similarity").param("project","HEAT-REPORT"),admin)
            .andExpect(jsonPath("$.rows[0].heat.length()").value(2))
            .andExpect(jsonPath("$.rows[0].heat[0].kind").value("FIRST"));
        call(get("/api/batch-quality").param("project","HEAT-REPORT").param("basis","LAST"),admin)
            .andExpect(jsonPath("$.rows[0].heatByKind.AGING.batch.code").exists());
    }
}
