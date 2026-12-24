import { createServerClient } from "@supabase/ssr";
import type { EmailOtpType } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { connection, NextResponse } from "next/server";
import { getSafeCustomerRedirect } from "@/lib/auth/customer-redirect";
import { hasSupabaseConfig } from "@/lib/supabase/fallback";

const VALID_EMAIL_OTP_TYPES = new Set<EmailOtpType>([
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
]);

function getRequestOrigin(request: Request): string {
  const url = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (forwardedHost) {
    const protocol = forwardedProto === "http" ? "http" : "https";
    return `${protocol}://${forwardedHost}`;
  }
  return url.origin;
}

export async function GET(request: Request) {
  await connection();

  const url = new URL(request.url);
  const origin = getRequestOrigin(request);

  try {
    if (!hasSupabaseConfig()) {
      return NextResponse.redirect(
        new URL("/register?error=not_configured", origin),
      );
    }

    const code = url.searchParams.get("code");
    const tokenHash = url.searchParams.get("token_hash");
    const typeParam = url.searchParams.get("type") as EmailOtpType | null;
    const providerError =
      url.searchParams.get("error_description") || url.searchParams.get("error");

    if (providerError) {
      console.error("AUTH CALLBACK PROVIDER ERROR:", providerError);
      return NextResponse.redirect(
        new URL(
          `/register?error=authentication&message=${encodeURIComponent(providerError)}`,
          origin,
        ),
      );
    }

    if (!code && (!tokenHash || !typeParam)) {
      return NextResponse.redirect(
        new URL("/register?error=missing_code", origin),
      );
    }

    const cookieStore = await cookies();

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options);
            });
          },
        },
      },
    );

    if (code) {
      const { error: authError } =
        await supabase.auth.exchangeCodeForSession(code);
      if (authError) {
        console.error("AUTH CALLBACK EXCHANGE ERROR:", authError.message);
        return NextResponse.redirect(
          new URL("/register?error=authentication", origin),
        );
      }
    } else if (tokenHash && typeParam) {
      if (!VALID_EMAIL_OTP_TYPES.has(typeParam)) {
        return NextResponse.redirect(
          new URL("/register?error=invalid_link", origin),
        );
      }
      const { error: verifyError } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: typeParam,
      });
      if (verifyError) {
        console.error("AUTH CALLBACK VERIFY OTP ERROR:", verifyError.message);
        return NextResponse.redirect(
          new URL("/register?error=link_expired", origin),
        );
      }
      if (typeParam === "recovery") {
        return NextResponse.redirect(new URL("/forget", origin));
      }
    }

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return NextResponse.redirect(
        new URL("/register?error=user_not_found", origin),
      );
    }

    const { data: roleData, error: roleError } = await supabase
      .from("roles")
      .select("role")
      .eq("user_id", user.id)
      .maybeSingle();

    if (roleError) {
      console.error("ROLE FETCH ERROR:", roleError.message);
      return NextResponse.redirect(
        new URL("/register?error=role_fetch", origin),
      );
    }

    const role = roleData?.role ?? "customer";
    const routes: Record<string, string> = {
      customer: "/home",
      user: `/user?id=${encodeURIComponent(user.id)}`,
      admin: "/admin",
    };

    const registrationDestination =
      role === "customer"
        ? getSafeCustomerRedirect(url.searchParams.get("next"), origin)
        : null;
    const destination = registrationDestination ?? routes[role] ?? "/home";

    return NextResponse.redirect(new URL(destination, origin));
  } catch (error) {
    console.error("CALLBACK SERVER ERROR:", error);
    return NextResponse.redirect(new URL("/register?error=server", origin));
  }
}
