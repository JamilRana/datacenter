"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

export default function K8sNamespacesRedirectPage() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("resource", "k8s");
    router.replace(`/inventory/vms?${params.toString()}`);
  }, [router, searchParams]);

  return null;
}
