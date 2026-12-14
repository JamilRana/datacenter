// src/app/admin/layout.tsx
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/authOptions";
import { redirect } from "next/navigation";
import { ROLES } from "@/lib/roles";
import { AdminNav } from "./components/AdminNav";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getServerSession(authOptions);

  if (!session || !session.user.roles.includes(ROLES.ADMIN)) {
    redirect("/unauthorized");
  }

  return (
    <div className="min-h-screen bg-slate-50/20">
      <AdminNav />
      <main className="p-4 lg:p-8">
        <div className="max-w-[1440px] mx-auto h-full">
          {children}
        </div>
      </main>
    </div>
  );
}
