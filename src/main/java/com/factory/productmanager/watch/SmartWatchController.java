package com.factory.productmanager.watch;

import com.factory.productmanager.model.dto.PageResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static com.factory.productmanager.watch.WatchModel.*;

@RestController
@RequestMapping("/api/smart-watches")
@RequiredArgsConstructor
class SmartWatchController {
    private final SmartWatchService service;

    @GetMapping("/catalog")
    List<WatchCatalog.Field> catalog(Authentication auth) { return service.catalog(auth.getName()); }

    @GetMapping("/stats")
    Statistics stats(Authentication auth) { return service.statistics(auth.getName()); }

    @PostMapping("/piece-counts")
    Map<UUID, Long> counts(@RequestBody List<UUID> ids, Authentication auth) {
        return service.counts(auth.getName(), ids);
    }

    @GetMapping
    PageResponse<WatchView> list(Authentication auth, @RequestParam(required=false) String project,
            @RequestParam(required=false) UUID piece, @RequestParam(required=false) String query, @RequestParam(required=false) String type,
            @RequestParam(required=false) Status status, @RequestParam(defaultValue="0") int page,
            @RequestParam(defaultValue="20") int size) {
        var items = service.list(auth.getName(), project, piece, query, type, status);
        int safeSize = Math.min(100, Math.max(1, size));
        int safePage = Math.max(page, 0);
        return new PageResponse<>(items.stream().skip((long) safePage * safeSize).limit(safeSize).toList(),
                items.size(), safePage, safeSize, (items.size() + safeSize - 1) / safeSize);
    }

    @PostMapping @ResponseStatus(HttpStatus.CREATED)
    WatchView create(@RequestBody Settings settings, Authentication auth) { return service.create(auth.getName(), settings); }

    @GetMapping("/{id}")
    WatchView detail(@PathVariable UUID id, Authentication auth) { return service.detail(auth.getName(), id); }

    @PutMapping("/{id}")
    WatchView update(@PathVariable UUID id, @RequestBody Settings settings, Authentication auth) {
        return service.replace(auth.getName(), id, settings);
    }

    @PostMapping("/{id}/pause")
    WatchView pause(@PathVariable UUID id, Authentication auth) { return service.state(auth.getName(), id, false); }

    @PostMapping("/{id}/resume")
    WatchView resume(@PathVariable UUID id, Authentication auth) { return service.state(auth.getName(), id, true); }

    @PostMapping("/{id}/copy") @ResponseStatus(HttpStatus.CREATED)
    WatchView copy(@PathVariable UUID id, Authentication auth) { return service.copy(auth.getName(), id); }

    @DeleteMapping("/{id}") @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID id, Authentication auth) { service.delete(auth.getName(), id); }

    @GetMapping("/{id}/history")
    List<History> history(@PathVariable UUID id, @RequestParam(defaultValue="0") int offset,
                          @RequestParam(defaultValue="25") int limit, Authentication auth) {
        return service.history(auth.getName(), id, offset, limit);
    }
}
