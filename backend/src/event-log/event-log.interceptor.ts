import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { Observable, from, throwError } from "rxjs";
import { catchError, concatMap, map } from "rxjs/operators";
import { EventLogInput, EventLogService } from "./event-log.service";

type EventRequest = Request & {
  decodedData?: { sub?: string; userId?: string; preferred_username?: string };
};

@Injectable()
export class EventLogInterceptor implements NestInterceptor {
  constructor(private readonly eventLogService: EventLogService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest<EventRequest>();

    const isHealthCheck = request.method === "GET"
      && ["/", "/health"].includes(request.route?.path);

    if (isHealthCheck || !["GET", "POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
      return next.handle();
    }

    const response = context.switchToHttp().getResponse<Response>();
    const snakeCase = (value: string) => value.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
    const eventType = snakeCase(context.getHandler().name);
    const isProductVersion = eventType.endsWith("business_product_version");
    const entityType = isProductVersion
      ? "business_product_ver"
      : snakeCase(context.getClass().name.replace(/Controller$/, ""));
    const isLogin = entityType === "auth" && eventType === "login";

    const record = (result: any, error?: unknown) => {
      const userId = request.decodedData?.sub || request.decodedData?.userId
        || (isLogin && !error ? result?.user?.id : undefined);
      const username = request.decodedData?.preferred_username
        || (isLogin ? result?.user?.username || (
          typeof request.body?.username === "string" ? request.body.username : undefined
        ) : undefined);
      const event: EventLogInput = {
        eventType,
        entityType,
        entityId: entityType === "auth" ? userId : isProductVersion
          ? request.params.versionId ?? result?.id
          : request.params.id ?? result?.id ?? (entityType === "user" ? request.body?.username : undefined),
        userId,
        username,
        method: request.method,
        // Store the route template only; query strings may contain access tokens.
        path: String(request.route.path),
        status: error ? "failure" : "success",
        statusCode: error
          ? error instanceof HttpException ? error.getStatus() : 500
          : response.statusCode,
        details: isProductVersion ? { businessId: request.params.id } : undefined,
      };

      return this.eventLogService.record(event);
    };

    return next.handle().pipe(
      concatMap((result) => from(record(result)).pipe(map(() => result))),
      catchError((error) => from(record(undefined, error)).pipe(
        concatMap(() => throwError(() => error))
      ))
    );
  }
}
