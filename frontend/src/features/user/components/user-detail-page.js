import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { AdminLayout } from "@/features/common/components/admin-layout";
import { UserOtpSetupModal } from "@/features/user/components/user-otp-setup-modal";
import { getAuthToken } from "@/lib/auth";

function DetailField({ label, value }) {
  return (
    <div className="detail-field">
      <p className="detail-label">{label}</p>
      <p className="detail-value">{value || "-"}</p>
    </div>
  );
}

export function UserDetailPage() {
  const router = useRouter();
  const { id } = router.query;
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isDeleting, setIsDeleting] = useState(false);
  const [unlockRequest, setUnlockRequest] = useState(null);
  const [otpStatus, setOtpStatus] = useState(null);
  const [isCheckingOtp, setIsCheckingOtp] = useState(false);
  const [otpStatusVersion, setOtpStatusVersion] = useState(0);
  const [isOtpSetupOpen, setIsOtpSetupOpen] = useState(false);
  const [isOtpRemovalOpen, setIsOtpRemovalOpen] = useState(false);
  const [isRemovingOtp, setIsRemovingOtp] = useState(false);
  const [otpRemovalError, setOtpRemovalError] = useState("");
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [isSubmittingPassword, setIsSubmittingPassword] = useState(false);
  const [error, setError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [passwordMessage, setPasswordMessage] = useState("");
  const canChangePassword = user ? String(user.type || "").toLowerCase() !== "customer" : false;
  const canUnlockAccount = !isLoading && user?.requestedId === id && user?.canUnlockAccount === true;
  const isUnlocking = unlockRequest?.id === id && unlockRequest?.pending === true;
  const canConfigureOtp = !isLoading && user?.requestedId === id && user?.canConfigureOtp === true;
  const otpUsername = canConfigureOtp ? user.id : null;
  const otpCredentials = otpStatus?.username === otpUsername && otpStatus.version === otpStatusVersion
    ? otpStatus.credentials
    : null;
  const otpLoginEnabled = canConfigureOtp && otpCredentials ? otpCredentials.length > 0 : user?.otpLoginEnabled;
  const otpLoginLabel = otpLoginEnabled == null
    ? (isCheckingOtp ? "확인 중" : "확인 안 됨")
    : (otpLoginEnabled ? "사용" : "미사용");

  useEffect(() => {
    if (!router.isReady || !id) {
      return;
    }

    const controller = new AbortController();
    void fetchUserDetail(String(id), controller.signal);
    return () => controller.abort();
  }, [router.isReady, id]);

  useEffect(() => {
    if (!otpUsername) {
      setOtpStatus(null);
      setIsCheckingOtp(false);
      setIsOtpSetupOpen(false);
      setIsOtpRemovalOpen(false);
      return;
    }

    let controller;
    async function refreshOtpStatus() {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      setIsCheckingOtp(true);
      try {
        const authToken = getAuthToken();
        if (!authToken) {
          throw new Error("로그인이 필요합니다.");
        }
        const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
        const response = await fetch(`${apiBaseUrl.replace(/\/+$/, "")}/users/${encodeURIComponent(otpUsername)}/otp-credentials`, {
          signal: request.signal,
          cache: "no-store",
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (!response.ok) {
          throw new Error("OTP status request failed");
        }
        const { credentialIds, credentialLabels } = await response.json();
        if (!Array.isArray(credentialIds) || credentialIds.some((id) => typeof id !== "string" || !id.trim())) {
          throw new Error("Invalid OTP status response");
        }
        if (!request.signal.aborted) {
          const credentials = credentialIds.map((id) => ({ id, label: credentialLabels?.[id] || "" }));
          setOtpStatus({ username: otpUsername, version: otpStatusVersion, credentials });
          if (credentials.length) {
            setIsOtpSetupOpen(false);
          } else {
            setIsOtpRemovalOpen(false);
          }
        }
      } catch {
        if (!request.signal.aborted) {
          setOtpStatus(null);
        }
      } finally {
        if (!request.signal.aborted) {
          setIsCheckingOtp(false);
        }
      }
    }

    void refreshOtpStatus();
    window.addEventListener("focus", refreshOtpStatus);
    return () => {
      window.removeEventListener("focus", refreshOtpStatus);
      controller?.abort();
    };
  }, [otpUsername, otpStatusVersion]);

  useEffect(() => {
    if (!canChangePassword && isPasswordModalOpen) {
      closePasswordModal();
    }
  }, [canChangePassword, isPasswordModalOpen]);

  async function fetchUserDetail(userId, signal) {
    const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
    const authToken = getAuthToken();

    setIsLoading(true);
    setError("");
    setPasswordError("");
    setPasswordMessage("");

    try {
      if (!authToken) {
        throw new Error("로그인이 필요합니다.");
      }

      const response = await fetch(`${apiBaseUrl}/users/${encodeURIComponent(userId)}`, {
        signal,
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          authorization: `Bearer ${authToken}`,
        },
      });

      if (!response.ok) {
        throw new Error("사용자 상세 정보를 불러오지 못했습니다.");
      }

      const data = await response.json();
      if (!signal.aborted) {
        setUser({ ...data, requestedId: userId });
      }
    } catch (fetchError) {
      if (!signal.aborted) {
        setUser(null);
        setError(fetchError instanceof Error ? fetchError.message : "알 수 없는 오류가 발생했습니다.");
      }
    } finally {
      if (!signal.aborted) {
        setIsLoading(false);
      }
    }
  }

  function openPasswordModal() {
    setPassword("");
    setPasswordConfirm("");
    setPasswordError("");
    setPasswordMessage("");
    setIsPasswordModalOpen(true);
  }

  function closePasswordModal() {
    setIsPasswordModalOpen(false);
    setPassword("");
    setPasswordConfirm("");
    setPasswordError("");
    setPasswordMessage("");
  }

  function finishOtpSetup() {
    setIsOtpSetupOpen(false);
    setOtpStatus(null);
    setOtpStatusVersion((version) => version + 1);
  }

  function closeOtpRemoval() {
    if (!isRemovingOtp) {
      setIsOtpRemovalOpen(false);
    }
  }

  async function handleOtpRemoval(event) {
    event.preventDefault();
    if (!canConfigureOtp || isRemovingOtp) {
      return;
    }

    const form = event.currentTarget;
    const values = new FormData(form);
    const authToken = getAuthToken();
    if (!authToken) {
      setOtpRemovalError("로그인이 필요합니다.");
      return;
    }

    if (!window.confirm("OTP를 해제하시겠습니까?")) {
      return;
    }

    setOtpRemovalError("");
    setIsRemovingOtp(true);
    try {
      const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
      const credentialId = encodeURIComponent(values.get("credentialId"));
      const response = await fetch(`${apiBaseUrl}/users/${encodeURIComponent(user.id)}/otp-credentials/${credentialId}/remove`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ password: values.get("password"), otp: values.get("otp") }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || "OTP를 해제하지 못했습니다.");
      }

      setIsOtpRemovalOpen(false);
      setOtpStatus(null);
      setOtpStatusVersion((version) => version + 1);
    } catch (removalError) {
      form.reset();
      setOtpRemovalError(removalError instanceof Error ? removalError.message : "OTP를 해제하지 못했습니다.");
    } finally {
      setIsRemovingOtp(false);
    }
  }

  function validatePasswordForm() {
    if (!password) {
      return "비밀번호를 입력해주세요.";
    }

    if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,}$/.test(password)) {
      return "비밀번호는 8자 이상이며 대문자/소문자/숫자/특수문자를 모두 포함해야 합니다.";
    }

    if (password !== passwordConfirm) {
      return "비밀번호 확인이 일치하지 않습니다.";
    }

    return "";
  }

  async function handlePasswordSubmit(event) {
    event.preventDefault();

    const validationMessage = validatePasswordForm();

    if (validationMessage) {
      setPasswordError(validationMessage);
      setPasswordMessage("");
      return;
    }

    const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
    const authToken = getAuthToken();

    if (!authToken) {
      setPasswordError("로그인이 필요합니다.");
      setPasswordMessage("");
      return;
    }

    if (!window.confirm("비밀번호를 변경하시겠습니까?")) {
      return;
    }

    setPasswordError("");
    setPasswordMessage("");
    setIsSubmittingPassword(true);

    try {
      const response = await fetch(`${apiBaseUrl}/users/${encodeURIComponent(String(id))}/password`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          password,
          passwordConfirm,
        }),
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "비밀번호 변경에 실패했습니다.");
      }

      setPassword("");
      setPasswordConfirm("");
      setPasswordMessage(data.message || "비밀번호가 변경되었습니다.");
      setTimeout(() => {
        closePasswordModal();
      }, 600);
    } catch (submitError) {
      setPasswordError(submitError instanceof Error ? submitError.message : "알 수 없는 오류가 발생했습니다.");
      setPasswordMessage("");
    } finally {
      setIsSubmittingPassword(false);
    }
  }

  async function handleUnlockAccount() {
    if (!canUnlockAccount || isUnlocking) {
      return;
    }

    const requestedId = user.requestedId;
    const authToken = getAuthToken();
    if (!authToken) {
      setUnlockRequest({ id: requestedId, error: "로그인이 필요합니다." });
      return;
    }
    if (!window.confirm("계정 잠금을 해제하시겠습니까?")) {
      return;
    }

    setUnlockRequest({ id: requestedId, pending: true });
    let error = "";
    try {
      const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
      const response = await fetch(`${apiBaseUrl}/users/${encodeURIComponent(requestedId)}/unlock`, {
        method: "POST",
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || typeof data?.accountLocked !== "boolean") {
        throw new Error(data?.message || "계정 잠금을 해제하지 못했습니다.");
      }

      setUser((current) => current?.requestedId === requestedId
        ? { ...current, accountLocked: data.accountLocked, canUnlockAccount: data.accountLocked }
        : current);
      if (data.accountLocked) {
        error = "계정이 아직 잠겨 있습니다.";
      }
    } catch (requestError) {
      error = requestError instanceof Error ? requestError.message : "계정 잠금을 해제하지 못했습니다.";
    } finally {
      setUnlockRequest((current) => current?.id === requestedId ? { id: requestedId, error } : current);
    }
  }

  async function handleDelete() {
    const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
    const authToken = getAuthToken();

    if (!authToken) {
      setError("로그인이 필요합니다.");
      return;
    }

    if (!window.confirm("이 사용자를 삭제하시겠습니까?")) {
      return;
    }

    setError("");
    setIsDeleting(true);

    try {
      const response = await fetch(`${apiBaseUrl}/users/${encodeURIComponent(String(id))}`, {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          authorization: `Bearer ${authToken}`,
        },
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "사용자 삭제에 실패했습니다.");
      }

      await router.push("/user");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "알 수 없는 오류가 발생했습니다.");
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <AdminLayout
      activePath="/user"
      title="사용자 상세정보"
      actions={
        <div className="page-actions">
          {canChangePassword ? (
            <button className="action-square-button" type="button" onClick={openPasswordModal}>
              비밀번호 변경
            </button>
          ) : null}
          {canConfigureOtp && otpCredentials?.length === 0 ? (
            <button className="action-square-button" type="button" onClick={() => setIsOtpSetupOpen(true)} disabled={isCheckingOtp}>
              OTP 설정
            </button>
          ) : null}
          {canConfigureOtp && otpCredentials?.length > 0 ? (
            <button
              className="action-square-button"
              type="button"
              onClick={() => {
                setOtpRemovalError("");
                setIsOtpRemovalOpen(true);
              }}
            >
              OTP 해제
            </button>
          ) : null}
          {canUnlockAccount ? (
            <button className="action-square-button" type="button" onClick={handleUnlockAccount} disabled={isUnlocking}>
              {isUnlocking ? "해제 중..." : "잠금 해제"}
            </button>
          ) : null}
          <Link href={id ? `/users/${encodeURIComponent(String(id))}/edit` : "#"} legacyBehavior>
            <a className="action-square-button">수정</a>
          </Link>
          <button className="action-square-button action-square-button-danger" type="button" onClick={handleDelete} disabled={isDeleting}>
            {isDeleting ? "삭제 중" : "삭제"}
          </button>
          <Link href="/user" legacyBehavior>
            <a className="action-square-button">목록</a>
          </Link>
        </div>
      }
    >
      <section className="detail-card">
        {isLoading ? <p className="detail-feedback">사용자 상세 정보를 불러오는 중입니다.</p> : null}
        {!isLoading && error ? <p className="detail-feedback detail-feedback-error">{error}</p> : null}
        {unlockRequest?.id === id && unlockRequest?.error ? (
          <p className="detail-feedback detail-feedback-error" role="alert">{unlockRequest.error}</p>
        ) : null}
        {!isLoading && !error && user ? (
          <div className="detail-grid">
            <DetailField label="아이디" value={user.id} />
            <DetailField label="이메일" value={user.email} />
            <DetailField label="이름" value={user.name} />
            <DetailField label="권한" value={user.role} />
            <DetailField label="계정 상태" value={user.accountLocked == null ? "-" : user.accountLocked ? "잠금" : "정상"} />
            {user.canConfigureOtp || user.otpLoginEnabled !== undefined ? (
              <DetailField label="OTP 로그인" value={otpLoginLabel} />
            ) : null}
            <DetailField label="사용자 구분" value={user.type} />
            <DetailField label="회사" value={user.company} />
            <DetailField label="전화번호" value={user.telnum} />
          </div>
        ) : null}
      </section>
      {canConfigureOtp && isOtpSetupOpen && otpCredentials?.length === 0 ? (
        <UserOtpSetupModal username={user.id} onClose={() => setIsOtpSetupOpen(false)} onComplete={finishOtpSetup} />
      ) : null}
      {canConfigureOtp && isOtpRemovalOpen && otpCredentials?.length > 0 ? (
        <div className="modal-overlay" role="presentation">
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="user-otp-removal-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="user-otp-removal-title" className="detail-section-title">OTP 해제</h2>
            <form onSubmit={handleOtpRemoval}>
              <div className="license-create-grid">
                {otpCredentials.length === 1 ? (
                  <input type="hidden" name="credentialId" value={otpCredentials[0].id} />
                ) : (
                  <label className="form-field">
                    <span className="form-label">해제할 OTP</span>
                    <select className="form-control" name="credentialId" defaultValue="" required>
                      <option value="" disabled>해제할 OTP 선택</option>
                      {otpCredentials.map(({ id: credentialId, label }, index) => (
                        <option key={credentialId} value={credentialId}>{label || `OTP ${index + 1}`}</option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="form-field">
                  <span className="form-label">현재 비밀번호</span>
                  <input className="form-control" name="password" type="password" autoComplete="current-password" autoFocus required />
                </label>
                <label className="form-field">
                  <span className="form-label">OTP 코드</span>
                  <input className="form-control" name="otp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,8}" maxLength={8} required />
                </label>
              </div>
              {otpRemovalError ? <p className="form-feedback form-feedback-error" role="alert">{otpRemovalError}</p> : null}
              <div className="form-actions">
                <button className="secondary-button" type="button" onClick={closeOtpRemoval} disabled={isRemovingOtp}>
                  취소
                </button>
                <button className="primary-button" type="submit" disabled={isRemovingOtp}>
                  {isRemovingOtp ? "해제 중..." : "OTP 해제"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
      {canChangePassword && isPasswordModalOpen ? (
        <div className="modal-overlay" role="presentation">
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="user-password-modal-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="user-password-modal-title" className="detail-section-title">
              비밀번호 변경
            </h2>
            <form onSubmit={handlePasswordSubmit}>
              <div className="license-create-grid">
                <label className="form-field">
                  <span className="form-label">새 비밀번호</span>
                  <input
                    className="form-control"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </label>
                <label className="form-field">
                  <span className="form-label">비밀번호 확인</span>
                  <input
                    className="form-control"
                    type="password"
                    value={passwordConfirm}
                    onChange={(event) => setPasswordConfirm(event.target.value)}
                  />
                </label>
              </div>
              {passwordError ? <p className="form-feedback form-feedback-error">{passwordError}</p> : null}
              {passwordMessage ? <p className="form-feedback">{passwordMessage}</p> : null}
              <div className="form-actions">
                <button className="secondary-button" type="button" onClick={closePasswordModal}>
                  취소
                </button>
                <button className="primary-button" type="submit" disabled={isSubmittingPassword}>
                  {isSubmittingPassword ? "변경 중..." : "비밀번호 변경"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </AdminLayout>
  );
}
