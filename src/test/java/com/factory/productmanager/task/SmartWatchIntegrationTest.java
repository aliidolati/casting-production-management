package com.factory.productmanager.task;

import com.factory.productmanager.model.entity.*;
import com.factory.productmanager.watch.SmartWatchService;
import com.factory.productmanager.watch.WatchModel.*;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@TestPropertySource(properties = "spring.datasource.url=jdbc:h2:mem:smartwatch;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE;CASE_INSENSITIVE_IDENTIFIERS=TRUE")
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class SmartWatchIntegrationTest extends TaskTestBase {
    @Autowired private SmartWatchService watches;
    @Autowired private PlatformTransactionManager transactions;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ApplicationContext context;

    @Test
    void multipleOwnersAndWatchesConsumeOnlyCommittedChanges() throws Exception {
        Piece piece = piece(286);
        Settings first = settings(List.of(piece), leaf("STAGE_CHANGED", null), Repeat.ONCE, Scope.INDEPENDENT);
        String id = create(worker, first);
        create(worker, first);
        create(otherWorker, settings(List.of(piece), leaf("REACHED_STAGE", "CASTING"), Repeat.REARM, Scope.INDEPENDENT));
        call(get("/api/smart-watches/" + id), otherWorker).andExpect(status().isNotFound());
        call(get("/api/pieces/tracking").param("watchedByMe", "true"), worker)
                .andExpect(jsonPath("$.items[0].id").value(piece.getId().toString()));
        drain();

        int baseline = pending();
        inTx(piece, p -> p.setCurrentStage(PieceStage.CASTING), true);
        assertThat(pending()).isEqualTo(baseline);
        assertThat(watches.detail(worker.getUsername(), UUID.fromString(id)).matches()).isZero();

        inTx(piece, p -> p.setCurrentStage(PieceStage.CASTING), false);
        assertThat(pending()).isGreaterThan(baseline);
        drain();
        drain();
        call(get("/api/smart-watches/" + id), worker).andExpect(jsonPath("$.status").value("COMPLETED"))
                .andExpect(jsonPath("$.matches").value(1));
        call(get("/api/notifications"), worker).andExpect(jsonPath("$.items.length()").value(2))
                .andExpect(jsonPath("$.items[0].pieceId").value(piece.getId().toString()));
        call(get("/api/notifications"), otherWorker).andExpect(jsonPath("$.items.length()").value(1));
        inTx(piece, p -> p.setCurrentStage(PieceStage.CASTING), false);
        assertThat(pending()).isZero();
    }

    @Test
    void batchProgressAndLogicalGroups() throws Exception {
        Piece first = piece(15);
        Piece second = piece(16);
        Rule and = group(Logic.AND, leaf("STAGE_CHANGED", null), leaf("STAGE_IS", "CASTING"));
        Rule or = group(Logic.OR, and, leaf("ARCHIVED", null));
        String id = create(worker, settings(List.of(first, second), or, Repeat.ONCE, Scope.ALL));
        inTx(first, p -> p.setCurrentStage(PieceStage.CASTING), false);
        drain();
        call(get("/api/smart-watches/" + id), worker).andExpect(jsonPath("$.progress").value(1))
                .andExpect(jsonPath("$.status").value("ACTIVE"));
        inTx(second, p -> p.setArchivedAt(java.time.LocalDateTime.now()), false);
        drain();
        call(get("/api/smart-watches/" + id), worker).andExpect(jsonPath("$.progress").value(2))
                .andExpect(jsonPath("$.matches").value(1)).andExpect(jsonPath("$.status").value("COMPLETED"));
    }

    @Test
    void independentBatchAndPauseResume() throws Exception {
        Piece first = piece(17);
        Piece second = piece(18);
        String id = create(worker, settings(List.of(first, second), leaf("STAGE_CHANGED", null), Repeat.ONCE, Scope.INDEPENDENT));
        call(post("/api/smart-watches/" + id + "/pause"), worker).andExpect(jsonPath("$.status").value("PAUSED"));
        inTx(first, p -> p.setCurrentStage(PieceStage.CASTING), false);
        drain();
        call(post("/api/smart-watches/" + id + "/resume"), worker).andExpect(jsonPath("$.status").value("ACTIVE"));
        inTx(first, p -> p.setCurrentStage(PieceStage.ROUGH_MACHINING), false);
        drain();
        call(get("/api/smart-watches/" + id), worker).andExpect(jsonPath("$.matches").value(1))
                .andExpect(jsonPath("$.status").value("ACTIVE"));
        inTx(second, p -> p.setCurrentStage(PieceStage.CASTING), false);
        drain();
        call(get("/api/smart-watches/" + id), worker).andExpect(jsonPath("$.matches").value(2))
                .andExpect(jsonPath("$.status").value("COMPLETED"));
    }

    @Test
    void timersExpirationAndRestrictedCatalog() throws Exception {
        Piece piece = piece(21);
        Rule quiet = new Rule(null, null, "QUIET_HOURS", Operator.GTE, "0.001", null, null);
        String id = create(worker, settings(List.of(piece), quiet, Repeat.ONCE, Scope.INDEPENDENT));
        jdbc.update("update smart_watch_targets set last_visible_change=?, next_check=? where watch_id=?",
                java.sql.Timestamp.from(Instant.now().minusSeconds(10)),
                java.sql.Timestamp.from(Instant.now().minusSeconds(1)), jdbcId(id));
        if (watches.detail(worker.getUsername(), UUID.fromString(id)).matches() == 0) timers();
        call(get("/api/smart-watches/" + id), worker).andExpect(jsonPath("$.status").value("COMPLETED"));
        Rule element = new Rule(null, null, "ELEMENT", Operator.GTE, "0.2", null, "si");
        call(post("/api/smart-watches"), worker, settings(List.of(piece), element, Repeat.ONCE, Scope.INDEPENDENT))
                .andExpect(status().isForbidden());
        String expires = create(worker, settings(List.of(piece), leaf("STAGE_CHANGED", null), Repeat.ONCE, Scope.INDEPENDENT));
        jdbc.update("update smart_watches set expires_at=? where id=?",
                java.sql.Timestamp.from(Instant.now().minusSeconds(1)), jdbcId(expires));
        timers();
        call(get("/api/smart-watches/" + expires), worker).andExpect(jsonPath("$.status").value("EXPIRED"));
    }

    @Test
    void numericConditionsBindToOneSampleAndCompareWithPreviousTest() throws Exception {
        Piece piece = piece(23);
        Rule ys = new Rule(null, null, "TENSILE_VALUE", Operator.GTE, "250", null, "YS");
        Rule el = new Rule(null, null, "TENSILE_VALUE", Operator.LT, "3", null, "EL");
        String sameSample = create(worker, settings(List.of(piece), group(Logic.AND, ys, el), Repeat.ONCE, Scope.INDEPENDENT));
        Rule increase = new Rule(null, null, "TENSILE_DELTA", Operator.GT, "50", null, "YS");
        String previous = create(worker, settings(List.of(piece), increase, Repeat.ONCE, Scope.INDEPENDENT));
        tensile(piece, 1, new int[][] {{260, 4}, {150, 2}});
        drain();
        call(get("/api/smart-watches/" + sameSample), worker).andExpect(jsonPath("$.matches").value(0));
        call(get("/api/smart-watches/" + previous), worker).andExpect(jsonPath("$.matches").value(0));
        tensile(piece, 2, new int[][] {{330, 2}, {160, 4}});
        drain();
        call(get("/api/smart-watches/" + sameSample), worker).andExpect(jsonPath("$.matches").value(1));
        call(get("/api/smart-watches/" + previous), worker).andExpect(jsonPath("$.matches").value(1));
    }

    @Test
    void revokedDomainPermissionHidesExistingNotificationAndStopsNewMatches() throws Exception {
        Piece piece = piece(30);
        User viewer = newUser("sw_chem_" + UUID.randomUUID().toString().substring(0, 8), Role.OPERATOR,
                Set.of(Permission.VIEW_SPECTROMETRY));
        String id = create(viewer, settings(List.of(piece), leaf("CHEMISTRY_CREATED", null), Repeat.REARM, Scope.INDEPENDENT));
        chemistry(piece);
        drain();
        var result = call(get("/api/notifications"), viewer).andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].watch.pieceLink").value("#/pieces/" + piece.getId())).andReturn();
        String notification = JsonPath.read(result.getResponse().getContentAsString(), "$.items[0].id");
        new TransactionTemplate(transactions).executeWithoutResult(status ->
                userRepository.findById(viewer.getId()).orElseThrow().getPermissions().clear());
        chemistry(piece);
        drain();
        call(get("/api/smart-watches/" + id + "/history"), viewer).andExpect(status().isNotFound());
        call(get("/api/notifications"), viewer).andExpect(jsonPath("$.items.length()").value(0));
        assertThat(notificationRepository.findById(UUID.fromString(notification))).isPresent();
        call(get("/api/pieces/tracking").param("watchedByMe", "true"), viewer)
                .andExpect(jsonPath("$.items.length()").value(0));
    }

    @Test
    void onePieceChangeEvaluatesAllItsTargetsWithoutCompletingOtherTargets() {
        var pieces = new ArrayList<Piece>();
        for (int i = 0; i < 20; i++) pieces.add(piece(300 + i));
        var ids = new ArrayList<UUID>();
        Settings input = settings(pieces, leaf("STAGE_CHANGED", null), Repeat.ONCE, Scope.INDEPENDENT);
        for (int i = 0; i < 25; i++) ids.add(watches.create(worker.getUsername(), input).id());
        drain();
        inTx(pieces.get(0), member -> member.setCurrentStage(PieceStage.CASTING), false);
        drain();
        for (UUID id : ids) {
            var watch = watches.detail(worker.getUsername(), id);
            assertThat(watch.matches()).isEqualTo(1);
            assertThat(watch.progress()).isEqualTo(1);
            assertThat(watch.status()).isEqualTo(Status.ACTIVE);
        }
    }

    private void tensile(Piece piece, int index, int[][] values) {
        new TransactionTemplate(transactions).executeWithoutResult(status -> {
            var test = new TensileTest();
            test.setPiece(pieceRepository.getReferenceById(piece.getId()));
            test.setTestIndex(index);
            for (int i = 0; i < values.length; i++) {
                var sample = new TensileTestSample();
                sample.setTensileTest(test);
                sample.setSampleIndex(i + 1);
                sample.setSampleLabel("R" + i);
                sample.setYs(java.math.BigDecimal.valueOf(values[i][0]));
                sample.setEl(java.math.BigDecimal.valueOf(values[i][1]));
                test.getSamples().add(sample);
            }
            context.getBean(com.factory.productmanager.repository.TensileTestRepository.class).save(test);
        });
    }

    private void chemistry(Piece piece) {
        new TransactionTemplate(transactions).executeWithoutResult(status -> {
            var test = new SpectrometryTest();
            test.setPiece(pieceRepository.getReferenceById(piece.getId()));
            test.setTestDate(java.time.LocalDate.now());
            var value = new java.math.BigDecimal("0.2000000000");
            test.setAl(value); test.setSi(value); test.setMg(value); test.setCu(value);
            test.setFe(value); test.setMn(value); test.setZn(value); test.setTi(value);
            context.getBean(com.factory.productmanager.repository.SpectrometryRepository.class).save(test);
        });
    }

    @Test
    void concurrentWorkersOnlyCreateOneMatch() throws Exception {
        Piece piece = piece(22);
        String id = create(worker, settings(List.of(piece), leaf("STAGE_CHANGED", null), Repeat.REARM, Scope.INDEPENDENT));
        inTx(piece, p -> p.setCurrentStage(PieceStage.CASTING), false);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            var a = pool.submit(this::drain);
            var b = pool.submit(this::drain);
            a.get(20, TimeUnit.SECONDS);
            b.get(20, TimeUnit.SECONDS);
        } finally {
            pool.shutdownNow();
        }
        call(get("/api/smart-watches/" + id), worker).andExpect(jsonPath("$.matches").value(1));
    }

    private String create(User owner, Settings settings) throws Exception {
        var response = call(post("/api/smart-watches"), owner, settings).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return JsonPath.read(response, "$.id");
    }

    private Rule leaf(String type, String option) { return new Rule(null, null, type, null, null, null, option); }
    private Rule group(Logic logic, Rule... children) { return new Rule(logic, List.of(children), null, null, null, null, null); }

    private Settings settings(List<Piece> pieces, Rule rule, Repeat repeat, Scope scope) {
        return new Settings("پایش آزمایشی", null, pieces.stream().map(Piece::getId).toList(), rule, repeat,
                scope, null, Priority.NORMAL, null, 0, false);
    }

    private Piece piece(int number) {
        return new TransactionTemplate(transactions).execute(status ->
                newPiece("SW-" + UUID.randomUUID().toString().substring(0, 7), "پوسته پمپ", number));
    }

    private void inTx(Piece piece, Consumer<Piece> change, boolean rollback) {
        new TransactionTemplate(transactions).executeWithoutResult(status -> {
            Piece managed = pieceRepository.findById(piece.getId()).orElseThrow();
            change.accept(managed);
            pieceRepository.flush();
            if (rollback) status.setRollbackOnly();
        });
    }

    private Object jdbcId(String value) {
        UUID id = UUID.fromString(value);
        boolean mysql = Boolean.TRUE.equals(jdbc.execute((org.springframework.jdbc.core.ConnectionCallback<Boolean>)
                connection -> "MySQL".equals(connection.getMetaData().getDatabaseProductName())));
        return mysql ? java.nio.ByteBuffer.allocate(16).putLong(id.getMostSignificantBits())
                .putLong(id.getLeastSignificantBits()).array() : id;
    }

    private int pending() { return jdbc.queryForObject("select count(*) from smart_watch_outbox", Integer.class); }

    private void drain() {
        for (int i = 0; i < 80 && Boolean.TRUE.equals(invokeWorker("consume")); i++) { }
    }

    private void timers() { invokeWorker("timers"); }

    private Object invokeWorker(String name) {
        Object worker = context.getBean("watchWorker");
        try {
            var method = worker.getClass().getDeclaredMethod(name);
            method.setAccessible(true);
            return method.invoke(worker);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }
}
