import { Suspense } from "react";
import { cookies } from "next/headers";
import { ADMIN_COOKIE_NAME, verifyToken } from "../../../lib/auth";
import NotificationCenter from "./NotificationCenter";

export const metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const token = (await cookies()).get(ADMIN_COOKIE_NAME)?.value;
  const user = token ? verifyToken(token) : null;
  return (
    <Suspense fallback={<p role="status" style={{ padding: 24 }}>Loading notifications…</p>}>
      <NotificationCenter currentUserId={Number(user?.sub) || null} isOwner={String(user?.role || user?.accountRole).toLowerCase() === "owner"} />
    </Suspense>
  );
}
