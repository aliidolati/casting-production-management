package com.factory.productmanager.task;

import com.factory.productmanager.model.entity.FurnaceSize;
import com.factory.productmanager.model.entity.Permission;
import com.factory.productmanager.model.entity.Role;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.Set;

import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = "spring.datasource.url=jdbc:h2:mem:aging-report;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE")
class AgingAnalysisIntegrationTest extends AgingAnalysisApiContract {}

abstract class AgingAnalysisApiContract extends TaskTestBase {
    private static final String PATH = "/api/aging-analysis";
    private static final LocalDate DATE = LocalDate.of(2026, 9, 26);
    private static final FurnaceSize FURNACE = FurnaceSize.ONE_METER;

    @Autowired private EntityManager em;

    @Test
    void linksRepeatedAgingUsingTheSameIntermediateTestAndKeepsNegativeDeltas() throws Exception {
        var data = new AgingAnalysisFixtureData(em, "AGE-REPEAT", "پوسته آزمایشی");
        var piece = data.piece(false);
        var before = data.test(piece, 1, DATE.minusDays(1).atTime(10,0), 160, true, admin);
        data.visit(piece, DATE, "STAGE_3", true);
        var first = data.operation(piece, DATE, "مرحله سوم", "1", before, FURNACE, "R1");
        var middle = data.test(piece, 2, DATE.plusDays(1).atTime(10,0), 240, true, admin);
        data.visit(piece, DATE.plusDays(2), "STAGE_4", true);
        data.operation(piece, DATE.plusDays(2), "مرحله ۴", "2", middle, FURNACE, "R2");
        data.test(piece, 3, DATE.plusDays(3).atTime(12,0), 220, false, null);
        data.finish();

        call(report("/summary", "AGE-REPEAT").param("method", "MANUAL").param("manualDelta", "50"), admin)
                .andExpect(status().isOk()).andExpect(jsonPath("$.cards.pieces").value(1))
                .andExpect(jsonPath("$.cards.operations").value(2)).andExpect(jsonPath("$.cards.maxDeltaYs").value(80))
                .andExpect(jsonPath("$.cards.meanDeltaYs").value(30)).andExpect(jsonPath("$.cards.medianDeltaYs").value(30))
                .andExpect(jsonPath("$.cards.meanRateYs").value(35)).andExpect(jsonPath("$.cards.unusual").value(1))
                .andExpect(jsonPath("$.outcomes[0].agingRound").value(2))
                .andExpect(jsonPath("$.outcomes[1].agingRound").value(1))
                .andExpect(jsonPath("$.outcomes[0].status").value("PENDING_REVIEW"))
                .andExpect(jsonPath("$.firstPage.items[0].measures.YS.delta").value(-20))
                .andExpect(jsonPath("$.firstPage.items[0].measures.YS.rate").value(-10))
                .andExpect(jsonPath("$.firstPage.items[0].beforeTest.number").value(2))
                .andExpect(jsonPath("$.firstPage.items[1].afterTest.number").value(2))
                .andExpect(jsonPath("$.firstPage.items[1].round").value(1))
                .andExpect(jsonPath("$.firstPage.items[1].prescribedHours").value(2.5))
                .andExpect(jsonPath("$.firstPage.items[1].durationSource").value("RECORDED"))
                .andExpect(jsonPath("$.firstPage.items[1].measures.Q.delta").isNumber());
        call(report("/rows/" + first, "AGE-REPEAT").param("minHours", "1").param("maxHours", "1"), admin)
                .andExpect(status().isOk()).andExpect(jsonPath("$.stage").value("STAGE_3"));
        assertTrue(pieceRepository.findById(piece.getId()).orElseThrow().getArchivedAt() == null);
    }

    @Test
    void excludesInterveningOperationsIncompleteHistoryAndZeroDurationWithOptionalPrescribedFallback() throws Exception {
        var d = new AgingAnalysisFixtureData(em, "AGE-MISSING", "قطعه آزمایشی");
        var multi = d.piece(false);
        var before = d.test(multi, 1, DATE.minusDays(1).atTime(12,0), 170, true, null);
        d.visit(multi, DATE, "STAGE_3", true);
        d.operation(multi, DATE, "مرحله سوم", "1", before, FURNACE, "A");
        d.operation(multi, DATE, "مرحله اول", "4", null, FURNACE, "B");
        d.test(multi, 2, DATE.plusDays(1).atTime(12,0), 240, false, null);

        var two = d.piece(false);
        var beginning = d.test(two, 1, DATE.minusDays(1).atTime(12,0), 175, true, null);
        d.visit(two, DATE, "STAGE_3", true);
        d.operation(two, DATE, "مرحله سوم", "1", beginning, FURNACE, "C");
        d.visit(two, DATE.plusDays(2), "STAGE_4", true);
        d.operation(two, DATE.plusDays(2), "مرحله چهارم", "2", null, FURNACE, "D");
        d.test(two, 2, DATE.plusDays(3).atTime(12,0), 250, false, null);

        d.cycle(d.piece(false), DATE, "STAGE_3", "0", true, 180, 230, FURNACE);
        d.cycle(d.piece(false), DATE, "STAGE_3", null, true, 180, 235, FURNACE);
        var noReturn = d.piece(false);
        var initial = d.test(noReturn, 1, DATE.minusDays(1).atTime(10,0), 180, true, null);
        d.visit(noReturn, DATE, "STAGE_3", false);
        d.operation(noReturn, DATE, "مرحله سوم", "1", initial, FURNACE, "N");
        d.test(noReturn, 2, DATE.plusDays(1).atTime(10,0), 230, false, null);
        var missing = d.piece(false);
        d.test(missing, 1, DATE.minusDays(1).atTime(10,0), 190, false, null);
        d.visit(missing, DATE, "STAGE_3", true);
        d.operation(missing, DATE, "مرحله سوم", "1", null, FURNACE, "M");
        d.test(missing, 2, DATE.plusDays(1).atTime(10,0), null, false, null);
        d.test(missing, 3, DATE.plusDays(2).atTime(10,0), 230, false, null);
        d.finish();

        call(report("/summary","AGE-MISSING"),admin).andExpect(status().isOk()).andExpect(jsonPath("$.cards.operations").value(0))
                .andExpect(jsonPath("$.excluded.INTERVENING_OPERATION").value(3))
                .andExpect(jsonPath("$.excluded.INVALID_DURATION").value(2))
                .andExpect(jsonPath("$.excluded.NO_RETURN").value(1))
                .andExpect(jsonPath("$.excluded.MISSING_MEASUREMENT").value(1));
        call(report("/summary","AGE-MISSING").param("includePrescribed","true"),admin).andExpect(status().isOk())
                .andExpect(jsonPath("$.cards.operations").value(1))
                .andExpect(jsonPath("$.firstPage.items[0].durationSource").value("PRESCRIBED"))
                .andExpect(jsonPath("$.excluded.INVALID_DURATION").value(1));
    }

    @Test
    void filtersArchivedStageThreeAndUsesHistoricalStatsBeforeTheReportRange() throws Exception {
        var data = new AgingAnalysisFixtureData(em, "AGE-HIST", "=قطعه, آزمایشی");
        for (int i = 0; i < 24; i++) data.cycle(data.piece(false), DATE.plusDays(i), "STAGE_3",
                "1", false, 180, 185 + i % 12, FURNACE);
        data.cycle(data.piece(false), DATE.plusDays(29), "STAGE_3", "1", false, 160, 240, FURNACE);
        data.cycle(data.piece(true), DATE.plusDays(29), "STAGE_3", "1", false, 185, 192, FURNACE);
        data.finish();

        var query = report("/summary", "AGE-HIST").param("dateFrom", DATE.plusDays(29).toString())
                .param("stage","STAGE_3").param("operationKind","STAGED").param("minHours","1").param("maxHours","1")
                .param("minInitialYs","150").param("maxInitialYs","175")
                .param("minDeltaYs","50").param("minRateYs","70").param("furnace","ONE_METER")
                .param("temperature","175").param("tensileRecorder","ثبت‌کننده کشش ب").param("heatRecorder","ثبت‌کننده کوره");
        call(query,admin).andExpect(status().isOk()).andExpect(jsonPath("$.cards.operations").value(1))
                .andExpect(jsonPath("$.cards.unusual").value(1))
                .andExpect(jsonPath("$.firstPage.items[0].flag.referenceCount").value(24))
                .andExpect(jsonPath("$.firstPage.items[0].flag.reason").value("IQR"));
        call(report("/rows","AGE-HIST").param("includeArchived","true").param("size","1").param("sort","DELTA_YS"),
                admin).andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(26))
                .andExpect(jsonPath("$.items.length()").value(1)).andExpect(jsonPath("$.items[0].measures.YS.delta").value(80));
        String csv = call(report("/csv","AGE-HIST").param("includeArchived","true").param("size","1"), admin)
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertEquals(27, csv.lines().count());
        assertTrue(csv.startsWith("\uFEFF"));
        assertTrue(csv.contains("\"'=قطعه, آزمایشی\""));
        call(report("/rows","AGE-HIST").param("unusualOnly","true"),admin).andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1));
        call(report("/rows","AGE-HIST").param("minHours","2").param("maxHours","1"),admin).andExpect(status().isBadRequest());
    }

    @Test
    void calculatesMadTrendStandardRangesAndJalaliTimeline() throws Exception {
        var data = new AgingAnalysisFixtureData(em, "AGE-METHOD", "قطعه آزمایشی");
        for (int i = 0; i < 24; i++) {
            for (int hours = 1; hours <= 3; hours++) {
                data.cycle(data.piece(false), DATE.plusDays(i), "STAGE_3", String.valueOf(hours),
                        false, 180, 180 + hours * 6 + i % 8, FURNACE);
            }
        }
        var target = DATE.plusDays(29);
        data.cycle(data.piece(false), target, "STAGE_3", "1", false, 160, 240, FURNACE);
        data.cycle(data.piece(false), target, "STAGE_3", "1", false, 180, 190, FURNACE);
        data.finish();

        for (String method : new String[]{"MAD", "TREND"}) {
            call(report("/summary", "AGE-METHOD").param("method", method).param("dateFrom", target.toString())
                    .param("period", "MONTH"), admin).andExpect(status().isOk())
                    .andExpect(jsonPath("$.cards.unusual").value(1))
                    .andExpect(jsonPath("$.firstUnusual").value(target.toString()))
                    .andExpect(jsonPath("$.history[0].date").value("2026-10-23"))
                    .andExpect(jsonPath("$.history[0].count").value(2));
        }
    }

    @Test
    void enforcesIndependentAccessForEveryReportEntryPoint() throws Exception {
        var delegated = newUser("aging_grantee", Role.OPERATOR, Set.of(Permission.VIEW_AGING_ANALYSIS));
        call(get(PATH + "/options"),delegated).andExpect(status().isOk());
        call(get(PATH + "/summary"),delegated).andExpect(status().isOk()).andExpect(jsonPath("$.cards.operations").value(0));
        call(get(PATH + "/rows"),delegated).andExpect(status().isOk());
        call(get(PATH + "/csv"),delegated).andExpect(status().isOk()).andExpect(header().string("Content-Disposition",containsString(".csv")));
        for (String endpoint : new String[]{"/options","/summary","/rows","/csv","/rows/2dc14f0a-b60d-4c75-b720-be7b7ef25a15"}) {
            call(get(PATH + endpoint),worker).andExpect(status().isForbidden());
        }
    }

    @Test
    void readsPastThePieceBatchBoundaryWithoutCountingAnythingTwice() throws Exception {
        var data = new AgingAnalysisFixtureData(em, "AGE-VOLUME", "قطعه آزمایشی انبوه");
        for (int i = 0; i < 270; i++) {
            data.cycle(data.piece(false), DATE.plusDays(i % 40), "STAGE_3", "1", false, 185, 190 + i % 10, FURNACE);
        }
        data.finish();
        token(admin);
        var statistics = em.getEntityManagerFactory().unwrap(org.hibernate.SessionFactory.class).getStatistics();
        boolean enabled = statistics.isStatisticsEnabled();
        statistics.setStatisticsEnabled(true);
        long statements = statistics.getPrepareStatementCount();
        try {
            call(report("/summary","AGE-VOLUME").param("period","MONTH").param("size","10"),admin)
                    .andExpect(status().isOk()).andExpect(jsonPath("$.cards.pieces").value(270))
                    .andExpect(jsonPath("$.scatter.total").value(270)).andExpect(jsonPath("$.firstPage.items.length()").value(10));
            long reportStatements = statistics.getPrepareStatementCount() - statements;
            assertTrue(reportStatements < 25, () -> "Unexpected report statement count: " + reportStatements);
        } finally {
            statistics.setStatisticsEnabled(enabled);
        }
    }

    private MockHttpServletRequestBuilder report(String endpoint, String project) {
        return get(PATH + endpoint).param("projectCode", project);
    }
}
