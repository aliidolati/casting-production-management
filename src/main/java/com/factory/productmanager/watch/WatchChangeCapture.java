package com.factory.productmanager.watch;

import com.factory.productmanager.model.entity.*;
import org.hibernate.boot.Metadata;
import org.hibernate.boot.spi.BootstrapContext;
import org.hibernate.engine.spi.SessionFactoryImplementor;
import org.hibernate.event.service.spi.EventListenerRegistry;
import org.hibernate.event.spi.*;
import org.hibernate.integrator.spi.Integrator;
import org.hibernate.jpa.boot.spi.IntegratorProvider;
import org.hibernate.persister.entity.EntityPersister;
import org.hibernate.proxy.HibernateProxy;
import org.springframework.boot.hibernate.autoconfigure.HibernatePropertiesCustomizer;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.json.JsonMapper;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.temporal.Temporal;
import java.util.*;

import static com.factory.productmanager.watch.WatchModel.*;

/** Copies selected persisted changes into the outbox using the source transaction's JDBC connection. */
@Component
class WatchChangeCapture implements HibernatePropertiesCustomizer, PostInsertEventListener,
        PostUpdateEventListener, PostDeleteEventListener, PreCollectionUpdateEventListener {

    private static final Map<String, Set<String>> FIELDS = Map.ofEntries(
            fields("Piece", "pieceDefinition pieceNumber currentStage radiographySubStage heatTreatmentSubStage roughMachiningSubStage archivedAt processDate description"),
            fields("PieceDefinition", "project pieceName rowNum minUts minYs minEl minHb"),
            fields("Project", "code name"),
            fields("PieceStageHistory", "piece stage changedAt"),
            fields("PieceSubStageHistory", "piece kind subStage changedAt"),
            fields("PieceStageProcessDate", "piece stage processDate"),
            fields("PieceSubStageProcessDate", "piece kind subStage processDate"),
            fields("PieceNote", "piece content text"),
            fields("WeldingMapMark", "piece defectType xPercent yPercent note"),
            fields("TensileTest", "piece testIndex status belowThreshold thresholdFailures"),
            fields("TensileTestSample", "tensileTest sampleIndex sampleLabel uts ys el hb description"),
            fields("TensileTestDisposition", "tensileTest dispositionDate quantity durationHours temperatureC nextStage inspectionResult responsibleUser notes"),
            fields("PieceHeatTreatment", "piece batch tensileDisposition treatmentStage testPlateLabel testPlateHardnessHb details"),
            fields("HeatTreatmentBatch", "batchCode treatmentDate temperatureC durationHours furnaceSize notes"),
            fields("RadiographyReport", "piece reportDate reportNumber requestNumber partName projectCode referenceStandard status"),
            fields("RadiographyReportLine", "report iqiReal result"),
            fields("RadiographyDefect", "piece reportLine course entryMode freeText defectType defectTypeCustom defectClass startCm endCm locationCm welded correctiveAction reshootOk parentDefect description status weldingConfirmed"),
            fields("RadiographyWorkflowEvent", "pieceId action actorUserId"),
            fields("PieceWeldingDispatch", "piece defectType defectTypeCustom notes sentAt completedAt processCompleted cancelledAt cancellationReason"),
            fields("PieceScrapDispatch", "piece reason notes scrappedAt"),
            fields("SpectrometryTest", "piece testDate al si mg cu fe mn zn ti")
    );

    private static Map.Entry<String, Set<String>> fields(String entity, String names) {
        return Map.entry(entity, Set.of(names.split(" ")));
    }

    private final JsonMapper json;
    private final Clock clock;

    WatchChangeCapture(JsonMapper json, Clock clock) {
        this.json = json;
        this.clock = clock;
    }

    @Override
    public void customize(Map<String, Object> properties) {
        properties.put("hibernate.integrator_provider", (IntegratorProvider) () -> List.of(new Integrator() {
            @Override
            public void integrate(Metadata metadata, BootstrapContext context, SessionFactoryImplementor factory) {
                var listeners = factory.getServiceRegistry().getService(EventListenerRegistry.class);
                listeners.appendListeners(EventType.POST_INSERT, WatchChangeCapture.this);
                listeners.appendListeners(EventType.POST_UPDATE, WatchChangeCapture.this);
                listeners.appendListeners(EventType.POST_DELETE, WatchChangeCapture.this);
                listeners.appendListeners(EventType.PRE_COLLECTION_UPDATE, WatchChangeCapture.this);
            }

            @Override
            public void disintegrate(SessionFactoryImplementor factory,
                                     org.hibernate.service.spi.SessionFactoryServiceRegistry services) {
                // The listeners belong to this factory.
            }
        }));
    }

    @Override
    public void onPostInsert(PostInsertEvent event) {
        record(event.getPersister(), event.getSession(), event.getId(), Operation.INSERT, null, event.getState());
    }

    @Override
    public void onPostUpdate(PostUpdateEvent event) {
        if (event.getOldState() != null) {
            record(event.getPersister(), event.getSession(), event.getId(), Operation.UPDATE,
                    event.getOldState(), event.getState());
        }
    }

    @Override
    public void onPostDelete(PostDeleteEvent event) {
        record(event.getPersister(), event.getSession(), event.getId(), Operation.DELETE, event.getDeletedState(), null);
    }

    @Override
    public void onPreUpdateCollection(PreCollectionUpdateEvent event) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) return;
        var collection = event.getCollection();
        var owner = event.getAffectedOwnerOrNull();
        if (!collection.wasInitialized() || collection.getStoredSnapshot() == null) return;
        if (owner instanceof RadiographyDefect defect && event.getCollectionPersister().getRole().endsWith(".positions")
                && collection.getStoredSnapshot() instanceof Collection<?> old
                && collection.getValue() instanceof Collection<?> current) {
            collectionChange(event, "RadiographyDefect", defect.getId(), defect.getPiece().getId(), "positions",
                    positions(old), positions(current));
        }
        if (owner instanceof PieceWeldingDispatch dispatch && event.getCollectionPersister().getRole().endsWith(".defects")
                && collection.getStoredSnapshot() instanceof Map<?,?> old
                && collection.getValue() instanceof Collection<?> current) {
            collectionChange(event, "PieceWeldingDispatch", dispatch.getId(), dispatch.getPiece().getId(), "defects",
                    defectIds(old.keySet()), defectIds(current));
        }
    }

    private String positions(Collection<?> values) {
        return values.stream().map(DefectPosition.class::cast)
                .map(p -> Objects.toString(p.getStartCm(), "") + "–" + Objects.toString(p.getEndCm(), ""))
                .collect(java.util.stream.Collectors.joining("، "));
    }

    private String defectIds(Collection<?> values) {
        return values.stream().map(RadiographyDefect.class::cast).map(d -> d.getId().toString()).sorted()
                .collect(java.util.stream.Collectors.joining("، "));
    }

    private void collectionChange(PreCollectionUpdateEvent event, String entity, UUID id, UUID piece,
                                  String field, String before, String after) {
        if (before.equals(after)) return;
        append(event.getSession(), new Changes(entity, id.toString(), Operation.UPDATE,
                Map.of("piece", piece.toString(), field, before), Map.of("piece", piece.toString(), field, after)));
    }

    @Override
    public boolean requiresPostCommitHandling(EntityPersister persister) {
        return false;
    }

    private void record(EntityPersister persister, org.hibernate.engine.spi.SharedSessionContractImplementor session, Object id, Operation operation,
                        Object[] oldValues, Object[] newValues) {
        String entity = persister.getMappedClass().getSimpleName();
        Set<String> fields = FIELDS.get(entity);
        if (fields == null || !TransactionSynchronizationManager.isSynchronizationActive()) return;
        Map<String, String> before = state(persister, fields, oldValues);
        Map<String, String> after = state(persister, fields, newValues);
        if (before.equals(after)) return;
        // Stage history changes are only needed when the existing history is explicitly corrected.
        if (operation == Operation.INSERT && (entity.equals("PieceStageHistory") || entity.equals("PieceSubStageHistory"))) return;
        append(session, new Changes(entity, id.toString(), operation, before, after));
    }

    private void append(org.hibernate.engine.spi.SharedSessionContractImplementor session, Changes change) {
        String payload = json.writeValueAsString(change);
        var auth = SecurityContextHolder.getContext().getAuthentication();
        String actor = auth == null || !auth.isAuthenticated() ? null : auth.getName();
        CaptureOperation source = operation();
        Timestamp time = Timestamp.from(clock.instant());
        session.doWork(connection -> {
            try (var insert = connection.prepareStatement("""
                    insert into smart_watch_outbox (operation_id, occurred_at, available_at, actor, payload, attempts)
                    values (?, ?, ?, ?, ?, 0)
                    """)) {
                insert.setString(1, source.id);
                insert.setTimestamp(2, time);
                insert.setTimestamp(3, time);
                insert.setString(4, actor);
                insert.setString(5, payload);
                insert.executeUpdate();
            }
        });
    }

    private Map<String, String> state(EntityPersister persister, Set<String> fields, Object[] values) {
        Map<String, String> result = new LinkedHashMap<>();
        if (values == null) return result;
        String[] names = persister.getPropertyNames();
        for (int i = 0; i < names.length; i++) {
            Object value = values[i];
            if (value == null || !fields.contains(names[i])) continue;
            if (value instanceof HibernateProxy proxy) {
                value = proxy.getHibernateLazyInitializer().getInternalIdentifier();
            } else if (value.getClass().isAnnotationPresent(jakarta.persistence.Entity.class)) {
                value = persister.getFactory().getPersistenceUnitUtil().getIdentifier(value);
            }
            if (value instanceof BigDecimal decimal) {
                result.put(names[i], decimal.stripTrailingZeros().toPlainString());
            } else if (value instanceof CharSequence || value instanceof Number || value instanceof Temporal
                    || value instanceof Boolean || value instanceof Enum<?> || value instanceof UUID) {
                result.put(names[i], value.toString());
            }
        }
        return result;
    }

    private CaptureOperation operation() {
        for (TransactionSynchronization sync : TransactionSynchronizationManager.getSynchronizations()) {
            if (sync instanceof CaptureOperation current) return current;
        }
        CaptureOperation current = new CaptureOperation();
        TransactionSynchronizationManager.registerSynchronization(current);
        return current;
    }

    private static class CaptureOperation implements TransactionSynchronization {
        private final String id = UUID.randomUUID().toString();
    }
}
