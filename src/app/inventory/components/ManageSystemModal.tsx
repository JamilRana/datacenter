"use client";

import React, { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Loader2, Server, Layers, Search, Check } from "lucide-react";
import { toast } from "sonner";
import {
  getSystemAssignableResources,
  saveSystemWithResources,
} from "@/app/actions/vm-management-actions";
import { normalizeSystemName } from "@/lib/system-utils";

interface AssignableVm {
  id: string;
  hostname: string;
  ipAddress: string;
  status: string;
  systemName: string | null;
}

interface AssignableNamespace {
  id: string;
  name: string;
  supervisorIp: string;
  systemName: string | null;
  hasLinkedRequest: boolean;
}

interface ManageSystemModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialSystemName?: string | null;
  onSuccess: () => void;
}

export function ManageSystemModal({
  open,
  onOpenChange,
  initialSystemName,
  onSuccess,
}: ManageSystemModalProps) {
  const isEditMode = Boolean(initialSystemName);
  const [systemName, setSystemName] = useState("");
  const [vms, setVms] = useState<AssignableVm[]>([]);
  const [namespaces, setNamespaces] = useState<AssignableNamespace[]>([]);
  const [selectedVmIds, setSelectedVmIds] = useState<string[]>([]);
  const [selectedNamespaceIds, setSelectedNamespaceIds] = useState<string[]>([]);
  const [resourceSearch, setResourceSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSystemName(initialSystemName || "");
    setResourceSearch("");
    setLoading(true);

    getSystemAssignableResources()
      .then((res) => {
        setVms(res.vms);
        setNamespaces(res.namespaces);

        if (initialSystemName) {
          const targetNorm = normalizeSystemName(initialSystemName);
          setSelectedVmIds(
            res.vms
              .filter((v) => v.systemName && normalizeSystemName(v.systemName) === targetNorm)
              .map((v) => v.id)
          );
          setSelectedNamespaceIds(
            res.namespaces
              .filter((ns) => ns.systemName && normalizeSystemName(ns.systemName) === targetNorm)
              .map((ns) => ns.id)
          );
        } else {
          setSelectedVmIds([]);
          setSelectedNamespaceIds([]);
        }
      })
      .catch((err) => {
        console.error(err);
        toast.error("Failed to load VMs and namespaces");
      })
      .finally(() => setLoading(false));
  }, [open, initialSystemName]);

  const toggleVm = (id: string) => {
    setSelectedVmIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleNamespace = (id: string) => {
    setSelectedNamespaceIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!systemName.trim()) {
      toast.error("Please enter a system name");
      return;
    }

    setSaving(true);
    try {
      await saveSystemWithResources({
        originalSystemName: initialSystemName || null,
        systemName: systemName.trim(),
        vmIds: selectedVmIds,
        namespaceIds: selectedNamespaceIds,
      });
      toast.success(isEditMode ? "System updated successfully" : "System created successfully");
      onOpenChange(false);
      onSuccess();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save system");
    } finally {
      setSaving(false);
    }
  };

  const q = resourceSearch.trim().toLowerCase();
  const filteredVms = vms.filter(
    (v) =>
      !q ||
      v.hostname.toLowerCase().includes(q) ||
      v.ipAddress.toLowerCase().includes(q) ||
      (v.systemName || "").toLowerCase().includes(q)
  );
  const filteredNamespaces = namespaces.filter(
    (ns) =>
      !q ||
      ns.name.toLowerCase().includes(q) ||
      ns.supervisorIp.toLowerCase().includes(q) ||
      (ns.systemName || "").toLowerCase().includes(q)
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{isEditMode ? `Manage System: ${initialSystemName}` : "Create / Assign System"}</DialogTitle>
          <DialogDescription>
            {isEditMode
              ? "Rename this system and manage its assigned VMs and Kubernetes namespaces."
              : "Create a system name and assign VMs and Kubernetes namespaces to it."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto pr-1 flex-1">
          <div className="space-y-1.5">
            <Label htmlFor="system-name-input">System Name *</Label>
            <Input
              id="system-name-input"
              value={systemName}
              onChange={(e) => setSystemName(e.target.value)}
              placeholder="e.g., DHIS2, HRIS, OpenMRS"
              required
            />
          </div>

          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              value={resourceSearch}
              onChange={(e) => setResourceSearch(e.target.value)}
              placeholder="Filter VMs or K8s namespaces..."
              className="pl-9 text-sm"
            />
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-10">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* VMs List */}
              <div className="border rounded-lg p-3 space-y-2 max-h-64 overflow-y-auto bg-slate-50/50">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Server className="h-3.5 w-3.5 text-indigo-600" />
                    VMs ({selectedVmIds.length} selected)
                  </span>
                </div>
                {filteredVms.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">No VMs found</p>
                ) : (
                  filteredVms.map((vm) => {
                    const checked = selectedVmIds.includes(vm.id);
                    return (
                      <button
                        key={vm.id}
                        type="button"
                        onClick={() => toggleVm(vm.id)}
                        className={`w-full text-left p-2 rounded-md border text-xs transition-colors flex items-center justify-between gap-2 ${
                          checked
                            ? "bg-indigo-50 border-indigo-300 text-indigo-950"
                            : "bg-white border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="font-semibold truncate">{vm.hostname}</p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {vm.ipAddress} {vm.systemName ? `• ${vm.systemName}` : ""}
                          </p>
                        </div>
                        <div
                          className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 ${
                            checked ? "bg-indigo-600 border-indigo-600 text-white" : "border-slate-300"
                          }`}
                        >
                          {checked && <Check className="h-3 w-3" />}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {/* K8s Namespaces List */}
              <div className="border rounded-lg p-3 space-y-2 max-h-64 overflow-y-auto bg-slate-50/50">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Layers className="h-3.5 w-3.5 text-indigo-600" />
                    K8s Namespaces ({selectedNamespaceIds.length} selected)
                  </span>
                </div>
                {filteredNamespaces.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">No namespaces found</p>
                ) : (
                  filteredNamespaces.map((ns) => {
                    const checked = selectedNamespaceIds.includes(ns.id);
                    return (
                      <button
                        key={ns.id}
                        type="button"
                        disabled={!ns.hasLinkedRequest}
                        onClick={() => toggleNamespace(ns.id)}
                        className={`w-full text-left p-2 rounded-md border text-xs transition-colors flex items-center justify-between gap-2 ${
                          !ns.hasLinkedRequest
                            ? "bg-slate-100 border-slate-200 opacity-60 cursor-not-allowed"
                            : checked
                            ? "bg-indigo-50 border-indigo-300 text-indigo-950"
                            : "bg-white border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="font-semibold truncate flex items-center gap-1.5">
                            {ns.name}
                            {!ns.hasLinkedRequest && (
                              <Badge variant="outline" className="text-[9px] px-1 py-0">
                                Manual
                              </Badge>
                            )}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {ns.supervisorIp} {ns.systemName ? `• ${ns.systemName}` : ""}
                          </p>
                        </div>
                        <div
                          className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 ${
                            checked ? "bg-indigo-600 border-indigo-600 text-white" : "border-slate-300"
                          }`}
                        >
                          {checked && <Check className="h-3 w-3" />}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || loading} className="bg-indigo-600 hover:bg-indigo-700">
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Saving...
                </>
              ) : isEditMode ? (
                "Save Changes"
              ) : (
                "Create System"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
