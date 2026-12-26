package com.factory.productmanager.task;

import com.factory.productmanager.model.entity.*;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;

import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class RadiographyCastingsIntegrationTest extends TaskTestBase {
    @Autowired EntityManager em;
    private static final String PATH = "/api/dashboard/radiography-castings";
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

    @Test
    void includesArchivedAndUnreportedPiecesAndUsesOnlyCompletedReportsAcrossTemplates() throws Exception {
        Piece first = newPiece("RT-" + UUID.randomUUID(), "بدنه", 1);
        first.setCurrentStage(PieceStage.RADIOGRAPHY);
        first.setProcessDate(DATE.plusMonths(3));
        first.setArchivedAt(LocalDateTime.now());
        var saved = new PieceStageProcessDate();
        saved.setPiece(first);
        saved.setStage(PieceStage.CASTING);
        saved.setProcessDate(DATE);
        em.persist(saved);
        var course = line(first, "COMPLETED");
        var root = defect(course, "G.H");
        root.setWelded(true);
        defect(course, "G.H").setParentDefect(root);
        defect(line(first, "COMPLETED"), "G.H");
        defect(course, "VT");
        defect(line(first, "DRAFT"), "CR");
        for (int i = 2; i <= 21; i++) {
            var p = new Piece();
            p.setPieceNumber(i);
            p.setPieceDefinition(first.getPieceDefinition());
            p.setCurrentStage(PieceStage.CASTING);
            p.setProcessDate(i == 21 ? DATE.minusDays(1) : DATE.plusDays(30));
            em.persist(p);
            if (i == 2) defect(line(p, "COMPLETED"), "S.P");
            if (i == 3) defect(line(p, "DRAFT"), "S.P");
        }
        em.flush();
        var project = first.getPieceDefinition().getProject().getId().toString();
        var request = get(PATH).param("projectId", project).param("dateFrom", DATE.toString())
                .param("dateTo", DATE.plusDays(30).toString());
        call(request, worker).andExpect(status().isForbidden());
        call(get(PATH).param("projectId", project).param("dateFrom", DATE.toString())
                .param("dateTo", DATE.plusDays(30).toString()), admin)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(20)))
                .andExpect(jsonPath("$[0].castingDate").value(DATE.toString()))
                .andExpect(jsonPath("$[0].findings", hasSize(2)))
                .andExpect(jsonPath("$[0].findings[?(@.repeated == true)]", hasSize(1)))
                .andExpect(jsonPath("$[1].findings[0].type").value("S.P"))
                .andExpect(jsonPath("$[2].reported").value(false))
                .andExpect(jsonPath("$[2].findings", hasSize(0)));
    }
}
