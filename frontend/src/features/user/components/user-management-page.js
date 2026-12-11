import { useState } from "react";
import { getAuthToken } from "@/lib/auth";

export function UserOtpSetupModal({ username, onClose, onComplete }) {
  const [setup, setSetup] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  function closeModal() {
    if (!isSubmitting) {
      onClose();
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    const authToken = getAuthToken();
    if (!authToken) {
      setError("로그인이 필요합니다.");
      return;
    }

    if (setup && !window.confirm("OTP를 설정하시겠습니까?")) {
      return;
    }

    const form = event.currentTarget;
    const values = new FormData(form);
    const body = setup
      ? { setupId: setup.setupId, otp: values.get("otp"), label: values.get("label") }
      : { password: values.get("password") };
    const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
    const path = `/users/${encodeURIComponent(username)}/otp-credentials/setup${setup ? "/confirm" : ""}`;

    setError("");
    setIsSubmitting(true);
    try {
      const response = await fetch(`${apiBaseUrl}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 410) {
          setSetup(null);
        }
        throw new Error(data.message || "OTP를 설정하지 못했습니다.");
      }

      form.reset();
      if (setup) {
        onComplete();
      } else {
        setSetup(data);
      }
    } catch (setupError) {
      setError(setupError instanceof Error ? setupError.message : "OTP를 설정하지 못했습니다.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="modal-overlay" role="presentation" onClick={closeModal}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-otp-setup-title"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            closeModal();
          }
        }}
      >
        <h2 id="user-otp-setup-title" className="detail-section-title">OTP 설정</h2>
        <form key={setup ? "confirm" : "password"} onSubmit={handleSubmit}>
          {setup ? (
            <>
              <p>인증 앱에서 QR 코드를 스캔하고, 5분 안에 현재 OTP 코드를 입력해 주세요.</p>
              <img className="otp-setup-qr" src={setup.qrCode} alt="인증 앱에 등록할 OTP QR 코드" />
              <div className="license-create-grid">
                <label className="form-field">
                  <span className="form-label">OTP 코드</span>
                  <input
                    className="form-control"
                    name="otp"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern={`[0-9]{${setup.digits}}`}
                    maxLength={setup.digits}
                    autoFocus
                    required
                  />
                </label>
                <label className="form-field">
                  <span className="form-label">기기 이름 (선택)</span>
                  <input className="form-control" name="label" maxLength={64} />
                </label>
              </div>
            </>
          ) : (
            <div className="license-create-grid">
              <label className="form-field">
                <span className="form-label">아이디</span>
                <input className="form-control" type="text" name="username" value={username} readOnly autoComplete="username" />
              </label>
              <label className="form-field">
                <span className="form-label">현재 비밀번호</span>
                <input className="form-control" name="password" type="password" autoComplete="current-password" autoFocus required />
              </label>
            </div>
          )}
          {error ? <p className="form-feedback form-feedback-error" role="alert">{error}</p> : null}
          <div className="form-actions">
            <button className="secondary-button" type="button" onClick={closeModal} disabled={isSubmitting}>
              취소
            </button>
            <button className="primary-button" type="submit" disabled={isSubmitting}>
              {isSubmitting ? "확인 중..." : setup ? "OTP 등록" : "다음"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
