package com.factory.productmanager.task;

import com.factory.productmanager.model.entity.*;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import java.time.LocalDate;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties="spring.datasource.url=jdbc:h2:mem:mechanical-similarity;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE")
class MechanicalSimilarityIntegrationTest extends TaskTestBase {
    @Autowired EntityManager em;
    private static final String PATH="/api/mechanical-similarity";

    @Test void selectsOneTestPerPieceAndExcludesIncompleteMeasurements() throws Exception {
        var d=new AgingAnalysisFixtureData(em,"SIM-TEST","پوسته آزمایشی");
        var day=LocalDate.of(2026,9,26);
        var p=d.piece(false);
        var first=d.test(p,1,day.atTime(10,0),200,false,null);
        first.setStatus(TensileTestStatus.APPROVED);
        d.operation(p,day.plusDays(1),"مرحله سوم","1",null,FurnaceSize.ONE_METER,"SIM");
        d.test(p,2,day.plusDays(2).atTime(10,0),260,false,null);
        d.test(d.piece(false),1,day.atTime(10,0),null,false,null);
        d.test(d.piece(true),1,day.atTime(10,0),210,false,null);
        d.finish();
        call(get(PATH).param("project","SIM-TEST").param("archived","false"),admin)
                .andExpect(status().isOk()).andExpect(jsonPath("$.eligibleTests").value(2))
                .andExpect(jsonPath("$.excludedTests").value(1)).andExpect(jsonPath("$.rows.length()").value(1))
                .andExpect(jsonPath("$.rows[0].ys").value(200)).andExpect(jsonPath("$.rows[0].el").value(5.0))
                .andExpect(jsonPath("$.rows[0].samples").value(2)).andExpect(jsonPath("$.rows[0].heat.length()").value(0));
        call(get(PATH).param("project","SIM-TEST").param("archived","false").param("basis","LAST"),admin)
                .andExpect(status().isOk()).andExpect(jsonPath("$.rows[0].testIndex").value(2))
                .andExpect(jsonPath("$.rows[0].ys").value(260)).andExpect(jsonPath("$.rows[0].heat.length()").value(1));
        call(get(PATH).param("project","SIM-TEST").param("basis","LAST_APPROVED"),admin)
                .andExpect(status().isOk()).andExpect(jsonPath("$.rows.length()").value(1))
                .andExpect(jsonPath("$.rows[0].testIndex").value(1));
        call(get(PATH).param("project","SIM-TEST").param("hb","true"),admin)
                .andExpect(status().isOk()).andExpect(jsonPath("$.rows.length()").value(0))
                .andExpect(jsonPath("$.excludedTests").value(3));
        call(get(PATH).param("project","SIM-TEST").param("from","2026-09-27"),admin)
                .andExpect(status().isOk()).andExpect(jsonPath("$.rows.length()").value(0));
        call(get(PATH),outsider).andExpect(status().isForbidden());
        call(get(PATH).param("from","2026-10-01").param("to","2026-09-01"),admin).andExpect(status().isBadRequest());
    }
}
