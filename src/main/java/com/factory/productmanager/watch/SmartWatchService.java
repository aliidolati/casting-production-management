package com.factory.productmanager.watch;

import com.factory.productmanager.exception.ResourceNotFoundException;
import com.factory.productmanager.model.entity.*;
import com.factory.productmanager.repository.*;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

import java.time.*;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

import static com.factory.productmanager.watch.WatchCatalog.*;
import static com.factory.productmanager.watch.WatchModel.*;

@Service
@RequiredArgsConstructor
@Slf4j
@Transactional(isolation = Isolation.READ_COMMITTED)
public class SmartWatchService {
    private final WatchDefinitions watches;
    private final WatchTargets targets;
    private final WatchMatches matches;
    private final PieceRepository pieces;
    private final UserRepository users;
    private final SystemNotificationRepository notifications;
    private final WatchFacts facts;
    private final JsonMapper json;
    private final Clock clock;
    private final WatchRuleEngine engine = new WatchRuleEngine();

    public record TrackingAccess(UUID ownerId, Instant now, boolean chemistry, boolean aging) {}

    @Transactional(readOnly = true)
    public TrackingAccess trackingAccess(String username) {
        User user = user(username);
        return new TrackingAccess(user.getId(), clock.instant(), accepts(user, Domain.CHEMISTRY), accepts(user, Domain.ANALYSIS));
    }

    @Transactional(readOnly = true)
    public List<Field> catalog(String username) {
        User user = user(username);
        return Arrays.stream(Type.values()).filter(type -> accepts(user, type.domain)).map(WatchCatalog::describe).toList();
    }

    @Transactional(readOnly = true)
    public List<WatchView> list(String username, String project, UUID piece, String query, String type, Status status) {
        User user = user(username);
        var all = watches.findByOwnerIdOrderByCreatedAtDesc(user.getId());
        String term = query == null ? "" : normalizedSearch(query);
        return all.stream().filter(watch -> status == null || status == displayStatus(watch))
                .filter(watch -> allowed(user, settings(watch))).map(this::view)
                .filter(view -> type == null || validate(view.settings().rule()).stream().anyMatch(t -> t.name().equals(type)))
                .filter(view -> term.isEmpty() || view.targets().stream().anyMatch(target ->
                        normalizedSearch(target.name()).contains(term)
                        || (term.matches("[0-9]+") && term.replaceFirst("^0+(?!$)", "").equals(String.valueOf(target.number())))))
                .filter(view -> (piece == null && (project == null || project.isBlank()))
                        || view.targets().stream().anyMatch(target -> (piece == null || piece.equals(target.id()))
                        && (project == null || project.isBlank() || target.project().toLowerCase(Locale.ROOT)
                                .contains(project.strip().toLowerCase(Locale.ROOT)))))
                .toList();
    }

    @Transactional(readOnly = true)
    public WatchView detail(String username, UUID id) {
        User user = user(username);
        WatchDefinition watch = watches.findById(id).filter(w -> w.ownerId.equals(user.getId()))
                .orElseThrow(SmartWatchService::missing);
        if (!allowed(user, settings(watch))) throw missing();
        return view(watch);
    }

    @Transactional(readOnly = true)
    public List<History> history(String username, UUID id, int offset, int limit) {
        User user = user(username);
        detail(username, id);
        return matches.findByWatchIdOrderByOccurredAtDescIdDesc(id).stream()
                .filter(match -> permittedMatch(user, match))
                .skip(Math.max(offset, 0)).limit(Math.max(1, Math.min(100, limit)))
                .map(m -> new History(m.id, m.pieceId, m.occurredAt, m.conditionText, m.beforeValue,
                        m.afterValue, m.actor, m.notificationId != null)).toList();
    }

    @Transactional(readOnly = true)
    public Statistics statistics(String username) {
        User user = user(username);
        var visible = list(username, null, null, null, null, null);
        return new Statistics(visible.stream().filter(w -> w.status() == Status.ACTIVE).count(),
                visible.stream().filter(w -> w.matches() > 0).count(),
                visible.stream().filter(w -> w.status() == Status.ACTIVE)
                        .flatMap(w -> w.targets().stream()).filter(t -> !t.completed()).map(Target::id).distinct().count(),
                matches.unread(user.getId()).stream().filter(m -> permittedMatch(user, m)).count(),
                visible.stream().filter(w -> w.status() == Status.EXPIRED).count());
    }

    @Transactional(readOnly = true)
    public Map<UUID, Long> counts(String username, List<UUID> ids) {
        if (ids == null || ids.isEmpty()) return Map.of();
        if (ids.size() > 250) throw new IllegalArgumentException("حداکثر ۲۵۰ قطعه در هر درخواست");
        User user = user(username);
        return targets.forOwnerAndPieces(user.getId(), ids, clock.instant(), accepts(user, Domain.CHEMISTRY),
                        accepts(user, Domain.ANALYSIS)).stream()
                .collect(Collectors.groupingBy(t -> t.pieceId, Collectors.counting()));
    }

    public WatchView create(String username, Settings input) {
        User user = user(username);
        Settings settings = normalize(user, input);
        Instant now = clock.instant();
        WatchDefinition watch = new WatchDefinition();
        watch.ownerId = user.getId();
        watch.createdAt = now;
        assign(watch, settings, now);
        watches.save(watch);
        var members = newTargets(watch, settings, now);
        baseline(watch, settings, user, members, now, settings.notifyInitially());
        log.info("Watch created watchId={} ownerId={} targets={}", watch.id, user.getId(), members.size());
        return view(watch);
    }

    public WatchView replace(String username, UUID id, Settings input) {
        User user = user(username);
        WatchDefinition watch = ownedLock(user, id);
        Settings settings = normalize(user, input);
        Instant now = clock.instant();
        Status previous = displayStatus(watch);
        assign(watch, settings, now);
        watch.status = previous == Status.ACTIVE ? Status.ACTIVE : Status.PAUSED;
        targets.deleteByWatchId(watch.id);
        targets.flush();
        var members = newTargets(watch, settings, now);
        if (watch.status == Status.ACTIVE) baseline(watch, settings, user, members, now, settings.notifyInitially());
        log.info("Watch edited watchId={} ownerId={}", id, user.getId());
        return view(watch);
    }

    public WatchView state(String username, UUID id, boolean active) {
        User user = user(username);
        WatchDefinition watch = ownedLock(user, id);
        var settings = settings(watch);
        Instant now = clock.instant();
        Status status = displayStatus(watch);
        if (active && status == Status.PAUSED) {
            watch.activeSince = now;
            watch.status = Status.ACTIVE;
            watch.groupLatched = false;
            var members = targets.findByWatchIdOrderById(id);
            baseline(watch, settings, user, members, now, false);
        } else if (!active && status == Status.ACTIVE) {
            watch.status = Status.PAUSED;
        } else if (active && status != Status.ACTIVE || !active && status != Status.PAUSED) {
            throw new IllegalArgumentException("برای ادامه، تنظیمات و مدت اعتبار پایش را ویرایش کنید");
        }
        log.info("Watch status changed watchId={} status={} ownerId={}", id, watch.status, user.getId());
        return view(watch);
    }

    public WatchView copy(String username, UUID id) {
        Settings s = detail(username, id).settings();
        String title = truncate("کپی " + s.title(), 120);
        return create(username, new Settings(title, s.notes(), s.pieces(), s.rule(), s.repeat(), s.scope(),
                s.minimum(), s.priority(), s.expiresAt() != null && s.expiresAt().isAfter(clock.instant())
                ? s.expiresAt() : null, s.cooldownMinutes(), false));
    }

    public void delete(String username, UUID id) {
        WatchDefinition watch = ownedLock(user(username), id);
        targets.deleteByWatchId(id);
        watches.delete(watch);
        log.info("Watch deleted watchId={} ownerId={}", id, watch.ownerId);
    }

    void evaluate(WatchDefinition watch, Map<UUID,List<Changes>> changed, Instant occurred, String source,
                  String actor, Set<UUID> dueTargets) {
        Instant now = clock.instant();
        if (displayStatus(watch) != Status.ACTIVE || occurred.isBefore(watch.activeSince)) return;
        User user = users.findById(watch.ownerId).orElse(null);
        Settings settings = settings(watch);
        if (user == null || !allowed(user, settings)) {
            watch.status = Status.PAUSED;
            return;
        }
        List<WatchTarget> members = targets.findByWatchIdOrderById(watch.id);
        boolean eventDriven = !changed.isEmpty();
        Set<Type> wanted = validate(settings.rule());
        Map<WatchTarget, WatchRuleEngine.Result> triggers = new LinkedHashMap<>();
        for (WatchTarget member : members) {
            if (member.completed || (eventDriven ? !changed.containsKey(member.pieceId) : !dueTargets.contains(member.id))) continue;
            if (!eventDriven && (member.nextCheck == null || member.nextCheck.isAfter(occurred))) continue;
            Piece piece = pieces.findById(member.pieceId).orElse(null);
            if (piece == null) {
                member.nextCheck = null;
                member.stateMatches = false;
                member.eventMatches = false;
                continue;
            }
            List<Changes> visible = changed.getOrDefault(member.pieceId, List.of()).stream()
                    .filter(c -> accepts(user, WatchImpact.domain(c))).toList();
            if (eventDriven && visible.isEmpty()) continue;
            if (!visible.isEmpty() && (member.lastVisibleChange == null || occurred.isAfter(member.lastVisibleChange))) {
                member.lastVisibleChange = occurred;
            }
            var frames = facts.load(piece, wanted, visible, member.lastVisibleChange, occurred);
            var state = engine.evaluate(settings.rule(), frames, false);
            var current = engine.evaluate(settings.rule(), frames, eventDriven);
            boolean rising = state.matches() && !member.stateMatches;
            boolean discrete = current.matches() && current.event() && !state.matches();
            member.stateMatches = state.matches();
            member.nextCheck = engine.nextCheck(settings.rule(), frames.get(0));
            if (discrete) member.eventMatches = true;
            if (rising || discrete || settings.repeat() == Repeat.EACH_EVENT && current.matches() && current.event()) {
                triggers.put(member, current.matches() ? current : state);
            }
            watch.lastChecked = now;
            log.debug("Watch evaluated watchId={} pieceId={} source={} matched={}", watch.id, member.pieceId,
                    source, current.matches());
        }
        apply(watch, settings, user, members, triggers, occurred, source, actor, changed);
    }

    private void baseline(WatchDefinition watch, Settings settings, User user, List<WatchTarget> members,
                          Instant now, boolean notify) {
        Map<WatchTarget, WatchRuleEngine.Result> triggers = new LinkedHashMap<>();
        var wanted = validate(settings.rule());
        for (WatchTarget member : members) {
            if (member.completed) continue;
            Piece piece = pieces.findById(member.pieceId).orElse(null);
            if (piece == null) continue;
            member.eventMatches = false;
            member.lastVisibleChange = member.lastVisibleChange == null ? now : member.lastVisibleChange;
            var frames = facts.load(piece, wanted, List.of(), member.lastVisibleChange, now);
            var state = engine.evaluate(settings.rule(), frames, false);
            member.stateMatches = state.matches();
            member.nextCheck = engine.nextCheck(settings.rule(), frames.get(0));
            if (notify && state.matches()) triggers.put(member, state);
        }
        watch.lastChecked = now;
        if (!notify && settings.scope() != Scope.INDEPENDENT) {
            watch.groupLatched = members.stream().filter(t -> t.stateMatches).count() >= required(settings);
        }
        apply(watch, settings, user, members, triggers, now, "baseline-" + UUID.randomUUID(), null, Map.of());
    }

    private void apply(WatchDefinition watch, Settings settings, User user, List<WatchTarget> members,
                       Map<WatchTarget, WatchRuleEngine.Result> triggers, Instant when, String source, String actor,
                       Map<UUID,List<Changes>> changed) {
        if (settings.scope() == Scope.INDEPENDENT) {
            for (var hit : triggers.entrySet()) {
                if (saveMatch(watch, settings, user, hit.getKey(), hit.getValue(), source, when, actor, changed)
                        && settings.repeat() == Repeat.ONCE) {
                    hit.getKey().completed = true;
                    hit.getKey().nextCheck = null;
                }
            }
            if (members.stream().allMatch(t -> t.completed)) watch.status = Status.COMPLETED;
            return;
        }
        long reached = members.stream().filter(t -> t.stateMatches || t.eventMatches).count();
        if (reached < required(settings)) {
            watch.groupLatched = false;
            return;
        }
        if (triggers.isEmpty() || watch.groupLatched && settings.repeat() != Repeat.EACH_EVENT) return;
        var hit = triggers.entrySet().iterator().next();
        if (!saveMatch(watch, settings, user, hit.getKey(), hit.getValue(), source, when, actor, changed)) return;
        watch.groupLatched = true;
        if (settings.repeat() == Repeat.ONCE) watch.status = Status.COMPLETED;
        else members.forEach(t -> t.eventMatches = false);
    }

    private boolean saveMatch(WatchDefinition watch, Settings settings, User user, WatchTarget target,
                              WatchRuleEngine.Result result, String source, Instant when, String actor,
                              Map<UUID,List<Changes>> changed) {
        if (matches.existsByWatchIdAndPieceIdAndSourceKey(watch.id, target.pieceId, source)) {
            log.debug("Watch match already recorded watchId={} pieceId={} source={}", watch.id, target.pieceId, source);
            return false;
        }
        Piece piece = pieces.findById(target.pieceId).orElse(null);
        if (piece == null) return false;
        var match = new WatchMatch();
        match.watchId = watch.id;
        match.pieceId = target.pieceId;
        match.sourceKey = source;
        match.occurredAt = when;
        match.title = watch.title;
        match.priority = settings.priority().name();
        match.endsWatch = settings.repeat() == Repeat.ONCE && (settings.scope() != Scope.INDEPENDENT
                || targets.findByWatchIdOrderById(watch.id).stream().allMatch(member -> member.id.equals(target.id) || member.completed));
        match.conditionText = truncate(String.join("، ", result.evidence().stream().map(WatchRuleEngine.Evidence::condition).toList()), 2000);
        match.beforeValue = values(result, WatchRuleEngine.Evidence::before);
        match.afterValue = values(result, WatchRuleEngine.Evidence::after);
        match.actor = truncate(actor == null ? "سامانه" : users.findByUsername(actor)
                .map(User::getFullName).filter(name -> !name.isBlank()).orElse(actor), 255);
        Set<Domain> grants = validate(settings.rule()).stream().map(type -> type.domain).collect(Collectors.toSet());
        if (validate(settings.rule()).contains(Type.ANY_CHANGE)) {
            changed.getOrDefault(target.pieceId, List.of()).stream().map(WatchImpact::domain)
                    .filter(domain -> accepts(user, domain)).forEach(grants::add);
        }
        match.requiredGrants = grants.stream().map(domain -> domain.permission).filter(Objects::nonNull)
                .map(Permission::name).sorted().collect(Collectors.joining("|"));
        Instant previous = settings.scope() == Scope.INDEPENDENT ? target.lastNotification : watch.lastNotification;
        if (previous == null || !when.isBefore(previous.plusSeconds(settings.cooldownMinutes() * 60L))) {
            SystemNotification notification = new SystemNotification();
            notification.setRecipient(user);
            notification.setType(NotificationType.SMART_WATCH_MATCHED);
            notification.setPieceName(piece.getPieceDefinition().getPieceName());
            notification.setPieceNumber(piece.getPieceNumber());
            notification.setProjectCode(piece.getPieceDefinition().getProject().getCode());
            String message = settings.title() + " · قطعه " + piece.getPieceNumber() + "، "
                    + notification.getPieceName() + " · " + notification.getProjectCode() + "\n" + match.conditionText
                    + (match.beforeValue == null ? "" : "\nمقدار قبلی: " + match.beforeValue)
                    + (match.afterValue == null ? "" : "\nمقدار جدید: " + match.afterValue)
                    + "\nعامل: " + match.actor;
            notification.setMessage(truncate(message, 512));
            notification.setCreatedAt(LocalDateTime.ofInstant(when, clock.getZone()));
            match.notificationId = notifications.save(notification).getId();
            target.lastNotification = when;
            watch.lastNotification = when;
        }
        matches.save(match);
        watch.matches++;
        if (watch.lastMatch == null || when.isAfter(watch.lastMatch)) watch.lastMatch = when;
        log.info("Watch matched watchId={} pieceId={} source={} notificationId={}", watch.id, target.pieceId,
                source, match.notificationId);
        return true;
    }

    private String values(WatchRuleEngine.Result result, Function<WatchRuleEngine.Evidence,String> getter) {
        String resultText = result.evidence().stream().map(getter).filter(Objects::nonNull).distinct()
                .collect(Collectors.joining("، "));
        return resultText.isEmpty() ? null : truncate(resultText, 1024);
    }

    private List<WatchTarget> newTargets(WatchDefinition watch, Settings settings, Instant now) {
        return targets.saveAll(settings.pieces().stream().map(piece -> {
            var target = new WatchTarget();
            target.watchId = watch.id;
            target.pieceId = piece;
            target.lastVisibleChange = now;
            return target;
        }).toList());
    }

    private void assign(WatchDefinition watch, Settings settings, Instant now) {
        watch.status = Status.ACTIVE;
        watch.title = settings.title();
        watch.activeSince = now;
        watch.expiresAt = settings.expiresAt();
        watch.settingsJson = json.writeValueAsString(settings);
        watch.requiredGrants = validate(settings.rule()).stream().map(t -> t.domain.permission)
                .filter(Objects::nonNull).distinct().map(Permission::name).sorted().collect(Collectors.joining("|"));
        watch.groupLatched = false;
    }

    private Settings normalize(User user, Settings settings) {
        if (settings == null || settings.title() == null || settings.title().isBlank() || settings.title().strip().length() > 120
                || settings.notes() != null && settings.notes().length() > 2000 || settings.pieces() == null
                || settings.pieces().isEmpty() || settings.pieces().size() > 250 || settings.pieces().stream().anyMatch(Objects::isNull)
                || settings.repeat() == null || settings.scope() == null || settings.priority() == null
                || settings.expiresAt() != null && !settings.expiresAt().isAfter(clock.instant())) {
            throw new IllegalArgumentException("عنوان، قطعات و تنظیمات پایش را بررسی کنید");
        }
        List<UUID> ids = settings.pieces().stream().distinct().toList();
        if (settings.scope() == Scope.AT_LEAST && (settings.minimum() == null || settings.minimum() < 1
                || settings.minimum() > ids.size())) throw new IllegalArgumentException("تعداد قطعات لازم معتبر نیست");
        int cooldown = settings.cooldownMinutes() == null ? 0 : settings.cooldownMinutes();
        if (cooldown < 0 || cooldown > 525600) throw new IllegalArgumentException("فاصله اعلان معتبر نیست");
        if (!allowed(user, settings) || pieces.findAllById(ids).size() != ids.size()) {
            throw new AccessDeniedException("به یکی از شروط یا قطعات انتخاب‌شده دسترسی ندارید");
        }
        return new Settings(settings.title().strip(), settings.notes(), ids, settings.rule(), settings.repeat(), settings.scope(),
                settings.minimum(), settings.priority(), settings.expiresAt(), cooldown, settings.notifyInitially());
    }

    private boolean allowed(User user, Settings s) {
        return !user.isDisabled() && validate(s.rule()).stream().allMatch(type -> accepts(user, type.domain));
    }

    private boolean permittedMatch(User user, WatchMatch m) {
        return !user.isDisabled() && pieces.existsById(m.pieceId)
                && Arrays.stream(Domain.values()).filter(d -> d.permission != null && m.requiredGrants.contains(d.permission.name()))
                    .allMatch(d -> accepts(user, d));
    }

    private WatchDefinition ownedLock(User user, UUID id) {
        var watch = watches.lock(id).filter(w -> w.ownerId.equals(user.getId())).orElseThrow(SmartWatchService::missing);
        if (!allowed(user, settings(watch))) throw missing();
        return watch;
    }

    private User user(String username) {
        return users.findByUsername(username).filter(u -> !u.isDisabled()).orElseThrow(SmartWatchService::missing);
    }

    private static ResourceNotFoundException missing() { return new ResourceNotFoundException("پایش یا قطعه پیدا نشد"); }

    private Settings settings(WatchDefinition watch) { return json.readValue(watch.settingsJson, Settings.class); }

    private int required(Settings s) {
        return switch (s.scope()) {
            case INDEPENDENT, ALL -> s.pieces().size();
            case ANY -> 1;
            case AT_LEAST -> s.minimum();
        };
    }

    private Status displayStatus(WatchDefinition watch) {
        return (watch.status == Status.ACTIVE || watch.status == Status.PAUSED) && watch.expiresAt != null
                && !clock.instant().isBefore(watch.expiresAt) ? Status.EXPIRED : watch.status;
    }

    private WatchView view(WatchDefinition watch) {
        Settings settings = settings(watch);
        Map<UUID,Piece> byId = pieces.findAllById(settings.pieces()).stream().collect(Collectors.toMap(Piece::getId, Function.identity()));
        var list = targets.findByWatchIdOrderById(watch.id).stream().filter(t -> byId.containsKey(t.pieceId))
                .map(t -> {
                    Piece p = byId.get(t.pieceId);
                    return new Target(t.pieceId, p.getPieceNumber(), p.getPieceDefinition().getPieceName(),
                            p.getPieceDefinition().getProject().getCode(), t.completed, t.stateMatches || t.eventMatches);
                }).toList();
        int progress = (int) list.stream().filter(t -> t.completed() || t.matched()).count();
        return new WatchView(watch.id, settings, displayStatus(watch), watch.createdAt, watch.lastChecked,
                watch.lastMatch, watch.matches, progress, required(settings), list);
    }

    private static String normalizedSearch(String value) {
        StringBuilder text = new StringBuilder();
        for (char c : value.strip().toLowerCase(Locale.ROOT).toCharArray()) {
            int digit = Character.digit(c, 10);
            text.append(digit < 0 ? c : (char) ('0' + digit));
        }
        return text.toString();
    }

    private static String truncate(String text, int length) {
        return text.length() <= length ? text : text.substring(0, text.offsetByCodePoints(0,
                Math.min(text.codePointCount(0, text.length()), length - 1))) + "…";
    }
}
