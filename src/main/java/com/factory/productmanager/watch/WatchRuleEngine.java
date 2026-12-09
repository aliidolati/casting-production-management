package com.factory.productmanager.watch;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

import static com.factory.productmanager.watch.WatchCatalog.*;
import static com.factory.productmanager.watch.WatchModel.*;

final class WatchRuleEngine {
    record Evidence(String condition, String before, String after) {}
    record Value(String option, BigDecimal number, String before, String after) {
        static Value text(String before, String after) { return new Value(after, null, before, after); }
        static Value number(String option, BigDecimal number, String before, String after) {
            return new Value(option, number, before, after);
        }
    }

    record Result(boolean matches, boolean event, List<Evidence> evidence) {
        static Result no() { return new Result(false, false, List.of()); }
        static Result yes(boolean event, Evidence evidence) { return new Result(true, event, List.of(evidence)); }
    }

    record Frame(Map<Type, List<Value>> facts, Map<Type, List<Value>> bound, String stage,
                 Instant stageSince, Instant quietSince, Instant at, Set<Domain> changedDomains) {
        List<Value> values(Type type) {
            return bound.getOrDefault(type, facts.getOrDefault(type, List.of()));
        }
    }

    Result evaluate(Rule rule, List<Frame> frames, boolean events) {
        Result result = Result.no();
        for (Frame frame : frames) {
            Result match = test(rule, frame, events);
            if (match.matches() && !result.matches()) result = match;
            if (match.event()) return match;
        }
        return result;
    }

    private Result test(Rule rule, Frame frame, boolean events) {
        if (rule.logic() != null) {
            List<Result> children = rule.children().stream().map(child -> test(child, frame, events)).toList();
            boolean matches = rule.logic() == Logic.AND ? children.stream().allMatch(Result::matches)
                    : children.stream().anyMatch(Result::matches);
            if (!matches) return Result.no();
            var passing = children.stream().filter(Result::matches).toList();
            return new Result(true, passing.stream().anyMatch(Result::event),
                    passing.stream().flatMap(child -> child.evidence().stream()).distinct().toList());
        }
        Type type = Type.valueOf(rule.type());
        if (type.isEvent() && !events) return Result.no();
        if (type.kind == Kind.TIMER) {
            Instant due = deadline(rule, frame);
            return due != null && !frame.at().isBefore(due)
                    ? Result.yes(false, new Evidence(label(rule), null, rule.value() + " ساعت")) : Result.no();
        }
        for (Value value : frame.values(type)) {
            if (rule.option() != null && !rule.option().equals(value.option())) continue;
            if (rule.operator() != null && !compare(value.number(), rule)) continue;
            boolean driven = type.isEvent() || (events && (type.kind == Kind.NUMBER || type.kind == Kind.CHOICE)
                    && frame.changedDomains().contains(type.domain));
            String condition = label(rule);
            if (value.number() != null && (type == Type.TENSILE_DELTA || type == Type.ELEMENT_DELTA || type == Type.UNUSUAL_INCREASE)) {
                condition += " · اختلاف ثبت‌شده " + value.number().stripTrailingZeros().toPlainString();
            }
            return Result.yes(driven, new Evidence(condition, value.before(), value.after()));
        }
        return Result.no();
    }

    private static boolean compare(BigDecimal actual, Rule rule) {
        if (actual == null) return false;
        int order = actual.compareTo(WatchCatalog.decimal(rule.value()));
        return switch (rule.operator()) {
            case GT -> order > 0;
            case LT -> order < 0;
            case EQ -> order == 0;
            case GTE -> order >= 0;
            case LTE -> order <= 0;
            case NE -> order != 0;
            case BETWEEN -> order >= 0 && actual.compareTo(WatchCatalog.decimal(rule.upper())) <= 0;
        };
    }

    Instant nextCheck(Rule rule, Frame frame) {
        if (rule.logic() != null) {
            return rule.children().stream().map(child -> nextCheck(child, frame)).filter(Objects::nonNull)
                    .min(Instant::compareTo).orElse(null);
        }
        if (Type.valueOf(rule.type()).kind != Kind.TIMER) return null;
        Instant due = deadline(rule, frame);
        return due != null && due.isAfter(frame.at()) ? due : null;
    }

    private Instant deadline(Rule rule, Frame frame) {
        boolean quiet = Type.valueOf(rule.type()) == Type.QUIET_HOURS;
        Instant since = quiet ? frame.quietSince()
                : Objects.equals(rule.option(), frame.stage()) ? frame.stageSince() : null;
        if (since == null) return null;
        long millis = WatchCatalog.decimal(rule.value()).multiply(BigDecimal.valueOf(3_600_000))
                .setScale(0, java.math.RoundingMode.CEILING).longValueExact();
        return since.plus(Duration.ofMillis(millis)).plusMillis(rule.operator() == Operator.GT ? 1 : 0);
    }

    static String label(Rule rule) {
        if (rule.logic() != null) {
            return "(" + String.join(rule.logic() == Logic.AND ? " و " : " یا ",
                    rule.children().stream().map(WatchRuleEngine::label).toList()) + ")";
        }
        Type type = Type.valueOf(rule.type());
        StringBuilder text = new StringBuilder(type.label);
        if (rule.option() != null) text.append(" ").append(rule.option());
        if (rule.operator() != null) {
            text.append(" ").append(switch (rule.operator()) {
                case GT -> ">"; case LT -> "<"; case GTE -> "≥"; case LTE -> "≤";
                case EQ -> "="; case NE -> "≠"; case BETWEEN -> "بین";
            }).append(" ").append(rule.value());
            if (rule.upper() != null) text.append(" و ").append(rule.upper());
            if (!type.unit.isBlank()) text.append(" ").append(type.unit);
        }
        return text.toString();
    }
}
