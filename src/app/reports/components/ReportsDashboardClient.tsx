// src/app/reports/components/ReportsDashboardClient.tsx
"use client";

import { useState, useEffect, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger
} from "@/components/ui/tabs";
import {
  Users,
  HardDrive,
  Activity,
  ListChecks,
  AlertCircle,
  ShieldAlert,
  BarChart4,
  Box,
  Server,
  FileCheck,
  ArrowUpRight,
  TrendingUp,
  RefreshCw,
  Calendar,
  Key,
  FolderKanban
} from "lucide-react";
import { UserAllocationTable } from "./tables/UserAllocationTable";
import { VmInventoryTable } from "./tables/VmInventoryTable";
import { CapacityTable } from "./tables/CapacityTable";
import { RequestsTable } from "./tables/RequestsTable";
import { RenewalsTable } from "./tables/RenewalsTable";
import { AuditTrailTable } from "./tables/AuditTrailTable";
import { UserVmModal } from "./UserVmModal";
import { VpnHorizonTable } from "./tables/VpnHorizonTable";
import { K8sNamespaceTable } from "@/app/reports/components/tables/K8sNamespaceTable";
import { LicenseReportTable } from "./tables/LicenseReportTable";
import { SystemWiseReportTable } from "./tables/SystemWiseReportTable";
import { HardwareReportTable } from "./tables/HardwareReportTable";
import { Badge } from "@/components/ui/badge";
import { format } from "date-fns";
import { formatDateRangeUnambiguous } from "@/lib/format-utils";
import { toast } from "sonner";

interface ReportsDashboardClientProps {
  user: {
    name?: string | null;
    email?: string | null;
    image?: string | null;
    id?: string | null;
    roles?: string[];
  };
  permissions: {
    canViewAllocation: boolean;
    canViewInventory: boolean;
    canViewCapacity: boolean;
    canViewRequests: boolean;
    canViewRenewals: boolean;
    canViewAudit: boolean;
    canViewLicenses?: boolean;
  };
}

const analyticsReports = [
  {
    href: "/reports/users",
    label: "User Resource Report",
    shortLabel: "User Resources",
    icon: Users,
    badge: "Resource Ownership",
    description: "Inspect systems, VMs, namespaces & vCPU per user with drilldown export"
  },
  {
    href: "/reports/vm",
    label: "VM Lifecycle Report",
    shortLabel: "VM Analytics",
    icon: Server,
    badge: "Trends & Status",
    description: "Provisioning trends, status distributions and system breakdowns"
  },
  {
    href: "/reports/approvals",
    label: "Approval SLA Report",
    shortLabel: "Approval SLA",
    icon: FileCheck,
    badge: "Workflow SLA",
    description: "Approval duration metrics, multi-level turnaround times and bottlenecks"
  },
  {
    href: "/reports/hardware",
    label: "Hardware & Hosts Report",
    shortLabel: "Hardware Hosts",
    icon: HardDrive,
    badge: "Cluster Compute",
    description: "Cluster hosts, physical core allocation and datacenter footprints"
  },
];

export function ReportsDashboardClient({ user, permissions }: ReportsDashboardClientProps) {
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");

  const tabs = [
    { id: "systems", label: "By system", icon: FolderKanban, show: true },
    { id: "allocation", label: "By user", icon: Users, show: permissions.canViewAllocation },
    { id: "inventory", label: "All VMs", icon: HardDrive, show: permissions.canViewInventory },
    { id: "k8snamespaces", label: "K8s Namespaces", icon: Box, show: true },
    { id: "capacity", label: "Capacity", icon: Activity, show: permissions.canViewCapacity },
    { id: "hardware", label: "Hardware", icon: Server, show: permissions.canViewCapacity },
    { id: "requests", label: "Requests", icon: ListChecks, show: permissions.canViewRequests },
    { id: "vpnhorizon", label: "VPN & Horizon", icon: ShieldAlert, show: true },
    { id: "licenses", label: "Licenses", icon: Key, show: permissions.canViewLicenses ?? true },
    { id: "renewals", label: "Renewals", icon: AlertCircle, show: permissions.canViewRenewals },
    { id: "audit", label: "Audit Trail", icon: ShieldAlert, show: permissions.canViewAudit },
  ].filter(tab => tab.show);

  const initialTab = tabParam && tabs.some(t => t.id === tabParam) ? tabParam : "systems";
  const [activeTab, setActiveTab] = useState(initialTab);
  const [modalUserId, setModalUserId] = useState<string | null>(null);
  const [modalUserName, setModalUserName] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  // 30D is rolling, ending today
  const [dateRange, setDateRange] = useState<{ from: Date; to: Date }>(() => {
    const to = new Date();
    const from = new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
    return { from, to };
  });
  const [datePreset, setDatePreset] = useState("30D");
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const [refreshKey, setRefreshKey] = useState<number>(0);

  // Compute scope label based on user's authorized role
  const userScope = useMemo(() => {
    const roles = user?.roles || [];
    const isAdmin = roles.some(r => ["ADMIN", "DCOPS"].includes(r.toUpperCase()));
    const isApprover = roles.some(r => r.toUpperCase().startsWith("APPROVER"));
    if (isAdmin) return "Datacenter-wide (all tenants)";
    if (isApprover) return "Within your review scope";
    return "Your allocated tenant resources";
  }, [user]);

  useEffect(() => {
    if (tabParam && tabs.some(t => t.id === tabParam)) {
      setActiveTab(tabParam);
    }
  }, [tabParam]);

  const handleTabChange = (val: string) => {
    setActiveTab(val);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", val);
      window.history.replaceState({}, "", url.toString());
    }
  };

  const handleDatePreset = (preset: string) => {
    const now = new Date();
    let from: Date;

    switch (preset) {
      case "Today": {
        const today = new Date(now);
        today.setHours(0, 0, 0, 0);
        from = today;
        break;
      }
      case "7D":
        from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case "30D":
        // 30D is rolling, ending today
        from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        break;
      case "6M":
        from = new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000);
        break;
      default:
        from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    }

    setDatePreset(preset);
    setDateRange({ from, to: now });
  };

  const handleRefresh = () => {
    setLastUpdated(new Date());
    setRefreshKey(prev => prev + 1);
    toast.info("Refreshed reporting data");
  };

  const handleUserClick = (id: string, name: string) => {
    setModalUserId(id);
    setModalUserName(name);
    setIsModalOpen(true);
  };

  return (
    <div className="space-y-4">
      {/* Clean Header matching /inventory/vms */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-900">
              Reports
            </h1>
            <Badge variant="outline" className="border-slate-300 bg-white text-slate-700 text-[11px] font-bold uppercase">
              {user?.roles?.[0] || "User"} Scope
            </Badge>
          </div>
          <p className="text-sm text-slate-600 mt-0.5" title={userScope}>
            {userScope} · {format(new Date(), "MMM dd, yyyy")}
          </p>
        </div>

        {/* Compact Date Preset & Range Controls */}
        <div className="flex flex-wrap items-center gap-2 p-1 bg-white border border-slate-200 rounded-xl w-full xl:w-auto">
          <div className="flex items-center gap-1.5 px-2 py-1 text-xs font-semibold text-slate-700">
            <Calendar size={13} className="text-slate-600" />
            <span>{formatDateRangeUnambiguous(dateRange.from, dateRange.to)}</span>
          </div>

          <div className="flex bg-slate-100 rounded-lg p-0.5">
            {['Today', '7D', '30D', '6M'].map((period) => (
              <button
                key={period}
                onClick={() => handleDatePreset(period)}
                aria-pressed={datePreset === period}
                className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${datePreset === period ? 'bg-slate-900 text-white shadow-2xs' : 'text-slate-700 hover:text-slate-900'}`}
              >
                {period}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg border border-slate-200 bg-slate-50">
            <input
              type="date"
              aria-label="Start date"
              className="text-xs bg-transparent border-none focus:outline-none focus-visible:ring-1 focus-visible:ring-indigo-500 text-slate-700 font-medium rounded"
              value={format(dateRange.from, "yyyy-MM-dd")}
              onChange={(e) => {
                setDatePreset("Custom");
                setDateRange({
                  from: new Date(e.target.value),
                  to: dateRange.to
                });
              }}
            />
            <span className="text-xs text-slate-600 font-semibold">to</span>
            <input
              type="date"
              aria-label="End date"
              className="text-xs bg-transparent border-none focus:outline-none focus-visible:ring-1 focus-visible:ring-indigo-500 text-slate-700 font-medium rounded"
              value={format(dateRange.to, "yyyy-MM-dd")}
              onChange={(e) => {
                setDatePreset("Custom");
                setDateRange({
                  from: dateRange.from,
                  to: new Date(e.target.value)
                });
              }}
            />
          </div>

          <button
            onClick={handleRefresh}
            aria-label="Refresh active report"
            title={`Updated ${format(lastUpdated, "HH:mm:ss")} — click to refresh`}
            className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {/* Main Content Area matching /inventory/vms pill bar */}
      <Tabs value={activeTab} className="w-full" onValueChange={handleTabChange}>
        <TabsList className="h-auto p-0 bg-transparent border-b border-slate-200 pb-2 gap-1.5 w-full justify-start flex-wrap rounded-none" role="tablist">
          {tabs.map(tab => (
            <TabsTrigger
              key={tab.id}
              value={tab.id}
              role="tab"
              aria-selected={activeTab === tab.id}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 data-[state=active]:bg-slate-900 data-[state=active]:text-white data-[state=active]:border-slate-900 transition-all whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <tab.icon size={14} />
              <span>{tab.label}</span>
            </TabsTrigger>
          ))}
        </TabsList>

        <div className="mt-4">
          <TabsContent value="allocation" className="m-0 focus-visible:outline-none">
            <UserAllocationTable
              onUserClick={handleUserClick}
              dateRange={dateRange}
              refreshKey={refreshKey}
              userScope={userScope}
            />
          </TabsContent>

          <TabsContent value="inventory" className="m-0 focus-visible:outline-none">
            <VmInventoryTable
              dateRange={dateRange}
              refreshKey={refreshKey}
            />
          </TabsContent>

          <TabsContent value="k8snamespaces" className="m-0 focus-visible:outline-none">
            <K8sNamespaceTable
              dateRange={dateRange}
              refreshKey={refreshKey}
            />
          </TabsContent>

          <TabsContent value="systems" className="m-0 focus-visible:outline-none">
            <SystemWiseReportTable
              dateRange={dateRange}
              refreshKey={refreshKey}
            />
          </TabsContent>

          <TabsContent value="capacity" className="m-0 focus-visible:outline-none">
            <CapacityTable
              dateRange={dateRange}
              refreshKey={refreshKey}
            />
          </TabsContent>

          <TabsContent value="hardware" className="m-0 focus-visible:outline-none">
            <HardwareReportTable
              dateRange={dateRange}
              refreshKey={refreshKey}
            />
          </TabsContent>

          <TabsContent value="requests" className="m-0 focus-visible:outline-none">
            <RequestsTable
              dateRange={dateRange}
              refreshKey={refreshKey}
            />
          </TabsContent>

          <TabsContent value="vpnhorizon" className="m-0 focus-visible:outline-none">
            <VpnHorizonTable
              dateRange={dateRange}
              refreshKey={refreshKey}
            />
          </TabsContent>

          <TabsContent value="licenses" className="m-0 focus-visible:outline-none">
            <LicenseReportTable
              dateRange={dateRange}
              refreshKey={refreshKey}
            />
          </TabsContent>

          <TabsContent value="renewals" className="m-0 focus-visible:outline-none">
            <RenewalsTable
              dateRange={dateRange}
            />
          </TabsContent>

          <TabsContent value="audit" className="m-0 focus-visible:outline-none">
            <AuditTrailTable
              dateRange={dateRange}
            />
          </TabsContent>
        </div>
      </Tabs>

      {/* Shared Modals */}
      <UserVmModal
        userId={modalUserId}
        userName={modalUserName}
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
      />
    </div>
  );
}