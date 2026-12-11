# ablecloud-crm

## 프로젝트 구조

- keycloak : 인증 서버(포트 8080)
- Service_Gateway : crm 프론트엔드 프로젝트(포트 3000)
- Service_License : 라이선스 백엔드 프로젝트(포트 3001)
- Service_Partner_Customer : 라이선스 백엔드 프로젝트(포트 3002)
- Service_Product : 라이선스 백엔드 프로젝트(포트 3003)
- Service_Business : 사업 백엔드 프로젝트(포트 3004)

## 서비스 실행

- Service_Gateway

    npm install 또는 npm audit fix --force
    npm run dev (개발모드. product 모드: npm run build -> npm run start)


    - 버전정보
    node    v18.20.4
    next    v15.2.1

- Service_License / Service_Partner_Customer / Service_Product / Service_Business

    npm install 또는 npm audit fix --force
    npm run build
    npm run start:dev   (개발모드.)

    - 버전정보
    node    v18.20.4
    nest    v11.0.5

- DBMS : MySql

    - 버전정보
    MySql   v8.0.41

## 그 외 파일
- backup_script.sh : Database backup 스크립트
- schema.sql : Database schema
- service_start_script.sh : 라이선스 프로그램 서비스 시작 스크립트
- service_stop_script.sh : 라이선스 프로그램 서비스 정지 스크립트
- web-health-check.md : 서비스 실행 타이머 관련

## 이벤트 로그

`event_log` 테이블은 운영자가 직접 생성해야 합니다. 기존 DB에는 `schema.sql`의 `event_log` 테이블 생성 구문만 실행하고, 신규 DB에는 전체 스키마를 적용합니다.

공통 인터셉터가 컨트롤러에서 처리하는 GET/POST/PUT/PATCH/DELETE 요청의 성공 및 실패를 기록합니다. 목록·상세 조회, 다운로드, 등록·수정·삭제, 라이선스 승인, 제품 활성화·릴리스 노트 수정, 사업 제품 버전 추가·삭제, 비밀번호 변경, 공지 메일 발송, 로그인·로그아웃도 포함됩니다. 서버 상태 확인용 GET `/`·`/health`, HEAD·OPTIONS, 인증 가드에서 거절한 요청은 기록하지 않습니다.

프론트엔드 `/api/auth/login`은 백엔드 POST `/login`을 호출합니다. 로그인 성공 시 Keycloak에서 받은 사용자 ID·사용자명을, 실패 시 입력한 사용자명을 `login` 이벤트로 기록합니다. 로그아웃 버튼은 토큰을 지우기 전에 `/api/logout`을 통해 백엔드 POST `/logout`을 호출하여 인증된 사용자의 `logout` 이벤트를 기록한 뒤 쿠키·로컬 저장소를 정리합니다. 토큰이 만료되어 인증에 실패하거나 백엔드에 연결할 수 없어도 로컬 로그아웃은 진행하지만, 이 경우 로그아웃 이벤트는 저장되지 않을 수 있습니다. Keycloak 세션·토큰 폐기는 수행하지 않습니다.

- `event_type`: 처리 함수 기준 이벤트명 (`get_partners`, `get_partner_detail`, `create_partner`, `approve_license`, `update_user_password` 등)
- `entity_type`, `entity_id`: 대상 종류와 ID. 사용자 생성은 사용자명, 사업 제품 버전은 버전 ID를 저장하며 `details.businessId`에 사업 ID를 함께 저장합니다.
- `user_id`, `username`: 인증된 수행자의 Keycloak ID와 사용자명
- `method`, `path`: HTTP 메서드와 라우트 형식 (`/partners/:id` 등)
- `status`, `status_code`, `created`: 성공/실패, HTTP 상태 코드, DB 기준 발생 시각

요청 본문, 응답 본문, 비밀번호, 인증 헤더, 쿠키, 쿼리 문자열은 저장하지 않습니다. 업무 처리와 로그 저장은 별도이므로, 로그 저장 실패 시 서버 오류 로그를 남기고 기존 업무 응답을 유지합니다. 프로세스 종료나 DB 장애 시 로그가 누락될 수 있습니다.

최근 로그 확인:

```sql
SELECT id, event_type, entity_type, entity_id, username, status, status_code, created
FROM event_log
ORDER BY created DESC, id DESC
LIMIT 100;
```

로그가 남지 않으면 프론트엔드의 `NEXT_PUBLIC_API_URL`이 수정한 백엔드를 가리키는지 확인하고, 해당 백엔드를 빌드·재시작합니다. 프론트엔드 환경변수를 변경한 경우 프론트엔드도 다시 빌드·재시작해야 합니다. 백엔드 콘솔의 `이벤트 로그 저장 실패` 메시지에는 테이블 누락, 컬럼 불일치, INSERT 권한, DB 연결 실패 등의 원인과 MySQL 오류 코드를 표시합니다. 테이블은 자동 생성하지 않습니다.

검증: `cd backend`에서 `node --require ts-node/register --test test/*.test.js`, `npm run build` 실행 (Node.js 22 권장). 프론트엔드 변경 적용 시에도 빌드·재시작이 필요합니다.
