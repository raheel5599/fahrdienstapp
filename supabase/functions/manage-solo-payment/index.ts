import { createClient } from "npm:@supabase/supabase-js@2.117.2";
import { euroCents, sumupSolo } from "../_shared/sumupSolo.js";
import {withCors} from "../_shared/cors.ts";

const headers = {
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const reply = (status: number, body: unknown) => Response.json(body, { status, headers });

Deno.serve(withCors(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return reply(405, { error: "Nur POST ist erlaubt." });
  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) return reply(401, { error: "Nicht angemeldet." });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  try {
    const { data: { user } } = await db.auth.getUser(auth.slice(7));
    if (!user) return reply(401, { error: "Nicht angemeldet." });

    const { action, tripId } = await req.json();
    if (!["start", "status"].includes(action) || !/^[0-9a-f-]{36}$/i.test(tripId)) {
      return reply(400, { error: "Ungültige Zahlungsanfrage." });
    }
    const { data: trip } = await db.from("trips")
      .select("id,business_unit_id,driver_id,vehicle_id,status,billing_payer_type,private_price")
      .eq("id", tripId).maybeSingle();
    const { data: profile } = await db.from("app_profiles").select("active").eq("id", user.id).maybeSingle();
    if (!trip?.driver_id || !profile?.active) return reply(404, { error: "Fahrt nicht verfügbar." });
    const { data: membership } = await db.from("memberships").select("driver_id")
      .eq("user_id", user.id).eq("business_unit_id", trip.business_unit_id)
      .eq("role", "driver").eq("active", true).maybeSingle();
    if (membership?.driver_id !== trip.driver_id) return reply(404, { error: "Fahrt nicht verfügbar." });

    const { data: attempt, error: readError } = await db.from("solo_trip_payments")
      .select("*").eq("trip_id", trip.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (readError) throw readError;
    const show = (row: typeof attempt) => reply(200, {
      status: row?.status ?? "NONE", amountCents: row?.amount_cents, paidAt: row?.paid_at,
    });
    const payment = () => sumupSolo({
      apiKey: Deno.env.get("SUMUP_API_KEY"),
      merchantCode: Deno.env.get("SUMUP_MERCHANT_CODE") ?? "M0TAJD",
      affiliateKey: Deno.env.get("SUMUP_AFFILIATE_KEY"),
      appId: Deno.env.get("SUMUP_APP_ID") ?? "TARIQ Fahrdienst Solo",
    });
    if (attempt?.status === "PENDING" && attempt.client_transaction_id) {
      const result = await payment().verify({
        transactionId: attempt.client_transaction_id, amountCents: attempt.amount_cents,
      });
      if (result.status === "PENDING") return show(attempt);
      const { data: saved, error } = await db.from("solo_trip_payments").update({
        status: result.status, provider_id: result.providerId, paid_at: result.paidAt,
      }).eq("id", attempt.id).eq("status", "PENDING").select("*").maybeSingle();
      if (error) throw error;
      return show(saved ?? attempt);
    }
    if (action === "status" || (attempt && !["FAILED", "CANCELLED"].includes(attempt.status))) {
      return show(attempt);
    }
    if (trip.billing_payer_type !== "private" || !["in_fahrt", "abgeschlossen"].includes(trip.status)) {
      return reply(409, { error: "Die Fahrt ist für Solo-Kartenzahlung nicht freigegeben." });
    }
    const { data: shift } = await db.from("driver_shifts").select("vehicle_id")
      .eq("business_unit_id", trip.business_unit_id).eq("driver_id", trip.driver_id)
      .eq("state", "active").is("ended_at", null).maybeSingle();
    if (!shift?.vehicle_id || (trip.vehicle_id && trip.vehicle_id !== shift.vehicle_id)) {
      return reply(409, { error: "Für diese Fahrt ist eine aktive Schicht mit dem zugeordneten Fahrzeug erforderlich." });
    }
    const { data: vehicle } = await db.from("vehicles").select("registration")
      .eq("id", shift.vehicle_id).eq("active", true).maybeSingle();
    const registration = (vehicle?.registration ?? "").replace(/[^a-z0-9]/gi, "").toUpperCase();
    const readerId = Deno.env.get("SUMUP_SOLO_READER_ID") ?? "rdr_0C2ATVQ255884AMMCT6ZVAJ0Q2";
    const configuredRegistration = (Deno.env.get("SUMUP_SOLO_REGISTRATION") ?? "FB TT 5599").replace(/[^a-z0-9]/gi, "").toUpperCase();
    if (!registration || registration !== configuredRegistration || !/^rdr_[a-z0-9]+$/i.test(readerId ?? "")) {
      return reply(409, { error: "Für dieses Fahrzeug ist kein Solo-Terminal eingerichtet." });
    }
    if (!attempt && !(Number(trip.private_price) > 0)) {
      return reply(409, { error: "Für diese Fahrt fehlt ein gespeicherter Fahrpreis." });
    }
    const amountCents = attempt?.amount_cents ?? euroCents(trip.private_price);
    if (!Deno.env.get("SUMUP_API_KEY") || !Deno.env.get("SUMUP_AFFILIATE_KEY")) {
      return reply(503, { error: "Die SumUp-Zugangsdaten fehlen in der Serverkonfiguration." });
    }
    const solo = payment();
    const { data: started, error: insertError } = await db.from("solo_trip_payments")
      .insert({ trip_id: trip.id, retry_of: attempt?.id, amount_cents: amountCents, reader_id: readerId }).select("*").single();
    if (insertError?.code === "23505") return reply(409, { error: "Zahlung läuft bereits. Status prüfen." });
    if (insertError) throw insertError;
    const { transactionId } = await solo.start({ readerId, amountCents });
    const { data: saved, error } = await db.from("solo_trip_payments")
      .update({ client_transaction_id: transactionId, status: "PENDING" })
      .eq("id", started.id).select("*").single();
    if (error) throw error;
    return show(saved);
  } catch {
    return reply(503, { error: "Solo-Anfrage konnte nicht bestätigt werden. Vor einem weiteren Versuch den Status prüfen." });
  }
}));
