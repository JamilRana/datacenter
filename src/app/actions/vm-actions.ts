// src/actions/vm-actions.ts
"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import prisma from "@/lib/prisma";
import {
  Prisma,
  RequestType,
  RequestStatus,
  ApprovalEntityType,
  CustomizationStatus
} from "@prisma/client";

import { VmStatus as FrontendVmStatus,
  Environment as FrontendEnvironment } from "@/types/enums";
import { generateApprovals } from "./approval-actions";
import { NotificationService } from "@/lib/services/notification.service";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/authOptions";
import { SerializedVmInstance, SerializedVmInstanceDetail } from "@/types/vm";
import { isAdmin } from "@/lib/utils";
import { canManageInventory } from "@/lib/roles";
import { formatSystemName } from "@/lib/system-utils";

const vmBaseSchema = z.object({
  requestId: z.preprocess(
    (val) => (val === "" || val == null ? null : val),
    z.string().uuid().nullable()
  ),

  sequenceNumber: z.preprocess(
    (val) => {
      if (val === undefined || val === null || val === "") {
        return 1; // default for manual VM
      }
      const num = Number(val);
      return isNaN(num) ? undefined : num;
    },
    z.number().int().min(1)
  ),

  ownerId: z.preprocess(
    (val) => (val === "" || val == null || val === "unassigned" ? null : val),
    z.string().nullable()
  ),

  hostname: z.string().optional().nullable(),
  subdomain: z.string().optional().nullable(),
  ipAddress: z.string().optional().nullable(),
  publicIpAddress: z.string().optional().nullable(),

  systemName: z.preprocess(
    (val) => (val === "" || val == null ? null : String(val).trim()),
    z.string().nullable().optional()
  ),

  status: z.nativeEnum(FrontendVmStatus),

  renewalDate: z.string().optional().nullable(),
  decommissionedAt: z.string().optional().nullable(),

  hasRemoteAccess: z.preprocess(
    (val) => val === "true" || val === true,
    z.boolean()
  ),

  vpnRequired: z.preprocess(
    (val) => val === "true" || val === true,
    z.boolean()
  ),
});

const vmSpecSchema = z.object({
  vcpu: z.preprocess((val) => Number(val), z.number().int().min(1)),
  ramGb: z.preprocess((val) => Number(val), z.number().int().min(1)),
  storageGb: z.preprocess((val) => Number(val), z.number().int().min(1)),

  osName: z.string().optional().nullable(),
  osVersion: z.string().optional().nullable(),
});

const VM_LIGHT_INCLUDE = {
  owner: { select: { name: true, email: true } },
  request: { select: {requestId: true, systemName: true, environment: true } },
} satisfies Prisma.VmInstanceInclude;

const VM_FULL_INCLUDE = {
  owner: true,
  currentSpec: true,
  specHistory: { orderBy: { createdAt: "desc" } },
  request: true,
  customizationHistory: { orderBy: { createdAt: "desc" } },
  auditLogs: { orderBy: { timestamp: "desc" }, take: 10 },
} satisfies Prisma.VmInstanceInclude;

const SERIALIZED_VM_FULL_INCLUDE = {
  owner: true,
  currentSpec: true,
  specHistory: { orderBy: { createdAt: "desc" } },
  request: true,
  customizationHistory: { orderBy: { createdAt: "desc" } },
  auditLogs: { 
    include: { 
      actor: { 
        select: { 
          name: true, 
          email: true 
        } 
      } 
    }, 
    orderBy: { timestamp: "desc" }, 
    take: 10 
  },
  tags: {
    include: { tag: true }
  },
} satisfies Prisma.VmInstanceInclude;


async function createAuditLog(
  actorId: string,
  action: string,
  entityType: string,
  entityId: string,
  details?: unknown,
  vmId?: string
) {
  try {
    await prisma.auditLog.create({
      data: {
        actorId,
        action,
        entityType,
        entityId,
        details: details ? JSON.stringify(details) : undefined,
        vmId,
      },
    });
  } catch (err) {
    console.warn("[VM] Failed to write audit log:", err);
  }
}

export async function getVmList({
  isAdmin,
  userId,
}: {
  isAdmin: boolean;
  userId: string;
}) {
  return await prisma.vmInstance.findMany({
    where: isAdmin ? {} : { ownerId: userId },
    include: {
      ...VM_LIGHT_INCLUDE,
      currentSpec: true,
    },
    orderBy: { provisionedAt: "desc" },
  });
}

export async function getVmListWithRequests({
  isAdmin,
  userId,
}: {
  isAdmin: boolean;
  userId: string;
}) {
  const vms = await prisma.vmInstance.findMany({
    where: isAdmin ? {} : { ownerId: userId },
    include: {
      ...VM_LIGHT_INCLUDE,
      currentSpec: true,
    },
    orderBy: { provisionedAt: "desc" },
  });

  const vmIds = vms.map((vm: any) => vm.id);
  
  const [customizations, decommissions] = await Promise.all([
    prisma.customizationRequest.findMany({
      where: { 
        targetVmId: { in: vmIds },
        status: { in: [RequestStatus.DRAFT, RequestStatus.PENDING_L1, RequestStatus.APPROVED] } 
      },
      select: { targetVmId: true },
    }),
    prisma.request.findMany({
      where: {
        targetVmId: { in: vmIds },
        requestType: RequestType.DECOMMISSION,
        status: { in: [RequestStatus.DRAFT, RequestStatus.PENDING_L1, RequestStatus.APPROVED] },
      },
      select: { targetVmId: true },
    }),
  ]);

  const customizationVmSet = new Set(customizations.map((c: any) => c.targetVmId));
  const decommissionVmSet = new Set(decommissions.map((d: any) => d.targetVmId));

  return vms.map((vm: any) => ({
    ...vm,
    hasCustomizationRequest: customizationVmSet.has(vm.id),
    hasDecommissionRequest: decommissionVmSet.has(vm.id),
  }));
}


export async function createVm(formData: FormData, actorId: string) {
  const vmData = vmBaseSchema.parse(Object.fromEntries(formData));
  const specData = vmSpecSchema.parse(Object.fromEntries(formData));

  const vm = await prisma.$transaction(async (tx: any) => {
    const createdVm = await tx.vmInstance.create({
      data: {
        ...vmData,
        systemName: vmData.systemName ? formatSystemName(vmData.systemName) : null,
        requestId: vmData.requestId ?? null,
        renewalDate: vmData.renewalDate ? new Date(vmData.renewalDate) : null,
        decommissionedAt: vmData.decommissionedAt
          ? new Date(vmData.decommissionedAt)
          : null,
      },
    });

    const spec = await tx.vmSpec.create({
      data: {
        ...specData,
        vmInstanceId: createdVm.id,
        effectiveFrom: new Date(),
      },
    });

    await tx.vmInstance.update({
      where: { id: createdVm.id },
      data: { currentSpecId: spec.id },
    });

    return createdVm;
  }, { timeout: 15000 });

  await createAuditLog(actorId, "VM_CREATED", "VmInstance", vm.id, vmData, vm.id);
  revalidatePath("/inventory/vms");
  return vm;
}

export async function createManualVm(formData: FormData, actorId: string) {
  // Ensure requestId is null for manual entry
  formData.delete("requestId"); 
  formData.set("sequenceNumber", "1");
  formData.set("environment", "PRODUCTION");
  return createVm(formData, actorId);
}

export async function updateVm(formData: FormData) {
  const data = vmBaseSchema
    .extend({ id: z.string().uuid() })
    .parse(Object.fromEntries(formData));

  const specData = vmSpecSchema.parse(Object.fromEntries(formData));
  const { id, ...payload } = data;
  delete (payload as Record<string, unknown>).requestId;
  delete (payload as Record<string, unknown>).sequenceNumber;

  const oldVm = await prisma.vmInstance.findUnique({ 
    where: { id },
    include: { currentSpec: true }
  });
  if (!oldVm) throw new Error("VM not found");

  const session = await getServerSession(authOptions);
  if (!session?.user || !canManageInventory(session.user.roles)) {
    throw new Error("Unauthorized: Only Admin or DC Ops can edit VM instances");
  }

  const actorId = session.user.id;

  await prisma.$transaction(async (tx: any) => {
    // 1. Update VM Instance base fields
    await tx.vmInstance.update({
      where: { id },
      data: {
        ...payload,
        systemName: payload.systemName ? formatSystemName(payload.systemName) : null,
        renewalDate: payload.renewalDate ? new Date(payload.renewalDate) : null,
        decommissionedAt: payload.decommissionedAt
          ? new Date(payload.decommissionedAt)
          : null,
      },
    });

    // 2. Check if spec changed
    const specChanged = 
      !oldVm.currentSpec ||
      oldVm.currentSpec.vcpu !== specData.vcpu ||
      oldVm.currentSpec.ramGb !== specData.ramGb ||
      oldVm.currentSpec.storageGb !== specData.storageGb ||
      oldVm.currentSpec.osName !== specData.osName ||
      oldVm.currentSpec.osVersion !== specData.osVersion;

    if (specChanged) {
      const newSpec = await tx.vmSpec.create({
        data: {
          ...specData,
          vmInstanceId: id,
          effectiveFrom: new Date(),
        },
      });

      await tx.vmInstance.update({
        where: { id },
        data: { currentSpecId: newSpec.id },
      });
    }

    // 3. Audit Log
    await tx.auditLog.create({
      data: {
        actorId,
        action: "VM_UPDATED",
        entityType: "VmInstance",
        entityId: id,
        details: JSON.stringify({ 
          old: { ...oldVm, currentSpec: oldVm.currentSpec }, 
          new: { ...payload, spec: specData } 
        }),
        vmId: id,
      },
    });
  });

  revalidatePath("/inventory/vms");
  revalidatePath(`/inventory/vms/${id}`);
  revalidatePath("/inventory");
  revalidatePath("/requests");
}

export async function updateVmResources(
  formData: FormData,
  viaCustomization = false
) {
  const vmId = formData.get("vmId") as string;
  if (!vmId) throw new Error("VM ID is required");
  const customizationRequestId = formData.get("customizationRequestId") as string | null;

  const specData = vmSpecSchema.parse(Object.fromEntries(formData));
  const sourceRequestId = formData.get("sourceRequestId") as string | null;

  const session = await getServerSession(authOptions);
  if (!session?.user || !canManageInventory(session.user.roles)) {
    throw new Error("Unauthorized: Only Admin or DC Ops can update VM resources");
  }
  const actorId = session.user.id;

  await prisma.$transaction(async (tx: any) => {
    const spec = await tx.vmSpec.create({
       data:{
        ...specData,
        vmInstanceId: vmId,
        sourceRequestId: viaCustomization ? null : (sourceRequestId || undefined),
        customizationRequestId: viaCustomization ? customizationRequestId || undefined : null,
        effectiveFrom: new Date(),
      },
    });

    await tx.vmInstance.update({
      where: { id: vmId },
       data:{ currentSpecId: spec.id },
    });
    
    if (viaCustomization && customizationRequestId) {
      await tx.customizationRequest.update({
        where: { id: customizationRequestId },
        data: { 
          status: CustomizationStatus.APPLIED
        },
      });
    }
  }, { timeout: 15000 });

  await createAuditLog(
    actorId,
    viaCustomization
      ? "VM_RESOURCES_UPDATED_VIA_CUSTOMIZATION"
      : "VM_RESOURCES_UPDATED",
    "VmSpec",
    vmId,
    specData,
    vmId
  );

  revalidatePath("/inventory/vms");
}


export async function fetchVmDetails(id: string) {
    const session = await getServerSession(authOptions);
  if (!session?.user) throw new Error("Unauthorized");

  const vm = await prisma.vmInstance.findFirst({
  where: isAdmin(session.user.roles)
    ? { id }
    : { id, ownerId: session.user.id },
  include: VM_FULL_INCLUDE,
});

  return vm;
}

export interface VmInventorySummary {
  totalVms: number;
  activeVms: number;
  suspendedVms: number;
  retiredVms: number;
  totalVcpu: number;
  totalRamGb: number;
  totalStorageGb: number;
}

export async function getVmInventorySummary(): Promise<VmInventorySummary> {
  const session = await getServerSession(authOptions);
  if (!session?.user) throw new Error("Unauthorized");

  const where: Prisma.VmInstanceWhereInput = isAdmin(session.user.roles) 
    ? {} 
    : { ownerId: session.user.id };

  const [counts, specs] = await Promise.all([
    prisma.vmInstance.groupBy({
      by: ["status"],
      where,
      _count: true,
    }),
    prisma.vmInstance.findMany({
      where: {
        ...where,
        currentSpecId: { not: null },
      },
      select: {
        status: true,
        currentSpec: {
          select: {
            vcpu: true,
            ramGb: true,
            storageGb: true,
          }
        }
      }
    })
  ]);

  let activeVms = 0;
  let suspendedVms = 0;
  let retiredVms = 0;
  let totalVms = 0;

  for (const c of counts) {
    totalVms += c._count;
    if (c.status === "ACTIVE") activeVms = c._count;
    else if (c.status === "SUSPENDED") suspendedVms = c._count;
    else if (c.status === "RETIRED") retiredVms = c._count;
  }

  let totalVcpu = 0;
  let totalRamGb = 0;
  let totalStorageGb = 0;

  for (const s of specs) {
    if (s.status === "ACTIVE" && s.currentSpec) {
      totalVcpu += s.currentSpec.vcpu || 0;
      totalRamGb += s.currentSpec.ramGb || 0;
      totalStorageGb += s.currentSpec.storageGb || 0;
    }
  }

  return {
    totalVms,
    activeVms,
    suspendedVms,
    retiredVms,
    totalVcpu,
    totalRamGb,
    totalStorageGb,
  };
}

export async function fetchAllVms(
  page: number = 1, 
  pageSize: number = 20, 
  statusParam?: string,
  searchParam?: string,
  getAll: boolean = false
): Promise<{ vms: SerializedVmInstance[], total: number }> {
  const skip = getAll || pageSize <= 0 ? undefined : (page - 1) * pageSize;
  const take = getAll || pageSize <= 0 ? undefined : pageSize;
  const session = await getServerSession(authOptions);
  if (!session?.user) throw new Error("Unauthorized");

  const where: any = isAdmin(session.user.roles) 
    ? {} 
    : { ownerId: session.user.id };

  if (statusParam && ["ACTIVE", "SUSPENDED", "RETIRED"].includes(statusParam.toUpperCase())) {
    where.status = statusParam.toUpperCase() as any;
  }

  const cleanSearch = searchParam?.trim();
  if (cleanSearch) {
    const isStandaloneFilter = 
      cleanSearch.toLowerCase() === "standalone" || 
      cleanSearch.toLowerCase() === "unassigned" || 
      cleanSearch === "__STANDALONE__";

    if (isStandaloneFilter) {
      where.AND = [
        ...(where.AND || []),
        {
          OR: [
            { systemName: null, request: null },
            { systemName: null, request: { systemName: null } },
            { systemName: { contains: "standalone", mode: "insensitive" } },
          ],
        },
      ];
    } else {
      where.OR = [
        { hostname: { contains: cleanSearch, mode: "insensitive" } },
        { ipAddress: { contains: cleanSearch, mode: "insensitive" } },
        { publicIpAddress: { contains: cleanSearch, mode: "insensitive" } },
        { subdomain: { contains: cleanSearch, mode: "insensitive" } },
        { systemName: { contains: cleanSearch, mode: "insensitive" } },
        { request: { systemName: { contains: cleanSearch, mode: "insensitive" } } },
        { owner: { name: { contains: cleanSearch, mode: "insensitive" } } },
        { owner: { email: { contains: cleanSearch, mode: "insensitive" } } },
      ];
    }
  }

  const [vms, total] = await Promise.all([
    prisma.vmInstance.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip,
      take,
      select: {
        id: true,
        systemName: true,
        hostname: true,
        ipAddress: true,
        publicIpAddress: true,
        status: true,
        renewalDate: true,
        hasRemoteAccess: true,
        vpnRequired: true,
        subdomain: true,
        updatedAt: true,
        provisionedAt: true,
        currentSpec: {
          select: {
            vcpu: true,
            ramGb: true,
            storageGb: true,
            osName: true,
            osVersion: true,
          },
        },
        owner: { select: {id: true, name: true, email: true } },  
        request: { select: { requestId: true, systemName: true, environment: true } }, 
      },
    }),
    prisma.vmInstance.count({ where })
  ]);
  return {
    vms: vms.map((vm: any) => {
      const currentSpec = vm.currentSpec ? {
        vcpu: vm.currentSpec.vcpu,
        ramGb: vm.currentSpec.ramGb,
        storageGb: vm.currentSpec.storageGb,
        osName: vm.currentSpec.osName,
        osVersion: vm.currentSpec.osVersion,
      } : null;

      const request = vm.request ? {
        requestId: vm.request.requestId,
        systemName: vm.request.systemName,
        environment: (vm.request.environment as unknown) as FrontendEnvironment | null,
      } : null;

      return {
        id: vm.id,
        systemName: vm.systemName || vm.request?.systemName || null,
        hostname: vm.hostname,
        ipAddress: vm.ipAddress,
        publicIpAddress: vm.publicIpAddress,
        status: (vm.status as unknown) as FrontendVmStatus,
        renewalDate: vm.renewalDate?.toISOString() ?? null,
        hasRemoteAccess: vm.hasRemoteAccess,
        vpnRequired: vm.vpnRequired,
        subdomain: vm.subdomain,
        updatedAt: vm.updatedAt.toISOString(),
        provisionedAt: vm.provisionedAt?.toISOString() ?? null,
        currentSpec,
        owner: vm.owner,
        request,
      };
    }),
    total
  };
}

export async function deleteVm(id: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user || !canManageInventory(session.user.roles)) {
    throw new Error("Unauthorized: Only Admin or DC Ops can delete VM instances");
  }

  const vm = await prisma.vmInstance.findUnique({
    where: { id },
    include: {
      currentSpec: true,
      specHistory: true,
    }
  });

  if (!vm) {
    throw new Error("VM not found");
  }

  const actorId = session.user.id;

  await prisma.$transaction(async (tx: any) => {
    // 1. Break cyclic foreign key between VmInstance and currentSpec
    await tx.vmInstance.update({
      where: { id },
      data: { currentSpecId: null },
    });

    // 2. Delete credentials and credential access logs
    await tx.credentialAccessLog.deleteMany({ where: { vmInstanceId: id } });
    await tx.vmCredential.deleteMany({ where: { vmInstanceId: id } });

    // 3. Delete VM tags
    await tx.vmTag.deleteMany({ where: { vmInstanceId: id } });

    // 4. Delete access assignments & request resources
    await tx.vpnAssignment.deleteMany({ where: { vmId: id } });
    await tx.horizonAssignment.deleteMany({ where: { vmId: id } });
    await tx.horizonAssignment.deleteMany({ where: { vmInstanceId: id } });
    await tx.requestResource.deleteMany({ where: { vmId: id } });

    // 5. Unlink from audit logs
    await tx.auditLog.updateMany({
      where: { vmId: id },
      data: { vmId: null },
    });

    // 6. Delete customization history & requests referencing this VM
    await tx.customizationHistory.deleteMany({ where: { vmId: id } });
    
    // Find customization requests for this VM
    const customReqs = await tx.customizationRequest.findMany({
      where: { targetVmId: id },
      select: { id: true },
    });
    for (const cr of customReqs) {
      await tx.additionalDiskInput.deleteMany({ where: { customizationId: cr.id } });
      await tx.firewallPortInput.deleteMany({ where: { customizationId: cr.id } });
      await tx.networkAccessInput.deleteMany({ where: { customizationId: cr.id } });
      await tx.approval.deleteMany({ where: { customizationRequestId: cr.id } });
      await tx.customizationRequest.delete({ where: { id: cr.id } });
    }

    // 7. Nullify foreign key references in Request
    await tx.request.updateMany({
      where: { targetVmId: id },
      data: { targetVmId: null },
    });
    await tx.request.updateMany({
      where: { sourceVmId: id },
      data: { sourceVmId: null },
    });
    await tx.request.updateMany({
      where: { upgradeVmId: id },
      data: { upgradeVmId: null },
    });
    await tx.request.updateMany({
      where: { accessTargetVmId: id },
      data: { accessTargetVmId: null },
    });

    // 8. Delete nested spec records (disks, firewall ports, network access) and VmSpec records
    const specs = await tx.vmSpec.findMany({
      where: { vmInstanceId: id },
      select: { id: true },
    });
    for (const s of specs) {
      await tx.vmSpecDisk.deleteMany({ where: { specId: s.id } });
      await tx.vmSpecFirewallPort.deleteMany({ where: { specId: s.id } });
      await tx.vmSpecNetworkAccess.deleteMany({ where: { specId: s.id } });
    }
    await tx.vmSpec.deleteMany({ where: { vmInstanceId: id } });

    // 9. Finally delete the VM instance
    await tx.vmInstance.delete({ where: { id } });

    // 10. Create audit log for VM deletion
    await tx.auditLog.create({
      data: {
        actorId,
        action: "DELETE_VM",
        entityType: "VmInstance",
        entityId: id,
        details: JSON.stringify({
          hostname: vm.hostname,
          ipAddress: vm.ipAddress,
          systemName: vm.systemName,
        }),
      },
    });
  }, { timeout: 30000 });

  revalidatePath("/inventory/vms");
  return { success: true };
}

export async function renewVmRequest(vmId: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user) throw new Error("Unauthorized");
const requesterId = session.user.id;
  const vm = await prisma.vmInstance.findUnique({
    where: { id: vmId },
    include: { request: true },
  });

  if (!vm) throw new Error("VM not found");

  const renewalRequest = await prisma.$transaction(async (tx: any) => {
    const created = await tx.request.create({
      data: {
        requestType: RequestType.RENEWAL,
        status: RequestStatus.PENDING_L1,
        targetVmId: vmId,
        requesterId: requesterId,
        systemName: vm.request?.systemName || "VM Renewal",
        environment: vm.request?.environment || "PRODUCTION",
        purpose: `Renewal request for VM ${vm.hostname}`,
        quantity: 1,
        serverType: vm.request?.serverType || "OTHER",
        vcpu: vm.request?.vcpu || 0,
        ramGb: vm.request?.ramGb || 0,
        storageGb: vm.request?.storageGb || 0,
      },
    });

    await generateApprovals(tx, created.id, ApprovalEntityType.REQUEST, RequestType.RENEWAL, true);

    await tx.auditLog.create({
      data: {
        actorId: requesterId,
        action: "CREATE_RENEWAL",
        entityType: "REQUEST",
        entityId: created.id,
        details: JSON.stringify({ vmId, hostname: vm.hostname }),
      },
    });

    return created;
  }, { timeout: 15000 });

  NotificationService.notifyApprovers(
    renewalRequest.id,
    renewalRequest.systemName,
    1,
    ApprovalEntityType.REQUEST
  ).catch((err) => {
    console.error("[Renewal] Failed to notify Level 1 approvers:", err);
  });

  revalidatePath("/requests");
  return renewalRequest;
}

export async function fetchVmAuditLogs(vmId: string) {
  return prisma.auditLog.findMany({
    where: { vmId },
    orderBy: { timestamp: "desc" },
    take: 20,
  });
}


export async function fetchVmDetailsSerialized(id: string): Promise<SerializedVmInstanceDetail | null> {
  const session = await getServerSession(authOptions);
  if (!session?.user) throw new Error("Unauthorized");

  const where = isAdmin(session.user.roles) 
    ? { id } 
    : { id, ownerId: session.user.id };

  const vm = await prisma.vmInstance.findUnique({
    where,
    include: SERIALIZED_VM_FULL_INCLUDE,
  });

  if (!vm) return null;

  const currentSpec = vm.currentSpec ? {
    vcpu: vm.currentSpec.vcpu,
    ramGb: vm.currentSpec.ramGb,
    storageGb: vm.currentSpec.storageGb,
    osName: vm.currentSpec.osName,
    osVersion: vm.currentSpec.osVersion,
  } : null;

  const request = vm.request ? {
    requestId: vm.request.requestId,
    systemName: vm.request.systemName,
    environment: (vm.request.environment as unknown) as FrontendEnvironment | null,
  } : null;

  const specHistory = vm.specHistory.map((spec: any) => ({
    id: spec.id,
    vcpu: spec.vcpu,
    ramGb: spec.ramGb,
    storageGb: spec.storageGb,
    osName: spec.osName,
    osVersion: spec.osVersion,
    effectiveFrom: spec.effectiveFrom.toISOString(),
    sourceRequestId: spec.sourceRequestId,
    customizationRequestId: spec.customizationRequestId,
  }));

  const auditLogs = vm.auditLogs.map((log: any) => ({
    id: log.id,
    timestamp: log.timestamp.toISOString(),
    action: log.action,
    actorId: log.actorId,
    actor: log.actor ? { name: log.actor.name, email: log.actor.email } : null,
    details: log.details as Record<string, unknown> | null,
  }));

  return {
    id: vm.id,
    systemName: vm.systemName,
    hostname: vm.hostname,
    ipAddress: vm.ipAddress,
    publicIpAddress: vm.publicIpAddress,
    status: (vm.status as unknown) as FrontendVmStatus,
    renewalDate: vm.renewalDate?.toISOString() ?? null,
    hasRemoteAccess: vm.hasRemoteAccess,
    vpnRequired: vm.vpnRequired,
    subdomain: vm.subdomain,
    updatedAt: vm.updatedAt.toISOString(),
    provisionedAt: vm.provisionedAt?.toISOString() ?? null,
    decommissionedAt: vm.decommissionedAt?.toISOString() ?? null,
    currentSpec,
    owner: vm.owner ? { id: vm.owner.id, name: vm.owner.name, email: vm.owner.email } : null,
    request,
    specHistory,
    auditLogs,
    tags: (vm.tags || []).map((t: any) => ({
      tag: {
        id: t.tag.id,
        name: t.tag.name,
        description: t.tag.description,
      }
    })),
  };
}