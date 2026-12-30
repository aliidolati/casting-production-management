package com.factory.productmanager.model.entity;

import jakarta.persistence.CheckConstraint;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.ForeignKey;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.OnDelete;
import org.hibernate.annotations.OnDeleteAction;

import java.time.LocalDate;
import java.util.UUID;

@Entity
@Table(name = "production_line_changes",
        indexes = @Index(name = "ix_production_line_change_piece_date", columnList = "piece_id,start_date,id"),
        check = @CheckConstraint(name = "ck_production_line_change_dates",
                constraint = "end_date IS NULL OR end_date >= start_date"))
@Getter
@Setter
public class ProductionLineChange {
    public static final int MAX_DESCRIPTION_LENGTH = 2000;

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Version
    @Column(nullable = false)
    private long version;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "piece_id", nullable = false, foreignKey = @ForeignKey(name = "fk_production_line_change_piece"))
    @OnDelete(action = OnDeleteAction.CASCADE)
    private Piece piece;

    @Column(nullable = false, length = MAX_DESCRIPTION_LENGTH)
    private String description;

    @Column(name = "start_date", nullable = false)
    private LocalDate startDate;

    @Column(name = "end_date")
    private LocalDate endDate;

    // Preserve the identity and name recorded at assignment, including after account deletion.
    @Column(name = "responsible_id", nullable = false)
    private UUID responsibleId;

    @Column(name = "responsible_name", nullable = false)
    private String responsibleName;

    @Column(name = "evaluation_plan", columnDefinition = "TEXT")
    private String evaluationPlan;

    @Column(name = "evaluation_review", columnDefinition = "TEXT")
    private String evaluationReview;
}
