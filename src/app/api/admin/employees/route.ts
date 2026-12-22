import { authorizeAdmin, invalidateProfileCache } from "@/lib/supabase/admin";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const auth = await authorizeAdmin(request);
  if (!auth) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const { data, error } = await auth.client
    .from("profiles")
    .select("id, full_name, email, role, created_at")
    .order("full_name");

  if (error) return Response.json({ error: "Unable to load employees." }, { status: 500 });
  return Response.json({ employees: data });
}

export async function POST(request: Request) {
  const auth = await authorizeAdmin(request);
  if (!auth) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null) as {
    fullName?: string;
    email?: string;
    password?: string;
    role?: "employee" | "admin" | "delivery" | "screen";
  } | null;
  const fullName = body?.fullName?.trim();
  const email = body?.email?.trim().toLowerCase();
  const password = body?.password ?? "";
  const role =
    body?.role === "delivery" || body?.role === "admin" || body?.role === "screen"
      ? body.role
      : "employee";

  if (!fullName || fullName.length < 2 || !email || !email.includes("@") || password.length < 8) {
    return Response.json({ error: "Invalid employee details." }, { status: 400 });
  }

  const { data, error } = await auth.client.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });

  if (error || !data.user) {
    return Response.json({ error: error?.message ?? "Unable to create employee." }, { status: 400 });
  }

  const { data: profile, error: profileError } = await auth.client
    .from("profiles")
    .update({ full_name: fullName, email, role })
    .eq("id", data.user.id)
    .select("id, full_name, email, role, created_at")
    .single();

  if (profileError) {
    await auth.client.auth.admin.deleteUser(data.user.id);
    return Response.json({ error: "Unable to create the employee profile." }, { status: 500 });
  }

  return Response.json({ employee: profile }, { status: 201 });
}

export async function PATCH(request: Request) {
  const auth = await authorizeAdmin(request);
  if (!auth) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null) as {
    id?: string;
    fullName?: string;
    role?: "employee" | "admin" | "delivery" | "screen";
    password?: string;
  } | null;
  if (!body?.id) return Response.json({ error: "Employee ID is required." }, { status: 400 });
  const fullName = body.fullName?.trim();
  if (body.fullName !== undefined && (!fullName || fullName.length < 2 || fullName.length > 80)) {
    return Response.json({ error: "Full name must have between 2 and 80 characters." }, { status: 400 });
  }
  if (
    body.role !== undefined
    && body.role !== "employee"
    && body.role !== "admin"
    && body.role !== "delivery"
    && body.role !== "screen"
  ) {
    return Response.json({ error: "Invalid employee role." }, { status: 400 });
  }
  if (body.id === auth.user.id && body.role && body.role !== "admin") {
    return Response.json({ error: "You cannot remove your own administrator access." }, { status: 400 });
  }
  if (body.password && body.password.length < 8) {
    return Response.json({ error: "Password must have at least 8 characters." }, { status: 400 });
  }

  if (body.password || fullName) {
    const { error } = await auth.client.auth.admin.updateUserById(body.id, {
      ...(body.password ? { password: body.password } : {}),
      ...(fullName ? { user_metadata: { full_name: fullName } } : {}),
    });
    if (error) return Response.json({ error: error.message }, { status: 400 });
  }

  const profileUpdate = {
    ...(fullName ? { full_name: fullName } : {}),
    ...(body.role ? { role: body.role } : {}),
  };
  if (Object.keys(profileUpdate).length > 0) {
    const { error } = await auth.client.from("profiles").update(profileUpdate).eq("id", body.id);
    if (error) return Response.json({ error: "Unable to update employee." }, { status: 500 });
  }

  invalidateProfileCache(body.id);
  return Response.json({ success: true });
}

export async function DELETE(request: Request) {
  const auth = await authorizeAdmin(request);
  if (!auth) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return Response.json({ error: "Employee ID is required." }, { status: 400 });
  if (id === auth.user.id) return Response.json({ error: "You cannot delete your own account." }, { status: 400 });

  const { error } = await auth.client.auth.admin.deleteUser(id);
  if (error) return Response.json({ error: error.message }, { status: 400 });
  invalidateProfileCache(id);
  return Response.json({ success: true });
  
}
