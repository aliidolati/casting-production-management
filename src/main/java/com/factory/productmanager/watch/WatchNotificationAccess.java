package com.factory.productmanager.watch;

import com.factory.productmanager.model.entity.*;
import com.factory.productmanager.repository.PieceRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.UUID;

@Component
@RequiredArgsConstructor
public class WatchNotificationAccess {
    private final WatchMatches matches;
    private final PieceRepository pieces;

    public UUID visiblePiece(User user, UUID notification) {
        return visibleMatch(user, notification).map(WatchMatch::getPieceId).orElse(null);
    }

    public java.util.Optional<WatchMatch> visibleMatch(User user, UUID notification) {
        return matches.findByNotificationId(notification)
                .filter(m -> !user.isDisabled() && pieces.existsById(m.pieceId)
                        && (!m.requiredGrants.contains(Permission.VIEW_SPECTROMETRY.name()) || canSeeSpectrometry(user))
                        && (!m.requiredGrants.contains(Permission.VIEW_AGING_ANALYSIS.name()) || canSeeAging(user)));
    }

    public record Detail(String title, String condition, String before, String after,
                         String actor, String priority, String pieceLink, boolean endsWatch) {}

    public Detail detail(WatchMatch match) {
        return new Detail(match.title, match.conditionText, match.beforeValue, match.afterValue, match.actor,
                match.priority, "#/pieces/" + match.pieceId, match.endsWatch);
    }

    public static boolean canSeeSpectrometry(User user) {
        return WatchCatalog.accepts(user, WatchCatalog.Domain.CHEMISTRY);
    }

    public static boolean canSeeAging(User user) {
        return WatchCatalog.accepts(user, WatchCatalog.Domain.ANALYSIS);
    }
}
