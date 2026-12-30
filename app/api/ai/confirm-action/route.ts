import { NextResponse } from "next/server";
import { invalidateBusinessAuthCache, requireBusinessOwner } from "@/lib/ai/auth";
import { computeDebtBalance, formatGhs } from "@/lib/ai/analytics";
import { invalidateBusinessAiCache } from "@/lib/ai/business-cache";
import { verifyPendingActionToken } from "@/lib/ai/validation";
import type { BusinessDebtsRow } from "@/types";

export async function POST(request: Request) {
  const auth = await requireBusinessOwner();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Please send a valid confirmation request." },
      { status: 400 },
    );
  }

  const token =
    typeof body === "object" &&
    body !== null &&
    "token" in body &&
    typeof (body as { token: unknown }).token === "string"
      ? (body as { token: string }).token
      : "";

  const verified = verifyPendingActionToken({
    token,
    expectedUserId: auth.context.user.id,
    expectedProjectId: auth.context.project.id,
  });

  if (!verified.ok) {
    return NextResponse.json({ error: verified.error }, { status: 400 });
  }

  const { supabase, user, project } = auth.context;
  const payload = verified.payload;

  try {
    if (payload.actionType === "record_sale") {
      const { data: inserted, error: insertError } = await supabase
        .from("business_ledger")
        .insert({
          project_id: project.id,
          user_id: user.id,
          type: "sale",
          amount: payload.amount,
          description: payload.description || "Sale recorded via BuzAid AI",
          service_mode: payload.serviceMode,
        })
        .select("id, type, amount, description, created_at")
        .single();

      if (insertError) throw insertError;
      invalidateBusinessAiCache(user.id, project.id);

      return NextResponse.json({
        ok: true,
        actionType: payload.actionType,
        recordId: inserted.id,
        message: `Sale of ${formatGhs(payload.amount)} has been saved to your business ledger.`,
      });
    }

    if (payload.actionType === "record_ledger_entry") {
      const typeLabel =
        payload.entryType.charAt(0).toUpperCase() + payload.entryType.slice(1);
      const { data: inserted, error: insertError } = await supabase
        .from("business_ledger")
        .insert({
          project_id: project.id,
          user_id: user.id,
          type: payload.entryType,
          amount: payload.amount,
          description:
            payload.description || `${typeLabel} recorded via BuzAid AI`,
          service_mode: payload.serviceMode,
        })
        .select("id, type, amount, description, created_at")
        .single();

      if (insertError) throw insertError;
      invalidateBusinessAiCache(user.id, project.id);

      return NextResponse.json({
        ok: true,
        actionType: payload.actionType,
        recordId: inserted.id,
        message: `${typeLabel} entry of ${formatGhs(payload.amount)} has been saved to your business ledger.`,
      });
    }

    if (payload.actionType === "record_debt_payment") {
      // Re-read the debt row inside the owner's business to verify current balance.
      const { data: currentDebt, error: fetchError } = await supabase
        .from("business_debts")
        .select("id, full_name, amount, amount_paid, balance, status")
        .eq("id", payload.debtId)
        .eq("project_id", project.id)
        .maybeSingle();

      if (fetchError) throw fetchError;
      if (!currentDebt) {
        return NextResponse.json(
          { error: "That debt record could not be found in your business." },
          { status: 404 },
        );
      }

      const currentBalance = computeDebtBalance(
        currentDebt as Pick<BusinessDebtsRow, "amount" | "amount_paid" | "balance">,
      );
      if (payload.amount > currentBalance) {
        return NextResponse.json(
          {
            error: `The remaining balance changed to ${formatGhs(currentBalance)}. Please ask BuzAid AI again to prepare an updated payment.`,
          },
          { status: 409 },
        );
      }

      const nextPaid =
        Math.round((Number(currentDebt.amount_paid) + payload.amount) * 100) / 100;
      const nextBalance = Math.max(
        0,
        Math.round((currentBalance - payload.amount) * 100) / 100,
      );
      const isFullyPaid = nextBalance === 0;

      // Mirror FinanceCards RecordDebtPaymentDialog business logic cleanly with rollback safety.
      const { data: incomeRow, error: incomeError } = await supabase
        .from("business_ledger")
        .insert({
          project_id: project.id,
          user_id: user.id,
          type: "income",
          amount: payload.amount,
          description: `Debt payment from ${currentDebt.full_name}${
            payload.paymentMethod ? ` (${payload.paymentMethod})` : ""
          }`,
          service_mode: null,
        })
        .select("id")
        .single();

      if (incomeError) throw incomeError;

      const { data: paymentRow, error: paymentError } = await supabase
        .from("debt_payments")
        .insert({
          debt_id: currentDebt.id,
          amount: payload.amount,
          payment_method: payload.paymentMethod,
          note: payload.note,
        })
        .select("id")
        .single();

      if (paymentError) {
        await supabase
          .from("business_ledger")
          .delete()
          .eq("id", incomeRow.id)
          .eq("project_id", project.id);
        throw paymentError;
      }

      const nowIso = new Date().toISOString();
      const { error: updateError } = await supabase
        .from("business_debts")
        .update({
          amount_paid: nextPaid,
          status: isFullyPaid ? "paid" : "partially_paid",
          paid_at: isFullyPaid ? nowIso : null,
          updated_at: nowIso,
        })
        .eq("id", currentDebt.id)
        .eq("project_id", project.id);

      if (updateError) {
        await supabase.from("debt_payments").delete().eq("id", paymentRow.id);
        await supabase
          .from("business_ledger")
          .delete()
          .eq("id", incomeRow.id)
          .eq("project_id", project.id);
        throw updateError;
      }

      invalidateBusinessAiCache(user.id, project.id);

      return NextResponse.json({
        ok: true,
        actionType: payload.actionType,
        recordId: paymentRow.id,
        newBalance: nextBalance,
        message: isFullyPaid
          ? `Payment of ${formatGhs(payload.amount)} recorded for ${currentDebt.full_name}. This debt is now fully paid.`
          : `Payment of ${formatGhs(payload.amount)} recorded for ${currentDebt.full_name}. Remaining balance: ${formatGhs(nextBalance)}.`,
      });
    }

    if (payload.actionType === "send_customer_reply") {
      // Strictly verify the owner belongs to this conversation in their own business
      const { data: membership, error: membershipError } = await supabase
        .from("conversation_members")
        .select("user_id, project_id")
        .eq("conversation_id", payload.conversationId)
        .eq("project_id", project.id)
        .eq("user_id", user.id)
        .maybeSingle();

      if (membershipError) throw membershipError;
      if (!membership) {
        return NextResponse.json(
          { error: "You do not have access to this customer conversation." },
          { status: 403 },
        );
      }

      const { data: insertedMessage, error: insertError } = await supabase
        .from("messages")
        .insert({
          conversation_id: payload.conversationId,
          sender_id: user.id,
          content: payload.replyText,
          is_read: false,
          user_deleted: false,
          link_deleted: false,
        })
        .select("id, created_at")
        .single();

      if (insertError) throw insertError;

      return NextResponse.json({
        ok: true,
        actionType: payload.actionType,
        recordId: insertedMessage.id,
        conversationId: payload.conversationId,
        message: `Reply sent to ${payload.customerName}.`,
      });
    }

    if (payload.actionType === "update_business_profile") {
      const allowedUpdates: Record<string, unknown> = {};
      const allowedKeys = [
        "business_name",
        "category",
        "description",
        "country",
        "city",
        "town",
        "village",
        "suburb",
        "working_hours",
      ] as const;

      for (const key of allowedKeys) {
        if (key in payload.updates && payload.updates[key] !== undefined) {
          allowedUpdates[key] = payload.updates[key];
        }
      }

      if (Object.keys(allowedUpdates).length === 0) {
        return NextResponse.json(
          { error: "No valid business profile fields were provided to update." },
          { status: 400 },
        );
      }

      const { error: updateError } = await supabase
        .from("project")
        .update({
          ...allowedUpdates,
          updated_at: new Date().toISOString(),
        })
        .eq("id", project.id)
        .eq("user_id", user.id);

      if (updateError) throw updateError;

      invalidateBusinessAiCache(user.id, project.id);
      invalidateBusinessAuthCache(user.id);

      return NextResponse.json({
        ok: true,
        actionType: payload.actionType,
        recordId: project.id,
        message: "Your business profile has been updated.",
      });
    }

    return NextResponse.json(
      { error: "This action type is not supported." },
      { status: 400 },
    );
  } catch (error) {
    console.error("[BuzaidAI] Confirm action failed:", error);
    return NextResponse.json(
      {
        error:
          "We couldn't save that change to your records right now. Please try again or use the Sales page directly.",
      },
      { status: 500 },
    );
  }
}
