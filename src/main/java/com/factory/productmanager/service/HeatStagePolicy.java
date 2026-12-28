package com.factory.productmanager.service;

import com.factory.productmanager.model.entity.HeatBatchKind;
import com.factory.productmanager.model.entity.TensileNextStage;
import com.factory.productmanager.model.entity.TensileTestDisposition;
import java.text.Normalizer;
import java.util.EnumSet;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import static com.factory.productmanager.model.entity.HeatBatchKind.*;

public final class HeatStagePolicy {
    private HeatStagePolicy() {}
    public enum Status { CERTAIN, REVIEW, CONFLICT, UNKNOWN }
    public record Evidence(UUID recordId, UUID pieceId, String original, UUID dispositionId,
                           TensileNextStage prescription, Integer testIndex, boolean validLink, String ref) {}
    public record Decision(Status status, HeatBatchKind suggestion) {}

    private static String key(String raw) {
        if (raw == null) return "";
        String s = Normalizer.normalize(raw, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT)
                .replace('ي','ی').replace('ى','ی').replace('ك','ک').replace("ۀ","ه")
                .replaceAll("[\\s\\p{Z}\\p{Cf}\\p{M}_ـ-]+", "");
        for (int i=0;i<10;i++) s=s.replace((char)('۰'+i),(char)('0'+i)).replace((char)('٠'+i),(char)('0'+i));
        return s.replaceFirst("^(?:مرحلهی(?=اول|دوم|سوم|چهارم|پنجم|یک|دو|سه|چهار|پنج|[1-5])|مرحله|stage)(?=.+)", "");
    }

    /** 0 means unrecognised. An explicit aging label does not establish a round. */
    public static int number(String raw) {
        return switch (key(raw)) {
            case "1","اول","یک","یکم","نخست" -> 1;
            case "2","دوم","دو" -> 2;
            case "3","سوم","سه" -> 3;
            case "4","چهارم","چهار" -> 4;
            case "5","پنجم","پنج" -> 5;
            default -> 0;
        };
    }

    private static HeatBatchKind kind(String raw) {
        return switch (number(raw)) {
            case 1 -> FIRST;
            case 2 -> SECOND;
            case 3,4,5 -> AGING;
            default -> switch(key(raw)) {
                case "پیرسازی","aging","ageing" -> AGING;
                default -> null;
            };
        };
    }

    public static Decision classify(List<Evidence> members) {
        var seen=EnumSet.noneOf(HeatBatchKind.class);
        boolean incomplete=false, conflict=false;
        for (Evidence m:members) {
            var label=kind(m.original());
            if (label!=null) seen.add(label);
            else incomplete=true;
            if (m.prescription()==TensileNextStage.AGING) {
                seen.add(AGING);
                if (!m.validLink()) incomplete=true;
            } else if (label==AGING) {
                incomplete=true;
                if (m.prescription()!=null) conflict=true;
            }
            if (m.prescription()!=null && m.prescription()!=TensileNextStage.AGING
                    && m.prescription()!=TensileNextStage.RE_OPERATION) conflict=true;
            if (m.dispositionId()!=null && !m.validLink()) incomplete=true;
        }
        if (conflict || seen.size()>1) return new Decision(Status.CONFLICT,null);
        if (seen.isEmpty()) return new Decision(Status.UNKNOWN,null);
        return new Decision(incomplete?Status.REVIEW:Status.CERTAIN,seen.iterator().next());
    }

    public static String display(HeatBatchKind batch, String raw) {
        if (batch==FIRST) return "مرحله اول";
        if (batch==SECOND) return "مرحله دوم";
        if (batch==null) return raw;
        return switch(number(raw)) {
            case 3 -> "مرحله سوم";
            case 4 -> "مرحله چهارم";
            case 5 -> "مرحله پنجم";
            default -> "پیرسازی";
        };
    }

    public static void validateDate(HeatBatchKind kind, TensileTestDisposition link, java.time.LocalDate day) {
        if(kind==AGING && link!=null && (link.getDispositionDate().isAfter(day)
                || link.getTensileTest().getCreatedAt().toLocalDate().isAfter(day)))
            throw new IllegalArgumentException("تاریخ پیرسازی نمی‌تواند قبل از تست یا تجویز آن باشد");
    }

    public static HeatBatchKind validate(HeatBatchKind expected, String raw, TensileTestDisposition link) {
        var actual=kind(raw);
        if (number(raw)==0) throw new IllegalArgumentException("مرحله عملیات را از فهرست انتخاب کنید");
        if (expected!=null && actual!=expected) throw new IllegalArgumentException("مرحله قطعه با نوع محموله سازگار نیست");
        if (actual==AGING) {
            if (link==null || link.getNextStage()!=TensileNextStage.AGING)
                throw new IllegalArgumentException("برای پیرسازی، تست کشش دارای تجویز پیرسازی را انتخاب کنید");
        } else if (link!=null && link.getNextStage()!=TensileNextStage.RE_OPERATION)
            throw new IllegalArgumentException("تجویز انتخاب‌شده با عملیات عادی سازگار نیست");
        return actual;
    }
}
