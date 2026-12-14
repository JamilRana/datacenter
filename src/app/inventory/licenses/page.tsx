// src/app/inventory/licenses/page.tsx
"use client";

import { useRouter } from "next/navigation";
import { ROLES } from "@/lib/roles";
import {
  FileText,
  ChevronLeft,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Search,
  Filter,
  X,
  Download,
  Loader2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { format, differenceInDays } from "date-fns";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useEffect, useMemo, useState } from "react";
import { SoftwareLicense } from "@/types/inventory";
import { fetchLicenseDetails, deleteLicense } from "@/app/actions/license-actions";
import { LicenseModal } from "../components/LicenseModal";
import { DeleteConfirmationModal } from "../components/DeleteConfirmationModal";
import { Card, CardContent } from "@/components/ui/card";
import { exportToCsv } from "@/lib/export-utils";
import { toast } from "sonner";
import { StatCard } from "@/components/analytics/StatCard";
import { RecentActivity } from "@/components/analytics/RecentActivity";
import { fetchLicenseAnalytics } from "@/app/actions/analytics-actions";
import { LicenseAnalytics } from "@/lib/analytics/licenseAnalytics";

type ExpiryStatusFilter = "ALL" | "ACTIVE" | "EXPIRING_SOON" | "EXPIRED" | "PERPETUAL";

function getLicenseStatus(expiryDate?: Date | string | null): Exclude<ExpiryStatusFilter, "ALL"> {
  if (!expiryDate) return "PERPETUAL";
  const days = differenceInDays(new Date(expiryDate), new Date());
  if (days < 0) return "EXPIRED";
  if (days <= 30) return "EXPIRING_SOON";
  return "ACTIVE";
}

export default function LicensesPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const [licenses, setLicenses] = useState<SoftwareLicense[]>([]);
  const [loading, setLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [licenseAnalytics, setLicenseAnalytics] = useState<LicenseAnalytics | null>(null);

  const [searchTerm, setSearchTerm] = useState("");
  const [vendorFilter, setVendorFilter] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState<ExpiryStatusFilter>("ALL");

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

    const getLicenses = async () => {
      try {
        const [res, analytics] = await Promise.all([
          fetchLicenseDetails(1, undefined, undefined, true),
          fetchLicenseAnalytics(),
        ]);
        if (res.licenses) {
          setLicenses(res.licenses as SoftwareLicense[]);
        }
        setLicenseAnalytics(analytics);
      } catch (err) {
        console.error("Failed to fetch licenses:", err);
      } finally {
        setLoading(false);
      }
    };

    getLicenses();
  }, [session, status, router]);

  const vendors = useMemo(() => {
    const set = new Set<string>();
    licenses.forEach((l) => {
      if (l.vendor?.trim()) set.add(l.vendor.trim());
    });
    return Array.from(set).sort();
  }, [licenses]);

  const types = useMemo(() => {
    const set = new Set<string>();
    licenses.forEach((l) => {
      if (l.type?.trim()) set.add(l.type.trim());
    });
    return Array.from(set).sort();
  }, [licenses]);

  const filteredLicenses = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return licenses.filter((lic) => {
      const matchesSearch =
        !q ||
        lic.name?.toLowerCase().includes(q) ||
        lic.vendor?.toLowerCase().includes(q) ||
        lic.type?.toLowerCase().includes(q) ||
        lic.notes?.toLowerCase().includes(q);

      const matchesVendor =
        vendorFilter === "ALL" || (lic.vendor?.trim() || "") === vendorFilter;

      const matchesType =
        typeFilter === "ALL" || (lic.type?.trim() || "") === typeFilter;

      const licStatus = getLicenseStatus(lic.expiryDate);
      const matchesStatus = statusFilter === "ALL" || licStatus === statusFilter;

      return matchesSearch && matchesVendor && matchesType && matchesStatus;
    });
  }, [licenses, searchTerm, vendorFilter, typeFilter, statusFilter]);

  const summary = useMemo(() => {
    let expiringSoon = 0;
    let expired = 0;
    let activeOrPerpetual = 0;
    const expiringList: SoftwareLicense[] = [];

    filteredLicenses.forEach((lic) => {
      const st = getLicenseStatus(lic.expiryDate);
      if (st === "EXPIRING_SOON") {
        expiringSoon++;
        expiringList.push(lic);
      } else if (st === "EXPIRED") {
        expired++;
      } else {
        activeOrPerpetual++;
      }
    });

    return {
      total: filteredLicenses.length,
      expiringSoon,
      expired,
      activeOrPerpetual,
      expiringList,
    };
  }, [filteredLicenses]);

  const hasActiveFilters =
    searchTerm.trim() !== "" ||
    vendorFilter !== "ALL" ||
    typeFilter !== "ALL" ||
    statusFilter !== "ALL";

  const clearFilters = () => {
    setSearchTerm("");
    setVendorFilter("ALL");
    setTypeFilter("ALL");
    setStatusFilter("ALL");
  };

  const canEdit = !!(
    session?.user?.roles?.includes(ROLES.ADMIN) ||
    session?.user?.roles?.includes(ROLES.DCOPS)
  );

  const handleExport = async () => {
    try {
      setIsExporting(true);
      const exportData = filteredLicenses.map((lic) => ({
        Name: lic.name,
        Vendor: lic.vendor,
        Type: lic.type || "",
        Status: getLicenseStatus(lic.expiryDate),
        Expiry_Date: lic.expiryDate
          ? new Date(lic.expiryDate).toLocaleDateString()
          : "Perpetual",
        Maintenance_Expiry: lic.maintenanceExpiry
          ? new Date(lic.maintenanceExpiry).toLocaleDateString()
          : "",
        Notes: lic.notes || "",
      }));
      exportToCsv(
        `software-licenses-${new Date().toISOString().split("T")[0]}.csv`,
        exportData
      );
      toast.success(`Exported ${exportData.length} software licenses successfully.`);
    } catch (err) {
      console.error("Export error:", err);
      toast.error("Failed to export software licenses");
    } finally {
      setIsExporting(false);
    }
  };

  if (status === "loading" || loading) {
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

  return (
    <div className="p-6 md:p-10 max-w-[1440px] mx-auto space-y-6">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-2 text-sm text-slate-600">
        <Link href="/inventory" className="hover:text-indigo-600 flex items-center gap-1">
          <ChevronLeft className="h-4 w-4" />
          Inventory Hub
        </Link>
        <span>/</span>
        <span className="text-slate-900 font-medium">Software Licenses</span>
      </nav>

      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Software Licenses
          </h1>
          <p className="text-slate-600 mt-1">
            Manage OS keys, SSL certificates, and application licenses with expiry tracking.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={isExporting || filteredLicenses.length === 0}
            onClick={handleExport}
            className="gap-2"
          >
            {isExporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            Export ({filteredLicenses.length})
          </Button>
          {canEdit && <LicenseModal mode="create" />}
        </div>
      </div>

      {/* Filter Toolbar */}
      <Card className="border-slate-200 shadow-xs bg-white">
        <CardContent className="p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-center">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
              <Input
                aria-label="Search licenses"
                placeholder="Search name, vendor, type..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9 h-10 bg-slate-50 border-slate-200"
              />
            </div>

            <div className="relative">
              <Filter className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500 pointer-events-none" />
              <select
                aria-label="Filter by vendor"
                value={vendorFilter}
                onChange={(e) => setVendorFilter(e.target.value)}
                className="w-full h-10 pl-9 pr-3 rounded-md border border-slate-200 bg-slate-50 text-sm font-medium text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="ALL">All Vendors</option>
                {vendors.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <select
                aria-label="Filter by license type"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="w-full h-10 px-3 rounded-md border border-slate-200 bg-slate-50 text-sm font-medium text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="ALL">All Types</option>
                {types.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Filter by expiry status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as ExpiryStatusFilter)}
                className="w-full h-10 px-3 rounded-md border border-slate-200 bg-slate-50 text-sm font-medium text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="EXPIRING_SOON">Expiring Soon (≤30d)</option>
                <option value="EXPIRED">Expired</option>
                <option value="PERPETUAL">Perpetual</option>
              </select>
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Clear filters"
                  title="Clear filters"
                  onClick={clearFilters}
                  className="h-10 w-10 shrink-0 text-slate-600 hover:text-slate-900"
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Summary Cards (Live-filtered) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Matching Licenses"
          value={summary.total}
          icon={FileText}
          description={hasActiveFilters ? `Filtered from ${licenses.length} total` : "All software licenses"}
        />
        <StatCard
          title="Active / Perpetual"
          value={summary.activeOrPerpetual}
          icon={CheckCircle2}
          description="Valid & compliant"
        />
        <StatCard
          title="Expiring Soon"
          value={summary.expiringSoon}
          icon={AlertTriangle}
          description="Within 30 days"
        />
        <StatCard
          title="Expired"
          value={summary.expired}
          icon={XCircle}
          description="Needs renewal"
        />
      </div>

      {/* Expiring Licenses Alert (Filtered) */}
      {summary.expiringList.length > 0 && (
        <Card className="border-orange-200 bg-orange-50">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-3">
              <AlertTriangle className="h-5 w-5 text-orange-600" />
              <span className="font-bold text-orange-900">
                Licenses Expiring Soon ({summary.expiringList.length})
              </span>
            </div>
            <div className="space-y-2">
              {summary.expiringList.slice(0, 5).map((lic) => (
                <div key={lic.id} className="flex justify-between items-center text-sm gap-4">
                  <span className="text-orange-900 font-medium truncate">
                    {lic.name} ({lic.vendor})
                  </span>
                  <span className="text-orange-800 font-semibold shrink-0">
                    {lic.expiryDate
                      ? format(new Date(lic.expiryDate), "MMM dd, yyyy")
                      : "N/A"}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* License Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredLicenses.map((lic) => (
          <LicenseCard key={lic.id} license={lic} canEdit={canEdit} />
        ))}
        {filteredLicenses.length === 0 && (
          <div className="md:col-span-2 lg:col-span-3 py-16 text-center bg-white rounded-xl border border-slate-200">
            <FileText className="h-10 w-10 mx-auto mb-3 text-slate-600" />
            <p className="font-bold text-slate-700 text-base">
              {hasActiveFilters ? "No licenses match your current filters" : "No License Data Recorded"}
            </p>
            {hasActiveFilters && (
              <Button variant="outline" size="sm" onClick={clearFilters} className="mt-3">
                Reset Filters
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Recent Activity */}
      {licenseAnalytics?.recentActivity && licenseAnalytics.recentActivity.length > 0 && (
        <RecentActivity
          title="Recent License Activity"
          activities={licenseAnalytics.recentActivity.map((a) => ({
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

function LicenseCard({ license, canEdit }: { license: SoftwareLicense; canEdit: boolean }) {
  const daysToExpiry = license.expiryDate
    ? differenceInDays(new Date(license.expiryDate), new Date())
    : null;

  let statusBadge = null;
  if (daysToExpiry === null) {
    statusBadge = (
      <Badge variant="outline" className="border-slate-300 text-slate-700">
        PERPETUAL
      </Badge>
    );
  } else if (daysToExpiry < 0) {
    statusBadge = <Badge variant="destructive" className="font-bold">EXPIRED</Badge>;
  } else if (daysToExpiry <= 30) {
    statusBadge = (
      <Badge className="bg-orange-600 hover:bg-orange-700 text-white font-bold">
        EXPIRING SOON
      </Badge>
    );
  } else {
    statusBadge = (
      <Badge className="bg-emerald-700 hover:bg-emerald-800 text-white font-bold">
        ACTIVE
      </Badge>
    );
  }

  return (
    <Card className="border-none shadow-sm ring-1 ring-slate-200 hover:ring-indigo-300 transition-all group overflow-hidden bg-white">
      <CardContent className="p-0">
        <div className="p-5 space-y-4">
          <div className="flex justify-between items-start gap-3">
            <div className="space-y-0.5 min-w-0">
              <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest leading-none">
                {license.vendor || "Generic Vendor"}
              </p>
              <h2 className="font-black text-slate-900 leading-tight group-hover:text-indigo-700 transition-colors truncate">
                {license.name}
              </h2>
            </div>
            <div className="flex flex-col items-end gap-2 shrink-0">
              {statusBadge}
              {canEdit && (
                <div className="flex gap-1">
                  <LicenseModal license={license} mode="edit" />
                  <DeleteConfirmationModal
                    title="Delete License"
                    description={`Are you sure you want to delete ${license.name}? All linked asset relationships will be removed.`}
                    onDelete={async () => {
                      await deleteLicense(license.id);
                      window.location.reload();
                    }}
                    trigger={
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete license ${license.name}`}
                        title="Delete License"
                        className="h-8 w-8 text-slate-600 hover:text-red-600 transition-colors"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    }
                  />
                </div>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs font-bold">
              <span className="text-slate-600 uppercase tracking-tighter">Utilization</span>
              <span className="text-slate-800">{license.assets?.length || 0} Links</span>
            </div>
            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-indigo-600 rounded-full"
                style={{
                  width: `${Math.min(100, ((license.assets?.length || 0) / 10) * 100)}%`,
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-0.5">
              <p className="text-[10px] font-bold text-slate-600 uppercase tracking-tighter">
                Expiry Date
              </p>
              <p className="text-xs font-black text-slate-800">
                {license.expiryDate
                  ? format(new Date(license.expiryDate), "MMM dd, yyyy")
                  : "Lifetime"}
              </p>
            </div>
            <div className="space-y-0.5">
              <p className="text-[10px] font-bold text-slate-600 uppercase tracking-tighter">
                License Type
              </p>
              <p className="text-xs font-black text-slate-800">
                {license.type || "Standard"}
              </p>
            </div>
          </div>
        </div>

        <Link
          href={`/inventory/licenses/${license.id}`}
          className="block w-full py-2.5 bg-slate-50 border-t border-slate-100 text-center text-[10px] font-black uppercase tracking-[0.2em] text-slate-600 hover:bg-indigo-600 hover:text-white transition-all"
        >
          View Details
        </Link>
      </CardContent>
    </Card>
  );
}
