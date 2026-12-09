package com.factory.productmanager.task;

import com.factory.productmanager.ProductManagerApplication;
import com.factory.productmanager.model.entity.*;
import com.factory.productmanager.repository.*;
import com.factory.productmanager.watch.SmartWatchService;
import com.factory.productmanager.watch.WatchModel.*;
import org.springframework.boot.SpringApplication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

public class SmartWatchBrowserFixture {
    public static void main(String[] args) {
        var context = SpringApplication.run(ProductManagerApplication.class,
                "--server.address=127.0.0.1", "--server.port=18089",
                "--spring.datasource.url=jdbc:h2:mem:watchlist-browser;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE",
                "--spring.datasource.username=sa", "--spring.datasource.password=",
                "--spring.datasource.driver-class-name=org.h2.Driver",
                "--spring.jpa.hibernate.ddl-auto=create-drop", "--spring.jpa.open-in-view=false",
                "--spring.flyway.enabled=false", "--app.upload.dir=./target/test-uploads/watch-browser",
                "--app.logging.directory=./target/watch-browser-logs",
                "--app.jwt.secret=synthetic-browser-only-key-3E47Lm0DJUkNOf5cylRMf",
                "--app.bootstrap-admin.password=Synthetic-Bootstrap-Only1",
                "--app.tasks.reminders.enabled=false", "--app.smart-watch.timer-delay-ms=1000");
        var tx = new TransactionTemplate(context.getBean(PlatformTransactionManager.class));
        List<Piece> items = tx.execute(status -> {
            var user = new User();
            user.setUsername("watch-browser");
            user.setPassword(context.getBean(PasswordEncoder.class).encode("Synthetic-Watch-Only1"));
            user.setFullName("کاربر آزمایشی");
            user.setRole(Role.MANAGER);
            context.getBean(UserRepository.class).save(user);
            Project project = new Project();
            project.setCode("P-1403");
            project.setName("پروژه آزمایشی");
            context.getBean(ProjectRepository.class).save(project);
            var definition = new PieceDefinition();
            definition.setProject(project);
            definition.setRowNum(1);
            definition.setPieceName("پوسته پمپ");
            context.getBean(PieceDefinitionRepository.class).save(definition);
            var rows = new ArrayList<Piece>();
            for (int i = 0; i < 6; i++) {
                var piece = new Piece();
                piece.setPieceDefinition(definition);
                piece.setPieceNumber(286 + i);
                piece.setCurrentStage(i < 4 ? PieceStage.RADIOGRAPHY : PieceStage.TENSILE);
                if (i < 4) piece.setRadiographySubStage(RadiographySubStage.INTERPRETATION);
                piece.setProcessDate(LocalDate.now().minusDays(1));
                context.getBean(PieceRepository.class).saveAndFlush(piece);
                var history = new PieceStageHistory();
                history.setPiece(piece);
                history.setStage(piece.getCurrentStage());
                history.setChangedBy("سامانه");
                history.setChangedAt(LocalDateTime.now().minusDays(i < 2 ? 3 : 1));
                context.getBean(PieceStageHistoryRepository.class).save(history);
                rows.add(piece);
            }
            return rows;
        });
        var service = context.getBean(SmartWatchService.class);
        var stay = new Rule(null, null, "STAGE_HOURS", Operator.GTE, "48", null, "RADIOGRAPHY");
        service.create("watch-browser", new Settings("توقف طولانی در رادیوگرافی", "اعلان برای سه قطعه",
                items.stream().map(Piece::getId).toList(), stay, Repeat.REARM, Scope.AT_LEAST, 3,
                Priority.HIGH, null, 30, true));
        var state = new Rule(null, null, "STAGE_IS", null, null, null, "RADIOGRAPHY");
        service.create("watch-browser", new Settings("رسیدن قطعه به رادیوگرافی", null, List.of(items.get(0).getId()),
                state, Repeat.ONCE, Scope.INDEPENDENT, null, Priority.NORMAL, null, 0, true));
        service.create("watch-browser", new Settings("پیگیری تأیید تست کشش", null, List.of(items.get(0).getId()),
                new Rule(null, null, "TENSILE_APPROVED", null, null, null, null),
                Repeat.REARM, Scope.INDEPENDENT, null, Priority.NORMAL, null, 0, false));
        System.out.println("WATCH_BROWSER_READY");
    }
}
