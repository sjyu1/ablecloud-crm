# CRM 로그인 OTP 인증

Keycloak 25.0.6에서 CRM의 Direct Grant 로그인을 두 단계로 진행합니다. Keycloak이 비밀번호를 확인한 뒤 OTP가 등록된 계정에 `crm_otp_required`를 반환합니다. CRM은 이 응답을 받으면 코드 입력란을 열고, 사용자가 입력한 OTP와 비밀번호를 다시 Keycloak에 제출합니다. Keycloak은 두 인증 요소를 모두 검증한 뒤 토큰을 발급합니다.

## 운영 배포 준비

배포 파일은 `target/crm-direct-grant-otp-1.0.0.jar`입니다. 다시 빌드할 때는 이 디렉터리에서 JDK 17 이상과 Maven으로 `mvn clean package`를 실행합니다.

### 재시작이 승인된 뒤 적용

1. Keycloak 호스트의 이 디렉터리에서 JAR을 `keycloak` Podman 컨테이너에 복사하고 재시작합니다. 현재 `start-dev` 실행 방식은 재시작 시 프로바이더를 로드합니다. 컨테이너를 새로 만드는 배포에서는 JAR을 이미지 또는 `providers/` 마운트에 포함합니다.

   ```bash
   podman cp target/crm-direct-grant-otp-1.0.0.jar keycloak:/opt/keycloak/providers/
   podman restart keycloak
   ```

2. `license` realm의 **Authentication → Flows**에서 현재 `direct grant` 흐름을 `crm-direct-grant`로 복제합니다. **Username Validation**, **Password**, **Direct Grant - Conditional OTP** 순서와 하위 흐름의 **Condition - user configured**를 유지합니다.
3. 복제한 조건부 OTP 하위 흐름에서 **OTP** 실행을 **CRM OTP**로 교체하고 **Required**로 설정합니다.
4. **Clients → license-client → Advanced → Authentication flow overrides**에서 **Direct Grant Flow**를 `crm-direct-grant`로 지정합니다. 현재 `license-client`는 realm 기본 흐름을 따릅니다. 설정 변경은 이 클라이언트에만 적용합니다.
5. 새 버전의 CRM 프런트엔드와 백엔드를 함께 적용하고 아래 항목을 확인합니다.

| 로그인 시도 | 기대 결과 |
| --- | --- |
| 올바른 아이디와 비밀번호, OTP 미등록 또는 해제된 계정 | 즉시 로그인 |
| 올바른 아이디와 비밀번호, OTP 등록된 계정 | CRM의 OTP 코드 입력 단계로 이동 |
| OTP 등록 계정에서 올바른 OTP 입력 | 로그인 완료 |
| 틀린 비밀번호 또는 틀린 OTP 입력 | 오류 표시, 로그인 세션 미발급 |
