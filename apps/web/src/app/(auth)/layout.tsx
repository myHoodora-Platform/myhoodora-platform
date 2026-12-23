import React from "react";
import { MascotLockup } from "@myhoodora/ui/logo";
import { Header } from "@/components/layout/Header";
import { FestiveAuthGreeting, FestiveAuthLights } from "@/features/campaign/festive-auth";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative min-h-screen flex flex-col bg-gradient-to-br from-slate-50 via-slate-100 to-slate-50 text-foreground font-sans">
      <Header />
      <FestiveAuthLights />
      <main className="relative flex-1 flex items-center justify-center px-4 py-12 md:py-16">
        <div className="relative w-full max-w-md bg-white p-8 rounded-2xl shadow-lg border border-border/80">
          <FestiveAuthGreeting />
          <MascotLockup size="sm" className="block mx-auto mb-6" />
          {children}
        </div>
      </main>
    </div>
  );
}
