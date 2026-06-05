// Generic secret resolver. Mirrors the `secret_manager_source` pattern from
// `deepalertutils3` so we can share env-var conventions with the python side:
// callers pass a source string like `gcp:<project_id>` plus the per-secret
// name, and we route to the right backend.
//
// Auth is delegated to ADC (Application Default Credentials). In k8s this is
// Workload Identity; locally it's `gcloud auth application-default login`.

import { SecretManagerServiceClient } from "@google-cloud/secret-manager";

let gcpClient: SecretManagerServiceClient | null = null;

function getGcpClient(): SecretManagerServiceClient {
  gcpClient ??= new SecretManagerServiceClient();
  return gcpClient;
}

async function getGcpSecret(projectId: string, name: string): Promise<string> {
  const [version] = await getGcpClient().accessSecretVersion({
    name: `projects/${projectId}/secrets/${name}/versions/latest`,
  });
  const data = version.payload?.data;
  if (!data) {
    throw new Error(`GCP secret '${name}' returned empty payload`);
  }
  // SDK returns string | Uint8Array depending on payload type.
  return typeof data === "string" ? data : Buffer.from(data).toString("utf8");
}

export async function getSecret(name: string, source: string): Promise<string> {
  if (source.startsWith("gcp:")) {
    const projectId = source.slice("gcp:".length);
    if (!projectId) {
      throw new Error("Secret manager source 'gcp:' is missing a project id");
    }
    return getGcpSecret(projectId, name);
  }
  throw new Error(`Unsupported secret manager source: '${source}'`);
}
