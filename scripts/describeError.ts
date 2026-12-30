// Turns a connection failure into something readable. When every address of a host fails, Node
// throws an AggregateError whose own message is EMPTY (that is why scripts used to print
// "Migration failed: " with nothing after it); the real reasons are in `errors`.
export function describeError(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  const parts: string[] = [];
  const one = (x: Error & { code?: string; address?: string; port?: number }) => {
    const where = x.address ? ` (${x.address}${x.port ? `:${x.port}` : ""})` : "";
    return [x.code, x.message].filter(Boolean).join(" ") + where;
  };
  if (e.message || (e as { code?: string }).code) parts.push(one(e));
  const inner = (e as { errors?: unknown[] }).errors;
  if (Array.isArray(inner)) for (const x of inner) if (x instanceof Error) parts.push(one(x));
  const text = parts.join("; ") || e.name;
  const codes = `${(e as { code?: string }).code ?? ""} ${(Array.isArray(inner) ? inner : []).map((x) => (x as { code?: string }).code).join(" ")}`;
  let hint = "";
  if (/ECONNREFUSED/.test(codes)) hint = " — nothing is listening at that host/port; check DATABASE_URL and that the server is running.";
  else if (/ETIMEDOUT|ENETUNREACH|EHOSTUNREACH/.test(codes)) hint = " — the server could not be reached from this machine (firewall, VPN/filtering, or no IPv6/IPv4 route).";
  else if (/ENOTFOUND|EAI_AGAIN/.test(codes)) hint = " — the host name could not be resolved (DNS); check the host in DATABASE_URL.";
  return text + hint;
}
