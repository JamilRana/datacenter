// src/app/my-vms/page.tsx
"use client";

import { useSession } from "next-auth/react";
import { useEffect, useState } from "react";
import { getUserVms, getUserVmStats, getSystemSummary, getUnifiedSystemInventory, type VmFilters, type UserVmStats, type UserVmData, type SystemSummary, type UnifiedSystemRow } from "@/app/actions/vm-management-actions";
import { UnifiedSystemInventoryTable } from "@/app/inventory/components/UnifiedSystemInventoryTable";
import { getUserK8sNamespaces } from "@/app/actions/k8s-actions";
import { K8sDashboard } from "./components/K8sDashboard";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Server,
  Terminal,
  Globe,
  Search,
  Loader2,
  HardDrive,
  Cpu,
  Layers,
  CheckCircle2,
  AlertCircle,
  Activity,
  History,
  ChevronRight,
  ExternalLink
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Pagination } from "@/components/Pagination";

const STORAGE_KEY = "vm_dashboard_state";

function getStoredState() {
  if (typeof window === "undefined") return { page: 1, filters: { environment: "ALL", systemName: "", search: "" } };
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    if (stored) return JSON.parse(stored);
  } catch { }
  return { page: 1, filters: { environment: "ALL", systemName: "", search: "" } };
}

function saveState(page: number, filters: VmFilters) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ page, filters }));
  } catch { }
}

export default function DashboardVmsPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const queryParams = useSearchParams();
  const [resourceFilter, setResourceFilter] = useState<"by-system" | "all" | "vms" | "k8s">("by-system");

  const [listLoading, setListLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [filters, setFilters] = useState<VmFilters>({ environment: "ALL", systemName: "", search: "", status: "ALL" });
  const [isInitialized, setIsInitialized] = useState(false);
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [stats, setStats] = useState<UserVmStats>({
    totalActive: 0,
    production: 0,
    development: 0,
    staging: 0,
    withPublicIp: 0
  });
  const [unifiedSystems, setUnifiedSystems] = useState<UnifiedSystemRow[]>([]);
  const [systemSummary, setSystemSummary] = useState<SystemSummary[]>([]);
  const [k8sNamespaces, setK8sNamespaces] = useState<any[]>([]);
  const [k8sLoading, setK8sLoading] = useState(false);
  const [vmsData, setVmsData] = useState<{
    vms: UserVmData[];
    total: number;
    totalPages: number;
  } | null>(null);

  const PAGE_SIZE = 10;

  // Initialize from sessionStorage or query param
  useEffect(() => {
    if (isInitialized) return;
    const stored = getStoredState();
    const statusQuery = queryParams.get("status") || undefined;
    setCurrentPage(stored.page);
    setFilters({
      ...stored.filters,
      status: statusQuery || stored.filters.status || "ALL"
    });
    setIsInitialized(true);
  }, [isInitialized, queryParams]);

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(filters.search || "");
      setCurrentPage(1);
    }, 500);
    return () => clearTimeout(timer);
  }, [filters.search]);

  const fetchStats = async () => {
    setK8sLoading(true);
    try {
      const [statsData, systems, k8sRes, unifiedRes] = await Promise.all([
        getUserVmStats(),
        getSystemSummary(),
        getUserK8sNamespaces(),
        getUnifiedSystemInventory(),
      ]);
      setStats(statsData);
      setSystemSummary(systems);
      setUnifiedSystems(unifiedRes);
      if (k8sRes.success && k8sRes.namespaces) {
        setK8sNamespaces(k8sRes.namespaces);
      }
    } catch (err) {
      console.error("Failed to fetch stats", err);
    } finally {
      setK8sLoading(false);
    }
  };

  useEffect(() => {
    if (status === "loading" || !session || !isInitialized) return;
    fetchStats();
  }, [status, session, isInitialized]);

  useEffect(() => {
    if (status === "loading" || !session || !isInitialized) return;

    const fetchVms = async () => {
      setListLoading(true);
      try {
        const filterParams: VmFilters = {};
        if (filters.environment && filters.environment !== "ALL") {
          filterParams.environment = filters.environment;
        }
        if (filters.status && filters.status !== "ALL") {
          filterParams.status = filters.status;
        }
        if (filters.systemName) {
          filterParams.systemName = filters.systemName;
        }
        if (debouncedSearch) {
          filterParams.search = debouncedSearch;
        }

        const data = await getUserVms(filterParams, currentPage, PAGE_SIZE);
        setVmsData(data);
      } catch (err) {
        console.error("Failed to fetch VMs", err);
      } finally {
        setListLoading(false);
      }
    };

    fetchVms();
  }, [status, session, currentPage, filters.environment, filters.status, filters.systemName, debouncedSearch, isInitialized]);

  useEffect(() => {
    if (!isInitialized) return;
    saveState(currentPage, filters);
  }, [currentPage, filters, isInitialized]);

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleFilterChange = (key: string, value: string) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setCurrentPage(1);
  };

  // Compute K8s totals
  let k8sTotalNodes = 0;
  let k8sTotalCpu = 0;
  let k8sTotalRam = 0;

  for (const ns of k8sNamespaces) {
    for (const cluster of ns.clusters || []) {
      for (const group of cluster.nodeGroups || []) {
        k8sTotalNodes += group.nodes?.length || group.nodeCount || 0;
        k8sTotalCpu += (group.vcpu || 0) * (group.nodes?.length || group.nodeCount || 0);
        k8sTotalRam += (group.ramGb || 0) * (group.nodes?.length || group.nodeCount || 0);
      }
    }
  }

  // Redirect if unauthenticated or session lost user
  useEffect(() => {
    if (status === "unauthenticated" || (status === "authenticated" && !session?.user)) {
      router.replace("/auth?error=SessionExpired");
    }
  }, [status, session, router]);

  // Combined grand totals
  const grandTotalNodes = stats.totalActive + k8sTotalNodes;
  const grandTotalCpu = (stats.totalCpu || 0) + k8sTotalCpu;
  const grandTotalRam = (stats.totalRam || 0) + k8sTotalRam;
  const grandTotalStorage = (stats.totalStorage || 0);

  // Filter K8s namespaces using shared page filters
  const filteredK8sNamespaces = k8sNamespaces.filter((ns) => {
    if (filters.systemName && filters.systemName !== "ALL") {
      const nsSystem = (ns.systemName || "Standalone / Unassigned").toLowerCase();
      if (nsSystem !== filters.systemName.toLowerCase()) return false;
    }
    if (filters.environment && filters.environment !== "ALL") {
      if ((ns.environment || "").toUpperCase() !== filters.environment.toUpperCase()) return false;
    }
    if (debouncedSearch) {
      const q = debouncedSearch.toLowerCase();
      const matchesName = (ns.name || "").toLowerCase().includes(q);
      const matchesSystem = (ns.systemName || "").toLowerCase().includes(q);
      const matchesCluster = (ns.clusters || []).some((c: any) =>
        (c.name || "").toLowerCase().includes(q)
      );
      const matchesSubdomain = (ns.subdomains || []).some((s: any) =>
        (s.subdomain || "").toLowerCase().includes(q)
      );
      if (!matchesName && !matchesSystem && !matchesCluster && !matchesSubdomain) return false;
    }
    return true;
  });

  if (status === "loading") {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-10 w-10 animate-spin text-indigo-600" />
      </div>
    );
  }

  if (!session?.user) {
    return null;
  }

  return (
    <div className="p-6 md:p-8 max-w-[1440px] mx-auto space-y-5">
      {/* Breadcrumbs */}
      <div className="flex items-center text-sm text-slate-600">
        <Link href="/" className="hover:text-slate-900">Home</Link>
        <ChevronRight className="h-4 w-4 mx-2" />
        <span className="text-slate-900 font-medium">My VMs</span>
      </div>

      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">My Virtual Machines</h1>
        </div>
        <div className="flex gap-3">
          <Button variant="outline" size="sm" asChild>
            <Link href="/requests">
              <History className="h-4 w-4 mr-2" /> Request History
            </Link>
          </Button>
          <Button size="sm" asChild className="bg-indigo-600 hover:bg-indigo-700">
            <Link href="/requests/new">
              <Plus className="h-4 w-4 mr-2" /> New VM
            </Link>
          </Button>
        </div>
      </div>

      {/* Compact Consolidated Resource Strip */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 shadow-2xs flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <div className="flex items-baseline gap-1.5">
          <span className="font-black text-slate-900 text-base">{grandTotalNodes}</span>
          <span className="text-slate-600 font-medium">deployments</span>
          <span className="text-xs text-slate-600">
            ({stats.totalActive} VMs · {k8sTotalNodes} K8s nodes)
          </span>
        </div>
        <span className="text-slate-300 hidden sm:inline">|</span>
        <div className="flex items-baseline gap-1">
          <span className="font-black text-slate-900 text-base">{grandTotalCpu}</span>
          <span className="text-slate-600 font-medium">vCPU</span>
          <span className="text-xs text-slate-600">({stats.totalCpu || 0} VM · {k8sTotalCpu} K8s)</span>
        </div>
        <span className="text-slate-300 hidden sm:inline">|</span>
        <div className="flex items-baseline gap-1">
          <span className="font-black text-slate-900 text-base">{grandTotalRam}</span>
          <span className="text-slate-600 font-medium">GB RAM</span>
        </div>
        <span className="text-slate-300 hidden sm:inline">|</span>
        <div className="flex items-baseline gap-1">
          <span className="font-black text-slate-900 text-base">{stats.totalStorage || 0}</span>
          <span className="text-slate-600 font-medium">GB SSD</span>
        </div>
      </div>

      {/* Quick Resource Filter Pills & Shared Filters */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2 w-full">
            <button
              type="button"
              onClick={() => setResourceFilter("by-system")}
              className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-all ${
                resourceFilter === "by-system"
                  ? "bg-slate-900 text-white shadow-xs"
                  : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
              }`}
            >
              By system ({unifiedSystems.length})
            </button>
            <button
              type="button"
              onClick={() => setResourceFilter("all")}
              className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-all ${
                resourceFilter === "all"
                  ? "bg-slate-900 text-white shadow-xs"
                  : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
              }`}
            >
              All Resources ({(vmsData?.total ?? stats.totalActive) + filteredK8sNamespaces.length})
            </button>
            <button
              type="button"
              onClick={() => setResourceFilter("vms")}
              className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-all ${
                resourceFilter === "vms"
                  ? "bg-slate-900 text-white shadow-xs"
                  : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
              }`}
            >
              Virtual Machines ({vmsData?.total ?? stats.totalActive})
            </button>
            <button
              type="button"
              onClick={() => setResourceFilter("k8s")}
              className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-all ${
                resourceFilter === "k8s"
                  ? "bg-slate-900 text-white shadow-xs"
                  : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
              }`}
            >
              Kubernetes Namespaces ({filteredK8sNamespaces.length})
            </button>
          </div>
        </div>

        {resourceFilter === "by-system" && (
          <UnifiedSystemInventoryTable
            systems={unifiedSystems}
            onRefresh={fetchStats}
            vmDetailBasePath="/my-vms"
          />
        )}

        {resourceFilter !== "by-system" && (
        <div className="flex flex-col md:flex-row gap-4 items-end">
          <div className="flex-1 w-full space-y-4">
            <div className="flex flex-col md:flex-row gap-4">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <Input
                  placeholder="Search by hostname, namespace, IP or specs..."
                  className="pl-10 bg-white border-slate-200"
                  value={filters.search}
                  onChange={(e) => handleFilterChange("search", e.target.value)}
                />
              </div>
              <div className="w-full md:w-48">
                <Select
                  value={filters.environment}
                  onValueChange={(v) => handleFilterChange("environment", v)}
                >
                  <SelectTrigger aria-label="Filter by environment" className="bg-white border-slate-200">
                    <SelectValue placeholder="Environment" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Environments</SelectItem>
                    <SelectItem value="PRODUCTION">Production</SelectItem>
                    <SelectItem value="STAGING">Staging</SelectItem>
                    <SelectItem value="DEVELOPMENT">Development</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="w-full md:w-48">
                <Select
                  value={filters.status}
                  onValueChange={(v) => handleFilterChange("status", v)}
                >
                  <SelectTrigger aria-label="Filter by VM status" className="bg-white border-slate-200">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Statuses</SelectItem>
                    <SelectItem value="ACTIVE">Active (Running)</SelectItem>
                    <SelectItem value="SUSPENDED">Suspended (Stopped)</SelectItem>
                    <SelectItem value="RETIRED">Retired</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="w-full md:w-72">
                <Select
                  value={filters.systemName}
                  onValueChange={(v) => handleFilterChange("systemName", v)}
                >
                  <SelectTrigger aria-label="Filter by system" className="bg-white border-slate-200">
                    <SelectValue placeholder="System/Project" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Systems</SelectItem>
                    {systemSummary.map((sys) => (
                      <SelectItem
                        key={sys.systemName}
                        value={sys.systemName}
                      >
                        {sys.systemName} ({sys.totalVms} VM, {sys.totalNamespaces} K8s)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
        </div>
        )}
      </div>

      {(resourceFilter === "all" || resourceFilter === "vms") && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Server className="h-5 w-5 text-indigo-600" />
              Virtual Machines
            </h2>
          </div>
          {/* VM List Table */}
          <Card className="border-none shadow-sm overflow-hidden">
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 border-b border-slate-100">
                    <tr>
                      <th className="px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Server Info</th>
                      <th className="px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Resources</th>
                      <th className="px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Environment</th>
                      <th className="px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Status</th>
                      <th className="px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {listLoading && !vmsData ? (
                      Array.from({ length: 5 }).map((_, i) => (
                        <tr key={i}>
                          <td colSpan={5} className="px-6 py-8">
                            <div className="h-10 bg-slate-50 animate-pulse rounded" />
                          </td>
                        </tr>
                      ))
                    ) : !vmsData || vmsData.vms.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-6 py-20 text-center">
                          <div className="flex flex-col items-center">
                            <div className="p-4 bg-slate-50 rounded-full mb-4">
                              <AlertCircle className="h-8 w-8 text-slate-400" />
                            </div>
                            <h3 className="text-lg font-medium text-slate-900">No servers found</h3>
                            <p className="text-slate-500 max-w-xs mx-auto mt-1">
                              We couldn&apos;t find any provisioned VMs matching your criteria.
                            </p>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      vmsData.vms.map((vm) => (
                        <tr key={vm.id} className="hover:bg-slate-50/50 transition-colors">
                          <td className="px-6 py-4">
                            <div className="flex flex-col">
                              <span className="font-bold text-slate-900 group-hover:text-indigo-600 transition-colors flex items-center gap-2">
                                {vm.hostname}
                                {vm.subdomain && (
                                  <Badge variant="outline" className="text-[10px] py-0 px-1 font-normal text-slate-400 border-slate-200">
                                    {vm.subdomain.endsWith(".dghs.gov.bd") ? vm.subdomain : `${vm.subdomain}.dghs.gov.bd`}
                                  </Badge>
                                )}
                              </span>
                              <span className="text-sm text-slate-600 flex flex-wrap items-center gap-2 mt-0.5 font-mono text-xs">
                                <span className="inline-flex items-center gap-1">
                                  <Layers className="h-3 w-3" /> {vm.ipAddress ? `Priv: ${vm.ipAddress}` : "No assigned IP"}
                                </span>
                                {vm.publicIpAddress && (
                                  <span className="text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded text-[11px] font-semibold">
                                    Pub: {vm.publicIpAddress}
                                  </span>
                                )}
                              </span>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex flex-wrap gap-2">
                              <Badge variant="secondary" className="bg-slate-100 text-slate-700 hover:bg-slate-200 border-none font-medium text-[11px] gap-1 px-2">
                                <Cpu className="h-3 w-3" /> {vm.vcpu} vCPU
                              </Badge>
                              <Badge variant="secondary" className="bg-slate-100 text-slate-700 hover:bg-slate-200 border-none font-medium text-[11px] gap-1 px-2">
                                <HardDrive className="h-3 w-3" /> {vm.ramGb}GB RAM
                              </Badge>
                              <Badge variant="secondary" className="bg-slate-100 text-slate-700 hover:bg-slate-200 border-none font-medium text-[11px] gap-1 px-2">
                                <HardDrive className="h-3 w-3" /> {vm.storageGb}GB Disk
                              </Badge>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <Badge className={`
                          ${vm.environment === 'PRODUCTION' ? 'bg-emerald-100 text-emerald-700' :
                                vm.environment === 'STAGING' ? 'bg-blue-100 text-blue-700' :
                                  'bg-amber-100 text-amber-700'} 
                          border-none text-[11px] font-bold uppercase tracking-wider px-2
                        `}>
                              {vm.environment}
                            </Badge>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2">
                              <div className={`h-2 w-2 rounded-full ${vm.status === 'ACTIVE' ? 'bg-green-500' : 'bg-slate-300'} shadow-[0_0_8px_rgba(34,197,94,0.4)]`} />
                              <span className="text-sm font-medium text-slate-700 capitalize">{vm.status.toLowerCase()}</span>
                            </div>
                          </td>
                          <td className="px-6 py-4 text-right">
                            <div className="flex justify-end gap-2">
                              <Button variant="ghost" size="sm" asChild className="text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 font-semibold px-3">
                                <Link href={`/my-vms/${vm.id}`}>Details</Link>
                              </Button>
                              {vm.ipAddress && (
                                <Button variant="ghost" size="icon" title="Open Subdomain" asChild className="h-8 w-8 text-slate-600 hover:text-indigo-600">
                                  <a
                                    aria-label={`Open subdomain for ${vm.hostname}`}
                                    href={vm.subdomain ? `https://${vm.subdomain.endsWith(".dghs.gov.bd") ? vm.subdomain : `${vm.subdomain}.dghs.gov.bd`}` : '#'}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    <ExternalLink className="h-4 w-4" />
                                  </a>
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* Pagination */}
          {vmsData && vmsData.totalPages > 1 && (
            <div className="mt-8 flex justify-center">
              <Pagination
                currentPage={currentPage}
                totalPages={vmsData.totalPages}
                onPageChange={handlePageChange}
              />
            </div>
          )}
        </div>
      )}

      {(resourceFilter === "all" || resourceFilter === "k8s") && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Layers className="h-5 w-5 text-indigo-600" />
              Kubernetes Namespaces
            </h2>
          </div>
          <K8sDashboard
            namespaces={filteredK8sNamespaces}
            loading={k8sLoading}
            onRefresh={fetchStats}
          />
        </div>
      )}
    </div>
  );
}

// Subcomponents / local Types if needed
function Plus({ className }: { className?: string }) {
  return (
    <svg className={className} xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
  );
}
