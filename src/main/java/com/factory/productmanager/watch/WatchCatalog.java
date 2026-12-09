package com.factory.productmanager.watch;

import com.factory.productmanager.model.entity.*;

import java.math.BigDecimal;
import java.util.*;

import static com.factory.productmanager.watch.WatchModel.*;

final class WatchCatalog {
    private WatchCatalog() {}

    enum Domain {
        PRODUCTION("مراحل تولید", null), TENSILE("تست کشش", null),
        HEAT("عملیات حرارتی", null), RT("رادیوگرافی", null), WELDING("جوشکاری", null),
        CHEMISTRY("کوانتومتری", Permission.VIEW_SPECTROMETRY),
        ANALYSIS("تحلیل پیرسازی", Permission.VIEW_AGING_ANALYSIS), GENERAL("عمومی", null);
        final String label;
        final Permission permission;
        Domain(String label, Permission permission) {
            this.label = label;
            this.permission = permission;
        }
    }

    enum Kind { EVENT, CHOICE_EVENT, CHOICE, NUMBER, NUMBER_EVENT, TIMER, STATE }

    enum Type {
        STAGE_IS(Domain.PRODUCTION, Kind.CHOICE, "مرحله فعلی"),
        SUBSTAGE_IS(Domain.PRODUCTION, Kind.CHOICE, "زیرمرحله فعلی"),
        REACHED_STAGE(Domain.PRODUCTION, Kind.CHOICE_EVENT, "رسیدن به مرحله"),
        REACHED_SUBSTAGE(Domain.PRODUCTION, Kind.CHOICE_EVENT, "رسیدن به زیرمرحله"),
        STAGE_CHANGED(Domain.PRODUCTION, Kind.EVENT, "تغییر مرحله"),
        SUBSTAGE_CHANGED(Domain.PRODUCTION, Kind.EVENT, "تغییر زیرمرحله"),
        RETURNED(Domain.PRODUCTION, Kind.EVENT, "بازگشت به مرحله قبلی"),
        STAGE_HOURS(Domain.PRODUCTION, Kind.TIMER, "مدت ماندن در مرحله", "ساعت"),
        SCRAPPED(Domain.PRODUCTION, Kind.EVENT, "اسقاط قطعه"),
        ARCHIVED(Domain.PRODUCTION, Kind.EVENT, "بایگانی قطعه"),

        TENSILE_CREATED(Domain.TENSILE, Kind.EVENT, "ثبت تست کشش"),
        TENSILE_UPDATED(Domain.TENSILE, Kind.EVENT, "اصلاح تست کشش"),
        TENSILE_DELETED(Domain.TENSILE, Kind.EVENT, "حذف تست کشش"),
        DISPOSITION(Domain.TENSILE, Kind.EVENT, "تعیین تکلیف تست کشش"),
        TENSILE_APPROVED(Domain.TENSILE, Kind.EVENT, "تأیید تست کشش"),
        SENT_AGING(Domain.TENSILE, Kind.EVENT, "ارسال به پیرسازی"),
        NEXT_TENSILE(Domain.TENSILE, Kind.EVENT, "تعیین تکلیف کشش بعدی"),
        RESPONSIBLE(Domain.TENSILE, Kind.EVENT, "تغییر مسئول تعیین تکلیف"),
        TENSILE_COUNT(Domain.TENSILE, Kind.NUMBER, "تعداد تست‌های کشش"),
        TENSILE_VALUE(Domain.TENSILE, Kind.NUMBER, "مقدار پارامتر کشش", ""),
        TENSILE_DELTA(Domain.TENSILE, Kind.NUMBER_EVENT, "اختلاف پارامتر با آزمون قبلی", ""),
        MINIMUMS_MET(Domain.TENSILE, Kind.STATE, "انطباق کشش با حداقل الزامات"),

        HEAT_CREATED(Domain.HEAT, Kind.EVENT, "ثبت عملیات حرارتی"),
        HEAT_UPDATED(Domain.HEAT, Kind.EVENT, "اصلاح عملیات حرارتی"),
        HEAT_DELETED(Domain.HEAT, Kind.EVENT, "حذف عملیات حرارتی"),
        AGING_CREATED(Domain.HEAT, Kind.EVENT, "ثبت پیرسازی"),
        AGING_HOURS(Domain.HEAT, Kind.NUMBER, "مدت پیرسازی اخیر", "ساعت"),
        RELATED_AGING_HOURS(Domain.HEAT, Kind.NUMBER, "مدت پیرسازی مرتبط با جفت تست", "ساعت"),
        TOTAL_AGING_HOURS(Domain.HEAT, Kind.NUMBER, "مجموع ساعات پیرسازی", "ساعت"),
        AGING_COUNT(Domain.HEAT, Kind.NUMBER, "تعداد نوبت‌های ثبت‌شده پیرسازی"),
        HEAT_COUNT(Domain.HEAT, Kind.NUMBER, "تعداد عملیات حرارتی"),
        FURNACE_SIZE(Domain.HEAT, Kind.CHOICE_EVENT, "ثبت عملیات با اندازه کوره"),

        RT_RESULT(Domain.RT, Kind.EVENT, "ثبت گزارش رادیوگرافی"),
        DEFECT_CREATED(Domain.RT, Kind.EVENT, "ثبت عیب رادیوگرافی"),
        DEFECT_TYPE(Domain.RT, Kind.CHOICE_EVENT, "ثبت عیب از نوع مشخص"),
        DEFECT_UPDATED(Domain.RT, Kind.EVENT, "اصلاح عیب رادیوگرافی"),
        DEFECT_DELETED(Domain.RT, Kind.EVENT, "حذف عیب رادیوگرافی"),
        DEFECT_COUNT(Domain.RT, Kind.NUMBER, "تعداد عیوب"),
        RT_INTERPRETATION(Domain.RT, Kind.EVENT, "صدور تفسیر"),
        RT_INTERPRETATION_APPROVED(Domain.RT, Kind.EVENT, "تأیید تفسیر"),
        RT_APPROVED(Domain.RT, Kind.EVENT, "تأیید نهایی گزارش"),
        INTERPRETER_CHANGED(Domain.RT, Kind.EVENT, "تغییر مفسر رادیوگرافی"),

        WELDING_SENT(Domain.WELDING, Kind.EVENT, "اعزام به جوشکاری"),
        WELDING_COMPLETE(Domain.WELDING, Kind.EVENT, "تکمیل جوشکاری"),
        WELDING_UPDATED(Domain.WELDING, Kind.EVENT, "اصلاح اعزام جوشکاری"),
        WELDING_CANCELLED(Domain.WELDING, Kind.EVENT, "لغو اعزام جوشکاری"),
        WELDING_COUNT(Domain.WELDING, Kind.NUMBER, "تعداد اعزام‌های جوشکاری"),
        WELDING_RT(Domain.WELDING, Kind.EVENT, "بازگشت به رادیوگرافی پس از جوشکاری"),

        CHEMISTRY_CREATED(Domain.CHEMISTRY, Kind.EVENT, "ثبت آزمون کوانتومتری"),
        CHEMISTRY_UPDATED(Domain.CHEMISTRY, Kind.EVENT, "اصلاح آزمون کوانتومتری"),
        CHEMISTRY_DELETED(Domain.CHEMISTRY, Kind.EVENT, "حذف آزمون کوانتومتری"),
        ELEMENT(Domain.CHEMISTRY, Kind.NUMBER, "درصد عنصر", "درصد وزنی"),
        ELEMENT_DELTA(Domain.CHEMISTRY, Kind.NUMBER_EVENT, "اختلاف درصد عنصر با آزمون قبلی", "واحد درصد"),

        UNUSUAL_INCREASE(Domain.ANALYSIS, Kind.CHOICE_EVENT, "افزایش غیرمعمول پس از پیرسازی"),

        BASE_CHANGED(Domain.GENERAL, Kind.EVENT, "تغییر اطلاعات پایه قطعه"),
        ANY_CHANGE(Domain.GENERAL, Kind.EVENT, "هر تغییر قابل مشاهده"),
        QUIET_HOURS(Domain.GENERAL, Kind.TIMER, "مدت بدون تغییر قابل مشاهده", "ساعت");

        final Domain domain;
        final Kind kind;
        final String label;
        final String unit;
        Type(Domain domain, Kind kind, String label) { this(domain, kind, label, ""); }
        Type(Domain domain, Kind kind, String label, String unit) {
            this.domain = domain;
            this.kind = kind;
            this.label = label;
            this.unit = unit;
        }
        boolean isEvent() {
            return kind == Kind.EVENT || kind == Kind.CHOICE_EVENT || kind == Kind.NUMBER_EVENT;
        }
        List<Operator> operators() {
            return switch (kind) {
                case NUMBER, NUMBER_EVENT -> List.of(Operator.values());
                case TIMER -> List.of(Operator.GT, Operator.GTE);
                default -> List.of();
            };
        }
    }

    static final List<String> METRICS = List.of("UTS", "YS", "EL", "Q");
    static final List<String> ELEMENTS = Arrays.stream(SpectrometryTest.class.getDeclaredFields())
            .filter(field -> field.getType() == BigDecimal.class)
            .map(field -> field.getName()).toList();

    public record Option(String value, String label) {}
    public record Field(String type, String category, String label, String kind, String unit,
                        List<Operator> operators, List<Option> options) {}

    static Field describe(Type type) {
        return new Field(type.name(), type.domain.label, type.label, type.kind.name(), type.unit,
                type.operators(), options(type));
    }

    private static List<Option> options(Type type) {
        return switch (type) {
            case REACHED_STAGE, STAGE_IS, STAGE_HOURS -> enumOptions(PieceStage.values());
            case REACHED_SUBSTAGE, SUBSTAGE_IS -> substages();
            case FURNACE_SIZE -> Arrays.stream(FurnaceSize.values()).map(f -> new Option(f.name(), f.getLabel())).toList();
            case DEFECT_TYPE -> java.util.stream.Stream.concat(DefectTypes.STANDARD.stream(),
                    java.util.stream.Stream.of(DefectTypes.OTHER)).map(v -> new Option(v, v)).toList();
            case UNUSUAL_INCREASE -> List.of("YS","UTS","EL").stream().map(v -> new Option(v, v)).toList();
            case TENSILE_VALUE, TENSILE_DELTA -> METRICS.stream().map(v -> new Option(v, v)).toList();
            case ELEMENT, ELEMENT_DELTA -> ELEMENTS.stream().map(v -> new Option(v,
                    v.substring(0, 1).toUpperCase(Locale.ROOT) + v.substring(1))).toList();
            default -> List.of();
        };
    }

    private static <E extends Enum<E>> List<Option> enumOptions(E[] values) {
        return Arrays.stream(values).map(v -> new Option(v.name(), v.name())).toList();
    }

    private static List<Option> substages() {
        var result = new ArrayList<Option>();
        addSubstages(result, PieceStage.RADIOGRAPHY, RadiographySubStage.values());
        addSubstages(result, PieceStage.HEAT_TREATMENT, HeatTreatmentSubStage.values());
        addSubstages(result, PieceStage.ROUGH_MACHINING, RoughMachiningSubStage.values());
        return result;
    }

    private static <E extends Enum<E>> void addSubstages(List<Option> options, PieceStage stage, E[] values) {
        for (E value : values) {
            String key = stage.name() + "." + value.name();
            options.add(new Option(key, key));
        }
    }

    static Set<Type> validate(Rule rule) {
        Set<Type> types = EnumSet.noneOf(Type.class);
        validate(rule, types, 0, new int[1]);
        return types;
    }

    private static void validate(Rule rule, Set<Type> types, int depth, int[] count) {
        if (rule == null || depth > 4 || ++count[0] > 40) throw invalid();
        if (rule.logic() != null) {
            if (rule.children() == null || rule.children().isEmpty() || rule.type() != null
                    || rule.option() != null || rule.operator() != null || rule.value() != null || rule.upper() != null) {
                throw invalid();
            }
            rule.children().forEach(child -> validate(child, types, depth + 1, count));
            return;
        }
        Type type;
        try {
            type = Type.valueOf(rule.type());
        } catch (IllegalArgumentException | NullPointerException exception) {
            throw invalid();
        }
        if (rule.children() != null && !rule.children().isEmpty()) throw invalid();
        types.add(type);
        var options = options(type);
        if (options.isEmpty() ? rule.option() != null : options.stream().noneMatch(o -> o.value().equals(rule.option()))) {
            throw invalid();
        }
        if (type.operators().isEmpty()) {
            if (rule.operator() != null || rule.value() != null || rule.upper() != null) throw invalid();
            return;
        }
        if (rule.operator() == null || !type.operators().contains(rule.operator())) throw invalid();
        BigDecimal value = decimal(rule.value());
        if (type.kind == Kind.TIMER && (value.signum() <= 0 || value.compareTo(BigDecimal.valueOf(87600)) > 0)) throw invalid();
        if (rule.operator() == Operator.BETWEEN) {
            if (value.compareTo(decimal(rule.upper())) > 0) throw invalid();
        } else if (rule.upper() != null) {
            throw invalid();
        }
    }

    private static IllegalArgumentException invalid() {
        return new IllegalArgumentException("نوع شرط، عملگر یا مقدار وارد شده معتبر نیست");
    }

    static BigDecimal decimal(String raw) {
        if (raw == null || !raw.matches("-?\\d{1,12}(\\.\\d{1,12})?")) throw invalid();
        return new BigDecimal(raw);
    }

    static boolean accepts(User user, Domain domain) {
        return !user.isDisabled() && (domain.permission == null || user.getRole() == Role.MANAGER
                || user.getPermissions().contains(domain.permission));
    }
}
