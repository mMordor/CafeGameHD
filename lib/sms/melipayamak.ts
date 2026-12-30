// Melipayamak "console" API client (console.melipayamak.com). Injectable fetch so tests can stub it.
//
// Both endpoints carry the API key in the URL path:
//  - POST /api/send/simple/{apiKey}  { from, to, text }  → { recId, status }   (plain SMS)
//  - POST /api/send/otp/{apiKey}     { to }              → { code, status }    (one-time code)
//
// The OTP endpoint generates the code ITSELF and texts it with the wording configured in the
// panel; the code comes back in the response so we can verify what the customer types.
// send() is always a plain SMS (management notifications); only requestOtp() uses the OTP service.
// The API key is never written to logs or error messages.
export type SmsSendResult = { ok: boolean; providerValue?: string; error?: string };
export type OtpRequestResult = { ok: true; code: string } | { ok: false; error: string };

export type SmsClient = {
  kind: string;
  // Plain SMS with free text.
  send(to: string, text: string): Promise<SmsSendResult>;
  // Provider-generated one-time code (Melipayamak OTP service). Clients without it (dry-run, plain
  // fakes) make issueOtp() generate its own code and send it through send().
  requestOtp?(to: string): Promise<OtpRequestResult>;
};

const DEFAULT_BASE = "https://console.melipayamak.com";

export type MelipayamakConfig = {
  apiKey: string; // key used in the URL path of the plain-SMS endpoint
  otpApiKey?: string; // key for the OTP endpoint when it differs; defaults to apiKey
  from: string; // sender line ("خط") for plain SMS, e.g. 5000xxx
  useOtpService?: boolean; // default true; false = send our own code as a plain SMS
  baseUrl?: string;
  fetchImpl?: typeof fetch;
};

type Reply = { ok: boolean; status: number; data: Record<string, unknown> | null };

export function createMelipayamak(cfg: MelipayamakConfig): SmsClient {
  const doFetch = cfg.fetchImpl ?? fetch;
  const base = (cfg.baseUrl ?? DEFAULT_BASE).replace(/\/+$/, "");

  async function post(service: "simple" | "otp", key: string, payload: Record<string, unknown>): Promise<Reply | { error: string }> {
    try {
      const res = await doFetch(`${base}/api/send/${service}/${encodeURIComponent(key)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000),
      });
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      return { ok: res.ok, status: res.status, data };
    } catch (e) {
      return { error: `melipayamak ${service}: ${e instanceof Error ? e.message : String(e)}` };
    }
  }

  const detail = (r: Reply) => `HTTP ${r.status} (${String(r.data?.status ?? "no detail").slice(0, 200)})`;

  const client: SmsClient = {
    kind: "melipayamak",

    async send(to, text) {
      const r = await post("simple", cfg.apiKey, { from: cfg.from, to, text });
      if ("error" in r) return { ok: false, error: r.error };
      // A real message id is a large number; small values / missing id mean the provider refused it.
      const recId = Number(r.data?.recId);
      if (r.ok && Number.isFinite(recId) && recId > 1000) return { ok: true, providerValue: String(r.data?.recId) };
      return { ok: false, error: `melipayamak simple ${detail(r)}` };
    },
  };

  if (cfg.useOtpService !== false) {
    client.requestOtp = async (to) => {
      const r = await post("otp", cfg.otpApiKey || cfg.apiKey, { to });
      if ("error" in r) return { ok: false, error: r.error };
      const code = String(r.data?.code ?? "").trim();
      if (r.ok && /^\d{3,10}$/.test(code)) return { ok: true, code };
      return { ok: false, error: `melipayamak otp ${detail(r)}` };
    };
  }

  return client;
}
