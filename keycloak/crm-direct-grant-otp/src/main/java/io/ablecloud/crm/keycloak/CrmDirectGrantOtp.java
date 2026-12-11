package io.ablecloud.crm.keycloak;

import jakarta.ws.rs.core.Response;
import org.keycloak.OAuthErrorException;
import org.keycloak.authentication.AuthenticationFlowContext;
import org.keycloak.authentication.authenticators.directgrant.ValidateOTP;
import org.keycloak.services.managers.AuthenticationManager;

public final class CrmDirectGrantOtp extends ValidateOTP {
    @Override
    public void authenticate(AuthenticationFlowContext context) {
        var form = context.getHttpRequest().getDecodedFormParameters();
        boolean missingCode = form.getFirst("otp") == null && form.getFirst("totp") == null;
        boolean passwordVerified = "true".equals(
            context.getAuthenticationSession().getAuthNote(AuthenticationManager.PASSWORD_VALIDATED)
        );

        if (missingCode && passwordVerified && configuredFor(context.getSession(), context.getRealm(), context.getUser())) {
            context.forceChallenge(errorResponse(
                Response.Status.UNAUTHORIZED.getStatusCode(), OAuthErrorException.INVALID_GRANT, "crm_otp_required"
            ));
            return;
        }

        super.authenticate(context);
    }

    @Override
    public String getId() {
        return "crm-direct-grant-validate-otp";
    }

    @Override
    public String getDisplayType() {
        return "CRM OTP";
    }
}
