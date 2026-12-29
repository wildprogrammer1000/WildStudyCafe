export async function api<T>(route: string, method = "GET", data?: object): Promise<T> {
  const response = await fetch("/api/admin/" + route, {
    cache: "no-store",
    method,
    signal: AbortSignal.timeout(12000),
    headers: { "Content-Type": "application/json" },
    body: data && JSON.stringify(data),
  });
  const result = await response.json().catch(() => null);
  if (response.status === 401 && route !== "login") location.reload();
  if (!response.ok || !result)
    throw new Error(result?.error ?? "요청에 실패했어요. 잠시 후 다시 시도해 주세요.");
  return result;
}
