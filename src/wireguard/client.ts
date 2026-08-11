import ky, { type KyInstance } from "ky";

import type { CameraScanParams, TunnelRole } from "../models/wireguard/schema";
import { convertCase } from "../util/cases";
import { afterResponse, beforeRequest } from "../util/hook";
import { logger as baseLogger } from "../util/logger";

const logger = baseLogger.child({ label: "WIREGUARD-CLIENT" });

export class WireguardClient {
  private readonly api: KyInstance;

  constructor(baseUrl: string, apiToken: string) {
    this.api = ky.create({
      prefix: baseUrl.replace(/\/$/, ""),
      headers: { "x-api-key": apiToken },
      throwHttpErrors: false,
      retry: 0,
      hooks: {
        beforeRequest: [beforeRequest()],
        afterResponse: [afterResponse()],
      },
    });
  }

  getPeer(siteId: number) {
    return this.api.get(`peers/${siteId}`);
  }

  listSubnets() {
    return this.api.get("peers/subnets");
  }

  checkRouter(siteId: number, password: string) {
    return this.api.post(`peers/${siteId}/check-router`, { json: { password } });
  }

  createPeer(siteId: number, deviceType: string, tunnelRole: TunnelRole, subnet?: string) {
    return this.api.post("peers", { json: { siteId, deviceType, tunnelRole, subnet } });
  }

  patchPeer(siteId: number, deviceType: string, tunnelRole: TunnelRole, subnet?: string) {
    return this.api.patch("peers", { json: { siteId, deviceType, tunnelRole, subnet } });
  }

  deletePeer(siteId: number) {
    return this.api.delete(`peers/${siteId}`);
  }

  getVxlanIp(siteId: number) {
    return this.api.get(`peers/${siteId}/vxlan-ip`);
  }

  setVxlanIp(siteId: number, vxlanIp: string) {
    return this.api.put(`peers/${siteId}/vxlan-ip`, { json: { vxlanIp } });
  }

  scanCameras(siteId: number, params: CameraScanParams) {
    return this.api.post(`camera/${siteId}/scan`, { json: params });
  }

  pushSmtp(sensorIdStrs: string[]) {
    return this.api.post("camera/push-smtp", { json: { sensor_id_strs: sensorIdStrs } });
  }

  cameraLogin(siteId: number, payload: { ip: string; brand: string; username: string; password: string }) {
    return this.api.post(`camera/${siteId}/login`, { json: payload });
  }

  rtspDescribe(siteId: number, payload: { ip: string; username: string; password: string; path?: string; port?: number }) {
    return this.api.post(`camera/${siteId}/rtsp-describe`, { json: payload });
  }

  issueActivationCode(hubIdStr: string, ttlSeconds?: number) {
    return this.api.post("activation-codes", { json: convertCase({ hubIdStr, ttlSeconds }, false) });
  }

  reactivate(hubIdStr: string, ttlSeconds?: number) {
    return this.api.post("reactivate", { json: convertCase({ hubIdStr, ttlSeconds }, false) });
  }
}

export function getWireguardClient(): WireguardClient | null {
  const baseUrl = process.env.DA_WIREGUARD_SERVER_URL;
  const apiToken = process.env.DA_WIREGUARD_SERVER_API_TOKEN;
  if (!baseUrl || !apiToken) {
    logger.error(
      `WireGuard server is not configured: ${!baseUrl ? "DA_WIREGUARD_SERVER_URL" : "DA_WIREGUARD_SERVER_API_TOKEN"} is not set`,
    );
    return null;
  }
  return new WireguardClient(baseUrl, apiToken);
}
