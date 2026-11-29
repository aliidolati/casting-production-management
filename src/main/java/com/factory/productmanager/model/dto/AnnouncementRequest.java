package com.factory.productmanager.model.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record AnnouncementRequest(
        @NotBlank(message = "متن اعلان را وارد کنید")
        @Size(max = 512, message = "متن اعلان حداکثر ۵۱۲ نویسه است")
        String message
) {
}
