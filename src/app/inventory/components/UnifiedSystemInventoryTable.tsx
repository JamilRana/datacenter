"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ChevronDown,
  ChevronRight,
  Search,
  Server,
  Layers,
  AlertTriangle,
  ShieldAlert,
  ExternalLink,
  X,
  FolderPlus,
  Settings2,
  Cpu,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/Pagination";
import { StatusBadge } from "@/components/StatusBadge";
import { ManageSystemModal } from "./ManageSystemModal";
import { EditNamespaceModal } from "./EditNamespaceModal";
import { EditNodeModal } from "./EditNodeModal";
import { AddNodeGroupModal } from "./AddNodeGroupModal";
import type { UnifiedSystemRow } from "@/app/actions/vm-management-actions";

export type ResourceTypeFilter = "ALL" | "VM" | "K8S";

export function UnifiedSystemInventoryTable({
  systems,
  canManage = false,
  onRefresh,
  initialTypeFilter = "ALL",
  vmDetailBasePath = "/inventory/vms",
}: {
  systems: UnifiedSystemRow[];
  canManage?: boolean;
  onRefresh?: () => void;
  initialTypeFilter?: ResourceTypeFilter;
  vmDetailBasePath?: string;
}) {
  const [searchTerm, setSearchTerm] = useState("");
  const [typeFilter, setTypeFilter] = useState<ResourceTypeFilter>(initialTypeFilter);
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const [currentPage, setCurrentPage] = useState(1);
  const [manageModalOpen, setManageModalOpen] = useState(false);
  const [manageSystemName, setManageSystemName] = useState<string | null>(null);
  const pageSize = 25;

  useEffect(() => {
    setTypeFilter(initialTypeFilter);
    setCurrentPage(1);
  }, [initialTypeFilter]);

  const q = searchTerm.trim().toLowerCase();

  const filteredSystems = useMemo(() => {
    return systems
      .map((sys) => {
        const systemMatches =
          !q ||
          sys.systemName.toLowerCase().includes(q) ||
          sys.owners.some(
            (o) =>
              o.name.toLowerCase().includes(q) ||
              o.email.toLowerCase().includes(q)
          );

        const matchingVms =
          typeFilter === "K8S"
            ? []
            : sys.vms.filter((vm) => {
                if (!q || systemMatches) return true;
                return (
                  vm.hostname.toLowerCase().includes(q) ||
                  (vm.ipAddress || "").toLowerCase().includes(q) ||
                  (vm.publicIpAddress || "").toLowerCase().includes(q) ||
                  (vm.subdomain || "").toLowerCase().includes(q) ||
                  (vm.ownerName || "").toLowerCase().includes(q) ||
                  (vm.ownerEmail || "").toLowerCase().includes(q)
                );
              });

        const matchingNamespaces =
          typeFilter === "VM"
            ? []
            : sys.namespaces.filter((ns) => {
                if (!q || systemMatches) return true;
                return (
                  ns.name.toLowerCase().includes(q) ||
                  (ns.supervisorIp || "").toLowerCase().includes(q) ||
                  (ns.subdomains || []).some((s) => s.toLowerCase().includes(q)) ||
                  (ns.ownerName || "").toLowerCase().includes(q) ||
                  (ns.nodes || []).some(
                    (n) =>
                      n.name.toLowerCase().includes(q) ||
                      (n.ipAddress || "").toLowerCase().includes(q) ||
                      (n.externalIp || "").toLowerCase().includes(q) ||
                      (n.subdomain || "").toLowerCase().includes(q)
                  )
                );
              });

        if (typeFilter === "VM" && matchingVms.length === 0) return null;
        if (typeFilter === "K8S" && matchingNamespaces.length === 0) return null;

        const hasChildMatch =
          Boolean(q) &&
          !systemMatches &&
          (matchingVms.length > 0 || matchingNamespaces.length > 0);

        if (q && !systemMatches && !hasChildMatch) return null;

        const visibleVcpu =
          matchingVms.reduce((sum, v) => sum + (v.status === "ACTIVE" ? v.vcpu : 0), 0) +
          matchingNamespaces.reduce((sum, n) => sum + n.vcpu, 0);
        const visibleRamGb =
          matchingVms.reduce((sum, v) => sum + (v.status === "ACTIVE" ? v.ramGb : 0), 0) +
          matchingNamespaces.reduce((sum, n) => sum + n.ramGb, 0);
        const visibleStorageGb =
          matchingVms.reduce((sum, v) => sum + (v.status === "ACTIVE" ? v.storageGb : 0), 0) +
          matchingNamespaces.reduce((sum, n) => sum + n.storageGb, 0);

        return {
          ...sys,
          visibleVms: matchingVms,
          visibleNamespaces: matchingNamespaces,
          visibleVcpu,
          visibleRamGb,
          visibleStorageGb,
          autoExpand: hasChildMatch,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [systems, q, typeFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredSystems.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedSystems = filteredSystems.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize
  );

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
      {/* Search, Type Filter & System Management Bar */}
      <div className="p-4 bg-slate-50/70 border-b border-slate-200 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-xl">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
          <Input
            aria-label="Search system, owner, hostname, IP, or subdomain"
            placeholder="Search system, owner, hostname, IP, subdomain..."
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setCurrentPage(1);
            }}
            className="pl-9 pr-8 h-10 bg-white border-slate-200 text-sm"
          />
          {searchTerm && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setSearchTerm("");
                setCurrentPage(1);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <div className="inline-flex items-center rounded-lg bg-slate-200/70 p-0.5 text-xs font-semibold">
            <span className="px-2 text-slate-600">Type:</span>
            {(["ALL", "VM", "K8S"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setTypeFilter(t);
                  setCurrentPage(1);
                }}
                className={`px-2.5 py-1 rounded-md transition-all ${
                  typeFilter === t
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {t === "ALL" ? "All" : t === "VM" ? "VM" : "K8s"}
              </button>
            ))}
          </div>

          <span className="text-xs font-medium text-slate-600 whitespace-nowrap">
            {filteredSystems.length} {filteredSystems.length === 1 ? "system" : "systems"}
          </span>

          {canManage && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setManageSystemName(null);
                setManageModalOpen(true);
              }}
              className="gap-1.5 h-9 text-xs font-bold border-slate-300 bg-white hover:bg-slate-50"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              Group System
            </Button>
          )}
        </div>
      </div>

      {/* System Rows */}
      <div className="divide-y divide-slate-100">
        {paginatedSystems.map((sys) => {
          const isOpen = sys.autoExpand || expandedKeys.has(sys.key);
          const primaryOwner = sys.owners[0]?.name || "—";
          const extraOwners = sys.owners.length > 1 ? ` +${sys.owners.length - 1}` : "";
          const resourceParts: string[] = [];
          if (sys.visibleVms.length > 0) {
            resourceParts.push(
              `${sys.visibleVms.length} ${sys.visibleVms.length === 1 ? "VM" : "VMs"}`
            );
          }
          if (sys.visibleNamespaces.length > 0) {
            const nsNodes = sys.visibleNamespaces.reduce((s, n) => s + n.nodeCount, 0);
            resourceParts.push(
              `${sys.visibleNamespaces.length} ns${nsNodes > 0 ? `, ${nsNodes} nodes` : ""}`
            );
          }

          const hasDuplicateIp =
            sys.visibleVms.some((v) => v.isDuplicateIp) ||
            sys.visibleNamespaces.some((ns) => ns.nodes.some((n) => n.isDuplicateIp));
          const hasLegacyPublic = sys.visibleVms.some((v) => v.isLegacyPublicIp);

          return (
            <div key={sys.key} className="bg-white">
              <div className="px-4 py-3 flex flex-wrap md:flex-nowrap items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors">
                <button
                  type="button"
                  onClick={() => toggleExpand(sys.key)}
                  aria-expanded={isOpen}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded"
                >
                  {isOpen ? (
                    <ChevronDown className="h-4 w-4 text-slate-600 shrink-0" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-slate-600 shrink-0" />
                  )}
                  <span
                    className={`font-bold text-sm truncate ${
                      sys.isUnassigned ? "text-slate-600 italic" : "text-slate-900"
                    }`}
                  >
                    {sys.systemName}
                  </span>
                  {hasDuplicateIp && (
                    <Badge
                      variant="outline"
                      className="text-xs border-amber-300 bg-amber-50 text-amber-800 gap-1 shrink-0"
                    >
                      <AlertTriangle className="h-3 w-3" /> Dup IP
                    </Badge>
                  )}
                  {hasLegacyPublic && (
                    <Badge
                      variant="outline"
                      className="text-xs border-red-300 bg-red-50 text-red-800 gap-1 shrink-0"
                    >
                      <ShieldAlert className="h-3 w-3" /> Legacy Public IP
                    </Badge>
                  )}
                </button>

                <div className="flex items-center gap-4 md:gap-5 text-xs text-slate-600 flex-wrap md:flex-nowrap shrink-0">
                  <span
                    className="w-40 truncate hidden sm:inline-block"
                    title={sys.owners.map((o) => o.name).join(", ")}
                  >
                    {primaryOwner}
                    {extraOwners && (
                      <span className="ml-1 font-semibold text-slate-700">{extraOwners}</span>
                    )}
                  </span>
                  <span className="w-28 font-semibold text-slate-700">
                    {resourceParts.join(" · ") || "0 resources"}
                  </span>
                  <span className="w-20 text-right font-mono font-semibold text-slate-800">
                    {sys.visibleVcpu} vCPU
                  </span>
                  <span className="w-20 text-right font-mono font-semibold text-slate-800">
                    {sys.visibleRamGb} GB
                  </span>
                  <span className="w-24 text-right font-mono font-semibold text-slate-800">
                    {sys.visibleStorageGb} GB Disk
                  </span>
                  {canManage && !sys.isUnassigned && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Manage system ${sys.systemName}`}
                      title={`Manage system ${sys.systemName}`}
                      onClick={() => {
                        setManageSystemName(sys.systemName);
                        setManageModalOpen(true);
                      }}
                      className="h-8 w-8 text-slate-600 hover:text-indigo-700"
                    >
                      <Settings2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>

              {isOpen && (
                <div className="bg-slate-50/70 border-t border-slate-100 px-4 sm:px-10 py-3">
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead>
                        <tr className="text-xs font-bold uppercase tracking-wider text-slate-600 border-b border-slate-200/80">
                          <th className="py-2 pr-3 w-20">Kind</th>
                          <th className="py-2 pr-3">Hostname / Namespace / Node</th>
                          <th className="py-2 pr-3">Private IP</th>
                          <th className="py-2 pr-3">Public IP</th>
                          <th className="py-2 pr-3">Subdomain</th>
                          <th className="py-2 pr-3">Environment</th>
                          <th className="py-2 pr-3 text-right">Spec</th>
                          <th className="py-2 pl-3 text-right">Status / Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/60">
                        {sys.visibleVms.map((vm) => (
                          <tr key={vm.id} className="hover:bg-white/80">
                            <td className="py-2 pr-3">
                              <Badge
                                variant="outline"
                                className="text-xs font-bold border-blue-200 bg-blue-50 text-blue-800 gap-1"
                              >
                                <Server className="h-3 w-3" /> VM
                              </Badge>
                            </td>
                            <td className="py-2 pr-3 font-semibold text-slate-900">
                              <Link
                                href={`${vmDetailBasePath}/${vm.id}`}
                                className="hover:text-indigo-700 inline-flex items-center gap-1"
                              >
                                <span>{vm.hostname}</span>
                                <ExternalLink className="h-3 w-3 text-slate-600" />
                              </Link>
                              {vm.osName && (
                                <span className="ml-2 text-xs font-normal text-slate-600">
                                  ({vm.osName})
                                </span>
                              )}
                            </td>
                            <td className="py-2 pr-3 font-mono text-slate-700">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span>{vm.ipAddress || "—"}</span>
                                {vm.isDuplicateIp && (
                                  <Badge
                                    variant="outline"
                                    className="text-xs border-amber-300 bg-amber-50 text-amber-800"
                                  >
                                    Duplicate IP
                                  </Badge>
                                )}
                                {vm.isLegacyPublicIp && (
                                  <Badge
                                    variant="outline"
                                    className="text-xs border-red-300 bg-red-50 text-red-800"
                                  >
                                    Win2008 Public IP
                                  </Badge>
                                )}
                              </div>
                            </td>
                            <td className="py-2 pr-3 font-mono text-slate-700">
                              {vm.publicIpAddress || "—"}
                            </td>
                            <td className="py-2 pr-3 text-slate-700">
                              {vm.subdomain ? (
                                <div className="flex flex-wrap gap-1">
                                  {vm.subdomain.split(",").map((sub) => {
                                    const s = sub.trim();
                                    if (!s) return null;
                                    const full = s.includes(".") ? s : `${s}.dghs.gov.bd`;
                                    return (
                                      <a
                                        key={s}
                                        href={`https://${full}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-indigo-700 hover:underline font-mono text-xs inline-flex items-center gap-0.5"
                                      >
                                        <span>{s}</span>
                                        <ExternalLink className="h-2.5 w-2.5" />
                                      </a>
                                    );
                                  })}
                                </div>
                              ) : (
                                "—"
                              )}
                            </td>
                            <td className="py-2 pr-3 text-slate-700">
                              {vm.environment || "—"}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono text-slate-700 whitespace-nowrap">
                              {vm.vcpu}c / {vm.ramGb}G / {vm.storageGb}G
                            </td>
                            <td className="py-2 pl-3 text-right">
                              <div className="inline-flex items-center justify-end gap-2">
                                <StatusBadge status={vm.status} />
                                <Button
                                  variant="outline"
                                  size="sm"
                                  asChild
                                  className="h-7 px-2.5 text-xs font-semibold border-slate-300 text-slate-700 hover:text-indigo-700 hover:border-indigo-300"
                                >
                                  <Link href={`${vmDetailBasePath}/${vm.id}`}>View</Link>
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}

                        {sys.visibleNamespaces.map((ns) => (
                          <React.Fragment key={ns.id}>
                            <tr className="bg-teal-50/30 hover:bg-white/80">
                              <td className="py-2 pr-3">
                                <Badge
                                  variant="outline"
                                  className="text-xs font-bold border-teal-200 bg-teal-50 text-teal-800 gap-1"
                                >
                                  <Layers className="h-3 w-3" /> K8s
                                </Badge>
                              </td>
                              <td className="py-2 pr-3 font-semibold text-slate-900">
                                {ns.name}
                                <span className="ml-2 text-xs font-normal text-slate-600">
                                  ({ns.nodeCount} {ns.nodeCount === 1 ? "node" : "nodes"})
                                </span>
                              </td>
                              <td className="py-2 pr-3 font-mono text-slate-700">
                                {ns.supervisorIp || "—"}
                              </td>
                              <td className="py-2 pr-3 font-mono text-slate-700">—</td>
                              <td className="py-2 pr-3 text-slate-700">
                                {ns.subdomains && ns.subdomains.length > 0 ? (
                                  <div className="flex flex-wrap gap-1">
                                    {ns.subdomains.map((s) => (
                                      <span key={s} className="font-mono text-xs text-indigo-700">
                                        {s}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  "—"
                                )}
                              </td>
                              <td className="py-2 pr-3 text-slate-700">
                                {ns.environment || "—"}
                              </td>
                              <td className="py-2 pr-3 text-right font-mono text-slate-700 whitespace-nowrap">
                                {ns.vcpu}c / {ns.ramGb}G / {ns.storageGb}G
                              </td>
                              <td className="py-2 pl-3 text-right">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <StatusBadge status="ACTIVE" />
                                  {canManage && (
                                    <>
                                      <EditNamespaceModal
                                        namespace={ns}
                                        onUpdated={() => onRefresh?.()}
                                      />
                                      {ns.clusters[0] && (
                                        <AddNodeGroupModal
                                          clusterId={ns.clusters[0].id}
                                          namespaceName={ns.name}
                                          onCreated={() => onRefresh?.()}
                                        />
                                      )}
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>

                            {ns.nodes.map((node) => (
                              <tr key={node.id} className="bg-white/60 hover:bg-white">
                                <td className="py-1.5 pr-3 pl-3">
                                  <Badge
                                    variant="outline"
                                    className="text-xs border-slate-300 bg-slate-100 text-slate-700 gap-1"
                                  >
                                    <Cpu className="h-3 w-3" /> {node.role}
                                  </Badge>
                                </td>
                                <td className="py-1.5 pr-3 font-medium text-slate-800 pl-3">
                                  {node.name}
                                </td>
                                <td className="py-1.5 pr-3 font-mono text-slate-700">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span>{node.ipAddress || "—"}</span>
                                    {node.isDuplicateIp && (
                                      <Badge
                                        variant="outline"
                                        className="text-xs border-amber-300 bg-amber-50 text-amber-800"
                                      >
                                        Duplicate IP
                                      </Badge>
                                    )}
                                  </div>
                                </td>
                                <td className="py-1.5 pr-3 font-mono text-slate-700">
                                  {node.externalIp || "—"}
                                </td>
                                <td className="py-1.5 pr-3 font-mono text-slate-700">
                                  {node.subdomain || "—"}
                                </td>
                                <td className="py-1.5 pr-3 text-slate-600">—</td>
                                <td className="py-1.5 pr-3 text-right text-slate-600">—</td>
                                <td className="py-1.5 pl-3 text-right">
                                  {canManage && (
                                    <EditNodeModal
                                      node={node}
                                      onUpdated={() => onRefresh?.()}
                                    />
                                  )}
                                </td>
                              </tr>
                            ))}
                          </React.Fragment>
                        ))}

                        {sys.visibleVms.length === 0 && sys.visibleNamespaces.length === 0 && (
                          <tr>
                            <td colSpan={8} className="py-3 text-center text-slate-600">
                              No matching resources in this system.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {paginatedSystems.length === 0 && (
          <div className="py-16 text-center text-slate-600">
            <p className="font-semibold">No systems or resources match your search.</p>
          </div>
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
          <span className="text-xs text-slate-600">
            Showing {(safePage - 1) * pageSize + 1}–
            {Math.min(safePage * pageSize, filteredSystems.length)} of{" "}
            {filteredSystems.length} systems
          </span>
          <Pagination
            currentPage={safePage}
            totalPages={totalPages}
            onPageChange={setCurrentPage}
          />
        </div>
      )}

      {/* System Management Modal */}
      {canManage && (
        <ManageSystemModal
          open={manageModalOpen}
          onOpenChange={setManageModalOpen}
          initialSystemName={manageSystemName}
          onSuccess={() => onRefresh?.()}
        />
      )}
    </div>
  );
}
