
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection, NextResponse } from "next/server";
import { getSafeCustomerRedirect } from "@/lib/auth/customer-redirect";
import { hasSupabaseConfig } from "@/lib/supabase/fallback";

export async function GET(request: Request) {
  await connection();

  try {
    const url = new URL(request.url);
    if (!hasSupabaseConfig()) {
      return NextResponse.redirect(
        new URL("/register?error=not_configured", url.origin)
      );
    }

    const code = url.searchParams.get("code");

    if (!code) {
      return NextResponse.redirect(
        new URL("/register?error=missing_code", url.origin)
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
      }
    );

    const { error: authError } =
      await supabase.auth.exchangeCodeForSession(code);

    if (authError) {
      console.error("AUTH CALLBACK ERROR:", authError.message);

      return NextResponse.redirect(
        new URL("/register?error=authentication", url.origin)
      );
    }

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return NextResponse.redirect(
        new URL("/register?error=user_not_found", url.origin)
      );
    }

    const { data: roleData, error: roleError } =
      await supabase
        .from("roles")
        .select("role")
        .eq("user_id", user.id)
        .maybeSingle();

    if (roleError) {
      console.error("ROLE FETCH ERROR:", roleError.message);

      return NextResponse.redirect(
        new URL("/register?error=role_fetch", url.origin)
      );
    }

    const routes: Record<string, string> = {
      customer: "/home",
      user: `/user?id=${encodeURIComponent(user.id)}`,
      admin: "/admin",
    };

    const registrationDestination =
      roleData?.role === "customer"
        ? getSafeCustomerRedirect(
            url.searchParams.get("next"),
            url.origin,
          )
        : null;
    const destination =
      registrationDestination ?? routes[roleData?.role] ?? "/customer";

    return NextResponse.redirect(
      new URL(destination, url.origin)
    );

  } catch (error) {
    console.error("CALLBACK SERVER ERROR:", error);

    return NextResponse.redirect(
      new URL("/register?error=server", request.url)
    );
  }
}
