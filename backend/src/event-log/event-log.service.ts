import { Injectable, Logger } from "@nestjs/common";
import { DatabaseService } from "../database/database.service";

export type EventLogInput = {
  eventType: string;
  entityType: string;
  entityId?: string | number;
  userId?: string;
  username?: string;
  method: string;
  path: string;
  status: "success" | "failure";
  statusCode: number;
  details?: { businessId: string };
};

@Injectable()
export class EventLogService {
  private readonly logger = new Logger(EventLogService.name);

  constructor(private readonly databaseService: DatabaseService) {}

  async record(event: EventLogInput): Promise<void> {
    try {
      // Hex literals preserve UTF-8 and quotes regardless of MySQL SQL mode.
      const sqlText = (value: string | number | undefined, maxLength?: number) => {
        if (value === undefined || value === "") {
          return "NULL";
        }

        const text = Array.from(String(value)).slice(0, maxLength).join("");
        return `CONVERT(X'${Buffer.from(text, "utf8").toString("hex")}' USING utf8mb4)`;
      };

      await this.databaseService.runMysqlQuery(`
        INSERT INTO event_log (
          event_type, entity_type, entity_id, user_id, username,
          method, path, status, status_code, details
        ) VALUES (
          ${sqlText(event.eventType, 128)}, ${sqlText(event.entityType, 64)},
          ${sqlText(event.entityId, 255)}, ${sqlText(event.userId, 255)},
          ${sqlText(event.username, 255)}, ${sqlText(event.method, 10)},
          ${sqlText(event.path, 1024)}, ${sqlText(event.status)},
          ${event.statusCode}, ${sqlText(event.details ? JSON.stringify(event.details) : undefined)}
        )
      `);
    } catch (error) {
      // A completed operation must retain its result even if logging is unavailable.
      // Do not print the database error: mysql errors can contain the full INSERT.
      const databaseError = error as { stderr?: unknown; code?: unknown } | undefined;
      const mysqlError = typeof databaseError?.stderr === "string"
        ? databaseError.stderr.match(/ERROR\s+(\d+)\s+\(([A-Z0-9]+)\)/)
        : null;
      const reasons: Record<string, string> = {
        "1045": "DB 인증에 실패했습니다.",
        "1054": "event_log 컬럼과 schema.sql의 정의가 일치하지 않습니다.",
        "1142": "DB 계정에 event_log INSERT 권한이 없습니다.",
        "1146": "event_log 테이블이 없습니다. schema.sql의 event_log 생성 구문을 실행해주세요.",
        "1406": "이벤트 데이터가 컬럼의 최대 길이를 초과했습니다.",
        "2002": "DB 서버에 연결할 수 없습니다.",
        "2003": "DB 서버에 연결할 수 없습니다.",
      };
      const reason = mysqlError
        ? `[MySQL ${mysqlError[1]}/${mysqlError[2]}] ${reasons[mysqlError[1]] || "DB 오류가 발생했습니다."}`
        : databaseError?.code === "ENOENT"
          ? "mysql 실행 파일을 찾을 수 없습니다. 백엔드 실행 환경의 PATH를 확인해주세요."
          : "DB 연결 및 event_log 테이블 상태를 확인해주세요.";

      this.logger.error(`이벤트 로그 저장 실패 (${event.eventType}): ${reason}`);
    }
  }
}
