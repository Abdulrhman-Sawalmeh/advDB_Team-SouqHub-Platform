import type { stores_status, users_role, users_status } from "../generated/prisma/enums";

// UC-16: the only store status changes an admin may make.
export const storeActions = {
  approve: { from: "PENDING", to: "APPROVED" },
  reject: { from: "PENDING", to: "REJECTED" },
  suspend: { from: "APPROVED", to: "SUSPENDED" },
  reinstate: { from: "SUSPENDED", to: "APPROVED" },
} as const satisfies Record<string, { from: stores_status; to: stores_status }>;

export type StoreAction = keyof typeof storeActions;

export function isStoreAction(value: string): value is StoreAction {
  return Object.hasOwn(storeActions, value);
}

export type UserStatusDecision =
  | { allowed: true }
  | { allowed: false; code: "SELF_CHANGE" | "ADMIN_TARGET"; message: string };

// UC-18: admins cannot lock themselves out and cannot suspend each other;
// admin accounts are managed directly in the database.
export function canChangeUserStatus(
  actorId: number,
  target: { id: number; role: users_role },
  _status: users_status,
): UserStatusDecision {
  if (target.id === actorId) {
    return { allowed: false, code: "SELF_CHANGE", message: "You cannot change your own account status." };
  }
  if (target.role === "ADMIN") {
    return { allowed: false, code: "ADMIN_TARGET", message: "Admin accounts cannot be suspended here." };
  }
  return { allowed: true };
}
