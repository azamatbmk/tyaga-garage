"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { STAFF_ROLES, workspaceForRole, type DemoPersona } from "@/shared/config";
import { apiRequest, bindApiSession, SESSION_EXPIRED } from "@/shared/api";

const profile = z.object({
  staffId: z.string().min(1),
  name: z.string(),
  initials: z.string(),
  role: z.enum(STAFF_ROLES),
  branchId: z.string().nullable(),
});

type RoleContextValue = {
  ready: boolean;
  persona: DemoPersona | null;
  login: (name: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
};

const RoleContext = createContext<RoleContextValue | null>(null);

function toPersona(body: unknown): DemoPersona {
  const user = profile.parse(body);
  return { ...user, workspace: workspaceForRole(user.role) };
}

export function RoleProvider({ children }: { children: React.ReactNode }) {
  const [persona, setPersona] = useState<DemoPersona | null>(null);
  const [ready, setReady] = useState(false);

  const channel = useRef<BroadcastChannel | null>(null);

  const updateSession = useCallback((next: DemoPersona | null) => {
    bindApiSession(next?.staffId ?? null);
    setPersona(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const expire = () => updateSession(null);
    const messages = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("tyaga:auth") : null;
    channel.current = messages;
    if (messages) messages.onmessage = expire;
    window.addEventListener(SESSION_EXPIRED, expire);
    apiRequest("/api/auth/me")
      .then((user) => {
        if (!cancelled) updateSession(toPersona(user));
      })
      .catch(() => {
        if (!cancelled) expire();
      })
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
      messages?.close();
      channel.current = null;
      window.removeEventListener(SESSION_EXPIRED, expire);
    };
  }, [updateSession]);

  const login = useCallback(async (name: string, password: string) => {
    const user = await apiRequest("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ name, password }),
    });
    updateSession(toPersona(user));
    channel.current?.postMessage("changed");
  }, [updateSession]);

  const logout = useCallback(async () => {
    await apiRequest("/api/auth/logout", { method: "POST" });
    updateSession(null);
    channel.current?.postMessage("changed");
  }, [updateSession]);

  const value = useMemo(
    () => ({ ready, persona, login, logout }),
    [ready, persona, login, logout],
  );

  return <RoleContext.Provider value={value}>{children}</RoleContext.Provider>;
}

export function useSession() {
  const context = useContext(RoleContext);
  if (!context) {
    throw new Error("useSession must be used within RoleProvider");
  }
  return context;
}

export function useRole() {
  const context = useSession();
  if (!context.persona) {
    throw new Error("useRole requires a signed-in employee");
  }
  return { persona: context.persona, logout: context.logout };
}
