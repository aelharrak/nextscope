import { cookies } from "next/headers";

export function getSession() {
  const cookieStore = cookies();
  return cookieStore.get("session")?.value;
}
