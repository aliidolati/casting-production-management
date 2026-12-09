package com.factory.productmanager.watch;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

import java.time.Clock;
import java.time.Instant;
import java.util.*;

import static com.factory.productmanager.watch.WatchModel.*;

@Service
@RequiredArgsConstructor
@Slf4j
@Transactional(isolation = Isolation.READ_COMMITTED)
class WatchWorker {
    private final WatchDefinitions watches;
    private final WatchTargets targets;
    private final WatchQueue queue;
    private final WatchImpact impact;
    private final SmartWatchService service;
    private final JsonMapper json;
    private final Clock clock;

    boolean consume() {
        Instant now = clock.instant();
        var ready = queue.ready(now, PageRequest.of(0, 1));
        if (ready.isEmpty()) return false;
        WatchOutbox first = ready.get(0);
        try {
            var operation = queue.findByOperationIdOrderById(first.operationId);
            var changes = operation.stream().map(row -> json.readValue(row.payload, Changes.class)).toList();
            var routed = impact.route(changes);
            log.debug("Watch received source={} changes={} pieces={}", first.operationId, changes.size(), routed.size());
            if (!routed.isEmpty()) {
                var ids = targets.forPieces(routed.keySet(), now).stream().map(t -> t.watchId).distinct().sorted().toList();
                for (UUID id : ids) {
                    var watch = watches.lock(id).orElse(null);
                    if (watch != null) service.evaluate(watch, routed, first.occurredAt, first.operationId, first.actor, Set.of());
                }
            }
            queue.deleteAllInBatch(operation);
        } catch (RuntimeException exception) {
            throw new FailedEvent(first.id, first.operationId, exception);
        }
        return true;
    }

    void retry(FailedEvent failure) {
        queue.findById(failure.id).ifPresent(row -> {
            row.attempts++;
            Instant next = clock.instant().plusSeconds(Math.min(300L, 1L << Math.min(row.attempts, 8)));
            for (WatchOutbox event : queue.findByOperationIdOrderById(row.operationId)) {
                event.availableAt = next;
            }
        });
    }

    void timers() {
        Instant now = clock.instant();
        var grouped = new TreeMap<UUID, Set<UUID>>();
        for (UUID id : watches.expired(now, PageRequest.of(0, 100))) grouped.put(id, new HashSet<>());
        for (WatchTarget target : targets.findAllById(targets.due(now, PageRequest.of(0, 100)))) {
            grouped.computeIfAbsent(target.watchId, key -> new HashSet<>()).add(target.id);
        }
        for (var entry : grouped.entrySet()) {
            var watch = watches.lock(entry.getKey()).orElse(null);
            if (watch == null) continue;
            if (watch.expiresAt != null && !watch.expiresAt.isAfter(now)
                    && (watch.status == Status.ACTIVE || watch.status == Status.PAUSED)) {
                watch.status = Status.EXPIRED;
                log.info("Watch expired watchId={}", watch.id);
            } else if (!entry.getValue().isEmpty()) {
                service.evaluate(watch, Map.of(), now, "timer-" + now.toEpochMilli(), null, entry.getValue());
            }
        }
    }

    static class FailedEvent extends RuntimeException {
        final Long id;
        final String operation;
        FailedEvent(Long id, String operation, RuntimeException cause) {
            super(cause);
            this.id = id;
            this.operation = operation;
        }
    }
}
