import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function POST(request: Request) {
  const body = await request.json();
  await prisma.user.create({ data: { email: body.email } });
  return NextResponse.json({ ok: true });
}
