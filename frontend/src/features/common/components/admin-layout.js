import { useEffect, useState } from "react";
import Link from "next/link";
import { navigationItems } from "@/data/navigation";
import { clearAuthSession, getAuthToken, getRole, getUsername } from "@/lib/auth";

function NavIcon({ type }) {
  return <span className={`nav-icon nav-icon-${type}`} aria-hidden="true" />;
}

export function AdminLayout({ title, actions, children, activePath }) {
  const [username, setUsername] = useState("사용자");
  const [role, setRole] = useState("user");
  const [partnerId, setPartnerId] = useState(null);

  useEffect(() => {
    const storedUsername = getUsername();
    const storedRole = getRole();

    if (storedUsername) {
      setUsername(storedUsername);
    }

    setRole(String(storedRole || "user").toLowerCase());

    const token = getAuthToken();
    if (token) {
      const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
      fetch(`${apiBaseUrl}/partners?page=1&limit=1`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          const id = Number(data?.items?.[0]?.id);
          setPartnerId(Number.isInteger(id) ? id : null);
        })
        .catch(() => setPartnerId(null));
    }
  }, []);

  function handleLogout(event) {
    event.preventDefault();
    clearAuthSession();
    window.location.href = "/api/logout";
  }

  return (
    <main className="license-page">
      <header className="global-header">
        <div className="brand-mark" aria-label="ABLESTACK">
          <img className="header-logo" src="/ablestack-logo.png" alt="Logo" />
        </div>

        <div className="user-bar">
          <p className="welcome-text">
            {username !== "사용자" ? (
              <Link href={`/users/${encodeURIComponent(username)}`} legacyBehavior>
                <a className="profile-link"><strong>{username}</strong></a>
              </Link>
            ) : (
              <strong>{username}</strong>
            )}
            님 환영합니다
          </p>
          <a href="/api/logout" className="logout-button" onClick={handleLogout}>
            로그아웃
          </a>
        </div>
      </header>

      <div className="workspace-shell">
        <aside className="side-nav">
          <nav className="side-nav-menu" aria-label="주요 메뉴">
            {navigationItems
              .filter((item) => {
                if (item.roles && item.partnerId !== undefined) {
                  return item.roles.includes(role) || item.partnerId === partnerId;
                }
                return (!item.roles || item.roles.includes(role)) && (item.partnerId === undefined || item.partnerId === partnerId);
              })
              .map((item) => (
                <Link
                  key={item.label}
                  href={item.href}
                  legacyBehavior
                >
                  <a className={item.href === activePath ? "side-nav-item is-active" : "side-nav-item"}>
                    <NavIcon type={item.icon} />
                    <span>{item.label}</span>
                  </a>
                </Link>
              ))}
          </nav>
        </aside>

        <section className="page-shell">
          <header className="page-header">
            <h1 className="page-title">{title}</h1>
            {actions}
          </header>
          {children}
        </section>
      </div>
    </main>
  );
}
