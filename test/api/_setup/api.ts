import { httpClient } from "./httpClient";
import { getAccessToken } from "./auth";

const authedClient = httpClient.extend({
  hooks: {
    beforeRequest: [
      async ({ request }) => {
        const accessToken = await getAccessToken();
        request.headers.set("Authorization", `Bearer ${accessToken}`);
      },
    ],
  },
});

export const api = {
  listReportGroups: (topOrgId: number) =>
    authedClient.post("list_report_groups", {
      json: { top_org_id: topOrgId },
    }),
  listOrgEligibleReportGroups: (orgId: number) =>
    authedClient.post("list_org_eligible_report_groups", {
      json: { org_id: orgId },
    }),
};
