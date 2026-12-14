"use client";

import { useEffect, useRef } from "react";
import { useSession, signOut } from "next-auth/react";

// 10 minutes of inactivity
const IDLE_TIMEOUT_MS = 10 * 60 * 1000;

export function IdleTimer() {
  const { data: session } = useSession();
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const isSigningOutRef = useRef(false);

  useEffect(() => {
    // Only run idle tracking when user is logged in
    if (!session?.user) {
      isSigningOutRef.current = false;
      return;
    }

    lastActivityRef.current = Date.now();

    const handleTimeout = () => {
      if (isSigningOutRef.current) return;
      isSigningOutRef.current = true;
      signOut({ callbackUrl: "/auth?error=SessionExpired" });
    };

    const checkAndResetTimer = () => {
      if (Date.now() - lastActivityRef.current >= IDLE_TIMEOUT_MS) {
        handleTimeout();
        return;
      }
      lastActivityRef.current = Date.now();
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(handleTimeout, IDLE_TIMEOUT_MS);
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible" && Date.now() - lastActivityRef.current >= IDLE_TIMEOUT_MS) {
        handleTimeout();
      }
    };

    const activityEvents = [
      "mousedown",
      "mousemove",
      "keydown",
      "scroll",
      "touchstart",
      "click",
    ];

    activityEvents.forEach((event) => {
      window.addEventListener(event, checkAndResetTimer, { passive: true });
    });
    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);

    // Start timer on mount
    timerRef.current = setTimeout(handleTimeout, IDLE_TIMEOUT_MS);

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      activityEvents.forEach((event) => {
        window.removeEventListener(event, checkAndResetTimer);
      });
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, [session]);

  return null;
}
