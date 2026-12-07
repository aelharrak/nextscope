"use server";

import { prisma } from "@/lib/db";

export async function deleteUser(userId: string) {
  await prisma.user.delete({ where: { id: userId } });
  return { ok: true };
}
