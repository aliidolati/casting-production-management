package com.factory.productmanager.task;

import com.factory.productmanager.model.entity.NotificationType;
import com.factory.productmanager.model.entity.Role;
import com.factory.productmanager.model.entity.SystemNotification;
import com.factory.productmanager.model.entity.User;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class ManagerAnnouncementIntegrationTest extends TaskTestBase {

    private static final String ANNOUNCEMENTS = "/api/notifications/announcements";

    @Test
    void announcementReachesEveryRoleAndManagerCanEditOrDeleteItForEveryone() throws Exception {
        User delegatedAdmin = newUser("ann_admin_" + UUID.randomUUID(), Role.ADMIN, Set.of());
        String id = sendAnnouncement("  اطلاع‌رسانی شیفت  ");

        for (User recipient : List.of(admin, delegatedAdmin, outsider)) {
            call(get("/api/notifications"), recipient)
                    .andExpect(jsonPath("$.items[0].id").value(id))
                    .andExpect(jsonPath("$.items[0].message").value("اطلاع‌رسانی شیفت"))
                    .andExpect(jsonPath("$.items[0].type").value("MANAGER_ANNOUNCEMENT"))
                    .andExpect(jsonPath("$.unreadCount").value(1));
        }

        call(delete("/api/notifications/" + id), outsider).andExpect(status().isNoContent());
        call(get("/api/notifications"), outsider).andExpect(jsonPath("$.items").isEmpty());
        call(post("/api/notifications/read-all"), delegatedAdmin).andExpect(status().isNoContent());
        call(delete("/api/notifications/" + id), admin).andExpect(status().isNoContent());

        call(get(ANNOUNCEMENTS), admin)
                .andExpect(jsonPath("$.items[0].id").value(id));
        call(patch(ANNOUNCEMENTS + "/" + id), admin, Map.of("message", "زمان جدید شیفت"))
                .andExpect(status().isOk());
        call(get("/api/notifications"), delegatedAdmin)
                .andExpect(jsonPath("$.items[0].message").value("زمان جدید شیفت"))
                .andExpect(jsonPath("$.items[0].read").value(true));
        call(get("/api/notifications"), outsider).andExpect(jsonPath("$.items").isEmpty());

        call(delete(ANNOUNCEMENTS + "/" + id), admin).andExpect(status().isNoContent());
        call(get("/api/notifications"), delegatedAdmin).andExpect(jsonPath("$.items").isEmpty());
        call(get(ANNOUNCEMENTS), admin).andExpect(jsonPath("$.items").isEmpty());
    }

    @Test
    void onlyManagerCanManageAnnouncementsAndCannotMutateSystemNotificationsThroughTheAnnouncementRoute() throws Exception {
        User delegatedAdmin = newUser("ann_admin_" + UUID.randomUUID(), Role.ADMIN, Set.of());
        String id = sendAnnouncement("پیام عمومی");
        for (User recipient : List.of(delegatedAdmin, outsider)) {
            call(get(ANNOUNCEMENTS), recipient).andExpect(status().isForbidden());
            call(post(ANNOUNCEMENTS), recipient, Map.of("message", "پیام")).andExpect(status().isForbidden());
            call(patch(ANNOUNCEMENTS + "/" + id), recipient, Map.of("message", "ویرایش"))
                    .andExpect(status().isForbidden());
            call(delete(ANNOUNCEMENTS + "/" + id), recipient).andExpect(status().isForbidden());
        }

        var system = new SystemNotification();
        system.setType(NotificationType.TENSILE_AUTO_APPROVED);
        system.setMessage("تأیید خودکار کشش");
        UUID systemId = notificationRepository.saveAndFlush(system).getId();
        call(patch(ANNOUNCEMENTS + "/" + systemId), admin, Map.of("message", "ویرایش"))
                .andExpect(status().isNotFound());
        call(delete(ANNOUNCEMENTS + "/" + systemId), admin).andExpect(status().isNotFound());
        call(get("/api/notifications"), outsider).andExpect(jsonPath("$.items.length()").value(1));
    }

    @Test
    void blankAndOversizedMessagesAreRejected() throws Exception {
        call(post(ANNOUNCEMENTS), admin, Map.of("message", " \n ")).andExpect(status().isBadRequest());
        call(post(ANNOUNCEMENTS), admin, Map.of("message", "ا".repeat(513))).andExpect(status().isBadRequest());
    }

    private String sendAnnouncement(String message) throws Exception {
        var response = call(post(ANNOUNCEMENTS), admin, Map.of("message", message))
                .andExpect(status().isCreated()).andReturn().getResponse();
        return JsonPath.read(response.getContentAsString(), "$.id");
    }
}
