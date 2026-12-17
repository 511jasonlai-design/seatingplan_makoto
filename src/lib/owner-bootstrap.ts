import { getIdentity } from "../../cursor/identity.js";

// Grok Build user id of the person who owns this app. Compared with the
// verified platform identity. An invited viewer has a different id.
const APP_OWNER_USER_ID = 574483085;

type BootstrapIdentity = {
  verified?: boolean;
  kind?: string;
  appVisibility?: string;
  userId?: number;
};

export function appOwnerMayReset(identity: BootstrapIdentity): boolean {
  if (identity.verified !== true || identity.kind !== "person") return false;
  if (identity.appVisibility !== "private") return false;
  return identity.userId === APP_OWNER_USER_ID;
}

export async function requestIsAppOwner(request: Request): Promise<boolean> {
  const identity = (await getIdentity(request)) as BootstrapIdentity;
  return appOwnerMayReset(identity);
}
