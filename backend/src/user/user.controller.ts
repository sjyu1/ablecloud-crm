import { Body, Controller, Delete, Get, Header, Headers, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "../auth/auth.guard";
import { UserService } from "./user.service";

@Controller("users")
@UseGuards(AuthGuard)
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  getUsers(
    @Query("searchType") searchType?: string,
    @Query("keyword") keyword?: string,
    @Query("type") type?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
    @Req() request?: { decodedData?: Record<string, any> }
  ) {
    return this.userService.getUsers({
      searchType,
      keyword,
      type,
      page,
      limit,
    }, request?.decodedData);
  }

  @Get("meta/options")
  getUserFormOptions(@Req() request?: { decodedData?: Record<string, any> }) {
    return this.userService.getUserFormOptions(request?.decodedData);
  }

  @Post()
  createUser(
    @Body() body?: Record<string, any>,
    @Req() request?: { decodedData?: Record<string, any> }
  ) {
    return this.userService.createUser(body || {}, request?.decodedData);
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  getUserDetail(@Param("id") id: string, @Req() request: { decodedData?: { preferred_username?: string; role?: string } }) {
    return this.userService.getUserDetail(id, request.decodedData);
  }

  @Post(":id/unlock")
  @Header("Cache-Control", "no-store")
  unlockAccount(@Param("id") id: string, @Req() request: { decodedData?: { role?: string } }) {
    return this.userService.unlockAccount(id, request.decodedData);
  }

  @Get(":id/otp-credentials")
  @Header("Cache-Control", "no-store")
  getOtpCredentials(@Param("id") id: string, @Req() request: { decodedData?: { sub?: string; preferred_username?: string } }) {
    return this.userService.getOtpCredentials(id, request.decodedData);
  }

  @Post(":id/otp-credentials/setup")
  @Header("Cache-Control", "no-store")
  startOtpSetup(
    @Param("id") id: string,
    @Body("password") password: string | undefined,
    @Headers("authorization") authorization: string | undefined,
    @Req() request: { decodedData?: { sub?: string; preferred_username?: string } }
  ) {
    return this.userService.startOtpSetup(id, password, authorization, request.decodedData);
  }

  @Post(":id/otp-credentials/setup/confirm")
  @Header("Cache-Control", "no-store")
  confirmOtpSetup(
    @Param("id") id: string,
    @Body("setupId") setupId: string | undefined,
    @Body("otp") otp: string | undefined,
    @Body("label") label: string | undefined,
    @Headers("authorization") authorization: string | undefined,
    @Req() request: { decodedData?: { sub?: string; preferred_username?: string } }
  ) {
    return this.userService.confirmOtpSetup(id, { setupId, otp, label }, authorization, request.decodedData);
  }

  @Post(":id/otp-credentials/:credentialId/remove")
  removeOtpCredential(
    @Param("id") id: string,
    @Param("credentialId") credentialId: string,
    @Body("password") password: string | undefined,
    @Body("otp") otp: string | undefined,
    @Req() request: { decodedData?: { sub?: string; preferred_username?: string } }
  ) {
    return this.userService.removeOtpCredential(id, credentialId, { password, otp }, request.decodedData);
  }

  @Patch(":id")
  updateUser(
    @Param("id") id: string,
    @Body() body?: Record<string, any>
  ) {
    return this.userService.updateUser(id, body || {});
  }

  @Post(":id/password")
  updateUserPassword(
    @Param("id") id: string,
    @Body() body?: Record<string, any>
  ) {
    return this.userService.updateUserPassword(id, body || {});
  }

  @Delete(":id")
  deleteUser(@Param("id") id: string) {
    return this.userService.deleteUser(id);
  }
}
