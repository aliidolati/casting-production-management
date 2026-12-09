package com.factory.productmanager.task;

import com.factory.productmanager.support.MysqlTestContextInitializer;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.TestPropertySource;

@EnabledIfSystemProperty(named = "mysql.tests.enabled", matches = "true")
@ActiveProfiles("smart-watch-mysql")
@ContextConfiguration(initializers = MysqlTestContextInitializer.class)
@TestPropertySource(properties = "app.smart-watch.scheduler-enabled=false", inheritProperties = false)
class SmartWatchMysqlIntegrationTest extends SmartWatchIntegrationTest {}
