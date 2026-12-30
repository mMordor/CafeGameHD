import { guard } from "@/lib/guard";
import { json, jsonError, readJsonBody, storageFailure } from "@/lib/http";
import { recordStaffPayment, recordStaffRefund } from "@/lib/payments/service";
import { getStore } from "@/lib/storage";
import { refreshTiers } from "@/lib/tiersGuard";

export const dynamic = "force-dynamic";

// Staff record what happened to the money of a daypass booking. Body: { action }.
//   "mark_paid"     the payment was received outside the gateway (cash, card transfer, a manual-provider customer):
//                   the booking is confirmed (staff: admin or manager)
//   "mark_refunded" the money was given back: the booking is cancelled (admin only)
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const tiersDown = await refreshTiers();
  if (tiersDown) return tiersDown;
  const body = await readJsonBody(req);
  if (!body.ok) return body.res;
  const action = body.value.action;
  if (action !== "mark_paid" && action !== "mark_refunded") return jsonError(400, "VALIDATION", "عملیات نامعتبر است.");

  const g = action === "mark_refunded" ? guard(req, { admin: true }) : guard(req);
  if (g.res) return g.res;

  try {
    const store = getStore();
    const r = await store.getById(params.id);
    if (!r) return jsonError(404, "NOT_FOUND", "رزرو پیدا نشد.");
    if (r.kind !== "daypass") return jsonError(409, "INVALID_STATE", "این رزرو از نوع daypass نیست.");

    if (action === "mark_paid") {
      if (r.paymentStatus === "paid") return jsonError(409, "ALREADY_PAID", "پرداخت این رزرو قبلاً ثبت شده است.");
      if (r.paymentStatus === "refunded") return jsonError(409, "INVALID_STATE", "این رزرو بازپرداخت شده است.");
      const done = await recordStaffPayment(r);
      if (!done.ok) {
        return done.code === "REFUND_NEEDED"
          ? jsonError(409, "CONFLICT", "ظرفیت این تاریخ در این فاصله پر شده است؛ پرداخت باید بازگردانده شود.")
          : jsonError(409, "INVALID_STATE", "ثبت پرداخت برای این رزرو ممکن نیست.");
      }
      return json({ reservation: done.reservation });
    }

    const ok = await recordStaffRefund(r.id);
    if (!ok) return jsonError(409, "INVALID_STATE", "برای این رزرو پرداختی ثبت نشده است.");
    return json({ reservation: await store.getById(r.id) });
  } catch (e) {
    return storageFailure(e, "پرداخت");
  }
}
