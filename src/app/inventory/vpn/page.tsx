// src/app/inventory/vpn/page.tsx
"use client";

import { useState, useEffect, useTransition, useCallback, Fragment } from "react";
import { useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { 
  ChevronLeft, 
  Search, 
  Plus, 
  Trash2, 
  Edit, 
  User as UserIcon, 
  ShieldAlert, 
  Loader2,
  ChevronLeft as ChevronLeftIcon,
  ChevronRight as ChevronRightIcon,
  ChevronDown,
  ChevronUp,
  Server,
  Globe,
  PlusCircle,
  MinusCircle
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogFooter
} from "@/components/ui/dialog";
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { 
  fetchVpnAssignments, 
  createVpnAssignment, 
  updateVpnAssignment, 
  deleteVpnAssignment,
  addVpnAssignment,
  removeVpnAssignment,
  fetchActiveVmsList,
  fetchActiveNamespacesList
} from "@/app/actions/endpoint-actions";
import { Combobox } from "@/components/ui/combobox";
import { getAllActiveUsers } from "@/app/actions/user-actions";

export default function VpnPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [users, setUsers] = useState<any[]>([]);
  const [vms, setVms] = useState<any[]>([]);
  const [namespaces, setNamespaces] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [isPending, startTransition] = useTransition();

  const [search, setSearch] = useState("");
  const [systemUsers, setSystemUsers] = useState<any[]>([]);
  
  // Dialog Open States
  const [userDialogOpen, setUserDialogOpen] = useState(false);
  const [userEditDialogOpen, setUserEditDialogOpen] = useState(false);
  const [assignDialogOpen, setAssignDialogOpen] = useState(false);
  
  // Expanded users state
  const [expandedUserIds, setExpandedUserIds] = useState<string[]>([]);

  // User Form states
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [selectedSystemUserId, setSelectedSystemUserId] = useState<string>("custom");
  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [vpnIp, setVpnIp] = useState("");
  const [vpnProfile, setVpnProfile] = useState("Full Tunnel");
  const [vpnStatus, setVpnStatus] = useState("ACTIVE");

  // Assignment Form states
  const [targetVpnUserId, setTargetVpnUserId] = useState("");
  const [assignmentType, setAssignmentType] = useState<"VM" | "K8S">("VM");
  const [selectedResourceIds, setSelectedResourceIds] = useState<string[]>([]);
  const [searchResourceQuery, setSearchResourceQuery] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [notes, setNotes] = useState("");

  const page = searchParams.get("page") ? parseInt(searchParams.get("page")!, 10) : 1;
  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const loadData = useCallback(async () => {
    try {
      const [usersRes, vmsRes, nsRes, activeUsers] = await Promise.all([
        fetchVpnAssignments(page, pageSize, search),
        fetchActiveVmsList(),
        fetchActiveNamespacesList(),
        getAllActiveUsers()
      ]);
      setUsers(usersRes.data);
      setTotal(usersRes.total);
      setVms(vmsRes);
      setNamespaces(nsRes);
      setSystemUsers(activeUsers || []);
    } catch (err) {
      console.error("Failed to load VPN data", err);
      toast.error("Failed to load VPN user data");
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => {
    if (status === "loading") return;
    if (!session) {
      router.push("/auth");
      return;
    }

    const roles = session.user.roles || [];
    const isAuthorized = roles.some(r => 
      ["ADMIN", "DC_OPS", "HORIZON_ADMIN", "VPN_ADMIN"].includes(r.toUpperCase())
    );

    if (!isAuthorized) {
      router.push("/inventory/vms");
      return;
    }

    loadData();
  }, [session, status, router, loadData]);

  const handlePageChange = useCallback((newPage: number) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", newPage.toString());
    router.push(`/inventory/vpn?${params.toString()}`);
  }, [searchParams, router]);

  const handleSearchChange = (val: string) => {
    setSearch(val);
    if (page !== 1) {
      handlePageChange(1);
    }
  };

  useEffect(() => {
    if (total > 0 && page > totalPages) {
      handlePageChange(totalPages);
    }
  }, [total, totalPages, page, handlePageChange]);

  const toggleRow = (userId: string) => {
    setExpandedUserIds(prev => 
      prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId]
    );
  };

  const handleSystemUserSelect = (val: string) => {
    setSelectedSystemUserId(val);
    if (val && val !== "custom") {
      const u = systemUsers.find(su => su.id === val);
      if (u) {
        setFullName(u.name || "");
        if (u.email) {
          const prefix = u.email.split("@")[0].toLowerCase().replace(/[^a-z0-9._-]/g, "");
          setUsername(`vpn.${prefix}`);
        }
      }
    }
  };

  const getVisiblePages = (): (number | string)[] => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pageSet = new Set<number>();
    pageSet.add(1);
    pageSet.add(2);
    pageSet.add(totalPages - 1);
    pageSet.add(totalPages);
    for (let i = page - 1; i <= page + 1; i++) {
      if (i >= 1 && i <= totalPages) {
        pageSet.add(i);
      }
    }
    const sorted = Array.from(pageSet).sort((a, b) => a - b);
    const pages: (number | string)[] = [];
    for (let i = 0; i < sorted.length; i++) {
      const current = sorted[i];
      if (i > 0) {
        const prev = sorted[i - 1];
        if (current - prev === 2) {
          pages.push(prev + 1);
        } else if (current - prev > 2) {
          pages.push("...");
        }
      }
      pages.push(current);
    }
    return pages;
  };

  // User Actions
  const openCreateUserDialog = () => {
    setCurrentUserId(null);
    setSelectedSystemUserId("custom");
    setUsername("");
    setFullName("");
    setVpnIp("");
    setVpnProfile("Full Tunnel");
    setVpnStatus("ACTIVE");
    setUserDialogOpen(true);
  };

  const openEditUserDialog = (user: any, e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentUserId(user.id);
    setSelectedSystemUserId(user.userId || "custom");
    setUsername(user.username);
    setFullName(user.fullName);
    setVpnIp(user.vpnIp);
    setVpnProfile(user.vpnProfile || "Full Tunnel");
    setVpnStatus(user.status);
    setUserEditDialogOpen(true);
  };

  const handleSaveUser = () => {
    if (!username.trim() || !fullName.trim() || !vpnIp.trim()) {
      toast.error("Username, Full Name, and VPN IP are required.");
      return;
    }

    // IP validation format check
    const ipv4Regex = /^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/;
    if (!ipv4Regex.test(vpnIp.trim())) {
      toast.error("Please enter a valid VPN IP address.");
      return;
    }

    startTransition(async () => {
      try {
        if (currentUserId) {
          await updateVpnAssignment(currentUserId, {
            username,
            fullName,
            vpnIp,
            vpnProfile,
            status: vpnStatus,
            userId: selectedSystemUserId === "custom" ? null : selectedSystemUserId,
          });
          toast.success("VPN user updated successfully!");
          setUserEditDialogOpen(false);
        } else {
          await createVpnAssignment({
            username,
            fullName,
            vpnIp,
            vpnProfile: "Full Tunnel",
            status: vpnStatus,
            userId: selectedSystemUserId === "custom" ? undefined : selectedSystemUserId,
          });
          toast.success("VPN user created successfully!");
          setUserDialogOpen(false);
        }
        loadData();
      } catch (err: any) {
        toast.error(err.message || "Failed to save VPN user");
      }
    });
  };

  const handleDeleteUser = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm("Are you sure you want to delete this VPN user? This will cascade revoke all their assignments!")) return;

    startTransition(async () => {
      try {
        await deleteVpnAssignment(id);
        toast.success("VPN user and all their assignments deleted successfully");
        loadData();
      } catch (err: any) {
        toast.error(err.message || "Failed to delete user");
      }
    });
  };

  // Assignment Actions
  const openAssignDialog = (userId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setTargetVpnUserId(userId);
    setAssignmentType("VM");
    setSelectedResourceIds([]);
    setSearchResourceQuery("");
    setExpiresAt("");
    setNotes("");
    setAssignDialogOpen(true);
  };

  const handleAddAssignment = () => {
    if (selectedResourceIds.length === 0) {
      toast.error(`Please select at least one target ${assignmentType === "VM" ? "Virtual Machine" : "Namespace"}`);
      return;
    }

    startTransition(async () => {
      try {
        for (let i = 0; i < selectedResourceIds.length; i++) {
          const resId = selectedResourceIds[i];
          await addVpnAssignment({
            vpnUserId: targetVpnUserId,
            vmId: assignmentType === "VM" ? resId : undefined,
            namespaceId: assignmentType === "K8S" ? resId : undefined,
            expiresAt: expiresAt ? new Date(expiresAt) : undefined,
            notes: notes.trim() || undefined,
          });
        }
        toast.success("Resource assignments successfully saved!");
        setAssignDialogOpen(false);
        // Expand user card to show assignment
        if (!expandedUserIds.includes(targetVpnUserId)) {
          setExpandedUserIds(prev => [...prev, targetVpnUserId]);
        }
        loadData();
      } catch (err: any) {
        toast.error(err.message || "Failed to assign resources");
      }
    });
  };

  const handleRemoveAssignment = (assignmentId: string) => {
    if (!confirm("Are you sure you want to revoke this resource assignment?")) return;

    startTransition(async () => {
      try {
        await removeVpnAssignment(assignmentId);
        toast.success("Assignment revoked successfully");
        loadData();
      } catch (err: any) {
        toast.error(err.message || "Failed to revoke assignment");
      }
    });
  };

  if (status === "loading" || loading) {
    return (
      <div className="p-6 md:p-10 max-w-[1440px] mx-auto space-y-6">
        <div className="animate-pulse space-y-4">
          <div className="h-8 bg-slate-200 rounded w-1/4"></div>
          <div className="h-64 bg-slate-200 rounded-xl"></div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 md:p-10 max-w-[1440px] mx-auto space-y-6">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-2 text-sm text-slate-500">
        <Link href="/inventory" className="hover:text-indigo-600 flex items-center gap-1">
          <ChevronLeft className="h-4 w-4" />
          Inventory Hub
        </Link>
        <span>/</span>
        <span className="text-slate-900 font-medium">VPN Users & Assignments</span>
      </nav>

      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">VPN Users & Assignments</h1>
          <p className="text-slate-500 mt-1">
            Manage external VPN user credentials, tunnel profile configurations, and static IP allocations.
          </p>
        </div>
        <Button onClick={openCreateUserDialog} className="bg-indigo-600 hover:bg-indigo-700 text-white gap-2 shadow-lg shadow-indigo-100">
          <Plus className="h-4 w-4" /> Add VPN User
        </Button>
      </div>

      {/* Filter and User List */}
      <Card className="border-none shadow-sm overflow-hidden bg-white">
        <div className="flex flex-col md:flex-row gap-4 p-5 items-center bg-slate-50/50 border-b border-slate-100">
          <div className="flex-1 relative w-full">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-600" />
            <Input 
              placeholder="Search VPN users by username, IP, or tagged user..." 
              className="pl-9 h-11 bg-white border-slate-200"
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
            />
          </div>
          <div className="text-sm text-slate-500 font-medium bg-white px-3 py-1.5 rounded-full border border-slate-100 shadow-sm flex items-center gap-2">
            <div className="h-1.5 w-1.5 rounded-full bg-indigo-500 animate-pulse" />
            Total {total} VPN Users
          </div>
        </div>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#f8fafc] border-b border-slate-200">
                <tr>
                  <th className="w-10 px-6 py-4"></th>
                  <th className="px-6 py-4 text-[10px] font-bold text-slate-600 uppercase tracking-widest">VPN User</th>
                  <th className="px-6 py-4 text-[10px] font-bold text-slate-600 uppercase tracking-widest">Full Name</th>
                  <th className="px-6 py-4 text-[10px] font-bold text-slate-600 uppercase tracking-widest">VPN IP Address</th>
                  <th className="px-6 py-4 text-[10px] font-bold text-slate-600 uppercase tracking-widest">Tunnel Profile</th>
                  <th className="px-6 py-4 text-[10px] font-bold text-slate-600 uppercase tracking-widest text-center">Status</th>
                  <th className="px-6 py-4 text-[10px] font-bold text-slate-600 uppercase tracking-widest text-center">Assignments</th>
                  <th className="px-6 py-4 text-[10px] font-bold text-slate-600 uppercase tracking-widest text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((user) => {
                  const isExpanded = expandedUserIds.includes(user.id);
                  return (
                    <Fragment key={user.id}>
                      <tr 
                        className="hover:bg-slate-50/50 transition-colors group cursor-pointer"
                        onClick={() => toggleRow(user.id)}
                      >
                        <td className="px-6 py-4">
                          {isExpanded ? (
                            <ChevronUp className="h-4 w-4 text-slate-600" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-slate-600" />
                          )}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="flex items-center gap-3">
                            <div className="h-9 w-9 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center font-bold">
                              <UserIcon className="h-4.5 w-4.5" />
                            </div>
                            <div>
                              <div className="font-bold text-slate-800">{user.username}</div>
                              {user.user && (
                                <div className="text-[11px] text-indigo-600 font-medium flex items-center gap-1">
                                  <span className="text-slate-600">Tagged:</span> {user.user.name}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-700">
                          {user.fullName}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm font-mono text-slate-600">
                          {user.vpnIp}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-slate-700">
                          {user.vpnProfile}
                        </td>
                        <td className="px-6 py-4 text-center">
                          <Badge className={
                            user.status === "ACTIVE" ? "bg-emerald-100 text-emerald-800 border-none hover:bg-emerald-200 font-bold" :
                            user.status === "PENDING" ? "bg-amber-100 text-amber-800 border-none hover:bg-amber-200 font-bold" :
                            "bg-red-100 text-red-800 border-none hover:bg-red-200 font-bold"
                          }>
                            {user.status}
                          </Badge>
                        </td>
                        <td className="px-6 py-4 text-center">
                          <Badge variant="outline" className="font-bold border-indigo-100 text-indigo-650 bg-indigo-50/10">
                            {user.assignments?.length || 0} resources
                          </Badge>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button 
                              variant="ghost" 
                              size="sm" 
                              className="text-slate-600 hover:text-indigo-600 gap-1"
                              onClick={(e) => openAssignDialog(user.id, e)}
                            >
                              <PlusCircle className="h-4 w-4" /> Assign
                            </Button>
                            <Button variant="ghost" size="icon" aria-label={`Edit VPN user ${user.username || ""}`} title="Edit User" className="h-8 w-8 text-slate-500 hover:text-indigo-600" onClick={(e) => openEditUserDialog(user, e)}>
                              <Edit className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="icon" aria-label={`Delete VPN user ${user.username || ""}`} title="Delete User" className="h-8 w-8 text-slate-500 hover:text-red-600" onClick={(e) => handleDeleteUser(user.id, e)}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </td>
                      </tr>

                      {/* Expandable row */}
                      {isExpanded && (
                        <tr className="bg-slate-50/20">
                          <td colSpan={8} className="px-6 py-4">
                            <div className="border border-slate-100 rounded-lg bg-white overflow-hidden shadow-inner max-w-4xl mx-auto my-2">
                              <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-100 flex justify-between items-center">
                                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                                  Assigned resources for {user.username}
                                </span>
                                <Button 
                                  variant="outline" 
                                  size="sm" 
                                  onClick={(e) => openAssignDialog(user.id, e)}
                                  className="h-7 text-xs border-indigo-200 text-indigo-750 hover:bg-indigo-50"
                                >
                                  + Assign Resource
                                </Button>
                              </div>
                              <div className="p-0 overflow-x-auto">
                                <table className="w-full text-left text-xs divide-y divide-slate-100">
                                  <thead className="bg-[#fafafa]">
                                    <tr>
                                      <th className="px-4 py-2 font-semibold text-slate-600">Type</th>
                                      <th className="px-4 py-2 font-semibold text-slate-600">Resource Name</th>
                                      <th className="px-4 py-2 font-semibold text-slate-600">Internal IP / Address</th>
                                      <th className="px-4 py-2 font-semibold text-slate-600">Assigned By</th>
                                      <th className="px-4 py-2 font-semibold text-slate-600">Expires At</th>
                                      <th className="px-4 py-2 font-semibold text-slate-600">Notes</th>
                                      <th className="px-4 py-2 font-semibold text-slate-600 text-right">Action</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {user.assignments?.map((asg: any) => (
                                      <tr key={asg.id} className="hover:bg-slate-50/50">
                                        <td className="px-4 py-2 whitespace-nowrap">
                                          <Badge className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                            asg.vmId ? 'bg-emerald-50 text-emerald-700 border-none' : 'bg-indigo-50 text-indigo-700 border-none'
                                          }`}>
                                            {asg.vmId ? 'VM' : 'K8S'}
                                          </Badge>
                                        </td>
                                        <td className="px-4 py-2">
                                          {asg.vmId ? (
                                            <span className="font-semibold text-slate-700 flex items-center gap-1">
                                              <Server className="w-3.5 h-3.5 text-slate-600" />
                                              {asg.vm?.hostname || "Unnamed VM"}
                                            </span>
                                          ) : (
                                            <span className="font-semibold text-slate-700 flex items-center gap-1">
                                              <Globe className="w-3.5 h-3.5 text-slate-600" />
                                              {asg.namespace?.name || "K8s Namespace"}
                                            </span>
                                          )}
                                        </td>
                                        <td className="px-4 py-2 font-mono text-slate-600">
                                          {asg.vmId ? (asg.vm?.ipAddress || "N/A") : (asg.namespace?.supervisorIp || "N/A")}
                                        </td>
                                        <td className="px-4 py-2 text-slate-500">
                                          {asg.assignedBy?.name || "System"}
                                        </td>
                                        <td className="px-4 py-2 text-slate-500 whitespace-nowrap">
                                          {asg.expiresAt ? new Date(asg.expiresAt).toLocaleDateString() : "Never"}
                                        </td>
                                        <td className="px-4 py-2 text-slate-500 max-w-[150px] truncate">
                                          {asg.notes || "—"}
                                        </td>
                                        <td className="px-4 py-2 text-right">
                                          <Button 
                                            variant="ghost" 
                                            size="icon" 
                                            className="h-6 w-6 text-slate-600 hover:text-red-650"
                                            onClick={() => handleRemoveAssignment(asg.id)}
                                          >
                                            <MinusCircle className="h-4.5 w-4.5" />
                                          </Button>
                                        </td>
                                      </tr>
                                    ))}
                                    {(!user.assignments || user.assignments.length === 0) && (
                                      <tr>
                                        <td colSpan={7} className="px-4 py-4 text-center text-slate-600">
                                          No resource assignments mapped yet.
                                        </td>
                                      </tr>
                                    )}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {users.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-6 py-12 text-center text-slate-600 text-sm">
                      No VPN users found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex flex-col sm:flex-row items-center justify-between px-6 py-4 bg-slate-50 border-t border-slate-100 gap-4">
            <div className="text-xs font-semibold text-slate-500">
              {total > 0 ? (
                <>
                  Showing <strong className="text-slate-800">{(page - 1) * pageSize + 1}</strong> to{" "}
                  <strong className="text-slate-800">{Math.min(page * pageSize, total)}</strong> of{" "}
                  <strong className="text-slate-800">{total}</strong> VPN users
                </>
              ) : (
                "0 VPN users"
              )}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                <Button 
                  variant="outline" 
                  size="sm" 
                  onClick={() => handlePageChange(page - 1)} 
                  disabled={page <= 1} 
                  className="h-9 w-9 p-0 border-slate-200 hover:bg-white hover:text-indigo-600 hover:border-indigo-200 transition-all active:scale-95 disabled:opacity-30 shadow-sm"
                >
                  <ChevronLeftIcon className="h-4 w-4" />
                </Button>

                <div className="flex items-center gap-1">
                  {getVisiblePages().map((item, idx) => {
                    if (typeof item !== "number") {
                      return (
                        <span key={`ellipsis-${idx}`} className="px-1.5 text-slate-600 font-bold text-xs select-none">
                          ...
                        </span>
                      );
                    }

                    const isActive = item === page;
                    return (
                      <Button
                        key={`page-${item}`}
                        variant={isActive ? "default" : "outline"}
                        size="sm"
                        onClick={() => handlePageChange(item)}
                        className={`h-9 min-w-[36px] px-2.5 font-bold text-xs transition-all active:scale-95 shadow-sm ${
                          isActive 
                            ? "bg-indigo-600 hover:bg-indigo-700 text-white border-transparent" 
                            : "border-slate-200 hover:border-indigo-200 hover:text-indigo-600 bg-white"
                        }`}
                      >
                        {item}
                      </Button>
                    );
                  })}
                </div>

                <Button 
                  variant="outline" 
                  size="sm" 
                  onClick={() => handlePageChange(page + 1)} 
                  disabled={page >= totalPages} 
                  className="h-9 w-9 p-0 border-slate-200 hover:bg-white hover:text-indigo-600 hover:border-indigo-200 transition-all active:scale-95 disabled:opacity-30 shadow-sm"
                >
                  <ChevronRightIcon className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Dialog for Add VPN User */}
      <Dialog open={userDialogOpen} onOpenChange={setUserDialogOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold flex items-center gap-2 text-indigo-650">
              <ShieldAlert className="h-5 w-5" /> Add VPN User
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label className="font-bold">Tag Existing System User (Optional)</Label>
              <Combobox
                options={[
                  { label: "Custom / Untagged User", value: "custom", description: "Enter details manually below" },
                  ...systemUsers.map(su => ({
                    label: su.name,
                    value: su.id,
                    description: `${su.email}${su.designation ? ` • ${su.designation}` : ""}`
                  }))
                ]}
                value={selectedSystemUserId}
                onValueChange={handleSystemUserSelect}
                placeholder="Select system user to tag..."
                searchPlaceholder="Search by name or email..."
              />
              <p className="text-[11px] text-slate-600">Selecting a user auto-populates their full name and suggests a VPN username.</p>
            </div>
            <div className="space-y-2">
              <Label className="font-bold">VPN Username *</Label>
              <Input 
                value={username} 
                onChange={(e) => setUsername(e.target.value)} 
                placeholder="e.g. vpn.john.doe" 
                className="border-slate-200 focus:border-indigo-500"
              />
            </div>
            <div className="space-y-2">
              <Label className="font-bold">Full Name *</Label>
              <Input 
                value={fullName} 
                onChange={(e) => setFullName(e.target.value)} 
                placeholder="e.g. John Doe" 
                className="border-slate-200 focus:border-indigo-500"
              />
            </div>
            <div className="space-y-2">
              <Label className="font-bold">Assigned VPN IP Address *</Label>
              <Input 
                value={vpnIp} 
                onChange={(e) => setVpnIp(e.target.value)} 
                placeholder="e.g. 10.8.0.51" 
                className="border-slate-200 focus:border-indigo-500"
              />
              <p className="text-[10px] text-slate-600">Must be a unique static IPv4 allocation on the VPN subnet.</p>
            </div>
            <div className="space-y-2">
              <Label className="font-bold">Status *</Label>
              <Select value={vpnStatus} onValueChange={setVpnStatus}>
                <SelectTrigger className="border-slate-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACTIVE">ACTIVE</SelectItem>
                  <SelectItem value="PENDING">PENDING</SelectItem>
                  <SelectItem value="REVOKED">REVOKED</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setUserDialogOpen(false)} disabled={isPending}>Cancel</Button>
            <Button onClick={handleSaveUser} disabled={isPending} className="bg-indigo-600 hover:bg-indigo-700 text-white">
              {isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Create User
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog for Edit VPN User */}
      <Dialog open={userEditDialogOpen} onOpenChange={setUserEditDialogOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold flex items-center gap-2 text-indigo-650">
              <Edit className="h-5 w-5" /> Edit VPN User
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label className="font-bold">Tag Existing System User (Optional)</Label>
              <Combobox
                options={[
                  { label: "Custom / Untagged User", value: "custom", description: "No system user tagged" },
                  ...systemUsers.map(su => ({
                    label: su.name,
                    value: su.id,
                    description: `${su.email}${su.designation ? ` • ${su.designation}` : ""}`
                  }))
                ]}
                value={selectedSystemUserId}
                onValueChange={handleSystemUserSelect}
                placeholder="Select system user to tag..."
                searchPlaceholder="Search by name or email..."
              />
            </div>
            <div className="space-y-2">
              <Label className="font-bold">VPN Username *</Label>
              <Input 
                value={username} 
                onChange={(e) => setUsername(e.target.value)} 
                placeholder="e.g. vpn.john.doe" 
                disabled
                className="bg-slate-50 border-slate-200"
              />
            </div>
            <div className="space-y-2">
              <Label className="font-bold">Full Name *</Label>
              <Input 
                value={fullName} 
                onChange={(e) => setFullName(e.target.value)} 
                placeholder="e.g. John Doe" 
                className="border-slate-200 focus:border-indigo-500"
              />
            </div>
            <div className="space-y-2">
              <Label className="font-bold">Assigned VPN IP Address *</Label>
              <Input 
                value={vpnIp} 
                onChange={(e) => setVpnIp(e.target.value)} 
                placeholder="e.g. 10.8.0.51" 
                className="border-slate-200 focus:border-indigo-500"
              />
            </div>
            <div className="space-y-2">
              <Label className="font-bold">VPN Profile Type *</Label>
              <Select value={vpnProfile} onValueChange={setVpnProfile}>
                <SelectTrigger className="border-slate-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Split Tunnel">Split Tunnel</SelectItem>
                  <SelectItem value="Full Tunnel">Full Tunnel</SelectItem>
                  <SelectItem value="Management Network">Management Network</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className="font-bold">Status *</Label>
              <Select value={vpnStatus} onValueChange={setVpnStatus}>
                <SelectTrigger className="border-slate-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACTIVE">ACTIVE</SelectItem>
                  <SelectItem value="PENDING">PENDING</SelectItem>
                  <SelectItem value="REVOKED">REVOKED</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setUserEditDialogOpen(false)} disabled={isPending}>Cancel</Button>
            <Button onClick={handleSaveUser} disabled={isPending} className="bg-indigo-600 hover:bg-indigo-700 text-white">
              {isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Update User
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog for Add Resource Assignment */}
      <Dialog open={assignDialogOpen} onOpenChange={setAssignDialogOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold flex items-center gap-2 text-indigo-650">
              <PlusCircle className="h-5 w-5" /> Assign Resource
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label className="font-bold">Assignment Type</Label>
              <Select 
                value={assignmentType} 
                onValueChange={(val: "VM" | "K8S") => {
                  setAssignmentType(val);
                  setSelectedResourceIds([]);
                  setSearchResourceQuery("");
                }}
              >
                <SelectTrigger className="border-slate-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="VM">Virtual Machine</SelectItem>
                  <SelectItem value="K8S">Kubernetes Namespace</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Multi-select resource list */}
            <div className="space-y-2">
              <Label className="font-bold">Select Target {assignmentType === "VM" ? "Virtual Machines" : "Namespaces"} *</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-600" />
                <Input 
                  placeholder={`Search ${assignmentType === "VM" ? "VM by hostname or IP..." : "Namespace by name or IP..."}`}
                  value={searchResourceQuery}
                  onChange={(e) => setSearchResourceQuery(e.target.value)}
                  className="pl-9 border-slate-200 focus:border-indigo-500 text-xs h-9"
                />
              </div>

              {/* Scrollable Checkbox List */}
              <div className="border border-slate-200 rounded-lg max-h-48 overflow-y-auto p-2 space-y-1 bg-white">
                {(assignmentType === "VM" 
                  ? vms.filter((vm: any) => 
                      vm.hostname.toLowerCase().includes(searchResourceQuery.toLowerCase()) || 
                      (vm.ipAddress && vm.ipAddress.includes(searchResourceQuery))
                    )
                  : namespaces.filter((ns: any) => 
                      ns.name.toLowerCase().includes(searchResourceQuery.toLowerCase()) || 
                      (ns.supervisorIp && ns.supervisorIp.includes(searchResourceQuery))
                    )
                ).map((opt: any) => {
                  const isSelected = selectedResourceIds.includes(opt.id);
                  return (
                    <div 
                      key={opt.id}
                      onClick={() => {
                        setSelectedResourceIds(prev => 
                          prev.includes(opt.id) 
                            ? prev.filter(id => id !== opt.id) 
                            : [...prev, opt.id]
                        );
                      }}
                      className="flex items-center gap-2.5 p-2 hover:bg-slate-50 rounded-md cursor-pointer transition-colors"
                    >
                      <input 
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => {}} // Controlled via click wrapper
                        className="rounded border-slate-350 text-indigo-600 focus:ring-indigo-500 h-4.5 w-4.5 cursor-pointer accent-indigo-600"
                      />
                      <div className="text-xs">
                        <span className="font-semibold text-slate-800">
                          {assignmentType === "VM" ? opt.hostname : opt.name}
                        </span>
                        <span className="text-slate-600 ml-1.5 font-mono text-[10px]">
                          ({assignmentType === "VM" ? (opt.ipAddress || "No IP") : (opt.supervisorIp || "No IP")})
                        </span>
                      </div>
                    </div>
                  );
                })}
                {((assignmentType === "VM" ? vms : namespaces).length === 0) && (
                  <div className="text-xs text-slate-600 text-center py-4">No resources available.</div>
                )}
              </div>
            </div>

            {/* Selected items badges list */}
            {selectedResourceIds.length > 0 && (
              <div className="space-y-1.5">
                <Label className="font-bold text-xs text-slate-500 uppercase tracking-wider">
                  Selected ({selectedResourceIds.length})
                </Label>
                <div className="flex flex-wrap gap-1.5 p-2 bg-slate-50 rounded-lg border border-slate-100 min-h-[40px] max-h-24 overflow-y-auto">
                  {selectedResourceIds.map(id => {
                    const opt = assignmentType === "VM" ? vms.find((v: any) => v.id === id) : namespaces.find((n: any) => n.id === id);
                    if (!opt) return null;
                    return (
                      <Badge 
                        key={id} 
                        className="bg-indigo-50 hover:bg-indigo-100 text-indigo-750 border border-indigo-200 text-xs font-semibold gap-1 py-0.5 px-2 rounded-md transition-all shadow-sm"
                      >
                        {assignmentType === "VM" ? opt.hostname : opt.name}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedResourceIds(prev => prev.filter(x => x !== id));
                          }}
                          className="text-indigo-400 hover:text-indigo-600 font-bold ml-1"
                        >
                          ×
                        </button>
                      </Badge>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <Label className="font-bold">Expiration Date (Optional)</Label>
              <Input 
                type="date"
                value={expiresAt} 
                onChange={(e) => setExpiresAt(e.target.value)} 
                className="border-slate-200 focus:border-indigo-500 w-full"
              />
            </div>

            <div className="space-y-2">
              <Label className="font-bold">Assignment Notes</Label>
              <Textarea 
                value={notes} 
                onChange={(e) => setNotes(e.target.value)} 
                placeholder="Optional assignment background details or ports info..." 
                className="border-slate-200 focus:border-indigo-500 resize-none h-20"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAssignDialogOpen(false)} disabled={isPending}>Cancel</Button>
            <Button onClick={handleAddAssignment} disabled={isPending} className="bg-indigo-600 hover:bg-indigo-700 text-white">
              {isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Save Assignment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
