// Erlaubt Browser-Aufrufe der Edge Functions nur von den eigenen App-Domains.
// Fahrdienst- und Taxi-App teilen sich dasselbe Supabase-Projekt und dieselben Funktionsnamen.
// Weitere Herkünfte (z. B. http://localhost:5173 für die Entwicklung) per Secret ALLOWED_ORIGINS, kommagetrennt.
const DEFAULT_ORIGINS = ["https://app.tariq-fahrdienst.de", "https://app.tariq-taxizentrale.de"];

export function allowedOrigins(extra = Deno.env.get("ALLOWED_ORIGINS") || ""): Set<string> {
  return new Set([...DEFAULT_ORIGINS, ...extra.split(",").map((value) => value.trim()).filter(Boolean)]);
}

export function withCors(handler: (req: Request) => Response | Promise<Response>, origins = allowedOrigins()) {
  return async (req: Request): Promise<Response> => {
    const origin = req.headers.get("Origin") || "";
    const response = await handler(req);
    const headers = new Headers(response.headers);
    headers.delete("Access-Control-Allow-Origin");
    if (origin && origins.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
    headers.append("Vary", "Origin");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  };
}
