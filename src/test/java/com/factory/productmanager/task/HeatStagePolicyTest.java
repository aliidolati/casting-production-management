package com.factory.productmanager.task;

import com.factory.productmanager.model.entity.TensileNextStage;
import com.factory.productmanager.service.HeatStagePolicy;
import com.factory.productmanager.service.HeatStagePolicy.Evidence;
import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static com.factory.productmanager.service.HeatStagePolicy.Status.*;
import static com.factory.productmanager.model.entity.HeatBatchKind.*;

class HeatStagePolicyTest {
    private Evidence member(String text,boolean aging) {
        return new Evidence(UUID.randomUUID(),UUID.randomUUID(),text,aging?UUID.randomUUID():null,
                aging?TensileNextStage.AGING:null,aging?1:null,aging,"A-1-2");
    }
    @Test void normalizesOnlyWholeKnownLabels() {
        for(String s:List.of("اول","یک","مرحله یک","مرحله‌ی یک","مرحله‌ی اول","مرحله‌اول","  مرحله   اول ","يك","۱","١","1","مرحله 1","STAGE_1"))
            assertEquals(1,HeatStagePolicy.number(s),s);
        for(String s:List.of("دوم","مرحله دوم","دو","۲","2","مرحله ٢"))assertEquals(2,HeatStagePolicy.number(s));
        for(String s:List.of("11","مرحله ۱۰","اول یا دوم","۱/۲","نامعلوم"))assertEquals(0,HeatStagePolicy.number(s));
    }
    @Test void refusesMajorityVoteAndMissingOrConflictingEvidence() {
        var list=new ArrayList<>(Collections.nCopies(99,member("اول",false)));
        list.add(member("مرحله اول",false));
        assertEquals(CERTAIN,HeatStagePolicy.classify(list).status());
        list.set(99,member("دوم",false));
        assertEquals(CONFLICT,HeatStagePolicy.classify(list).status());
        list.set(99,member(null,false));
        assertEquals(REVIEW,HeatStagePolicy.classify(list).status());
        assertEquals(UNKNOWN,HeatStagePolicy.classify(List.of(member("?",false))).status());
        assertEquals(CONFLICT,HeatStagePolicy.classify(List.of(member("دوم",true))).status());
        for(String s:List.of("سوم","۴","مرحله پنجم","پير سازی","Aging")){
            assertEquals(REVIEW,HeatStagePolicy.classify(List.of(member(s,false))).status());
            var d=HeatStagePolicy.classify(List.of(member(s,true)));
            assertEquals(CERTAIN,d.status());
            assertEquals(AGING,d.suggestion());
        }
    }
}
