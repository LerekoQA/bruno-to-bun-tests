// Mints a JWT signed with the local DA_JWT_SECRET_KEY. Not valid against staging/preprod/prod.
//
//   bun run scripts/mintLocalDevToken.ts [entryOrgId] [orgName]   # defaults: 951, Arun_Test_Group

import { sign } from "hono/jwt";

const secret = process.env.DA_JWT_SECRET_KEY;
if (!secret) {
  console.error("DA_JWT_SECRET_KEY is not set — this must match the value your local server is running with");
  process.exit(2);
}

const entryOrgId = Number.parseInt(process.argv[2] ?? "951", 10);
const entryOrgName = process.argv[3] ?? "Arun_Test_Group";

const nowSeconds = Math.floor(Date.now() / 1000);

const payload = {
  identity: {
    user_id: 1,
    username: "local-dev",
    first_name: "Local",
    last_name: "Dev",
    entry_org_id: entryOrgId,
  },
  user_claims: {
    // sys_admin covers backend permissions; site_admin + uat satisfy the FE's SceneIQ route/flag guards.
    roles: ["sys_admin", "site_admin", "uat"],
    entry_org_id: entryOrgId,
    entry_org_level: 0,
    entry_orgs: [{ id: entryOrgId, name: entryOrgName }],
  },
  type: "access",
  fresh: true,
  iat: nowSeconds,
  exp: nowSeconds + 60 * 60 * 24 * 365,
};

const token = await sign(payload, secret, "HS256");
console.log(token);
process.exit(0);
