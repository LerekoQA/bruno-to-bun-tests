import { test, expect } from "bun:test";
import { api } from "../_setup/api";

const TOP_ORG_ID = Number(process.env.TOP_ORG_ID!);

test("POST /list_org_eligible_report_groups", async () => {
  const response = await api.listOrgEligibleReportGroups(TOP_ORG_ID);

  const body = await response.json<{ success: boolean }>();

  expect(response.status).toBe(200);
  expect(body.success).toBe(true);
  expect(response.ctx?.duration).toBeLessThanOrEqual(10000);
});
