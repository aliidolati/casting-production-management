package com.factory.productmanager.task;

import com.factory.productmanager.model.entity.*;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import java.time.LocalDate;
import java.util.Set;
import java.math.BigDecimal;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static org.hamcrest.Matchers.closeTo;

@SpringBootTest(properties="spring.datasource.url=jdbc:h2:mem:batch-quality;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE")
class BatchQualityIntegrationTest extends TaskTestBase {
    @Autowired EntityManager em;
    private static final String PATH="/api/batch-quality";

    @Test void linksLatestPriorBatchAndKeepsPendingOrMissingMeasurements() throws Exception {
        var d=new AgingAnalysisFixtureData(em,"BQ-TEST","پوسته آزمایشی");
        var day=LocalDate.of(2026,9,26);
        var p=d.piece(false);
        var melt=new MeltPassport();melt.setNumber("BQ-M1");melt.setStatus(MeltPassportStatus.APPROVED);
        melt.setMeltDate(day.minusDays(3));melt.setApprovedAt(day.minusDays(3).atTime(14,0));
        melt.setCreatedAt(day.minusDays(3).atTime(9,0));melt.setFurnaceNumber(2);melt.setPrimaryBatch("INGOT-1");em.persist(melt);
        var membership=new MeltPassportPiece();membership.setPiece(p);membership.setPassport(melt);membership.setPieceName("پوسته آزمایشی");membership.setPieceRef("BQ-TEST/1");em.persist(membership);
        d.operation(p,day.minusDays(1),"مرحله دوم","2",null,FurnaceSize.ONE_METER,"BQ-FIRST");
        var first=d.test(p,1,day.atTime(10,0),200,false,null);first.setStatus(TensileTestStatus.REJECTED);
        d.operation(p,day.plusDays(1),"مرحله سوم","1",null,FurnaceSize.TWO_METER,"BQ-LAST");
        var last=d.test(p,2,day.plusDays(2).atTime(10,0),260,false,null);last.setStatus(TensileTestStatus.APPROVED);
        var s=new SpectrometryTest();s.setPiece(p);s.setTestDate(day.minusDays(1));
        s.setAl(new BigDecimal("92"));s.setSi(new BigDecimal("7"));s.setMg(new BigDecimal("0.5"));
        s.setCu(BigDecimal.ZERO);s.setFe(new BigDecimal("0.2"));s.setMn(BigDecimal.ZERO);s.setZn(BigDecimal.ZERO);s.setTi(new BigDecimal("0.1"));em.persist(s);
        d.finish();
        em.createQuery("UPDATE SpectrometryTest s SET s.createdAt=:at WHERE s.id=:id").setParameter("at",day.minusDays(1).atTime(10,0)).setParameter("id",s.getId()).executeUpdate();
        em.clear();
        call(get(PATH).param("project","BQ-TEST"),admin)
            .andExpect(status().isOk()).andExpect(jsonPath("$.rows.length()").value(1))
            .andExpect(jsonPath("$.rows[0].ys").value(200)).andExpect(jsonPath("$.rows[0].status").value("REJECTED"))
            .andExpect(jsonPath("$.rows[0].melt.code").value("BQ-M1")).andExpect(jsonPath("$.rows[0].heat.stage").value("مرحله دوم"))
            .andExpect(jsonPath("$.rows[0].heat.temperature").value(175)).andExpect(jsonPath("$.rows[0].chemistry.mg").value(0.5))
            .andExpect(jsonPath("$.rows[0].q").value(closeTo((4.8/(36-.064*198)+5.2/(36-.064*202))/2,0.000001), Double.class));
        call(get(PATH).param("project","BQ-TEST").param("basis","LAST"),admin)
            .andExpect(status().isOk()).andExpect(jsonPath("$.rows[0].ys").value(260))
            .andExpect(jsonPath("$.rows[0].heat.stage").value("مرحله سوم")).andExpect(jsonPath("$.rows[0].status").value("APPROVED"));
        var viewer=newUser("bq_dash_"+java.util.UUID.randomUUID().toString().substring(0,8),Role.OPERATOR,Set.of(Permission.VIEW_DASHBOARD));
        call(get(PATH).param("project","BQ-TEST"),viewer).andExpect(status().isOk())
            .andExpect(jsonPath("$.chemistryAllowed").value(false)).andExpect(jsonPath("$.rows[0].chemistry").doesNotExist());
        call(get(PATH),outsider).andExpect(status().isForbidden());
    }

    @Test void leavesAmbiguousAndMissingLinksVisibleAndSupportsArchivedFilter() throws Exception {
        var d=new AgingAnalysisFixtureData(em,"BQ-AMB","قطعه آزمایشی");var day=LocalDate.of(2026,9,26);
        var p=d.piece(false);
        d.operation(p,day.minusDays(1),"مرحله اول","1",null,FurnaceSize.ONE_METER,"BQ-A");
        d.operation(p,day.minusDays(1),"مرحله دوم","1",null,FurnaceSize.ONE_METER,"BQ-B");
        d.test(p,1,day.atTime(10,0),null,false,null);
        d.test(d.piece(true),1,day.atTime(10,0),210,false,null);d.finish();
        call(get(PATH).param("project","BQ-AMB").param("archived","false"),admin)
            .andExpect(status().isOk()).andExpect(jsonPath("$.rows.length()").value(1))
            .andExpect(jsonPath("$.rows[0].heatLink").value("AMBIGUOUS")).andExpect(jsonPath("$.rows[0].meltLink").value("MISSING"))
            .andExpect(jsonPath("$.rows[0].ys").doesNotExist()).andExpect(jsonPath("$.rows[0].status").value("PENDING_REVIEW"));
        call(get(PATH).param("project","BQ-AMB"),admin).andExpect(status().isOk()).andExpect(jsonPath("$.rows.length()").value(2));
        call(get(PATH).param("from","2026-10-01").param("to","2026-09-01"),admin).andExpect(status().isBadRequest());
    }

    @Test void qualityUsesEachTestsRouteAndEffectiveLimits() throws Exception {
        var d = new AgingAnalysisFixtureData(em,"ROUTE-TEST","پوسته");
        var day = LocalDate.of(2026,9,26);
        var piece = d.piece(false);
        piece.setLimitOverrides(new TensileLimits(null,BigDecimal.valueOf(235),null,null));
        var first = d.test(piece,1,day.atTime(10,0),200,false,null);
        first.setLimitsCaptured(true);
        first.setLimitSnapshot(new TensileLimits(null,BigDecimal.valueOf(190),null,null));
        var operation = d.operation(piece,day.plusDays(1),"مرحله دوم","2",null,FurnaceSize.ONE_METER,"SECOND");
        em.find(PieceHeatTreatment.class,operation).getBatch().setBatchKind(HeatBatchKind.SECOND);
        d.test(piece,2,day.plusDays(2).atTime(10,0),236,false,null);
        d.finish();
        call(get(PATH).param("project","ROUTE-TEST"),admin)
                .andExpect(status().isOk()).andExpect(jsonPath("$.rows[0].belowMinimum.YS").value(false))
                .andExpect(jsonPath("$.rows[0].history.length()").value(0));
        call(get(PATH).param("project","ROUTE-TEST").param("basis","LAST"),admin)
                .andExpect(status().isOk()).andExpect(jsonPath("$.rows[0].belowMinimum.YS").value(true))
                .andExpect(jsonPath("$.rows[0].belowMinimum.HB").doesNotExist())
                .andExpect(jsonPath("$.rows[0].history[0].kind").value("SECOND"));
        call(get("/api/dashboard/tensile-quality-report").param("pieceDefinitionId",piece.getPieceDefinition().getId().toString()),admin)
                .andExpect(status().isOk()).andExpect(jsonPath("$.points.length()").value(4))
                .andExpect(jsonPath("$.points[?(@.testIndex == 1)].route.heatByKind.SECOND.state",
                        org.hamcrest.Matchers.contains("MISSING","MISSING")))
                .andExpect(jsonPath("$.points[?(@.testIndex == 2)].route.heatByKind.SECOND.state",
                        org.hamcrest.Matchers.contains("LINKED","LINKED")));
    }
}
