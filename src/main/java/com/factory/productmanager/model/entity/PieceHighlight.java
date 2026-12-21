package com.factory.productmanager.model.entity;

import jakarta.persistence.*;
import org.hibernate.annotations.OnDelete;
import org.hibernate.annotations.OnDeleteAction;

import java.util.UUID;

@Entity
@Table(name = "piece_highlights",
        uniqueConstraints = @UniqueConstraint(name = "uk_highlight_owner_piece", columnNames = {"user_id", "piece_id"}),
        indexes = @Index(name = "idx_highlight_piece", columnList = "piece_id"))
public class PieceHighlight {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    @OnDelete(action = OnDeleteAction.CASCADE)
    private User owner;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "piece_id", nullable = false)
    @OnDelete(action = OnDeleteAction.CASCADE)
    private Piece piece;

    protected PieceHighlight() {}

    public PieceHighlight(User owner, Piece piece) {
        this.owner = owner;
        this.piece = piece;
    }
}
