package com.factory.productmanager.task;

import com.factory.productmanager.model.entity.*;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;
import java.math.BigDecimal;
import com.jayway.jsonpath.JsonPath;
import com.factory.productmanager.model.dto.ProductionLineChangeDto.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class EffectivenessIntegrationTest extends TaskTestBase {
    @Autowired EntityManager em;

    private static final LocalDate DATE = LocalDate.of(2026, 4, 21);

    private RadiographyReportLine line(Piece piece, String status) {
        var template = new RadiographyReportTemplate();
        template.setName("RT-" + UUID.randomUUID());
        template.setPieceDefinition(piece.getPieceDefinition());
        em.persist(template);
        var course = new RadiographyReportTemplateLine();
        course.setTemplate(template);
        course.setCourseCode("A");
        em.persist(course);
        var report = new RadiographyReport();
        report.setTemplate(template);
        report.setPiece(piece);
        report.setStatus(status);
        report.setReportDate(DATE.plusMonths(3));
        em.persist(report);
        var line = new RadiographyReportLine();
        line.setReport(report);
        line.setTemplateLine(course);
        em.persist(line);
        return line;
    }

    private RadiographyDefect defect(RadiographyReportLine line, String type) {
        var defect = new RadiographyDefect();
        defect.setPiece(line.getReport().getPiece());
        defect.setReportLine(line);
        defect.setCourse("A");
        defect.setDefectType(type);
        defect.setDefectClass("1");
        defect.setStatus(DefectStatus.APPROVED);
        em.persist(defect);
        return defect;
    }

    private Piece sibling(Piece anchor, int number, LocalDate date) {
        Piece p = new Piece();
        p.setPieceNumber(number);
        p.setPieceDefinition(anchor.getPieceDefinition());
        p.setCurrentStage(PieceStage.CASTING);
        p.setProcessDate(date);
        em.persist(p);
        return p;
    }

    private String path(Piece anchor) {
        return "/api/projects/" + anchor.getPieceDefinition().getProject().getId() + "/production-line-changes";
    }

    private String create(Piece anchor, Basis basis) throws Exception {
        Plan plan = new Plan(Kind.FEEDER, basis, Metric.RT, "کاهش عیب", 30, 20, "G.P.R", "A");
        var input = new Input(anchor.getId(), "تغییر تغذیه", DATE, DATE.plusDays(2), worker.getId(), plan);
        var result = call(post(path(anchor)), admin, input).andExpect(status().isCreated())
                .andExpect(jsonPath("$.plan.basis").value(basis.name())).andReturn().getResponse().getContentAsString();
        return path(anchor) + "/" + JsonPath.read(result, "$.id") + "/effectiveness";
    }

    @Test
    void usesActualDatesDeduplicatesReshootsAndProtectsDecisions() throws Exception {
        var anchor = newPiece("EF-" + UUID.randomUUID(), "بدنه", 20);
        anchor.setCurrentStage(PieceStage.CASTING);
        anchor.setProcessDate(DATE);
        sibling(anchor, 19, DATE).setArchivedAt(LocalDateTime.now());
        sibling(anchor, 24, DATE.minusDays(1));
        sibling(anchor, 1, DATE.plusDays(1));
        sibling(anchor, 21, DATE.plusDays(3));
        sibling(anchor, 22, null);
        var line = line(anchor, "COMPLETED");
        var root = defect(line, "G.P.R");
        defect(line, "G.P.E").setParentDefect(root);
        defect(line(anchor, "DRAFT"), "S.P");
        for (int i = 1; i <= 2; i++) {
            var t = new TensileTest();
            t.setPiece(anchor);
            t.setStatus(TensileTestStatus.APPROVED);
            t.setTestIndex(i);
            em.persist(t);
            for (int k = 1; k <= 2; k++) {
                var sample = new TensileTestSample();
                sample.setTensileTest(t);
                sample.setSampleIndex(k);
                sample.setUts(BigDecimal.valueOf(500 * i + k));
                em.persist(sample);
            }
        }
        em.flush();
        var url = create(anchor, Basis.CASTING);
        create(anchor, Basis.CASTING);
        call(get(url), outsider).andExpect(status().isForbidden());
        call(get(url.replace(path(anchor), path(newPiece("Other", "قطعه", 1)))), admin)
                .andExpect(status().isNotFound());
        call(get("/api/change-effectiveness").param("query", "تغذیه"), admin)
                .andExpect(status().isOk()).andExpect(jsonPath("$.items", hasSize(2)));
        call(get(url).param("count", "0"), admin).andExpect(status().isBadRequest());
        call(get(url).param("count", "1"), admin).andExpect(status().isOk())
                .andExpect(jsonPath("$.before", hasSize(1))).andExpect(jsonPath("$.before[0].archived").value(true));
        call(get(url).param("numbers", "24,20"), admin).andExpect(status().isOk())
                .andExpect(jsonPath("$.before[0].number").value(24)).andExpect(jsonPath("$.after", hasSize(1)));
        var body = call(get(url), admin).andExpect(status().isOk())
                .andExpect(jsonPath("$.before", hasSize(2))).andExpect(jsonPath("$.after", hasSize(2)))
                .andExpect(jsonPath("$.after[0].number").value(20)).andExpect(jsonPath("$.missingDates").value(1))
                .andExpect(jsonPath("$.overlaps", hasSize(1)))
                .andExpect(jsonPath("$.after[0].inspections", hasSize(1)))
                .andExpect(jsonPath("$.after[0].inspections[0].defects", hasSize(1)))
                .andExpect(jsonPath("$.after[0].inspections[0].reshoots").value(1))
                .andExpect(jsonPath("$.after[0].test.uts").value(501.5))
                .andReturn().getResponse().getContentAsString();
        String stamp = JsonPath.read(body, "$.snapshot");
        var verdict = new Verdict(0L, Decision.CONTINUE, "نمونه کم", stamp);
        call(put(url), outsider, verdict).andExpect(status().isForbidden());
        call(put(url), admin, verdict).andExpect(status().isOk())
                .andExpect(jsonPath("$.author").value(admin.getUsername()));
        call(put(url), admin, verdict).andExpect(status().isConflict());
        defect(line, "VT");
        em.flush();
        call(put(url), admin, new Verdict(1L, Decision.CONTINUE, "دوباره", stamp)).andExpect(status().isConflict());
    }

    @Test
    void usesOnlyClassifiedHeatOfSelectedStage() throws Exception {
        var p = newPiece("HT-" + UUID.randomUUID(), "پایه", 10);
        var batch = new HeatTreatmentBatch();
        batch.setBatchCode("HT-1");
        batch.setBatchKind(HeatBatchKind.SECOND);
        batch.setTreatmentDate(DATE.minusDays(1));
        em.persist(batch);
        var heat = new PieceHeatTreatment();
        heat.setPiece(p);
        heat.setBatch(batch);
        em.persist(heat);
        em.flush();
        call(get(create(p, Basis.SECOND)), admin).andExpect(status().isOk())
                .andExpect(jsonPath("$.before[0].batches[0]").value("HT-1"));
        call(get(create(p, Basis.FIRST)), admin).andExpect(status().isOk())
                .andExpect(jsonPath("$.missingDates").value(1));
        call(get(create(p, Basis.WELDING)), admin).andExpect(status().isOk())
                .andExpect(jsonPath("$.missingDates").value(1));
    }

    private void linkMelt(Piece p, MeltPassport melt) {
        var link = new MeltPassportPiece();
        link.setPiece(p);
        link.setPassport(melt);
        link.setActivePieceKey(p.getId());
        link.setPieceName("نمونه");
        link.setPieceRef("ref-" + p.getPieceNumber());
        em.persist(link);
    }

    @Test
    void pairsOneToOneWithinApprovedMeltAndProtectsReadOnlyViewers() throws Exception {
        var p = newPiece("EF-" + UUID.randomUUID(), "پایه", 12);
        var melt = new MeltPassport();
        melt.setNumber("M-" + UUID.randomUUID());
        melt.setMeltDate(DATE);
        melt.setStatus(MeltPassportStatus.APPROVED);
        em.persist(melt);
        linkMelt(p, melt);
        linkMelt(sibling(p, 10, null), melt);
        linkMelt(sibling(p, 11, null), melt);
        sibling(p, 13, DATE);
        em.flush();
        var viewer = newUser("viewer-" + UUID.randomUUID(), Role.OPERATOR, java.util.Set.of(Permission.VIEW_DASHBOARD));
        var url = create(p, Basis.CASTING);
        call(get(url).param("match", "true"), viewer).andExpect(status().isOk())
                .andExpect(jsonPath("$.before", hasSize(1))).andExpect(jsonPath("$.before[0].number").value(11))
                .andExpect(jsonPath("$.after", hasSize(1))).andExpect(jsonPath("$.after[0].number").value(12));
        call(put(url), viewer, new Verdict(0L, Decision.CONTINUE, "نمونه کم", "s")).andExpect(status().isForbidden());
        call(get(url).param("count", "2").param("days", "2"), viewer).andExpect(status().isBadRequest());
    }
}
