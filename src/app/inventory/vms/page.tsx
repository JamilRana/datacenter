// src/app/inventory/vms/page.tsx
"use client";

import React, { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { BarChart3, ChevronLeft, Download, Loader2, Server, Layers, AlertTriangle, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { getInventoryMetrics, InventoryMetrics } from "@/app/actions/inventory-actions";
import { fetchAllVms, getVmInventorySummary, VmInventorySummary } from "@/app/actions/vm-actions";
import { getUnifiedSystemInventory, UnifiedSystemRow } from "@/app/actions/vm-management-actions";
import { UnifiedSystemInventoryTable } from "@/app/inventory/components/UnifiedSystemInventoryTable";
import { VmListClient } from "@/app/inventory/components/VmListClient";
import { CapacityDashboardClient } from "@/app/inventory/components/CapacityDashboardClient";
import { ManualVmModal } from "@/app/inventory/components/ManualVmModal";
import { AddNamespaceModal } from "@/app/inventory/components/AddNamespaceModal";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SerializedVmInstance } from "@/types/vm";
import { exportToCsv } from "@/lib/export-utils";

type ViewTab = "by-system" | "all-vms" | "capacity";

export default function VmInventoryPage() {
  const { data: session, status } = useSession();
  const [metrics, setMetrics] = useState<InventoryMetrics | null>(null);
  const [summary, setSummary] = useState<VmInventorySummary | null>(null);
  const [systems, setSystems] = useState<UnifiedSystemRow[]>([]);
  const [vms, setVms] = useState<SerializedVmInstance[]>([]);
  const [totalVms, setTotalVms] = useState(0);
  const [loading, setLoading] = useState(true);
  const [vmsLoading, setVmsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  const [isExporting, setIsExporting] = useState(false);

  const queryParams = useSearchParams();
  const page = queryParams.get("page") ? parseInt(queryParams.get("page")!, 10) : 1;
  const pageSize = queryParams.get("pageSize") ? parseInt(queryParams.get("pageSize")!, 10) : 20;
  const statusFilter = queryParams.get("status") || undefined;
  const searchParam = queryParams.get("search") || undefined;
  const resourceParam = queryParams.get("resource");

  const [activeTab, setActiveTab] = useState<ViewTab>(
    resourceParam === "vms" ? "all-vms" : "by-system"
  );
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    if (resourceParam === "vms") {
      setActiveTab("all-vms");
    } else if (resourceParam === "k8s" || resourceParam === "all") {
      setActiveTab("by-system");
    }
  }, [resourceParam]);

  // Fetch system-wide summary, capacity, and unified system tree only on mount / explicit refresh
  useEffect(() => {
    if (status === "loading" || !session?.user?.id) return;

    const fetchOverview = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const [metricsRes, summaryRes, unifiedRes] = await Promise.all([
          getInventoryMetrics(),
          getVmInventorySummary(),
          getUnifiedSystemInventory(),
        ]);
        setMetrics(metricsRes);
        setSummary(summaryRes);
        setSystems(unifiedRes);
      } catch (error) {
        console.error("Failed to fetch VM inventory overview:", error);
        setLoadError(
          error instanceof Error ? error.message : "Failed to load inventory data."
        );
      } finally {
        setLoading(false);
        setIsInitialLoad(false);
      }
    };

    fetchOverview();
  }, [session?.user?.id, status, refreshTick]);

  // Fetch flat VM list independently when pagination/search/filter changes
  useEffect(() => {
    if (status === "loading" || !session?.user?.id) return;

    const fetchFlatVms = async () => {
      setVmsLoading(true);
      try {
        const vmsData = await fetchAllVms(page, pageSize, statusFilter, searchParam);
        setVms(vmsData.vms);
        setTotalVms(vmsData.total);
      } catch (error) {
        console.error("Failed to fetch flat VM list:", error);
        setLoadError((prev) => prev || "Failed to load VM instances.");
      } finally {
        setVmsLoading(false);
      }
    };

    fetchFlatVms();
  }, [session?.user?.id, status, page, pageSize, statusFilter, searchParam, refreshTick]);

  const handleRefresh = () => setRefreshTick((t) => t + 1);

  if (status === "loading" || (loading && isInitialLoad)) {
    return (
      <div className="p-6 md:p-8 max-w-[1440px] mx-auto">
        <div className="animate-pulse space-y-4">
          <div className="h-8 bg-slate-200 rounded w-64"></div>
          <div className="h-12 bg-slate-200 rounded-xl"></div>
          <div className="h-96 bg-slate-200 rounded-xl"></div>
        </div>
      </div>
    );
  }

  if (!session) return null;

  const userRoles = session.user.roles || [];
  const isManagement = userRoles.some((r) =>
    ["ADMIN", "DC_OPS", "APPROVER_L1", "APPROVER_L2", "APPROVER_L3", "APPROVER_L4"].includes(
      r.toUpperCase()
    )
  );
  const canAddManually = userRoles.some((r) =>
    ["ADMIN", "DC_OPS"].includes(r.toUpperCase())
  );

  const handleExport = async () => {
    try {
      setIsExporting(true);
      toast.info("Preparing export for all matching VMs...");
      const fullData = await fetchAllVms(1, 0, statusFilter, searchParam, true);
      const exportData = fullData.vms.map((vm) => ({
        Hostname: vm.hostname || "",
        System: vm.systemName || vm.request?.systemName || "Unassigned",
        IP_Address: vm.ipAddress || "",
        Public_IP: vm.publicIpAddress || "",
        Status: vm.status,
        Owner: vm.owner?.name || "",
        Owner_Email: vm.owner?.email || "",
        vCPU: vm.currentSpec?.vcpu || "",
        RAM_GB: vm.currentSpec?.ramGb || "",
        Storage_GB: vm.currentSpec?.storageGb || "",
        OS: vm.currentSpec?.osName || "",
        OS_Version: vm.currentSpec?.osVersion || "",
        Subdomain: vm.subdomain || "",
        Provisioned_At: vm.provisionedAt
          ? new Date(vm.provisionedAt).toLocaleDateString()
          : "",
      }));
      exportToCsv(
        `vm-instances-${new Date().toISOString().split("T")[0]}.csv`,
        exportData
      );
      toast.success(`Exported ${exportData.length} VMs successfully.`);
    } catch (err) {
      console.error("Export error:", err);
      toast.error("Failed to export VMs");
    } finally {
      setIsExporting(false);
    }
  };

  const activeCount = summary?.activeVms ?? vms.filter((v) => v.status === "ACTIVE").length;
  const suspendedCount = summary?.suspendedVms ?? 0;
  const retiredCount = summary?.retiredVms ?? 0;
  const allocatedCpu = metrics?.allocated.cpu ?? summary?.totalVcpu ?? 0;
  const allocatedRam = metrics?.allocated.ram ?? summary?.totalRamGb ?? 0;

  const cpuRatio =
    metrics && metrics.physical.cpu > 0 ? metrics.allocated.cpu / metrics.physical.cpu : null;
  const ramPct =
    metrics && metrics.physical.ram > 0
      ? Math.round((metrics.allocated.ram / metrics.physical.ram) * 100)
      : null;
  const sanPct =
    metrics && metrics.physical.storage > 0
      ? Math.round((metrics.allocated.storage / metrics.physical.storage) * 100)
      : null;

  return (
    <div className="p-6 md:p-8 max-w-[1440px] mx-auto space-y-4">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-2 text-sm text-slate-600">
        <Link href="/inventory" className="hover:text-indigo-700 flex items-center gap-1">
          <ChevronLeft className="h-4 w-4" />
          Inventory Hub
        </Link>
        <span>/</span>
        <span className="text-slate-900 font-medium">VM Instances</span>
      </nav>

      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-900">
            VM Instances
          </h1>
          <p className="text-sm text-slate-600">
            {!isManagement
              ? "Virtual machines and namespaces provisioned under your ownership."
              : "Unified systems, virtual machines, and Kubernetes namespaces."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={isExporting}
            onClick={handleExport}
            className="gap-2"
          >
            {isExporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            Export
          </Button>
          {canAddManually && (
            <>
              <AddNamespaceModal onCreated={handleRefresh} />
              <ManualVmModal actorId={session.user.id} />
            </>
          )}
        </div>
      </div>

      {/* Compact Single-Line KPI Strip */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 shadow-2xs flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <div className="flex items-baseline gap-1.5">
          <span className="font-black text-slate-900 text-base">{activeCount.toLocaleString()}</span>
          <span className="text-slate-600 font-medium">active</span>
          {(suspendedCount > 0 || retiredCount > 0) && (
            <span className="text-xs text-slate-600">
              ({suspendedCount} susp · {retiredCount} ret)
            </span>
          )}
        </div>
        <span className="text-slate-300 hidden sm:inline">|</span>
        <div className="flex items-baseline gap-1">
          <span className="font-black text-slate-900 text-base">{allocatedCpu.toLocaleString()}</span>
          <span className="text-slate-600 font-medium">vCPU</span>
        </div>
        <span className="text-slate-300 hidden sm:inline">|</span>
        <div className="flex items-baseline gap-1">
          <span className="font-black text-slate-900 text-base">{allocatedRam.toLocaleString()}</span>
          <span className="text-slate-600 font-medium">GB RAM</span>
        </div>
        {cpuRatio !== null && (
          <>
            <span className="text-slate-300 hidden sm:inline">|</span>
            <div className="flex items-baseline gap-1">
              <span className="text-slate-600 font-medium">CPU</span>
              <span className={`font-black text-base ${cpuRatio > 1.5 ? "text-amber-700" : "text-slate-900"}`}>
                {cpuRatio > 1 ? `${cpuRatio.toFixed(1)}:1` : `${Math.round(cpuRatio * 100)}%`}
              </span>
            </div>
          </>
        )}
        {ramPct !== null && (
          <>
            <span className="text-slate-300 hidden sm:inline">|</span>
            <div className="flex items-baseline gap-1">
              <span className="text-slate-600 font-medium">RAM</span>
              <span className="font-black text-slate-900 text-base">{ramPct}%</span>
            </div>
          </>
        )}
        {sanPct !== null && (
          <>
            <span className="text-slate-300 hidden sm:inline">|</span>
            <div className="flex items-baseline gap-1">
              <span className="text-slate-600 font-medium">SAN</span>
              <span className="font-black text-slate-900 text-base">{sanPct}%</span>
            </div>
          </>
        )}
      </div>

      {/* View Switcher: By system | All VMs | Capacity */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab("by-system")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all ${
            activeTab === "by-system"
              ? "bg-slate-900 text-white shadow-xs"
              : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          By system ({systems.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("all-vms")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all ${
            activeTab === "all-vms"
              ? "bg-slate-900 text-white shadow-xs"
              : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
          }`}
        >
          <Server className="h-3.5 w-3.5" />
          All VMs ({totalVms})
        </button>

        {metrics && (
          <button
            type="button"
            onClick={() => setActiveTab("capacity")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all ${
              activeTab === "capacity"
                ? "bg-slate-900 text-white shadow-xs"
                : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            Capacity
          </button>
        )}
      </div>

      {/* Active View */}
      {loadError && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-sm text-red-800">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 text-red-700 shrink-0" />
            <span>{loadError}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            className="gap-1.5 border-red-300 bg-white text-red-800 hover:bg-red-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </Button>
        </div>
      )}

      {!loadError && activeTab === "by-system" && (
        <UnifiedSystemInventoryTable
          systems={systems}
          canManage={canAddManually}
          onRefresh={handleRefresh}
          initialTypeFilter={resourceParam === "k8s" ? "K8S" : "ALL"}
        />
      )}

      {activeTab === "all-vms" && (
        <Card className="border-slate-200 shadow-sm overflow-hidden">
          <CardContent className="p-0">
            <VmListClient
              initialVms={vms}
              canEdit={canAddManually}
              total={totalVms}
              currentPage={page}
              pageSize={pageSize}
              isLoading={vmsLoading}
            />
          </CardContent>
        </Card>
      )}

      {activeTab === "capacity" && metrics && (
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="bg-slate-50 border-b">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-indigo-700" />
              <div>
                <CardTitle className="text-base font-semibold text-slate-900">
                  Resource Capacity Overview
                </CardTitle>
                <CardDescription className="text-slate-600">
                  Physical vs virtual resource utilization (active VMs)
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-6">
            <CapacityDashboardClient metrics={metrics} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
