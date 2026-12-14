// src/app/inventory/assets/page.tsx
"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { ROLES } from "@/lib/roles";
import { AssetListClient } from "../components/AssetListClient";
import { PhysicalAsset } from "@/types/inventory";
import { fetchAllAssets } from "@/app/actions/asset-actions";
import { AssetModal } from "../components/AssetModal";
import { ChevronLeft, Server, MapPin, Cpu, HardDrive, Download, Loader2 } from "lucide-react";
import Link from "next/link";
import { exportToCsv } from "@/lib/export-utils";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { StatCard } from "@/components/analytics/StatCard";
import { RecentActivity } from "@/components/analytics/RecentActivity";
import { fetchHardwareAnalytics } from "@/app/actions/analytics-actions";
import { HardwareAnalytics } from "@/lib/analytics/hardwareAnalytics";

export default function AssetsPage() {
  const { data: session, status } = useSession();
  const router = useRouter();

  const [assets, setAssets] = useState<PhysicalAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [hardwareAnalytics, setHardwareAnalytics] = useState<HardwareAnalytics | null>(null);

  const [searchTerm, setSearchTerm] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [clusterFilter, setClusterFilter] = useState("all");

  useEffect(() => {
    if (status === "loading") return;
    if (!session) {
      router.push("/auth");
      return;
    }

    const userRoles = session.user.roles || [];
    const isAdminOrDcops = userRoles.some((r) =>
      ["ADMIN", "DC_OPS"].includes(r.toUpperCase())
    );

    if (userRoles.includes(ROLES.REQUESTER) && !isAdminOrDcops) {
      router.push("/inventory/vms");
      return;
    }

    const fetchAssets = async () => {
      setLoading(true);
      try {
        const [res, analytics] = await Promise.all([
          fetchAllAssets(1, 0, true),
          fetchHardwareAnalytics(),
        ]);
        setAssets(res.assets as PhysicalAsset[]);
        setHardwareAnalytics(analytics);
      } catch (error) {
        console.error("Failed to fetch assets:", error);
      } finally {
        setLoading(false);
        setIsInitialLoad(false);
      }
    };
    fetchAssets();
  }, [session, status, router]);

  const filteredAssets = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return assets.filter((asset) => {
      const matchesSearch =
        !q ||
        asset.name?.toLowerCase().includes(q) ||
        asset.vendor?.toLowerCase().includes(q) ||
        asset.model?.toLowerCase().includes(q) ||
        asset.serial?.toLowerCase().includes(q) ||
        asset.location?.toLowerCase().includes(q);

      const matchesType = typeFilter === "all" || asset.type === typeFilter;
      const matchesCluster =
        clusterFilter === "all" ||
        (clusterFilter === "none" ? !asset.clusterId : asset.clusterId === clusterFilter);

      return matchesSearch && matchesType && matchesCluster;
    });
  }, [assets, searchTerm, typeFilter, clusterFilter]);

  const summary = useMemo(() => {
    let totalCores = 0;
    let totalRam = 0;
    const locations = new Set<string>();

    filteredAssets.forEach((a) => {
      if (a.cpuCores) totalCores += Number(a.cpuCores) || 0;
      if (a.ramGb) totalRam += Number(a.ramGb) || 0;
      if (a.location?.trim()) locations.add(a.location.trim());
    });

    return {
      total: filteredAssets.length,
      totalCores,
      totalRam,
      locationsCount: locations.size,
    };
  }, [filteredAssets]);

  const hasActiveFilters =
    searchTerm.trim() !== "" || typeFilter !== "all" || clusterFilter !== "all";

  if (status === "loading" || (loading && isInitialLoad)) {
    return (
      <div className="p-6 md:p-10 max-w-[1440px] mx-auto">
        <div className="animate-pulse space-y-6">
          <div className="h-8 bg-slate-200 rounded w-64"></div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="h-24 bg-slate-200 rounded-xl"></div>
            <div className="h-24 bg-slate-200 rounded-xl"></div>
            <div className="h-24 bg-slate-200 rounded-xl"></div>
            <div className="h-24 bg-slate-200 rounded-xl"></div>
          </div>
          <div className="h-96 bg-slate-200 rounded-xl"></div>
        </div>
      </div>
    );
  }

  if (!session) return null;

  const canEdit =
    session.user.roles.includes(ROLES.ADMIN) || session.user.roles.includes(ROLES.DCOPS);

  const handleExport = async () => {
    try {
      setIsExporting(true);
      const exportData = filteredAssets.map((asset) => ({
        Name: asset.name,
        Type: asset.type,
        Provider: asset.vendor || "",
        Model: asset.model || "",
        Serial: asset.serial || "",
        Location: asset.location || "",
        CPU_Cores: asset.cpuCores || "",
        RAM_GB: asset.ramGb || "",
        Storage_GB: asset.storageGb || "",
        Warranty_Expiry: asset.warrantyExpiry
          ? new Date(asset.warrantyExpiry).toLocaleDateString()
          : "",
      }));
      exportToCsv(
        `hardware-assets-${new Date().toISOString().split("T")[0]}.csv`,
        exportData
      );
      toast.success(`Exported ${exportData.length} hardware assets successfully.`);
    } catch (err) {
      console.error("Export error:", err);
      toast.error("Failed to export hardware assets");
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="p-6 md:p-10 max-w-[1440px] mx-auto space-y-6">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-2 text-sm text-slate-600">
        <Link href="/inventory" className="hover:text-indigo-600 flex items-center gap-1">
          <ChevronLeft className="h-4 w-4" />
          Inventory Hub
        </Link>
        <span>/</span>
        <span className="text-slate-900 font-medium">Hardware Assets</span>
      </nav>

      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Hardware Assets
          </h1>
          <p className="text-slate-600 mt-1">
            Physical infrastructure: servers, racks, networking equipment, and storage devices.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={isExporting || filteredAssets.length === 0}
            onClick={handleExport}
            className="gap-2"
          >
            {isExporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            Export ({filteredAssets.length})
          </Button>
          {canEdit && <AssetModal mode="create" />}
        </div>
      </div>

      {/* Live-Filtered Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Matching Assets"
          value={summary.total}
          icon={Server}
          description={hasActiveFilters ? `Filtered from ${assets.length} total` : "All hardware assets"}
        />
        <StatCard
          title="CPU Cores"
          value={summary.totalCores}
          icon={Cpu}
          description="Across matching assets"
        />
        <StatCard
          title="Total Memory"
          value={`${summary.totalRam} GB`}
          icon={HardDrive}
          description="Physical RAM capacity"
        />
        <StatCard
          title="Locations"
          value={summary.locationsCount}
          icon={MapPin}
          description="Unique rack/site locations"
        />
      </div>

      {/* Filter + Table */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <AssetListClient
          initialAssets={assets}
          canEdit={canEdit}
          total={filteredAssets.length}
          isLoading={loading}
          searchTerm={searchTerm}
          onSearchTermChange={setSearchTerm}
          typeFilter={typeFilter}
          onTypeFilterChange={setTypeFilter}
          clusterFilter={clusterFilter}
          onClusterFilterChange={setClusterFilter}
        />
      </div>

      {/* Recent Activity */}
      {hardwareAnalytics?.recentActivity && hardwareAnalytics.recentActivity.length > 0 && (
        <RecentActivity
          title="Recent Hardware Activity"
          activities={hardwareAnalytics.recentActivity.map((a) => ({
            id: a.id,
            action: a.action,
            entityType: a.entityType,
            entityId: a.entityId,
            actorName: a.actorName,
            details: a.details,
            createdAt: a.createdAt,
          }))}
        />
      )}
    </div>
  );
}
