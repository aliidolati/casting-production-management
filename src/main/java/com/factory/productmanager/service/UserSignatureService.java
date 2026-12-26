package com.factory.productmanager.service;

import com.factory.productmanager.exception.ResourceNotFoundException;
import com.factory.productmanager.model.dto.RadiographyWorkflowDtos.SignatureStatusResponse;
import com.factory.productmanager.model.entity.User;
import com.factory.productmanager.repository.UserRepository;
import com.factory.productmanager.model.dto.StampLayout;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.time.Clock;
import java.time.LocalDateTime;

/**
 * امضای پروفایل. فقط «خود کاربر احراز هویت‌شده» امضای خودش را می‌بیند/عوض می‌کند (نام کاربری از توکن می‌آید،
 * نه از پارامتر درخواست)، پس شناسه‌ی کاربر دیگر قابل دستکاری نیست. تأییدهای قبلی کپی مستقل دارند و با تغییر
 * یا حذف امضای پروفایل تغییر نمی‌کنند.
 */
@Service
@Transactional
@RequiredArgsConstructor
public class UserSignatureService {

    private final UserRepository userRepository;
    private final SignatureStorageService storage;
    private final Clock clock;

    @Transactional(readOnly = true)
    public SignatureStatusResponse get(String username) {
        User user = load(username);
        if (user.getSignaturePath() == null) {
            return new SignatureStatusResponse(false, null, null, StampLayout.DEFAULT);
        }
        String dataUrl = storage.loadAsDataUrl(user.getSignaturePath(), user.getSignatureContentType());
        return new SignatureStatusResponse(dataUrl != null, dataUrl, user.getSignatureUpdatedAt(),
                storage.layout(user.getSignaturePath()));
    }

    public SignatureStatusResponse upload(String username, MultipartFile file, StampLayout layout) {
        User user = lock(username);
        if (file == null && layout == null) throw new IllegalArgumentException("تصویر مهر ارسال نشده است");
        SignatureStorageService.StoredSignature stored = file == null
                ? storage.restyle(user.getId(), user.getSignaturePath(), user.getSignatureContentType(), layout)
                : storage.storeProfileSignature(user.getId(), file, layout == null ? StampLayout.DEFAULT : layout);
        cleanupAfterTransaction(user.getSignaturePath(), stored.relativePath());
        user.setSignaturePath(stored.relativePath());
        user.setSignatureContentType(stored.contentType());
        user.setSignatureUpdatedAt(LocalDateTime.now(clock));
        userRepository.save(user);
        return get(username);
    }

    public void remove(String username) {
        User user = lock(username);
        cleanupAfterTransaction(user.getSignaturePath(), null);
        user.setSignaturePath(null);
        user.setSignatureContentType(null);
        user.setSignatureUpdatedAt(null);
        userRepository.save(user);
    }

    private void cleanupAfterTransaction(String previous, String replacement) {
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                if (status == STATUS_COMMITTED) storage.deleteIfExists(previous);
                if (status == STATUS_ROLLED_BACK) storage.deleteIfExists(replacement);
            }
        });
    }

    private User lock(String username) {
        return userRepository.lockForCredentialsByUsername(username)
                .orElseThrow(() -> new ResourceNotFoundException("کاربر پیدا نشد"));
    }

    private User load(String username) {
        return userRepository.findByUsername(username)
                .orElseThrow(() -> new ResourceNotFoundException("کاربر پیدا نشد"));
    }
}