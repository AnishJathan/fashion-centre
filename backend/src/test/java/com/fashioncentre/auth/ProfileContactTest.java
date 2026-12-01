package com.fashioncentre.auth;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Optional;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class ProfileContactTest {
    @Test
    void contactDetailsAreOnlyReturnedForTheSignedInProfile() throws Exception {
        AuthService auth = mock(AuthService.class);
        User shopper = new User();
        shopper.setPhoneNumber("+12025550123");
        shopper.setEmail("shopper@example.test");
        when(auth.currentUser("fixture-session")).thenReturn(Optional.of(shopper));
        var mvc = MockMvcBuilders.standaloneSetup(new AuthController(auth)).build();
        var cookie = new Cookie(AuthController.SESSION_COOKIE, "fixture-session");

        mvc.perform(get("/api/auth/me").cookie(cookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.phoneNumber").doesNotExist())
                .andExpect(jsonPath("$.email").doesNotExist());
        mvc.perform(get("/api/auth/me").param("include", "contact").cookie(cookie))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.phoneNumber").value("+12025550123"))
                .andExpect(jsonPath("$.email").value("shopper@example.test"));
        mvc.perform(get("/api/auth/me").param("include", "contact"))
                .andExpect(status().isUnauthorized());
    }
}
