package com.factory.productmanager.model.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;

/** Sparse overrides on a piece, or the complete effective basis of an individual test. */
@Embeddable
@Getter
@NoArgsConstructor
@AllArgsConstructor
public class TensileLimits {
    @Column(name = "limit_uts", precision = 10, scale = 2)
    private BigDecimal minUts;
    @Column(name = "limit_ys", precision = 10, scale = 2)
    private BigDecimal minYs;
    @Column(name = "limit_el", precision = 10, scale = 2)
    private BigDecimal minEl;
    @Column(name = "limit_hb", precision = 10, scale = 2)
    private BigDecimal minHb;

    public static TensileLimits base(PieceDefinition d) {
        return new TensileLimits(d.getMinUts(), d.getMinYs(), d.getMinEl(), d.getMinHb());
    }

    private static BigDecimal higher(BigDecimal base, BigDecimal extra) {
        return base == null ? extra : extra == null ? base : base.max(extra);
    }

    public static TensileLimits effective(Piece p) {
        return effective(p, base(p.getPieceDefinition()));
    }

    public static TensileLimits effective(Piece p, TensileLimits base) {
        TensileLimits extra = p.getLimitOverrides();
        if (extra == null) return new TensileLimits(base.minUts, base.minYs, base.minEl, base.minHb);
        return new TensileLimits(higher(base.minUts, extra.minUts), higher(base.minYs, extra.minYs),
                higher(base.minEl, extra.minEl), higher(base.minHb, extra.minHb));
    }

    public static TensileLimits basis(TensileTest test) {
        if (!Boolean.TRUE.equals(test.getLimitsCaptured())) return effective(test.getPiece());
        // Hibernate reads an all-null embeddable as null. This still represents a captured basis.
        return test.getLimitSnapshot() == null ? new TensileLimits() : test.getLimitSnapshot();
    }
}
