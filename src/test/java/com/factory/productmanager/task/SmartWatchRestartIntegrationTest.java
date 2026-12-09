package com.factory.productmanager.task;

import com.factory.productmanager.ProductManagerApplication;
import com.factory.productmanager.model.entity.*;
import com.factory.productmanager.repository.*;
import com.factory.productmanager.watch.SmartWatchService;
import com.factory.productmanager.watch.WatchModel.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.file.Path;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class SmartWatchRestartIntegrationTest {
    @TempDir Path temp;

    @Test
    void consumesCommittedOutboxAfterApplicationRestart() throws Exception {
        UUID watchId;
        try (var first = start()) {
            UUID pieceId = seed(first);
            var service = first.getBean(SmartWatchService.class);
            Settings settings = new Settings("پایش بازیابی", null, List.of(pieceId),
                    new Rule(null, null, "STAGE_CHANGED", null, null, null, null), Repeat.ONCE,
                    Scope.INDEPENDENT, null, Priority.NORMAL, null, 0, false);
            watchId = service.create("admin", settings).id();

            new TransactionTemplate(first.getBean(PlatformTransactionManager.class)).executeWithoutResult(status ->
                    first.getBean(PieceRepository.class).findById(pieceId).orElseThrow().setCurrentStage(PieceStage.CASTING));
            assertThat(first.getBean(JdbcTemplate.class)
                    .queryForObject("select count(*) from smart_watch_outbox", Integer.class)).isPositive();
            assertThat(service.detail("admin", watchId).matches()).isZero();
        }
        try (var second = start()) {
            Object worker = second.getBean("watchWorker");
            var consume = worker.getClass().getDeclaredMethod("consume");
            consume.setAccessible(true);
            for (int i = 0; i < 10 && Boolean.TRUE.equals(consume.invoke(worker)); i++) { }
            var restored = second.getBean(SmartWatchService.class).detail("admin", watchId);
            assertThat(restored.status()).isEqualTo(Status.COMPLETED);
            assertThat(restored.matches()).isEqualTo(1);
            assertThat(second.getBean(JdbcTemplate.class)
                    .queryForObject("select count(*) from smart_watch_outbox", Integer.class)).isZero();
        }
    }

    private ConfigurableApplicationContext start() {
        return new SpringApplicationBuilder(ProductManagerApplication.class).run(
                "--server.address=127.0.0.1", "--server.port=0",
                "--spring.datasource.url=jdbc:h2:file:" + temp.resolve("restart") + ";MODE=MySQL;DATABASE_TO_LOWER=TRUE",
                "--spring.datasource.driver-class-name=org.h2.Driver",
                "--spring.datasource.username=sa", "--spring.datasource.password=",
                "--spring.jpa.hibernate.ddl-auto=update", "--spring.flyway.enabled=false",
                "--spring.jpa.database-platform=org.hibernate.dialect.H2Dialect",
                "--app.upload.dir=" + temp.resolve("uploads"), "--app.logging.directory=" + temp.resolve("logs"),
                "--app.tasks.reminders.enabled=false", "--app.smart-watch.scheduler-enabled=false");
    }

    private UUID seed(ConfigurableApplicationContext context) {
        return new TransactionTemplate(context.getBean(PlatformTransactionManager.class)).execute(status -> {
            var project = new Project();
            project.setCode("WATCH-RESTART");
            project.setName("پروژه آزمایشی");
            context.getBean(ProjectRepository.class).save(project);
            var definition = new PieceDefinition();
            definition.setProject(project);
            definition.setRowNum(1);
            definition.setPieceName("پوسته آزمایشی");
            context.getBean(PieceDefinitionRepository.class).save(definition);
            var piece = new Piece();
            piece.setPieceDefinition(definition);
            piece.setPieceNumber(1);
            return context.getBean(PieceRepository.class).save(piece).getId();
        });
    }
}
