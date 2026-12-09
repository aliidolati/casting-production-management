package com.factory.productmanager.watch;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public final class WatchModel {
    private WatchModel() {}

    public enum Status { ACTIVE, PAUSED, COMPLETED, EXPIRED }
    public enum Repeat { ONCE, REARM, EACH_EVENT }
    public enum Scope { INDEPENDENT, ANY, ALL, AT_LEAST }
    public enum Priority { LOW, NORMAL, HIGH }
    public enum Logic { AND, OR }
    public enum Operator { GT, LT, EQ, GTE, LTE, NE, BETWEEN }
    public enum Operation { INSERT, UPDATE, DELETE }

    public record Rule(Logic logic, List<Rule> children, String type, Operator operator,
                       String value, String upper, String option) {}
    public record Settings(String title, String notes, List<UUID> pieces, Rule rule, Repeat repeat,
                           Scope scope, Integer minimum, Priority priority, Instant expiresAt,
                           Integer cooldownMinutes, boolean notifyInitially) {}
    public record Target(UUID id, Integer number, String name, String project, boolean completed, boolean matched) {}
    public record WatchView(UUID id, Settings settings, Status status, Instant createdAt, Instant lastChecked,
                            Instant lastMatch, long matches, int progress, int required, List<Target> targets) {}
    public record History(UUID id, UUID pieceId, Instant at, String condition, String before, String after,
                          String actor, boolean notified) {}
    public record Statistics(long active, long matched, long pieces, long unread, long expired) {}
    public record Changes(String entity, String entityId, Operation operation, Map<String, String> before,
                          Map<String, String> after) {
        public String value(String key) {
            return operation == Operation.DELETE ? before.get(key) : after.get(key);
        }
        public boolean changed(String key) {
            return !java.util.Objects.equals(before.get(key), after.get(key));
        }
    }
}
