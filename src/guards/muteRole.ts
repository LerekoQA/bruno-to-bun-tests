import { getWebRoleList } from "../db/queries/webRoles";
import type { ModelId } from "../models/common/modelId";
import { UserRole } from "../models/user/userRole.enum";

const ONE_HOUR_SECONDS = 3600;

export type MuteAuthResult = { allowed: true } | { allowed: false; reason: "forbidden" | "duration_exceeds_role" };

export async function authorizeMute(userId: ModelId, durationSeconds: number): Promise<MuteAuthResult> {
  const roles = await getWebRoleList(userId);
  if (roles.includes(UserRole.WebMuteControls)) {
    return { allowed: true };
  }
  if (roles.includes(UserRole.WebMuteOneHour)) {
    if (durationSeconds <= ONE_HOUR_SECONDS) {
      return { allowed: true };
    }
    return { allowed: false, reason: "duration_exceeds_role" };
  }
  return { allowed: false, reason: "forbidden" };
}

export async function authorizeUnmute(userId: ModelId): Promise<boolean> {
  const roles = await getWebRoleList(userId);
  return roles.includes(UserRole.WebMuteControls) || roles.includes(UserRole.WebMuteOneHour);
}
