type TokenPayload = {
  sub?: string;
  realm_access?: { roles?: string[] };
  resource_access?: Record<string, { roles?: string[] }>;
};

// Use these claims only after Keycloak authenticates the user or validates the token.
export function readTokenIdentity(token: string) {
  const [, payload = ""] = token.split(".");
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as TokenPayload;
    const realmRoles = claims.realm_access?.roles || [];
    const clientRoles = Object.values(claims.resource_access || {}).flatMap(
      (resource) => resource?.roles || []
    );
    const roles = [...new Set([...realmRoles, ...clientRoles])];
    return { userId: claims.sub || "", role: roles.includes("Admin") ? "admin" : "user", roles };
  } catch {
    return { role: "user", roles: [] };
  }
}
