package com.factory.productmanager.task;

import com.factory.productmanager.ProductManagerApplication;
import com.factory.productmanager.model.entity.FurnaceSize;
import com.factory.productmanager.model.entity.Role;
import com.factory.productmanager.model.entity.User;
import com.factory.productmanager.repository.UserRepository;
import jakarta.persistence.EntityManagerFactory;
import org.springframework.boot.SpringApplication;
import org.springframework.orm.jpa.SharedEntityManagerCreator;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.LocalDate;

public class AgingAnalysisBrowserFixture {
    public static void main(String[] args) {
        var app = SpringApplication.run(ProductManagerApplication.class,
                "--server.address=127.0.0.1", "--server.port=18088",
                "--spring.datasource.url=jdbc:h2:mem:aging-browser;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE",
                "--spring.datasource.username=sa", "--spring.datasource.password=",
                "--spring.datasource.driver-class-name=org.h2.Driver",
                "--spring.jpa.hibernate.ddl-auto=create-drop", "--spring.jpa.open-in-view=false",
                "--spring.flyway.enabled=false", "--app.upload.dir=./target/test-uploads/aging-browser",
                "--app.tasks.reminders.enabled=false", "--logging.level.root=WARN");
        var em = SharedEntityManagerCreator.createSharedEntityManager(app.getBean(EntityManagerFactory.class));
        new TransactionTemplate(app.getBean(PlatformTransactionManager.class)).executeWithoutResult(tx -> {
            var user = new User();
            user.setUsername("aging-demo");
            user.setFullName("کاربر آزمایشی");
            user.setRole(Role.MANAGER);
            user.setPassword(app.getBean(PasswordEncoder.class).encode("Synthetic-Aging-Only1"));
            app.getBean(UserRepository.class).save(user);
            var project = new AgingAnalysisFixtureData(em, "P-104", "پوسته پمپ");
            var secondProject = new AgingAnalysisFixtureData(em, "P-218", "درپوش موتور");
            var anchor = LocalDate.of(2026,9,13);
            for (int i = 0; i < 24; i++) {
                project.cycle(project.piece(false), anchor.plusDays(2L * i), "STAGE_3", "1", true,
                        170 + i % 29, 173 + i % 29 + i % 14, FurnaceSize.ONE_METER);
                project.cycle(project.piece(false), anchor.plusDays(2L * i), "STAGE_4", "2", true,
                        177 + i % 23, 188 + i % 23 + i % 17, FurnaceSize.TWO_METER);
                secondProject.cycle(secondProject.piece(false), anchor.plusDays(2L * i), "STAGE_5", "3", true,
                        194 + i % 21, 207 + i % 21 + i % 15, FurnaceSize.TWO_METER_C);
            }
            for (int i = 0; i < 11; i++) {
                var day = anchor.plusDays(49 + 2L * i);
                project.cycle(project.piece(false), day, "STAGE_3", "1", true,
                        i > 8 ? 160 + i : 180 + i, i == 10 ? 250 : i == 9 ? 225 : 183 + 2 * i, FurnaceSize.ONE_METER);
                project.cycle(project.piece(false), day, "STAGE_4", "2", true,
                        183 + i, i == 10 ? 252 : 197 + 2*i, FurnaceSize.TWO_METER);
                secondProject.cycle(secondProject.piece(false), day, "STAGE_5", "3", true,
                        193 + i, i == 10 ? 275 : 204 + 2*i, FurnaceSize.TWO_METER_C);
            }
            project.finish();
            secondProject.finish();
        });
        System.out.println("AGING_ANALYSIS_FIXTURE_READY");
    }
}
