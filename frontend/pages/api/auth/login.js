export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ message: "Method not allowed" });
  }

  const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
  const { username, password, otp } = req.body || {};
  try {
    const response = await fetch(`${apiBaseUrl.replace(/\/+$/, "")}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password, otp }),
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    const data = await response.json();
    return res.status(response.ok ? 200 : response.status).json(data);
  } catch {
    return res.status(502).json({ message: "로그인 서버와 통신하지 못했습니다." });
  }
}
