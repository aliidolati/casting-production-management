package com.factory.productmanager.watch;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
@Slf4j
class WatchScheduler {
    private final WatchWorker worker;

    @Value("${app.smart-watch.scheduler-enabled:true}")
    private boolean enabled;

    @Scheduled(fixedDelayString = "${app.smart-watch.event-delay-ms:2000}")
    void events() {
        if (!enabled) return;
        for (int i = 0; i < 50; i++) {
            try {
                if (!worker.consume()) return;
            } catch (WatchWorker.FailedEvent failure) {
                log.warn("Watch event failed source={} outboxId={}", failure.operation, failure.id, failure.getCause());
                worker.retry(failure);
                return;
            }
        }
    }

    @Scheduled(fixedDelayString = "${app.smart-watch.timer-delay-ms:15000}")
    void timers() {
        if (enabled) worker.timers();
    }
}
