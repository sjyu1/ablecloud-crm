import { BadRequestException, Injectable, UnauthorizedException } from "@nestjs/common";
import { request as httpRequest } from "http";
import { request as httpsRequest } from "https";
import { URL } from "url";
import { getEnv } from "../env";
import { readTokenIdentity } from "./token-identity";

@Injectable()
export class AuthService {
  async login(username?: string, password?: string, otp = "") {
    if (!username || !password) {
      throw new UnauthorizedException("아이디와 비밀번호를 입력해주세요.");
    }

    if (typeof otp !== "string" || (otp && !/^\d{6,8}$/.test(otp))) {
      throw new BadRequestException("인증 앱에 표시된 OTP 코드를 입력해 주세요.");
    }

    const env = getEnv();

    if (!env.KEYCLOAK_API_URL || !env.KEYCLOAK_REALM || !env.CLIENT_ID) {
      throw new UnauthorizedException("로그인 설정이 완료되지 않았습니다.");
    }

    const tokenUrl = `${env.KEYCLOAK_API_URL}/realms/${env.KEYCLOAK_REALM}/protocol/openid-connect/token`;

    let data: Record<string, any>;
    try {
      data = await this.requestForm(tokenUrl, {
        client_id: env.CLIENT_ID,
        client_secret: env.CLIENT_SECRET,
        grant_type: env.GRANT_TYPE,
        scope: env.SCOPE,
        username,
        password,
        ...(otp ? { totp: otp } : {}),
      });
    } catch {
      throw new UnauthorizedException("아이디 또는 비밀번호가 올바르지 않습니다.");
    }

    if (!otp && data?.error === "invalid_grant" && data.error_description === "crm_otp_required") {
      throw new UnauthorizedException({ code: "OTP_REQUIRED", message: "인증 앱에 표시된 OTP 코드를 입력해 주세요." });
    }

    if (data?.error || typeof data?.access_token !== "string" || !data.access_token) {
      const message = otp
        ? "아이디, 비밀번호 또는 OTP 코드가 올바르지 않습니다."
        : "아이디 또는 비밀번호가 올바르지 않습니다.";
      if (data?.error === "invalid_grant" && data.error_description === "Invalid user credentials") {
        throw new UnauthorizedException({ code: "INVALID_CREDENTIALS", message });
      }
      throw new UnauthorizedException(message);
    }

    console.log("Login successful for user:", username);

    return {
      token: data.access_token,
      user: {
        username,
        role: readTokenIdentity(data.access_token).role,
      },
    };
  }

  async verifyOtpCredentials(userId: string, username: string, password?: string, otp?: string) {
    if (typeof password !== "string" || !password || typeof otp !== "string" || !/^\d{6,8}$/.test(otp)) {
      throw new BadRequestException("현재 비밀번호와 OTP 코드를 입력해 주세요.");
    }

    await this.verifyLoginSubject(userId, username, password, otp);
  }

  async verifyPassword(userId: string, username: string, password?: string) {
    if (typeof password !== "string" || !password) {
      throw new BadRequestException("현재 비밀번호를 입력해 주세요.");
    }

    await this.verifyLoginSubject(userId, username, password);
  }

  private async verifyLoginSubject(userId: string, username: string, password: string, otp?: string) {
    const { token } = await this.login(username, password, otp);
    if (readTokenIdentity(token).userId !== userId) {
      throw new UnauthorizedException("본인 인증 정보를 확인하지 못했습니다.");
    }
  }

  private requestForm(url: string, formData: Record<string, string>) {
    return new Promise<Record<string, any>>((resolve, reject) => {
      const target = new URL(url);
      const body = new URLSearchParams(formData).toString();
      const requestImpl = target.protocol === "https:" ? httpsRequest : httpRequest;

      const req = requestImpl(
        {
          protocol: target.protocol,
          hostname: target.hostname,
          port: target.port,
          path: `${target.pathname}${target.search}`,
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "Content-Length": Buffer.byteLength(body),
          },
        },
        (res) => {
          let responseBody = "";

          res.setEncoding("utf8");
          res.on("data", (chunk) => {
            responseBody += chunk;
          });
          res.on("end", () => {
            try {
              resolve(JSON.parse(responseBody));
            } catch (error) {
              reject(error);
            }
          });
        }
      );

      req.on("error", reject);
      req.write(body);
      req.end();
    });
  }
}
