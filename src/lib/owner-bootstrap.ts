import { getIdentity } from "../../cursor/identity.js";

type BootstrapIdentity = {
  verified?: boolean;
  simulated?: boolean;
  kind?: string;
  appVisibility?: string;
  userId?: number;
};

// A private app's signed-in person is the owner (or someone the owner invited).
// A public visitor has no such identity, so this never opens first-admin setup
// after the app is public. A local dev viewer is marked simulated.
export function privateOwnerMayBootstrap(identity: BootstrapIdentity): boolean {
  if (identity.verified !== true || identity.kind !== "person") return false;
  if (identity.simulated === true) return true;
  return (
    identity.appVisibility === "private" &&
    typeof identity.userId === "number" &&
    Number.isInteger(identity.userId) &&
    identity.userId > 0
  );
}

export async function requestMayBootstrap(request: Request): Promise<boolean> {
  const identity = (await getIdentity(request)) as BootstrapIdentity;
  return privateOwnerMayBootstrap(identity);
}
