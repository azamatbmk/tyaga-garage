"use client";

import { GarageProvider } from "@/entities/garage";
import { RoleProvider, useSession } from "@/entities/session";
import { ToastProvider } from "@/shared/ui";

function SessionGarage({ children }: { children: React.ReactNode }) {
  const { persona } = useSession();
  return (
    <ToastProvider key={persona?.staffId ?? "anonymous"}>
      {persona ? <GarageProvider>{children}</GarageProvider> : children}
    </ToastProvider>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <RoleProvider>
      <SessionGarage>{children}</SessionGarage>
    </RoleProvider>
  );
}
