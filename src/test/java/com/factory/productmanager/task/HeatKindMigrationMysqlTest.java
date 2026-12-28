package com.factory.productmanager.task;

import com.factory.productmanager.support.IsolatedMysql;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import java.nio.charset.StandardCharsets;
import static org.junit.jupiter.api.Assertions.*;

@EnabledIfSystemProperty(named="mysql.tests.enabled",matches="true")
class HeatKindMigrationMysqlTest {
    @Test void migrationLeavesOriginalCodesUnclassifiedAndPreservesDecisionsOnRepeat() throws Exception {
        try(var c=IsolatedMysql.connect("heat_kind_synthetic");var s=c.createStatement();
            var in=getClass().getResourceAsStream("/db/migration/V54__heat_batch_kind.sql")) {
            IsolatedMysql.assertOwned(c,"heat_kind_synthetic");
            assertNotNull(in);
            var sql=new String(in.readAllBytes(),StandardCharsets.UTF_8);
            s.execute("CREATE TABLE heat_treatment_batches(id INT PRIMARY KEY,batch_code VARCHAR(50))");
            s.execute("INSERT INTO heat_treatment_batches VALUES (1,'HT-100')");
            for(int i=0;i<2;i++){
                for(var stmt:sql.split(";"))if(!stmt.isBlank())s.execute(stmt);
                try(var rs=s.executeQuery("SELECT batch_code,batch_kind FROM heat_treatment_batches")){
                    assertTrue(rs.next());
                    assertEquals("HT-100",rs.getString(1));
                    assertEquals(i==0?null:"FIRST",rs.getString(2));
                }
                s.execute("UPDATE heat_treatment_batches SET batch_kind='FIRST'");
            }
        }
    }
}
